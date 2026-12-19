import type { AppServerMessage } from './contracts.js'
import type { DesktopSettingValues } from './desktopSettings.js'

const bodies = {
  completed: 'A chat finished.',
  failed: 'A chat failed.',
  question: 'A chat is waiting for your answer.',
  permission: 'A chat is waiting for your approval.',
}
type Kind = keyof typeof bodies

/** Only completed work, failures and actionable requests should interrupt the user. */
export function chatNotificationKind(message: AppServerMessage): Kind | null {
  if (message.kind === 'request') {
    if (message.method === 'item/tool/requestUserInput') return 'question'
    if (message.method.endsWith('/requestApproval')) return 'permission'
  }
  if (message.kind !== 'notification' || message.method !== 'turn/completed') return null
  const params = message.params as { turn?: { status?: unknown }; status?: unknown } | null
  const status = params?.turn?.status ?? params?.status
  return status === 'completed' || status === 'failed' ? status : null
}

export function chatNotificationEnabled(kind: Kind, settings: DesktopSettingValues) {
  if (kind === 'question') return settings['notifications-questions-enabled'] !== false
  if (kind === 'permission') return settings['notifications-permissions-enabled'] !== false
  return settings['notifications-turn-mode'] !== 'off'
}

/** Only an explicit device opt-in can add a prompt excerpt to the system alert. */
export function nativeChatNotification(kind: Kind, settings: DesktopSettingValues, focused: boolean, preview?: string) {
  if (!chatNotificationEnabled(kind, settings)) return null
  const turn = kind === 'completed' || kind === 'failed'
  if (focused && (!turn || settings['notifications-turn-mode'] !== 'always')) return null
  const body = settings['notifications-previews-enabled'] === true && preview ? `${bodies[kind]} ${preview}` : bodies[kind]
  return { title: 'Codic', body, silent: settings['notifications-sound'] === 'none' }
}
