import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { recoverySummary } from '../renderer/app/thread/recovery'
import type { AppServerMessage, CodicRuntimeEvent } from '../shared/contracts.js'
import { emptyState, reduce, threadItems } from '../renderer/app/threadStore.js'
import { reviewPatch, checkGitReadCommand, describeRunError, LocalEngine, type EngineRuntime } from './localEngine.js'

const dirs: string[] = []
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })

function setup(opts: { stateFile?: string; readGoal?(id: string): string | undefined } = {}) {
  const started: Array<Record<string, any>> = []
  const cancelled: string[] = []
  const decisions: Array<{ approvalId: string; decision: string }> = []
  const messages: AppServerMessage[] = []
  let counter = 0
  const runtime: EngineRuntime = {
    startTask: (r) => { started.push(r); return { taskId: r.taskId! } },
    cancelTask: (id) => { cancelled.push(id) },
    resolveApproval: (r) => { decisions.push({ approvalId: r.approvalId, decision: r.decision }); return true },
    listCheckpoints: () => [],
    restoreCheckpoint: () => ({ restored: 1, deleted: 0 }),
  }
  const engine = new LocalEngine({
    runtime, emit: (m) => messages.push(m), isAllowedPath: (p) => p.startsWith('/proj') || p.startsWith('C:\\proj'),
    loadModels: async () => ({ models: [{ id: 'ravan', name: 'Ravan', provider: 'codeva' }, { id: 'pro', name: 'Pro', locked: true }] }),
    loadAccount: async () => ({ user: { id: 'u1', email: 'a@b.c', plan: 'free' }, limits: { monthlyTokens: { used: 25, limit: 100, resetsAt: '2030-01-01T00:00:00Z' } } }),
    newId: () => `id${++counter}`, now: () => 1_700_000_000_000 + counter, stateFile: opts.stateFile, readGoal: opts.readGoal,
  })
  const feed = (taskId: string, ...events: CodicRuntimeEvent[]) => { for (const e of events) engine.handleRuntimeEvent(e, taskId) }
  const state = () => messages.reduce(reduce, emptyState())
  return { engine, started, cancelled, decisions, messages, feed, state, runtime }
}

const agent = (event: any): CodicRuntimeEvent => ({ type: 'agent_event', runId: 'r', event })
const CWD = '/proj/app'
const text = (t: string) => [{ type: 'text', text: t }]

describe('Thread goals and usage', () => {
  it('checks the saved cap for every invocation, including helpers, compaction and re-opened chats', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'codic-goal-'))
    dirs.push(dir)
    let budgetCredits = 0
    const opts = { stateFile: path.join(dir, 'engine.json'), readGoal: () => JSON.stringify({ goal: 'Review setup', budgetCredits }) }
    const h = setup(opts)
    const { thread } = await h.engine.request('thread/start', { cwd: CWD }) as any
    const next = { threadId: thread.id, input: text('check'), goal: 'outdated' }
    await expect(h.engine.request('turn/start', next)).rejects.toThrow('credit cap')
    expect(h.started).toHaveLength(0)
    budgetCredits = 1
    await h.engine.request('turn/start', next)
    const { taskId, instructions } = h.started[0]
    expect(instructions).toContain('Review setup')
    expect(instructions).not.toContain('outdated')
    h.feed(taskId, agent({ type: 'usage', inputTokens: 700, outputTokens: 200 }))
    expect(h.cancelled).toEqual([])
    h.feed(taskId, { type: 'subagent_progress', runId: 'r', agentId: 'helper-a', label: 'Reader', skill: 'research', status: 'done', model: 'auto', inputTokens: 80, outputTokens: 20 })
    expect(h.cancelled).toEqual([taskId])
    h.feed(taskId, { type: 'run_finished', runId: 'r', reason: 'cancelled' })
    expect(h.state().usage[thread.id].totalTokens).toBe(1000)
    expect(threadItems(h.state(), thread.id)[0].error).toMatch(/credit cap/)
    await expect(h.engine.request('thread/compact/start', next)).rejects.toThrow('credit cap')
    const other = setup(opts)
    const restored = (await other.engine.request('thread/resume', next) as any).thread
    expect(restored.tokenUsage.totalTokens).toBe(1000)
    await other.engine.request('thread/rollback', { threadId: thread.id, numTurns: 1 })
    await expect(other.engine.request('turn/start', next)).rejects.toThrow('credit cap')
    budgetCredits = 2
    await other.engine.request('turn/start', next)
    expect(other.started).toHaveLength(1)
  })
  it('only removes a newly created chat if it still has no turns', async () => {
    const h = setup()
    const { thread } = await h.engine.request('thread/start', { cwd: CWD }) as any
    await h.engine.request('thread/delete', { threadId: thread.id, onlyIfEmpty: true })
    await expect(h.engine.request('thread/read', { threadId: thread.id })).rejects.toThrow('no longer exists')
    const kept = (await h.engine.request('thread/start', { cwd: CWD }) as any).thread.id
    await h.engine.request('turn/start', { threadId: kept, input: text('hello') })
    expect(await h.engine.request('thread/delete', { threadId: kept, onlyIfEmpty: true })).toEqual({ deleted: false })
    await h.engine.request('turn/interrupt', { threadId: kept, turnId: 'stale' })
    expect(h.cancelled).toEqual([])
  })
})

