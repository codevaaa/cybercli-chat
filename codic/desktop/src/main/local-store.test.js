import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { CodicLocalStore } from './local-store.ts'

describe('CodicLocalStore', () => {
it('persists project, thread, task, review comments, and ordered event metadata', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'codic-store-'))
  const databasePath = path.join(directory, 'codic.sqlite')
  const projectId = randomUUID()
  const threadId = randomUUID()
  const taskId = randomUUID()
  try {
    const store = CodicLocalStore.open(databasePath)
    const project = store.addProject({ id: projectId, path: directory, name: 'Example Project' })
    expect(store.findProjectByPath(directory)?.id).toBe(projectId)
    expect(project.name).toBe('Example Project')
    store.addReviewComment({ id: randomUUID(), projectId, filePath: 'src/index.ts', lineNumber: 12, side: 'new', body: 'Please keep this branch covered.' })
    expect(store.listReviewComments(projectId)[0]?.lineNumber).toBe(12)

    store.createThread({ id: threadId, projectId, title: 'Add a feature' })
    const task = store.createTask({ id: taskId, threadId, model: 'auto', prompt: 'Add a feature' })
    expect(task.state).toBe('running')

    store.appendTaskEvent({ id: randomUUID(), taskId, type: 'run_started', payload: { runId: 'run-1' } })
    store.appendTaskEvent({ id: randomUUID(), taskId, type: 'text', payload: { text: 'Done' } })
    expect(store.listTaskEvents(taskId).map((event) => event.seq)).toEqual([1, 2])
    store.finishTask(taskId, 'completed')
    store.close()

    const reopened = CodicLocalStore.open(databasePath)
    expect(reopened.listProjects()).toHaveLength(1)
    expect(reopened.listThreads(projectId)[0]?.id).toBe(threadId)
    expect(reopened.listTasks(threadId)[0]?.state).toBe('completed')
    expect(reopened.listTaskEvents(taskId).map((event) => event.type)).toEqual(['run_started', 'text'])
    reopened.close()
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

it('marks active tasks as interrupted after restart', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'codic-store-restart-'))
  const databasePath = path.join(directory, 'codic.sqlite')
  try {
    const store = CodicLocalStore.open(databasePath)
    const project = store.addProject({ id: randomUUID(), path: directory, name: 'Restart project' })
    const thread = store.createThread({ id: randomUUID(), projectId: project.id, title: 'Resume me' })
    store.createTask({ id: randomUUID(), threadId: thread.id, model: 'auto', prompt: 'Make a change' })
    store.close()

    const restarted = CodicLocalStore.open(databasePath)
    expect(restarted.listTasks(thread.id)[0]?.state).toBe('interrupted')
    restarted.close()
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

it('persists thread organization, archive state, parent links, and local profile totals', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'codic-store-threads-'))
  const databasePath = path.join(directory, 'codic.sqlite')
  try {
    const store = CodicLocalStore.open(databasePath)
    const project = store.addProject({ id: randomUUID(), path: directory, name: 'Organization project' })
    const parent = store.createThread({ id: randomUUID(), projectId: project.id, title: 'Initial title' })
    const task = store.createTask({ id: randomUUID(), threadId: parent.id, model: 'auto', prompt: 'First task' })
    store.appendTaskEvent({ id: randomUUID(), taskId: task.id, type: 'agent_event', payload: { type: 'agent_event', event: { type: 'usage', inputTokens: 12, outputTokens: 8, estimated: true } } })
    store.finishTask(task.id, 'completed')

    const renamed = store.renameThread(project.id, parent.id, 'Renamed task')
    expect(renamed.title).toBe('Renamed task')
    expect(store.setThreadPinned(project.id, parent.id, true).pinned).toBe(true)
    const child = store.createThread({ id: randomUUID(), projectId: project.id, title: 'Fork: Renamed task', parentThreadId: parent.id })
    expect(child.parentThreadId).toBe(parent.id)
    expect(store.setThreadArchived(project.id, parent.id, true).archived).toBe(true)
    expect(store.listThreads(project.id).map((thread) => thread.id)).toEqual([child.id])
    expect(store.listThreads(project.id, true).map((thread) => thread.id)).toContain(parent.id)

    expect(store.getProfileStats()).toMatchObject({ taskCount: 1, completedRuns: 1, totalTokens: 20, tokensEstimated: true })
    store.close()
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

it('persists schedules and claims each due occurrence once', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'codic-store-schedules-'))
  const databasePath = path.join(directory, 'codic.sqlite')
  try {
    const store = CodicLocalStore.open(databasePath)
    const project = store.addProject({ id: randomUUID(), path: directory, name: 'Scheduled project' })
    const source = store.createThread({ id: randomUUID(), projectId: project.id, title: 'Source task' })
    const due = new Date(Date.now() - 60_000)
    const schedule = store.createScheduledTask({
      id: randomUUID(), projectId: project.id, sourceThreadId: source.id, title: 'Daily review',
      prompt: 'Review changed files', model: 'auto', reasoningEffort: 'medium', recurrence: 'daily', nextRunAt: due.toISOString(),
    })
    expect(store.listScheduledTasks(project.id)).toMatchObject([{ id: schedule.id, enabled: true, recurrence: 'daily' }])
    const threadId = randomUUID()
    const taskId = randomUUID()
    const claimed = store.claimScheduledTask(project.id, schedule.id, { threadId, taskId, prompt: 'Review changed files' }, new Date())
    expect(claimed?.lastRunAt).toBeTruthy()
    expect(claimed && Date.parse(claimed.nextRunAt)).toBeGreaterThan(Date.now())
    expect(store.getThread(project.id, threadId)?.title).toBe('Daily review')
    expect(store.listTasks(threadId)).toMatchObject([{ id: taskId, prompt: 'Review changed files', state: 'running' }])
    expect(store.claimScheduledTask(project.id, schedule.id, { threadId: randomUUID(), taskId: randomUUID(), prompt: 'Retry' }, new Date())).toBeNull()
    expect(store.listDueScheduledTasks()).toEqual([])

    const once = store.createScheduledTask({
      id: randomUUID(), projectId: project.id, sourceThreadId: null, title: 'One time',
      prompt: 'Summarize the project', model: 'auto', reasoningEffort: 'low', recurrence: 'once', nextRunAt: due.toISOString(),
    })
    expect(store.claimScheduledTask(project.id, once.id, { threadId: randomUUID(), taskId: randomUUID(), prompt: 'Summarize the project' }, new Date())?.enabled).toBe(false)
    expect(store.claimScheduledTask(project.id, once.id, { threadId: randomUUID(), taskId: randomUUID(), prompt: 'Retry' }, new Date())).toBeNull()
    expect(() => store.setScheduledTaskEnabled(project.id, once.id, true)).toThrow(/already run/i)
    store.close()
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

it('advances an interval schedule by its minute interval and keeps it enabled', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'codic-store-interval-'))
  try {
    const store = CodicLocalStore.open(path.join(directory, 'codic.sqlite'))
    const project = store.addProject({ id: randomUUID(), path: directory, name: 'Interval project' })
    const due = new Date(Date.now() - 60_000)
    const schedule = store.createScheduledTask({
      id: randomUUID(), projectId: project.id, sourceThreadId: null, title: 'Every 30 minutes',
      prompt: 'Run the smoke tests', model: 'auto', reasoningEffort: 'medium', recurrence: 'interval', intervalMinutes: 30, nextRunAt: due.toISOString(),
    })
    expect(store.listScheduledTasks(project.id)).toMatchObject([{ id: schedule.id, recurrence: 'interval', intervalMinutes: 30, enabled: true }])
    const now = new Date()
    const claimed = store.claimScheduledTask(project.id, schedule.id, { threadId: randomUUID(), taskId: randomUUID(), prompt: 'Run the smoke tests' }, now)
    expect(claimed?.enabled).toBe(true)
    const next = Date.parse(claimed.nextRunAt)
    expect(next).toBeGreaterThan(now.getTime())
    expect((next - due.getTime()) % (30 * 60_000)).toBe(0) // lands on a 30-minute boundary
    expect(() => store.createScheduledTask({
      id: randomUUID(), projectId: project.id, sourceThreadId: null, title: 'Bad interval',
      prompt: 'x', model: 'auto', reasoningEffort: 'low', recurrence: 'interval', intervalMinutes: 0, nextRunAt: due.toISOString(),
    })).toThrow(/interval/i)
    store.close()
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

it('rolls back a claimed occurrence and partial history when scheduled task persistence fails', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'codic-store-schedule-rollback-'))
  const databasePath = path.join(directory, 'codic.sqlite')
  try {
    const store = CodicLocalStore.open(databasePath)
    const project = store.addProject({ id: randomUUID(), path: directory, name: 'Rollback project' })
    const existingThread = store.createThread({ id: randomUUID(), projectId: project.id, title: 'Existing task' })
    const collidingTaskId = randomUUID()
    store.createTask({ id: collidingTaskId, threadId: existingThread.id, model: 'auto', prompt: 'Existing task' })
    const due = new Date(Date.now() - 60_000)
    const schedule = store.createScheduledTask({
      id: randomUUID(), projectId: project.id, sourceThreadId: existingThread.id, title: 'Atomic scheduled task',
      prompt: 'Run on schedule', model: 'auto', reasoningEffort: 'medium', recurrence: 'once', nextRunAt: due.toISOString(),
    })
    const preparedThreadId = randomUUID()

    expect(() => store.claimScheduledTask(project.id, schedule.id, {
      threadId: preparedThreadId,
      taskId: collidingTaskId,
      prompt: 'Run on schedule',
    }, new Date())).toThrow()

    expect(store.getScheduledTask(project.id, schedule.id)).toMatchObject({ enabled: true, lastRunAt: null })
    expect(store.listDueScheduledTasks().map((task) => task.id)).toContain(schedule.id)
    expect(store.getThread(project.id, preparedThreadId)).toBeNull()
    expect(store.listTasks(existingThread.id)).toHaveLength(1)

    expect(store.claimScheduledTask(project.id, schedule.id, {
      threadId: preparedThreadId,
      taskId: randomUUID(),
      prompt: 'Run on schedule',
    }, new Date())?.enabled).toBe(false)
    expect(store.getThread(project.id, preparedThreadId)?.title).toBe('Atomic scheduled task')
    store.close()
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

it('reopens cleanly past the one-time schema rebuild without tripping the version guard', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'codic-store-reopen-'))
  const databasePath = path.join(directory, 'codic.sqlite')
  try {
    // Open 1: a fresh database migrates to the on-disk create version.
    const first = CodicLocalStore.open(databasePath)
    const projectId = first.addProject({ id: randomUUID(), path: directory, name: 'Reopen project' }).id
    first.close()
    // Open 2: runs the one-time scheduled_tasks rebuild and advances the stored schema version.
    const second = CodicLocalStore.open(databasePath)
    expect(second.listProjects().map((project) => project.id)).toEqual([projectId])
    second.close()
    // Open 3: a database already at the rebuilt version must not be rejected as "a newer app version".
    const third = CodicLocalStore.open(databasePath)
    expect(third.listProjects().map((project) => project.id)).toEqual([projectId])
    third.close()
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

it('preserves an interval schedule across the one-time schema rebuild', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'codic-store-interval-rebuild-'))
  const databasePath = path.join(directory, 'codic.sqlite')
  try {
    // Create the interval schedule on the first open, before the rebuild runs.
    const store = CodicLocalStore.open(databasePath)
    const project = store.addProject({ id: randomUUID(), path: directory, name: 'Interval rebuild project' })
    const due = new Date(Date.now() - 60_000)
    const schedule = store.createScheduledTask({
      id: randomUUID(), projectId: project.id, sourceThreadId: null, title: 'Every 45 minutes',
      prompt: 'Run the smoke tests', model: 'auto', reasoningEffort: 'medium', recurrence: 'interval', intervalMinutes: 45, nextRunAt: due.toISOString(),
    })
    store.close()

    // Reopen: the rebuild must carry interval_minutes forward, not NULL it.
    const reopened = CodicLocalStore.open(databasePath)
    expect(reopened.listScheduledTasks(project.id)).toMatchObject([{ id: schedule.id, recurrence: 'interval', intervalMinutes: 45 }])
    const now = new Date()
    const claimed = reopened.claimScheduledTask(project.id, schedule.id, { threadId: randomUUID(), taskId: randomUUID(), prompt: 'Run the smoke tests' }, now)
    expect(claimed?.enabled).toBe(true)
    const next = Date.parse(claimed.nextRunAt)
    expect(next).toBeGreaterThan(now.getTime())
    expect((next - due.getTime()) % (45 * 60_000)).toBe(0) // still lands on a 45-minute boundary after the rebuild
    reopened.close()
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
})

it('keeps at most 360 device samples across launches only after opt-in', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'codic-store-'))
  const file = path.join(directory, 'sample.sqlite')
  const data = {time: 0, processes: 6, cpuPercent: 4.2, gpuCpuPercent: 0.7, gpuWorkingMb: 53, gpuExits: 1, privateMb: null, children: 1, queued: 2, failures: 3, terminals: 1}
  let store = CodicLocalStore.open(file)
  try {
    expect(store.recordingEnabled()).toBe(false)
    store.recordResources(data)
    expect(store.resourceHistory()).toEqual([])
    store.setRecording(true)
    for (let time = 1; time <= 362; time++) store.recordResources({...data, time, token: 'excluded'})
    store.close()
    store = CodicLocalStore.open(file)
    const history = store.resourceHistory()
    expect(history).toHaveLength(360)
    expect(history[0]).toEqual({...data,time:362})
    expect(history.at(-1).time).toBe(3)
    store.setRecording(false)
    expect(store.recordingEnabled()).toBe(false)
    expect(store.resourceHistory()).toEqual([])
  } finally {
    store.close()
    rmSync(directory, { recursive: true, force: true })
  }
})
