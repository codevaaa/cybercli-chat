import { useSyncExternalStore } from 'react'
import { toasts } from './toasts/toastStore'
import { callAppServer } from './appServerClient'
import type { ApprovalDecision, PendingServerRequest, Thread, UserInput } from './protocol'
import { threadStore } from './threadStore'
import { planSend, type FollowUpMode } from './composer/composerLogic'

export interface TurnOptions {
  model?: string | null
  effort?: string | null
  approvalPolicy?: string | null
  sandbox?: string | null
  goal?: string
  planMode?: boolean
}

/** Follow-ups queued while a turn runs (followUpQueueMode = queue). Sent when the turn completes. */
interface FollowUp { input: UserInput[]; opts: TurnOptions; id: number; paused?: boolean; sending?: boolean; replaceTurn?: string }
const queued = new Map<string, FollowUp[]>()
let nextId = 0
const empty: FollowUp[] = []
const listeners = new Set<() => void>()
function updateQueue(id: string, items: FollowUp[]) {
  if (items.length) queued.set(id, items)
  else queued.delete(id)
  for (const notify of listeners) notify()
}
function subscribe(notify: () => void) {
  listeners.add(notify)
  return () => { listeners.delete(notify) }
}
export const useFollowUps = (id: string) => useSyncExternalStore(subscribe, () => queued.get(id) ?? empty)
export function discardFollowUp(threadId: string, id: number) {
  updateQueue(threadId, (queued.get(threadId) ?? []).filter(item => item.id !== id || item.sending))
}
export async function resumeFollowUps(threadId: string) {
  const next = queued.get(threadId)?.[0]
  if (!next || next.sending) return
  const rest = () => (queued.get(threadId) ?? []).filter(item => item.id !== next.id)
  updateQueue(threadId, [{ ...next, sending: true }, ...rest()])
  try {
    await callAppServer('turn/start', turnParams(threadId, next.input, next.opts))
    updateQueue(threadId, rest())
  } catch (error) {
    if (!queued.get(threadId)?.some(item => item.id === next.id)) return
    updateQueue(threadId, [{ ...next, sending: false, paused: true }, ...rest()])
    toasts.push({ kind: 'error', title: 'Follow-up paused', body: error instanceof Error ? error.message : 'Try again from this chat.', actionHash: '#/local/' + encodeURIComponent(threadId), actionLabel: 'Open chat' })
  }
}

export function queuedCount(threadId: string): number { return queued.get(threadId)?.length ?? 0 }

export async function startThread(cwd: string, opts: TurnOptions = {}): Promise<Thread> {
  const r = await callAppServer<{ thread: Thread }>('thread/start', {
    cwd, model: opts.model ?? null, approvalPolicy: opts.approvalPolicy ?? null, sandbox: opts.sandbox ?? null,
  })
  threadStore.load(r.thread)
  return r.thread
}

export async function resumeThread(threadId: string): Promise<Thread> {
  const r = await callAppServer<{ thread: Thread }>('thread/resume', { threadId })
  threadStore.load(r.thread)
  return r.thread
}

/** Read without loading the agent (works for stored rollouts). */
export async function readThread(threadId: string): Promise<Thread> {
  const r = await callAppServer<{ thread: Thread }>('thread/read', { threadId, includeTurns: true })
  threadStore.load(r.thread)
  return r.thread
}

function turnParams(threadId: string, input: UserInput[], opts: TurnOptions) {
  return {
    threadId, input,
    ...(opts.model ? { model: opts.model } : {}),
    ...(opts.effort ? { effort: opts.effort } : {}),
    ...(opts.approvalPolicy ? { approvalPolicy: opts.approvalPolicy } : {}),
    ...(opts.sandbox ? { sandboxPolicy: sandboxPolicyFor(opts.sandbox) } : {}),
    ...(opts.goal ? { goal: opts.goal } : {}),
    ...(opts.planMode ? { collaborationMode: 'plan' } : {}),
  }
}

export function sandboxPolicyFor(mode: string): Record<string, unknown> {
  if (mode === 'read-only') return { type: 'readOnly' }
  if (mode === 'danger-full-access') return { type: 'dangerFullAccess' }
  return { type: 'workspaceWrite' }
}

export async function send(threadId: string, input: UserInput[], opts: TurnOptions, mode: FollowUpMode): Promise<'started' | 'steered' | 'queued'> {
  const active = threadStore.get().activeTurn[threadId] ?? null
  const plan = planSend(active, mode)
  switch (plan.type) {
    case 'start':
      await callAppServer('turn/start', turnParams(threadId, input, opts))
      return 'started'
    case 'steer':
      await callAppServer('turn/steer', { threadId, expectedTurnId: plan.turnId, input })
      return 'steered'
    case 'queue':
      updateQueue(threadId, [...(queued.get(threadId) ?? []), { id: ++nextId, input, opts }])
      return 'queued'
    case 'interrupt-then-start': {
      const replacement = { id: ++nextId, input, opts, replaceTurn: plan.turnId }
      updateQueue(threadId, [replacement, ...(queued.get(threadId) ?? [])])
      try {
        await callAppServer('turn/interrupt', { threadId, turnId: plan.turnId })
      } catch (error) {
        discardFollowUp(threadId, replacement.id)
        throw error
      }
      return 'queued'
    }
  }
}

export async function interrupt(threadId: string): Promise<void> {
  const turnId = threadStore.get().activeTurn[threadId]
  if (turnId) await callAppServer('turn/interrupt', { threadId, turnId })
}

export async function respondToRequest(req: PendingServerRequest, decision: ApprovalDecision | { answers: Record<string, string> }): Promise<void> {
  const result = typeof decision === 'string' ? { decision } : decision
  const ok = await window.codic.appServer.respond(req.id, req.method, result)
  threadStore.resolvePending(req.id)
  if (!ok) throw new Error('The request was already answered or has expired.')
}

// Drain the queue when a turn completes.
let drainWired = false
export function wireQueueDrain(): void {
  if (drainWired || !window.codic?.appServer) return
  drainWired = true
  window.codic.appServer.onMessage((m) => {
    if (m.kind !== 'notification') return
    const { threadId, turn } = m.params as { threadId?: string; turn?: { id: string; status: string } } ?? {}
    if (!threadId) return
    const list = queued.get(threadId)
    if (!list?.length) return
    if (m.method === 'thread/deleted' || m.method === 'thread/archived') { updateQueue(threadId, []); return }
    if (m.method !== 'turn/completed' || list[0].paused) return
    if (turn?.status !== 'completed' && !(turn?.status === 'interrupted' && turn.id === list[0].replaceTurn)) {
      updateQueue(threadId, list.map(item => ({ ...item, paused: true })))
      return
    }
    void resumeFollowUps(threadId)
  })
  window.codic.auth?.onSignedOut(() => { for (const id of queued.keys()) updateQueue(id, []) })
}

export const threadActions = {
  rename: (threadId: string, name: string) => callAppServer('thread/name/set', { threadId, name }),
  archive: (threadId: string) => callAppServer('thread/archive', { threadId }),
  unarchive: (threadId: string) => callAppServer('thread/unarchive', { threadId }),
  remove: (threadId: string) => callAppServer('thread/delete', { threadId }),
  fork: async (threadId: string) => { const r = await callAppServer<{ thread: Thread }>('thread/fork', { threadId }); threadStore.load(r.thread); return r.thread },
  compact: (threadId: string) => callAppServer('thread/compact/start', { threadId }),
  review: (threadId: string) => callAppServer('review/start', { threadId, target: { type: 'uncommittedChanges' } }),
}