describe('LocalEngine turns', () => {
  it('blocks overlapping writers while allowing parallel plans', async () => {
    const h = setup()
    const first = await h.engine.request('thread/start', { cwd: CWD }) as any
    const second = await h.engine.request('thread/start', { cwd: CWD }) as any
    await h.engine.request('turn/start', {threadId:first.thread.id,input:text('write')})
    const task = {threadId:second.thread.id,input:text('review')}
    await expect(h.engine.request('turn/start',task)).rejects.toThrow(/Another task/)
    await h.engine.request('turn/start',{...task,collaborationMode:'plan'})
    expect(h.started[1].readOnly).toBe(true)
  })
  it('streams a reply that the renderer reducer renders', async () => {
    const h = setup()
    const { thread } = await h.engine.request('thread/start', { cwd: CWD }) as any
    const r = await h.engine.request('turn/start', { threadId: thread.id, input: text('hello') }) as any
    expect(h.started[0]).toMatchObject({ workspacePath: CWD, prompt: 'hello', model: 'auto', approvalPolicy: 'ask' })
    const taskId = h.started[0].taskId
    h.feed(taskId, agent({ type: 'text', text: 'Hi ' }), agent({ type: 'text', text: 'there' }),
      agent({ type: 'tool_call', id: 't1', name: 'run_command', input: { command: 'ls' } }),
      agent({ type: 'tool_result', id: 't1', name: 'run_command', output: 'a.txt', ok: true }),
      agent({ type: 'text', text: 'Done.' }),
      agent({ type: 'usage', inputTokens: 10, outputTokens: 5 }),
      { type: 'run_finished', runId: 'r', reason: 'end_turn' })
    const s = h.state()
    const items = threadItems(s, thread.id)[0]
    expect(items.status).toBe('completed')
    expect(items.items.map((i) => i.type)).toEqual(['userMessage', 'agentMessage', 'commandExecution', 'agentMessage'])
    expect((items.items[1] as any).text).toBe('Hi there')
    expect(items.items[2]).toMatchObject({ command: 'ls', status: 'completed', aggregatedOutput: 'a.txt', exitCode: 0 })
    expect(s.usage[thread.id]).toMatchObject({ inputTokens: 10, outputTokens: 5, totalTokens: 15 })
    expect(s.activeTurn[thread.id]).toBeUndefined()
    expect(r.turn.id).toBe(items.turn.id)
    const read = (await h.engine.request('thread/read', { threadId: thread.id }) as any).thread
    expect(read.turns[0].items).toHaveLength(4)
  })

  it('rejects a second turn while one runs and unknown folders', async () => {
    const h = setup()
    await expect(h.engine.request('thread/start', { cwd: '/elsewhere' })).rejects.toThrow('Choose a project folder')
    const { thread } = await h.engine.request('thread/start', { cwd: CWD }) as any
    await h.engine.request('turn/start', { threadId: thread.id, input: text('one') })
    await expect(h.engine.request('turn/start', { threadId: thread.id, input: text('two') })).rejects.toThrow('already running')
    await expect(h.engine.request('turn/start', { threadId: thread.id, input: text('  ') })).rejects.toThrow()
  })

  it('maps permission settings to the runtime approval policy', async () => {
    const h = setup()
    const { thread } = await h.engine.request('thread/start', { cwd: CWD }) as any
    await h.engine.request('turn/start', { threadId: thread.id, input: text('x'), approvalPolicy: 'never', sandboxPolicy: { type: 'dangerFullAccess' } })
    expect(h.started[0].approvalPolicy).toBe('full-access')
    h.feed(h.started[0].taskId, { type: 'run_finished', runId: 'r', reason: 'end_turn' })
    await h.engine.request('turn/start', { threadId: thread.id, input: text('y'), sandboxPolicy: { type: 'readOnly' } })
    expect(h.started[1].approvalPolicy).toBe('safe-reads')
  })

  it('includes earlier messages as history and prefixes plan mode', async () => {
    const h = setup()
    const { thread } = await h.engine.request('thread/start', { cwd: CWD }) as any
    await h.engine.request('turn/start', { threadId: thread.id, input: text('first') })
    h.feed(h.started[0].taskId, agent({ type: 'text', text: 'answer' }), { type: 'run_finished', runId: 'r', reason: 'end_turn' })
    await h.engine.request('turn/start', { threadId: thread.id, input: text('second'), collaborationMode: 'plan' })
    const msgs = h.started[1].messages
    expect(msgs.slice(0, 2)).toEqual([{ role: 'user', content: 'first' }, { role: 'assistant', content: 'answer' }])
    expect(msgs[2].content).toMatch(/^Plan mode\./)
    h.feed(h.started[1].taskId, agent({ type: 'text', text: '1. do it' }), { type: 'run_finished', runId: 'r', reason: 'end_turn' })
    const last = threadItems(h.state(), thread.id)[1].items.at(-1)
    expect(last).toMatchObject({ type: 'plan', text: '1. do it' })
  })

  it('keeps partial output once without retry and carries it into a user-initiated follow-up', async () => {
    const h = setup()
    const { thread } = await h.engine.request('thread/start', { cwd: CWD }) as any
    await h.engine.request('turn/start', { threadId: thread.id, input: text('question') })
    h.feed(h.started[0].taskId, agent({ type: 'text', text: 'Partial output' }),
      { type: 'run_finished', runId: 'r', reason: 'error', error: 'incomplete reply' })
    const turn = threadItems(h.state(), thread.id)[0]
    expect(turn.status).toBe('failed')
    expect(turn.items.filter(item => item.type === 'agentMessage')).toMatchObject([{ text: 'Partial output' }])
    expect(h.started).toHaveLength(1)
    await h.engine.request('turn/start', { threadId: thread.id, input: text('continue') })
    expect(h.started[1].messages.filter((m: { role:string }) => m.role === 'assistant')).toEqual([{ role:'assistant', content:'Partial output' }])
  })

  it('reports failures with a provider-unavailable message', async () => {
    const h = setup()
    const { thread } = await h.engine.request('thread/start', { cwd: CWD }) as any
    await h.engine.request('turn/start', { threadId: thread.id, input: text('x') })
    h.feed(h.started[0].taskId, { type: 'run_finished', runId: 'r', reason: 'error', error: 'Gateway auth_issue for cluster' })
    const turn = threadItems(h.state(), thread.id)[0]
    expect(turn.status).toBe('failed')
    expect(turn.error).toBe('The model provider is unavailable right now. Try another model or retry in a moment.')
  })
})

