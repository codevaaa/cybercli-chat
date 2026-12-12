import { describe, expect, it } from 'vitest'
import { toastForMessage } from './toastRules'
import { MAX_TOASTS, toasts } from './toastStore'
const title = () => 'Fix bug'
describe('toasts', () => {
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
