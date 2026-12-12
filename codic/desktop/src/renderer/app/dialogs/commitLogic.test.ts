import { describe, expect, it } from 'vitest'
import type { GitChangeInfo } from '../../../shared/contracts'
import { allSelected, canCommit, defaultSelection, statusLabel, toggleAll, toggleStage } from './commitLogic'

const changes: GitChangeInfo[] = [
  { path: 'a.ts', status: ' M', staged: false },
  { path: 'b.ts', status: '??', staged: false },
  { path: 'c.ts', status: 'A ', staged: true },
]

describe('commitLogic', () => {
  it('selects every change by default', () => {
    expect(defaultSelection(changes)).toEqual(['a.ts', 'b.ts', 'c.ts'])
    expect(defaultSelection([])).toEqual([])
  })
  it('toggles a single path and the select-all control', () => {
    expect(toggleStage(['a.ts'], 'b.ts')).toEqual(['a.ts', 'b.ts'])
    expect(toggleStage(['a.ts', 'b.ts'], 'a.ts')).toEqual(['b.ts'])
    expect(allSelected(['a.ts', 'b.ts', 'c.ts'], changes)).toBe(true)
    expect(allSelected(['a.ts'], changes)).toBe(false)
    expect(allSelected([], [])).toBe(false)
    expect(toggleAll(['a.ts'], changes)).toEqual(['a.ts', 'b.ts', 'c.ts'])
    expect(toggleAll(['a.ts', 'b.ts', 'c.ts'], changes)).toEqual([])
  })
  it('requires a message and something to stage', () => {
    expect(canCommit('', 2, false)).toBe(false)
    expect(canCommit('msg', 0, false)).toBe(false)
    expect(canCommit('msg', 0, true)).toBe(true) // something already staged outside the dialog
    expect(canCommit('  ', 2, false)).toBe(false)
    expect(canCommit('msg', 1, false)).toBe(true)
  })
  it('labels porcelain status codes', () => {
    expect(statusLabel('??')).toBe('New')
    expect(statusLabel(' M')).toBe('Modified')
    expect(statusLabel('A ')).toBe('Added')
    expect(statusLabel(' D')).toBe('Deleted')
    expect(statusLabel('R ')).toBe('Renamed')
    expect(statusLabel('!!')).toBe('Changed')
  })
})