describe('LocalEngine approvals', () => {
  it('asks for approval, forwards the decision and clears the request', async () => {
    const h = setup()
    const { thread } = await h.engine.request('thread/start', { cwd: CWD }) as any
    await h.engine.request('turn/start', { threadId: thread.id, input: text('x') })
    const taskId = h.started[0].taskId
    h.feed(taskId, { type: 'approval_required', runId: 'r', approvalId: 'ap1', toolName: 'run_command', input: { command: 'rm x' }, summary: 'Run rm', unsandboxed: true })
    let s = h.state()
    expect(s.pending).toHaveLength(1)
    expect(s.pending[0]).toMatchObject({ id: 'ap1', method: 'item/commandExecution/requestApproval', threadId: thread.id })
    expect((s.pending[0].params as any).command).toBe('rm x')
    expect(h.engine.respond('ap1', 'item/commandExecution/requestApproval', { decision: 'decline' })).toBe(true)
    expect(h.decisions).toEqual([{ approvalId: 'ap1', decision: 'deny' }])
    expect(h.engine.respond('ap1', 'x', { decision: 'accept' })).toBe(false)
    s = h.state()
    expect(s.pending).toHaveLength(0)
  })

  it('maps file edits to a file change request and keeps shell commands separate from file approval', async () => {
    const h = setup()
    const { thread } = await h.engine.request('thread/start', { cwd: CWD }) as any
    await h.engine.request('turn/start', { threadId: thread.id, input: text('x') })
    const taskId = h.started[0].taskId
    h.feed(taskId, { type: 'approval_required', runId: 'r', approvalId: 'ap1', toolName: 'write_file', input: { path: 'src/a.ts' }, summary: 'Write', unsandboxed: false })
    expect(h.state().pending[0].method).toBe('item/fileChange/requestApproval')
    h.engine.respond('ap1', 'm', { decision: 'acceptForSession' })
    h.feed(taskId, { type: 'approval_required', runId: 'r', approvalId: 'ap2', toolName: 'run_command', input: { command: 'ls' }, summary: 's', unsandboxed: true })
    expect(h.state().pending).toHaveLength(1)
    h.engine.respond('ap2', 'm', { decision: 'decline' })
    expect(h.decisions.map((d) => [d.approvalId, d.decision])).toEqual([['ap1', 'allow'], ['ap2', 'deny']])
    expect(h.state().pending).toHaveLength(0)
  })
})

