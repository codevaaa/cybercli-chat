import { callAppServer } from './appServerClient'
import type { ApprovalDecision, PendingServerRequest, Thread, UserInput } from './protocol'
import { threadStore } from './threadStore'
import { planSend, type FollowUpMode } from './composer/composerLogic'

export interface TurnOptions {
  model?: string | null
  effort?: string | null
  approvalPolicy?: string | null
  sandbox?: string | null
  planMode?: boolean
}

/** Follow-ups queued while a turn runs (followUpQueueMode = queue). Sent when the turn completes. */
const queued = new Map<string, Array<{ input: UserInput[]; opts: TurnOptions }>>()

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
      queued.set(threadId, [...(queued.get(threadId) ?? []), { input, opts }])
      return 'queued'
    case 'interrupt-then-start':
      await callAppServer('turn/interrupt', { threadId, turnId: plan.turnId })
      await callAppServer('turn/start', turnParams(threadId, input, opts))
      return 'started'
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
    if (m.kind !== 'notification' || m.method !== 'turn/completed') return
    const threadId = (m.params as any)?.threadId
    if (typeof threadId !== 'string') return
    const list = queued.get(threadId)
    if (!list?.length) return
    const next = list.shift()!
    if (!list.length) queued.delete(threadId)
    void callAppServer('turn/start', turnParams(threadId, next.input, next.opts)).catch(() => undefined)
  })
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
