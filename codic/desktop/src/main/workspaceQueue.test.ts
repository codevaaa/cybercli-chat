import { expect, it, vi } from 'vitest'
import { WorkspaceQueue } from './workspaceQueue'

it('caps active tasks, reports fair queue positions per window and advances after throws', async () => {
  const q = new WorkspaceQueue(1, 2)
  let release!: () => void
  const current = q.run(() => new Promise<void>(resolve => { release = resolve }))
  const error = q.run(() => { throw new Error('spawn failed') }, 10)
  const next = q.run(async () => 'ok', 11)
  expect(q.status(11)).toEqual({running:1, slots:1, queued:2, positions:[2]})
  await expect(q.run(async () => 2)).rejects.toThrow('full')
  release()
  await expect(error).rejects.toThrow('spawn failed')
  await current
  expect(await next).toBe('ok')
  expect(q.status().running).toBe(0)
})
it('cancels waiting work without touching other windows and expires stale jobs', async () => {
  const q = new WorkspaceQueue(1, 4, 20)
  let release!: () => void
  const current = q.run(() => new Promise<void>(resolve => { release = resolve }))
  const work = vi.fn(async () => 1)
  const first = q.run(work, 1)
  const other = q.run(work, 2)
  q.cancel(1)
  expect(q.status(2).positions).toEqual([1])
  await expect(first).rejects.toThrow('canceled')
  await expect(other).rejects.toThrow('expired')
  const third = q.run(work)
  q.cancel()
  await expect(third).rejects.toThrow('canceled')
  release()
  await current
  expect(work).not.toHaveBeenCalled()
})