describe('LocalEngine queue and steer', () => {
  it('keeps checkpoints tied to the correct runtime after steering, even for repeated sequence numbers', async () => {
    const h = setup()
    const restore = vi.spyOn(h.runtime, 'restoreCheckpoint')
    const {thread} = await h.engine.request('thread/start',{cwd:CWD}) as any
    const threadId = thread.id
    const {turn} = await h.engine.request('turn/start',{threadId,input:text('review')}) as any
    const first = h.started[0].taskId
    const checkpoint = {type:'checkpoint_created',runId:'r',checkpoint:{seq:1,createdAt:10,label:'First',files:['src/a.ts']}} as const
    h.feed(first, {...checkpoint,checkpoint:{...checkpoint.checkpoint,files:['src/a.ts']}},
      agent({type:'tool_call',id:'a',name:'edit',input:{path:'a'}}),
      { type:'approval_required',runId:'r',approvalId:'old',toolName:'edit',input:{},summary:'Change',unsandboxed:false })
    await h.engine.request('turn/steer',{threadId,expectedTurnId:turn.id,input:text('/swarm compare options')})
    h.feed(first,{type:'run_finished',runId:'r',reason:'cancelled'})
    expect(h.state().pending).toHaveLength(0)
    expect(h.started[1].readOnly).toBe(true)
    const second = h.started[1].taskId
    h.feed(second,{...checkpoint,checkpoint:{...checkpoint.checkpoint,files:['src/b.ts']}},
      {type:'run_finished',runId:'r',reason:'end_turn'})
    const request = {threadId,turnId:turn.id,seq:1}
    const {data} = await h.engine.request('codic/checkpoint/list',{threadId}) as any
    expect(data.map((x:any)=>x.taskId)).toEqual([first,second])
    await expect(h.engine.request('codic/checkpoint/restore',request)).rejects.toThrow('no longer available')
    await expect(h.engine.request('codic/checkpoint/restore',{...request,taskId:'other'})).rejects.toThrow()
    await h.engine.request('codic/checkpoint/restore',{...request,taskId:first})
    expect(restore).toHaveBeenCalledExactlyOnceWith(first,CWD,1)
    const summary = recoverySummary(threadItems(h.state(),threadId)[0].items)
    expect(summary.edits).toBe(1)
    expect(summary.resume).toContain('1 unconfirmed')
  })

  it('restores partial replies and closes unfinished helpers, tools and commands after restart', async () => {
    vi.useFakeTimers()
    try {
      const dir = mkdtempSync(path.join(os.tmpdir(),'codic-recovery-'))
      dirs.push(dir)
      const opts = {stateFile:path.join(dir,'state.json')}
      const h = setup(opts)
      const {thread} = await h.engine.request('thread/start',{cwd:CWD}) as any
      const threadId = thread.id
      await h.engine.request('turn/start',{threadId,input:text('/swarm evaluate'),approvalPolicy:'never',sandboxPolicy:{type:'dangerFullAccess'}})
      expect(h.started[0]).toMatchObject({readOnly:true,approvalPolicy:'safe-reads',swarmQuestion:'evaluate'})
      const helper = {type:'subagent_progress',runId:'r',model:'auto',skill:'research',label:'Reader'} as const
      h.feed(h.started[0].taskId,agent({type:'text',text:'Half done'}),
        {...helper,agentId:'a',status:'done',summary:'Some evidence'},
        {...helper,agentId:'b',status:'running'},
        agent({type:'tool_call',id:'r1',name:'read_file',input:{}}),
        agent({type:'tool_call',id:'r2',name:'run_command',input:{command:'sensitive'}}))
      vi.advanceTimersByTime(3001)
      const recovered = setup(opts)
      const {thread:stored} = await recovered.engine.request('thread/read',{threadId}) as any
      expect(stored.turns[0].status).toBe('interrupted')
      expect(stored.turns[0].items).toEqual(expect.arrayContaining([
        expect.objectContaining({type:'agentMessage',text:'Half done'}),
        expect.objectContaining({type:'helper',status:'cancelled'}),
        expect.objectContaining({type:'commandExecution',status:'failed'}),
        expect.objectContaining({type:'mcpToolCall',status:'failed'}),
      ]))
      const summary = recoverySummary(stored.turns[0].items)
      expect(summary.team).toBe('1 of 2 helpers finished')
      expect(summary.review).toContain('Some evidence')
      expect(summary.resume).not.toContain('sensitive')
      expect(recovered.started).toHaveLength(0)
    } finally { vi.useRealTimers() }
  })
  it('steers by restarting the run with the partial answer and the new message', async () => {
    const h = setup()
    const { thread } = await h.engine.request('thread/start', { cwd: CWD }) as any
    const { turn } = await h.engine.request('turn/start', { threadId: thread.id, input: text('build it') }) as any
    const first = h.started[0].taskId
    h.feed(first, agent({ type: 'text', text: 'Working' }))
    await expect(h.engine.request('turn/steer', { threadId: thread.id, expectedTurnId: 'other', input: text('x') })).rejects.toThrow('already finished')
    expect(await h.engine.request('turn/steer', { threadId: thread.id, expectedTurnId: turn.id, input: text('use tabs') })).toEqual({ turnId: turn.id })
    expect(h.cancelled).toEqual([first])
    h.feed(first, { type: 'run_finished', runId: 'r', reason: 'cancelled' })
    expect(h.started).toHaveLength(2)
    expect(h.started[1].messages.slice(-3)).toEqual([{ role: 'user', content: 'build it' }, { role: 'assistant', content: 'Working' }, { role: 'user', content: 'use tabs' }])
    const s1 = h.state()
    expect(s1.activeTurn[thread.id]).toBe(turn.id)
    h.feed(h.started[1].taskId, agent({ type: 'text', text: ' on' }), { type: 'run_finished', runId: 'r', reason: 'end_turn' })
    const done = threadItems(h.state(), thread.id)[0]
    expect(done.status).toBe('completed')
    expect(done.items.filter((i) => i.type === 'userMessage')).toHaveLength(2)
  })

  it('interrupt cancels the task and the turn ends as interrupted', async () => {
    const h = setup()
    const { thread } = await h.engine.request('thread/start', { cwd: CWD }) as any
    const { turn } = await h.engine.request('turn/start', { threadId: thread.id, input: text('x') }) as any
    await h.engine.request('turn/interrupt', { threadId: thread.id, turnId: turn.id })
    expect(h.cancelled).toEqual([h.started[0].taskId])
    h.feed(h.started[0].taskId, { type: 'run_finished', runId: 'r', reason: 'cancelled' })
    expect(threadItems(h.state(), thread.id)[0].status).toBe('interrupted')
    expect(h.engine.hasActiveRun()).toBe(false)
  })

  it('a startup failure ends the turn and rethrows', async () => {
    const h = setup()
    h.started.length = 0
    const { thread } = await h.engine.request('thread/start', { cwd: CWD }) as any
    ;(h.engine as any).opts.runtime.startTask = () => { throw new Error('A Codic task is already running in another window.') }
    await expect(h.engine.request('turn/start', { threadId: thread.id, input: text('x') })).rejects.toThrow('another window')
    expect(h.engine.hasActiveRun()).toBe(false)
    expect(threadItems(h.state(), thread.id)[0].status).toBe('failed')
  })
})

