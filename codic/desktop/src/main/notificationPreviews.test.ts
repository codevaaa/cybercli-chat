import { expect, it } from 'vitest'
import { NotificationPreviews } from './notificationPreviews.js'

const prompt = (text: string, threadId = 'a', turnId = '1') => ({
  kind: 'notification' as const, method: 'item/completed',
  params: { threadId, turnId, item: { type: 'userMessage', content: [{ type: 'text', text }] } },
})
const request = (threadId = 'a', turnId = '1') => ({
  kind: 'request' as const, method: 'item/fileChange/requestApproval',
  params: { threadId, turnId, preview: 'file contents', changes: [{ path: 'private.csv' }] },
})
const completed = (status: string) => ({
  kind: 'notification' as const, method: 'turn/completed',
  params: { threadId: 'a', turn: { id: '1', status, error: { message: 'provider details' } } },
})

it.each(['completed', 'interrupted', 'failed'])('matches only the current turn and drops its prompt after %s', status => {
  const previews = new NotificationPreviews()
  previews.observe(prompt('Fix\n  this\u202e\u0000bug'))
  previews.observe(prompt('Second chat', 'b'))
  expect(previews.observe(request('a', '2'))).toBeUndefined()
  expect(previews.observe(request())).toBe('Fix this bug')
  expect(previews.observe(completed(status))).toBe('Fix this bug')
  expect(previews.observe(request())).toBeUndefined()
  expect(previews.observe(request('b'))).toBe('Second chat')
  previews.clear()
  expect(previews.observe(request('b'))).toBeUndefined()
})

it('ignores tool data and missing text and clears on deletion', () => {
  const previews = new NotificationPreviews()
  const tool = prompt('command output')
  tool.params.item.type = 'commandExecution'
  previews.observe(tool)
  expect(previews.observe(request())).toBeUndefined()
  previews.observe(prompt('  '))
  expect(previews.observe(completed('failed'))).toBeUndefined()
  previews.observe(prompt('Active prompt'))
  previews.observe({ kind: 'notification', method: 'thread/deleted', params: { threadId: 'a' } })
  expect(previews.observe(request())).toBeUndefined()
})

it('bounds Unicode excerpts and retention when completion events are missing', () => {
  const previews = new NotificationPreviews()
  previews.observe(prompt('😀'.repeat(100)))
  expect(previews.observe(request())).toBe('😀'.repeat(79) + '…')
  for (let i = 0; i < 64; i++) previews.observe(prompt('Later turn', String(i)))
  expect(previews.observe(request())).toBeUndefined()
  expect(previews.observe(request('63'))).toBe('Later turn')
})
