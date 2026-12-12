// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { threadStore } from './threadStore'
import { discardFollowUp, queuedCount, resumeFollowUps, send, wireQueueDrain } from './session'
import { toasts } from './toasts/toastStore'
import type { AppServerMessage } from '../../shared/contracts'

const request = vi.fn()
let receive: (msg: AppServerMessage) => void
let signOut: () => void
const input = [{ type: 'text' as const, text: 'Continue from here' }]
const threadId = 'task'
const complete = async (status: string) => {
  const msg: AppServerMessage = { kind: 'notification', method: 'turn/completed', params: { threadId, turn: { id: 'running', status } } }
  threadStore.dispatch(msg)
  receive(msg)
  await new Promise(resolve => setTimeout(resolve, 0))
}
beforeEach(() => {
  request.mockReset()
  vi.stubGlobal('codic', {
    appServer: { request, onMessage: (callback: typeof receive) => { receive = callback } },
    auth: { onSignedOut: (callback: typeof signOut) => { signOut = callback } },
  })
  wireQueueDrain()
  threadStore.dispatch({ kind: 'notification', method: 'turn/started', params: { threadId, turn: { id: 'running' } } })
})
afterEach(() => { signOut(); threadStore.reset(); toasts.clear(); vi.unstubAllGlobals() })

it('holds an interrupted replacement until cancellation is acknowledged', async () => {
  await send(threadId, input, { sandbox: 'read-only' }, 'interrupt')
  expect(request.mock.calls.map(([method]) => method)).toEqual(['turn/interrupt'])
  expect(queuedCount(threadId)).toBe(1)
  await complete('interrupted')
  expect(request).toHaveBeenLastCalledWith('turn/start', { threadId, input, sandboxPolicy: { type: 'readOnly' } })
  expect(queuedCount(threadId)).toBe(0)
})
it('pauses on user stop or provider failure, retains attachments, and supports explicit retry', async () => {
  const parts = [...input, { type: 'localImage' as const, path: 'project.png' }]
  await send(threadId, parts, {}, 'queue')
  await complete('failed')
  expect(request).not.toHaveBeenCalled()
  request.mockRejectedValueOnce(new Error('Chat cap reached'))
  await resumeFollowUps(threadId)
  expect(queuedCount(threadId)).toBe(1)
  expect(toasts.getSnapshot()[0].body).toContain('cap reached')
  await resumeFollowUps(threadId)
  expect(request).toHaveBeenLastCalledWith('turn/start', { threadId, input: parts })
  expect(queuedCount(threadId)).toBe(0)
})
it('dispatches just one queued follow-up per completion and clears pending messages on sign-out', async () => {
  await send(threadId, input, {}, 'queue')
  await send(threadId, input, {}, 'queue')
  discardFollowUp(threadId, -1)
  await complete('completed')
  expect(request).toHaveBeenCalledOnce()
  expect(queuedCount(threadId)).toBe(1)
  signOut()
  expect(queuedCount(threadId)).toBe(0)
})