describe('LocalEngine threads, config and data', () => {
  it('lists, renames, archives, forks, rolls back and deletes', async () => {
    const h = setup()
    const { thread } = await h.engine.request('thread/start', { cwd: CWD }) as any
    await h.engine.request('turn/start', { threadId: thread.id, input: text('hello world') })
    h.feed(h.started[0].taskId, agent({ type: 'text', text: 'ok' }), { type: 'run_finished', runId: 'r', reason: 'end_turn' })
    await h.engine.request('thread/name/set', { threadId: thread.id, name: 'My chat' })
    const list = await h.engine.request('thread/list', { limit: 10 }) as any
    expect(list.data[0]).toMatchObject({ id: thread.id, name: 'My chat', preview: 'hello world', turns: [] })
    const fork = (await h.engine.request('thread/fork', { threadId: thread.id }) as any).thread
    expect(fork.forkedFromId).toBe(thread.id)
    expect(fork.turns).toHaveLength(1)
    await h.engine.request('thread/archive', { threadId: thread.id })
    expect(((await h.engine.request('thread/list', {}) as any).data as any[]).map((t) => t.id)).toEqual([fork.id])
    expect(((await h.engine.request('thread/list', { archived: true }) as any).data as any[]).map((t) => t.id)).toEqual([thread.id])
    expect(((await h.engine.request('thread/rollback', { threadId: fork.id, numTurns: 1 }) as any).thread.turns)).toHaveLength(0)
    await h.engine.request('thread/delete', { threadId: thread.id })
    await expect(h.engine.request('thread/read', { threadId: thread.id })).rejects.toThrow('no longer exists')
    expect(h.state().threads[thread.id]).toBeUndefined()
  })

  it('persists threads and config across restarts and marks interrupted turns', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'codic-engine-'))
    dirs.push(dir)
    const file = path.join(dir, 'state.json')
    const a = setup({ stateFile: file })
    const { thread } = await a.engine.request('thread/start', { cwd: CWD }) as any
    await a.engine.request('turn/start', { threadId: thread.id, input: text('persist me') })
    await a.engine.request('config/value/write', { keyPath: 'ui.theme', value: 'dark' })
    const b = setup({ stateFile: file })
    const read = (await b.engine.request('thread/read', { threadId: thread.id }) as any).thread
    expect(read.turns[0]).toMatchObject({ status: 'interrupted' })
    expect(((await b.engine.request('config/read', {}) as any).config)).toEqual({ ui: { theme: 'dark' } })
  })

  it('writes config in batches and blocks prototype keys', async () => {
    const h = setup()
    await h.engine.request('config/batchWrite', { edits: [{ keyPath: 'a.b', value: 1 }, { keyPath: 'a.c', value: 2 }] })
    expect(((await h.engine.request('config/read', {}) as any).config)).toEqual({ a: { b: 1, c: 2 } })
    await expect(h.engine.request('config/value/write', { keyPath: '__proto__.x', value: 1 })).rejects.toThrow('not valid')
  })

  it('serves models, account and usage, and explains unsupported methods', async () => {
    const h = setup()
    const models = await h.engine.request('model/list', {}) as any
    await expect(h.engine.request('model/list', { modelProvider:'codeva' })).resolves.toEqual(models)
    await expect(h.engine.request('model/list', { modelProvider:'other' })).rejects.toThrow('Codeva gateway')
    await expect(h.engine.request('config/value/write', {keyPath:'model_provider', value:'other'})).rejects.toThrow('Codeva gateway')
    await expect(h.engine.request('config/read', {})).resolves.toMatchObject({ customProviders:false })
    expect(models.defaultModel).toBe('ravan')
    expect(models.data[1]).toMatchObject({ slug: 'pro', locked: true })
    expect(((await h.engine.request('account/read', {}) as any).user)).toMatchObject({ plan: 'free' })
    expect(((await h.engine.request('account/rateLimits/read', {}) as any).rateLimits.secondary.usedPercent)).toBe(25)
    expect(await h.engine.request('skills/list', {})).toMatchObject({ data:expect.arrayContaining([expect.objectContaining({scope:'built-in',name:'trace-bug'})]) })
    await expect(h.engine.request('review/start', {})).rejects.toThrow('Select the uncommitted changes')
    await expect(h.engine.request('nope', {})).rejects.toThrow('not supported')
  })

  it('keeps file and command access inside projects and read only', async () => {
    const h = setup()
    await expect(h.engine.request('fs/readDirectory', { path: '/etc' })).rejects.toThrow('outside your projects')
    await expect(h.engine.request('command/exec', { command: ['git', 'push'], cwd: CWD })).rejects.toThrow('not allowed')
    await expect(h.engine.request('command/exec', { command: ['rm', '-rf', '/'], cwd: CWD })).rejects.toThrow('read-only git')
  })
})

