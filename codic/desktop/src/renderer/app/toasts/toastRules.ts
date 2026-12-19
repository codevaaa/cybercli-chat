import type { AppServerMessage } from '../../../shared/contracts'
import { chatNotificationEnabled, chatNotificationKind } from '../../../shared/chatNotifications'
import type { DesktopSettingValues } from '../../../shared/desktopSettings'
import type { Toast } from './toastStore'
/** Turn an app-server message into a notification toast. Returns null when the user is already looking at the thread. */
export function toastForMessage(m: AppServerMessage, activeThreadId: string | null, titleOf: (threadId: string) => string, settings: DesktopSettingValues = {}): Omit<Toast, 'id'> | null {
  const kind = chatNotificationKind(m)
  if (!kind || !chatNotificationEnabled(kind, settings)) return null
  const p = (m.params ?? {}) as { threadId?: string; turn?: { error?: { message?: unknown } }; error?: { message?: unknown } }
  const threadId = typeof p.threadId === 'string' ? p.threadId : null
  if (!threadId || threadId === activeThreadId) return null
  const actionHash = `#/local/${encodeURIComponent(threadId)}`
  if (kind === 'failed') {
    const error = p.turn?.error?.message ?? p.error?.message
    return { kind: 'error', title: `${titleOf(threadId)} failed`, body: typeof error === 'string' ? error : undefined, actionLabel: 'Open', actionHash }
  }
  if (kind === 'completed') return { kind: 'success', title: `${titleOf(threadId)} finished`, actionLabel: 'Open', actionHash }
  const question = kind === 'question'
  return { kind: 'attention', title: `${titleOf(threadId)} needs your ${question ? 'answer' : 'approval'}`, actionLabel: question ? 'Answer' : 'Review', actionHash, sticky: true, requestId: m.id }
}
