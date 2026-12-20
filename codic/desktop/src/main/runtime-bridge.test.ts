import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CodicRuntimeEvent, CodicRuntimeOptions } from '../../../../cybercoder/packages/codic-runtime/src/index.js'
import { CodicRuntimeBridge } from './runtime-bridge.js'

const temporaryRoots: string[] = []

function makeWorkspace(name: string): string {
  const root = mkdtempSync(path.join(os.tmpdir(), `codic-runtime-bridge-${name}-`))
  temporaryRoots.push(root)
  return root
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function createBridge(options: { failNextCreate?: boolean; failNextStart?: boolean } = {}) {
  let sequence = 0
  let failNextCreate = options.failNextCreate ?? false
  let failNextStart = options.failNextStart ?? false
  const events: Array<{ event: CodicRuntimeEvent; taskId: string }> = []
  const createdRuntimes: Array<{
    cancel: ReturnType<typeof vi.fn>
    emit: (event: CodicRuntimeEvent) => void
  }> = []
  const bridge = new CodicRuntimeBridge({
    apiBaseUrl: 'https://api.example.test',
    getAccessToken: async () => 'test-token',
    onEvent: (event, taskId) => events.push({ event, taskId }),
    createRuntime: (runtimeOptions: CodicRuntimeOptions) => {
      if (failNextCreate) {
        failNextCreate = false
        throw new Error('Simulated runtime construction failure')
      }
      let cancelEmitsTerminal = false
      const cancel = vi.fn(() => {
        if (cancelEmitsTerminal) runtimeOptions.onEvent({ type: 'run_finished', runId: 'cancelled-during-cleanup', reason: 'cancelled' })
      })
      const fake = {
        cancel,
        emit: runtimeOptions.onEvent,
        start: vi.fn(() => {
          const runId = `run-${++sequence}`
          runtimeOptions.onEvent({ type: 'run_started', runId })
          if (failNextStart) {
            failNextStart = false
            cancelEmitsTerminal = true
            throw new Error('Simulated startup failure')
          }
          return runId
        }),
        cancelSubagent: vi.fn(() => false),
        resolveApproval: vi.fn(() => false),
        listCheckpoints: vi.fn(() => []),
        restoreCheckpoint: vi.fn(() => ({ restored: 0, deleted: 0 })),
      }
      createdRuntimes.push(fake)
      return fake
    },
  })
  return { bridge, createdRuntimes, events }
}

function request(workspacePath: string, taskId?: string) {
  return { workspacePath, prompt: 'Inspect this project.', model: 'auto', ...(taskId ? { taskId } : {}) }
}

describe('CodicRuntimeBridge parent task admission', () => {
  it('blocks checkpoint writes across overlapping project roots while allowing independent restores', () => {
    const {bridge} = createBridge()
    const root = makeWorkspace('overlap')
    const child = path.join(root,'nested')
    const other = path.join(root,'nested-other')
    mkdirSync(child)
    mkdirSync(other)
    bridge.startTask({...request(child),readOnly:true})
    expect(()=>bridge.restoreCheckpoint('old',root,1)).toThrow('Stop active')
    expect(bridge.restoreCheckpoint('old',other,1)).toEqual({restored:0,deleted:0})
  })
  it('allows one app-wide primary run, keeps same-workspace protection, and releases capacity on finish', () => {
    const { bridge, createdRuntimes } = createBridge()
    const firstWorkspace = makeWorkspace('first')
    const secondWorkspace = makeWorkspace('second')
    const first = bridge.startTask(request(firstWorkspace, 'first-task'))

    expect(bridge.activePrimaryRunCount()).toBe(1)
    expect(() => bridge.startTask(request(firstWorkspace, 'same-project-task')))
      .toThrow('A task is already running in this project')
    expect(() => bridge.startTask(request(secondWorkspace, 'other-project-task')))
      .toThrow('A Codic task is already running in another window')
    expect(createdRuntimes).toHaveLength(1)

    createdRuntimes[0].emit({ type: 'run_finished', runId: 'run-1', reason: 'end_turn' })
    expect(bridge.activePrimaryRunCount()).toBe(0)
    bridge.cancelTask(first.taskId)
    expect(createdRuntimes[0].cancel).not.toHaveBeenCalled()
    expect(bridge.startTask(request(secondWorkspace, 'second-task'))).toEqual({ taskId: 'second-task' })
    expect(first.taskId).toBe('first-task')
    expect(bridge.activePrimaryRunCount()).toBe(1)
  })

  it('emits exactly one terminal error and releases primary-run capacity when runtime startup throws', () => {
    const { bridge, events } = createBridge({ failNextStart: true })
    const firstWorkspace = makeWorkspace('startup-failure')
    const secondWorkspace = makeWorkspace('after-failure')

    expect(() => bridge.startTask(request(firstWorkspace, 'failed-task'))).toThrow('Simulated startup failure')
    const terminalEvents = events.filter(({ event }) => event.type === 'run_finished')
    expect(terminalEvents).toHaveLength(1)
    expect(terminalEvents[0]).toMatchObject({ taskId: 'failed-task', event: { type: 'run_finished', reason: 'error', error: 'Simulated startup failure' } })
    expect(bridge.activePrimaryRunCount()).toBe(0)
    expect(bridge.startTask(request(secondWorkspace, 'next-task'))).toEqual({ taskId: 'next-task' })
    expect(bridge.activePrimaryRunCount()).toBe(1)
  })

  it('emits one terminal error when runtime construction fails before run_started', () => {
    const { bridge, events } = createBridge({ failNextCreate: true })
    const firstWorkspace = makeWorkspace('construction-failure')
    const secondWorkspace = makeWorkspace('after-construction-failure')

    expect(() => bridge.startTask(request(firstWorkspace, 'construction-failed-task')))
      .toThrow('Simulated runtime construction failure')
    expect(events.filter(({ event }) => event.type === 'run_finished')).toEqual([{
      taskId: 'construction-failed-task',
      event: expect.objectContaining({ type: 'run_finished', reason: 'error', error: 'Simulated runtime construction failure' }),
    }])
    expect(bridge.activePrimaryRunCount()).toBe(0)
    expect(bridge.startTask(request(secondWorkspace, 'after-construction-failure'))).toEqual({ taskId: 'after-construction-failure' })
  })

  it('holds the app-wide slot while a scheduled run prepares its window', () => {
    const { bridge, createdRuntimes } = createBridge()
    const scheduledWorkspace = makeWorkspace('scheduled-reservation')
    const otherWorkspace = makeWorkspace('blocked-by-reservation')
    const reservationId = bridge.reservePrimaryRun()

    expect(reservationId).toBeTruthy()
    expect(bridge.activePrimaryRunCount()).toBe(1)
    expect(bridge.reservePrimaryRun()).toBeNull()
    expect(() => bridge.startTask(request(otherWorkspace, 'interactive-task')))
      .toThrow('A Codic task is already running in another window')

    expect(bridge.startTask(request(scheduledWorkspace, 'scheduled-task'), reservationId!))
      .toEqual({ taskId: 'scheduled-task' })
    bridge.releasePrimaryRunReservation(reservationId!)
    expect(bridge.activePrimaryRunCount()).toBe(1)
    expect(createdRuntimes).toHaveLength(1)
  })

  it('releases a scheduled reservation if runtime startup fails', () => {
    const { bridge } = createBridge({ failNextStart: true })
    const failedWorkspace = makeWorkspace('reserved-start-failure')
    const nextWorkspace = makeWorkspace('reserved-start-retry')
    const reservationId = bridge.reservePrimaryRun()!

    expect(() => bridge.startTask(request(failedWorkspace, 'scheduled-failure'), reservationId))
      .toThrow('Simulated startup failure')
    bridge.releasePrimaryRunReservation(reservationId)
    expect(bridge.activePrimaryRunCount()).toBe(0)
    expect(bridge.startTask(request(nextWorkspace, 'after-reserved-failure')))
      .toEqual({ taskId: 'after-reserved-failure' })
  })

  it('does not retain runtime records created only for historical checkpoint access', () => {
    const { bridge, createdRuntimes } = createBridge()
    const workspace = makeWorkspace('history')

    expect(bridge.listCheckpoints('historical-task', workspace)).toEqual([])
    expect(bridge.listCheckpoints('historical-task', workspace)).toEqual([])
    expect(createdRuntimes).toHaveLength(2)
    bridge.cancelTask('historical-task')
    expect(createdRuntimes[0].cancel).not.toHaveBeenCalled()
  })
})

describe('Codic project workflows', () => {
  it('limits concurrent read-only agents and excludes writers until they finish', () => {
    const { bridge, createdRuntimes } = createBridge()
    const cwd = makeWorkspace('readers')
    for (const id of ['a', 'b', 'c']) bridge.startTask({ ...request(cwd, id), readOnly: true })
    expect(bridge.activePrimaryRunCount()).toBe(3)
    expect(bridge.reservePrimaryRun()).toBeNull()
    expect(() => bridge.startTask({ ...request(cwd), readOnly: true })).toThrow('Three read-only')
    expect(() => bridge.startTask(request(cwd))).toThrow('already running')
    expect(() => bridge.restoreCheckpoint('a', cwd, 1)).toThrow('Stop active')
    for (const r of createdRuntimes) r.emit({ type: 'run_finished', runId: 'r', reason: 'end_turn' })
    bridge.startTask(request(cwd, 'write'))
    expect(() => bridge.startTask({ ...request(cwd), readOnly: true })).toThrow('already running')
  })

  it('executes the real runtime with only readers in a planning turn', async () => {
    const cwd = makeWorkspace('real-read')
    let payload: any
    let finish!: (event: CodicRuntimeEvent) => void
    const done = new Promise<CodicRuntimeEvent>(resolve => { finish = resolve })
    const bridge = new CodicRuntimeBridge({
      apiBaseUrl: 'https://api.example.test/api/v1',
      getAccessToken: async () => 'fixture',
      onEvent: event => { if (event.type === 'run_finished') finish(event) },
    })
    const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      payload = JSON.parse(String(init?.body))
      return new Response('data: {"type":"text","text":"Plan"}\n\ndata: {"type":"done","reason":"end_turn"}\n\n', { headers: { 'Content-Type': 'text/event-stream' } })
    })
    try {
      bridge.startTask({ ...request(cwd), readOnly: true, subagentsEnabled: false, instructions: 'Use compact headings.', messages: [{ role: 'user', content: 'Inspect', images: ['data:image/png;base64,AAAA'] }] })
      expect(await done).toMatchObject({ type: 'run_finished', reason: 'end_turn' })
      expect(payload.messages[0].content).toContain('Use compact headings.')
      expect(payload.messages[1].content).toEqual([{ type: 'text', text: 'Inspect' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }])
      const names = payload.tools.map((tool: any) => tool.function.name)
      expect(names).toContain('read_file')
      expect(names.every((name: string) => ['read_file', 'read_many', 'list_dir', 'grep', 'repo_map'].includes(name))).toBe(true)
    } finally { fetcher.mockRestore() }
  })
})