describe('helpers', () => {
  it('validates git read commands', () => {
    expect(checkGitReadCommand(['git', 'diff', '--no-color', 'HEAD'])).toEqual(['diff', '--no-ext-diff', '--no-color', 'HEAD'])
    expect(checkGitReadCommand(['git', 'worktree', 'list', '--porcelain'])).toEqual(['worktree', 'list', '--porcelain'])
    for (const bad of [['git', 'worktree', 'add', 'x'], ['git', 'branch', '-D', 'x'], ['git', 'diff', '--output=x'], ['git', '-c', 'a=b', 'status'], ['git'], ['git', 'config', 'user.name', 'x'], ['git', 'remote', 'add', 'o', 'u']]) {
      expect(() => checkGitReadCommand(bad)).toThrow()
    }
  })
  it('explains run errors', () => {
    expect(describeRunError('HTTP 503 upstream')).toMatch(/unavailable/)
    expect(describeRunError('Endpoint returned HTTP 401. Details from provider')).toMatch(/Settings → Providers/)
    expect(describeRunError('Endpoint returned HTTP 429. Details from provider')).toMatch(/provider quota/)
    expect(describeRunError('Endpoint returned HTTP 402. Details from provider')).toMatch(/billing/)
    expect(describeRunError('401 Unauthorized')).toMatch(/Sign in/)
    expect(describeRunError('429 rate limit')).toMatch(/usage limit/)
    expect(describeRunError('')).toBe('The task stopped before it finished.')
  })
})

