// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isScratchWorkspace, SCRATCH_PROJECT_NAME, startWithoutProject } from './scratchWorkspace'

afterEach(() => { vi.restoreAllMocks(); delete (window as unknown as { codic?: unknown }).codic })

describe('scratchWorkspace', () => {
  it('resolves the scratch workspace through the bridge seam', async () => {
    const info = { path: '/data/scratchpad', name: SCRATCH_PROJECT_NAME }
    const startScratch = vi.fn().mockResolvedValue(info)
    ;(window as unknown as { codic: unknown }).codic = { workspace: { startScratch } }
    await expect(startWithoutProject()).resolves.toEqual(info)
    expect(startScratch).toHaveBeenCalledOnce()
  })
  it('recognises a scratch workspace by its reserved name', () => {
    expect(isScratchWorkspace({ name: SCRATCH_PROJECT_NAME })).toBe(true)
    expect(isScratchWorkspace({ name: 'My app' })).toBe(false)
    expect(isScratchWorkspace(null)).toBe(false)
  })
})
