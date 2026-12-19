import { afterEach, describe, expect, it } from 'vitest'
import { toastForMessage } from './toastRules'
import { MAX_TOASTS, toasts } from './toastStore'
const title = () => 'Fix bug'
describe('toasts', () => {
  afterEach(() => toasts.clear())
  it('respects muted categories and labels questions separately from approvals', () => {
    const question = { kind: 'request' as const, method: 'item/tool/requestUserInput', id: 1, params: { threadId: 'a' } }
    const approval = { ...question, method: 'item/commandExecution/requestApproval' }
    const settings = { 'notifications-questions-enabled': false, 'notifications-turn-mode': 'off' }
    expect(toastForMessage(question, null, title, settings)).toBeNull()
    expect(toastForMessage(approval, null, title, settings)?.title).toMatch(/approval/)
    expect(toastForMessage(question, null, title, { 'notifications-permissions-enabled': false })?.actionLabel).toBe('Answer')
    expect(toastForMessage({ kind: 'notification', method: 'turn/completed', params: { threadId: 'a', turn: { status: 'failed' } } }, null, title, settings)).toBeNull()
  })
  it('keeps same-title chats distinct and retains sticky requests through bursts', () => {
    for (const threadId of ['a', 'b']) {
      toasts.push(toastForMessage({ kind: 'notification', method: 'turn/completed', params: { threadId, turn: { status: 'completed' } } }, null, title)!)
    }
    expect(toasts.getSnapshot()).toHaveLength(2)
    const request = (requestId: number) => toasts.push({ kind: 'attention', title: 'Review', sticky: true, requestId })
    const first = request(0)
    expect(request(0)).toBe(first)
    for (let i = 0; i < 8; i++) toasts.push({ kind: 'info', title: String(i) })
    expect(toasts.getSnapshot()[0].id).toBe(first)
    for (let i = 1; i <= MAX_TOASTS + 1; i++) request(i)
    toasts.push({ kind: 'info', title: 'Later' })
    expect(toasts.getSnapshot().map(t => t.requestId)).toEqual([0, 1, 2, 3])
    toasts.resolveRequest(4)
    toasts.resolveRequest(0)
    expect(toasts.getSnapshot().map(t => t.requestId)).toEqual([1, 2, 3, 5])
    request(6)
    toasts.clear()
    toasts.dismiss(first)
    expect(toasts.getSnapshot()).toEqual([])
  })
  it('notifies for finished, failed and input-needed threads that are not in view', () => {
    expect(toastForMessage({ kind: 'notification', method: 'turn/completed', params: { threadId: 'a', turn: { status: 'completed' } } }, 'b', title)).toMatchObject({ kind: 'success', actionHash: '#/local/a' })
    expect(toastForMessage({ kind: 'notification', method: 'turn/completed', params: { threadId: 'a', turn: { status: 'failed', error: { message: 'boom' } } } }, null, title)).toMatchObject({ kind: 'error', body: 'boom' })
    expect(toastForMessage({ kind: 'request', method: 'item/commandExecution/requestApproval', id: 1, params: { threadId: 'a' } }, 'b', title)).toMatchObject({ kind: 'attention', sticky: true })
  })
  it('stays quiet for the active thread and interrupted turns', () => {
    expect(toastForMessage({ kind: 'notification', method: 'turn/completed', params: { threadId: 'a', turn: { status: 'completed' } } }, 'a', title)).toBeNull()
    expect(toastForMessage({ kind: 'notification', method: 'turn/completed', params: { threadId: 'a', turn: { status: 'interrupted' } } }, null, title)).toBeNull()
  })
  it('caps and de-duplicates the queue', () => {
    toasts.clear()
    for (let i = 0; i < 8; i += 1) toasts.push({ kind: 'info', title: `t${i}` })
    expect(toasts.getSnapshot()).toHaveLength(MAX_TOASTS)
    toasts.push({ kind: 'info', title: 't7' })
    expect(toasts.getSnapshot().filter((t) => t.title === 't7')).toHaveLength(1)
    toasts.dismiss(toasts.getSnapshot()[0].id)
    expect(toasts.getSnapshot()).toHaveLength(MAX_TOASTS - 1)
  })
})