describe('Codic task context', () => {
  it('keeps the transcript and compacts model history only on success', async () => {
    const h = setup()
    const { thread } = await h.engine.request('thread/start', { cwd: CWD }) as any
    const threadId = thread.id
    await expect(h.engine.request('thread/compact/start', { threadId })).rejects.toThrow('Send a message')
    await h.engine.request('turn/start', { threadId, input: text('Original') })
    h.feed(h.started[0].taskId, agent({ type: 'text', text: 'Long response' }), { type: 'run_finished', runId: 'r', reason: 'end_turn' })
    await h.engine.request('thread/compact/start', { threadId })
    expect(h.started[1]).toMatchObject({ readOnly: true, subagentsEnabled: false })
    h.feed(h.started[1].taskId, { type: 'run_finished', runId: 'r', reason: 'cancelled' })
    await h.engine.request('thread/compact/start', { threadId })
    expect(h.started[2].messages[0].content).toBe('Original')
    h.feed(h.started[2].taskId, agent({ type: 'text', text: 'Short summary' }), { type: 'run_finished', runId: 'r', reason: 'end_turn' })
    await h.engine.request('turn/start', { threadId, input: text('Continue') })
    expect(h.started[3].messages.map((m: any) => m.content)).toEqual(['Continue from this conversation summary.', 'Short summary', 'Continue'])
    expect((await h.engine.request('thread/read', { threadId }) as any).thread.turns).toHaveLength(4)
  })

  it('enforces read-only settings, includes the goal and updates one helper card', async () => {
    const h = setup()
    await h.engine.request('config/batchWrite', { edits: [
      { keyPath: 'parallel_helpers', value: '2' },
      { keyPath: 'sandbox_mode', value: 'read-only' },
      { keyPath: 'developer_instructions', value: 'Use Jest.' },
    ] })
    const { thread } = await h.engine.request('thread/start', { cwd: CWD }) as any
    await h.engine.request('turn/start', { threadId: thread.id, goal: 'Review coverage', input: text('Read') })
    expect(h.started[0]).toMatchObject({ readOnly: true, maxParallelSubagents: 2 })
    expect(h.started[0].instructions).toContain('Use Jest.\nCurrent goal: Review coverage')
    const task = h.started[0].taskId
    const helper = { type: 'subagent_progress', runId: 'r', skill: 'research', agentId: 'a', model: 'auto', label: 'Explore' } as const
    h.feed(task, { ...helper, status: 'running' }, { ...helper, status: 'done', summary: 'Verified' })
    expect(threadItems(h.state(), thread.id)[0].items.filter(i => i.type === 'helper')).toEqual([expect.objectContaining({ status: 'done', report: 'Verified' })])
    h.feed(task, { type: 'approval_required', runId: 'r', approvalId: 'ac', toolName: 'write_file', input: {}, summary: 'Write', unsandboxed: false })
    expect(h.decisions.at(-1)?.decision).toBe('deny')
  })

  it('omits sensitive files and long patches from review', () => {
    const result = reviewPatch('diff --git a/.env b/.env\n+private\ndiff --git a/a.js b/a.js\n+token = 123\n+public\n' + 'x'.repeat(50000))
    expect(result).not.toMatch(/private|123/)
    expect(result).toContain('+public')
    expect(result).toContain('truncated')
  })
})
