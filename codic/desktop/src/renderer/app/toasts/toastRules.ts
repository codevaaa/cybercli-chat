import type { AppServerMessage } from '../../../shared/contracts'
import type { Toast } from './toastStore'
/** Turn an app-server message into a notification toast. Returns null when the user is already looking at the thread. */
export function toastForMessage(m: AppServerMessage, activeThreadId: string | null, titleOf: (threadId: string) => string): Omit<Toast, 'id'> | null {
  const p = (m.params ?? {}) as { threadId?: string; turn?: { status?: string; error?: { message?: string } | null } }
  const threadId = typeof p.threadId === 'string' ? p.threadId : null
  if (!threadId || threadId === activeThreadId) return null
  const actionHash = `#/local/${encodeURIComponent(threadId)}`
  if (m.kind === 'notification' && m.method === 'turn/completed') {
    const status = p.turn?.status
    if (status === 'failed') return { kind: 'error', title: `${titleOf(threadId)} failed`, body: p.turn?.error?.message, actionLabel: 'Open', actionHash }
    if (status === 'completed') return { kind: 'success', title: `${titleOf(threadId)} finished`, actionLabel: 'Open', actionHash }
    return null
  }
  if (m.kind === 'request' && /requestApproval$|requestUserInput$/.test(m.method)) {
    return { kind: 'attention', title: `${titleOf(threadId)} needs your input`, actionLabel: 'Review', actionHash, sticky: true }
  }
  return null
}
