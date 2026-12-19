import { expect, it } from 'vitest'
import { chatNotificationKind, nativeChatNotification } from './chatNotifications.js'
import { defaultSettings } from './desktopSettings.js'

it.each(['permission', 'question', 'completed', 'failed'] as const)('keeps %s generic unless previews are explicitly enabled', (kind) => {
  const preview = 'Review private-project/payroll.csv'
  const settings = defaultSettings()
  const generic = nativeChatNotification(kind, settings, false)
  expect(nativeChatNotification(kind, settings, false, preview)).toEqual(generic)
  expect(nativeChatNotification(kind, {}, false, preview)).toEqual(generic)
  settings['notifications-previews-enabled'] = 'true'
  expect(nativeChatNotification(kind, settings, false, preview)).toEqual(generic)
  settings['notifications-previews-enabled'] = true
  expect(nativeChatNotification(kind, settings, false)).toEqual(generic)
  expect(nativeChatNotification(kind, settings, false, preview)?.body).toBe(generic?.body + ' ' + preview)
  expect(nativeChatNotification(kind, settings, true, preview)).toBeNull()
})

it('classifies only actionable requests and successful or failed turns', () => {
  const request = (method: string) => chatNotificationKind({ kind: 'request', method, params: {} })
  const turn = (status: string) => chatNotificationKind({ kind: 'notification', method: 'turn/completed', params: { turn: { status } } })
  expect(request('item/tool/requestUserInput')).toBe('question')
  expect(request('item/fileChange/requestApproval')).toBe('permission')
  expect(request('account/token/refresh')).toBeNull()
  expect(turn('completed')).toBe('completed')
  expect(turn('failed')).toBe('failed')
  expect(turn('interrupted')).toBeNull()
  expect(turn('unknown')).toBeNull()
  expect(chatNotificationKind({ kind: 'notification', method: 'turn/completed', params: null })).toBeNull()
  expect(chatNotificationKind({ kind: 'notification', method: 'turn/completed', params: { status: 'failed' } })).toBe('failed')
})

it('honors independent question and permission preferences and sound', () => {
  const settings = { ...defaultSettings(), 'notifications-questions-enabled': false, 'notifications-sound': 'none' }
  expect(nativeChatNotification('question', settings, false)).toBeNull()
  expect(nativeChatNotification('permission', settings, false)).toMatchObject({ body: 'A chat is waiting for your approval.', silent: true })
  const questions = { ...settings, 'notifications-permissions-enabled': false, 'notifications-questions-enabled': true }
  expect(nativeChatNotification('permission', questions, false)).toBeNull()
  expect(nativeChatNotification('question', questions, false)?.body).toContain('answer')
  expect(nativeChatNotification('question', questions, true)).toBeNull()
})

it('distinguishes failures from completions and respects focus modes', () => {
  const settings = defaultSettings()
  expect(nativeChatNotification('failed', settings, false)).toEqual({ title: 'Codic', body: 'A chat failed.', silent: false })
  expect(nativeChatNotification('completed', settings, true)).toBeNull()
  settings['notifications-turn-mode'] = 'always'
  expect(nativeChatNotification('completed', settings, true)?.body).toBe('A chat finished.')
  settings['notifications-turn-mode'] = 'off'
  expect(nativeChatNotification('failed', settings, false)).toBeNull()
})
