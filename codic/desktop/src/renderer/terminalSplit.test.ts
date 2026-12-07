import { describe, expect, it } from 'vitest'
import { canSplit, closePane, focusPane, initialSplit, MAX_PANES, splitPane } from './terminalSplit'

describe('terminalSplit', () => {
  it('starts with a single focused pane', () => {
    const s = initialSplit('p1')
    expect(s).toEqual({ panes: ['p1'], activeId: 'p1' })
    expect(canSplit(s)).toBe(true)
  })
  it('splits to the right and focuses the new pane, up to the maximum', () => {
    let s = initialSplit('p1')
    s = splitPane(s, 'p2')
    expect(s).toEqual({ panes: ['p1', 'p2'], activeId: 'p2' })
    s = splitPane(s, 'p3')
    expect(s.panes).toHaveLength(MAX_PANES)
    const full = splitPane(s, 'p4')
    expect(full).toBe(s) // no change past the maximum
    expect(canSplit(s)).toBe(false)
  })
  it('closes panes but never the last one, moving focus to the right-most remaining pane', () => {
    let s = splitPane(splitPane(initialSplit('p1'), 'p2'), 'p3') // active p3
    s = closePane(s, 'p3')
    expect(s).toEqual({ panes: ['p1', 'p2'], activeId: 'p2' })
    const single = closePane(initialSplit('p1'), 'p1')
    expect(single.panes).toEqual(['p1'])
    expect(closePane(s, 'missing')).toBe(s)
  })
  it('focuses an existing pane only', () => {
    const s = splitPane(initialSplit('p1'), 'p2')
    expect(focusPane(s, 'p1').activeId).toBe('p1')
    expect(focusPane(s, 'nope')).toBe(s)
  })
})
