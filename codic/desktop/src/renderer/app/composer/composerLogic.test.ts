import { describe, expect, it } from 'vitest'
import { buildImageInput, cycleEffort, PERMISSION_PRESETS, presetFor, shouldSubmit } from './composerLogic'

describe('composerLogic', () => {
  it('builds image inputs from a URL or a local path', () => {
    expect(buildImageInput('https://example.com/a.png')).toEqual({ type: 'image', url: 'https://example.com/a.png' })
    expect(buildImageInput('C:/pics/shot.png')).toEqual({ type: 'localImage', path: 'C:/pics/shot.png' })
    expect(buildImageInput('   ')).toBeNull()
    expect(buildImageInput('x'.repeat(5000))).toBeNull()
  })
  it('keeps the existing permission presets and submit behaviour intact', () => {
    expect(PERMISSION_PRESETS.map((p) => p.id)).toEqual(['default', 'read-only', 'full-access', 'review-edits'])
    expect(presetFor('untrusted', 'workspace-write')?.id).toBe('review-edits')
    expect(presetFor('never', 'danger-full-access')?.id).toBe('full-access')
    expect(shouldSubmit({ key: 'Enter', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false }, 'hi', 'enter')).toBe(true)
    expect(cycleEffort('low', ['low', 'medium', 'high'], 1)).toBe('medium')
  })
})
