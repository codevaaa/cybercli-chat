// Pure decisions for the commit dialog's reviewed stage list, unit-tested without the DOM.
import type { GitChangeInfo } from '../../../shared/contracts'

/** Every change is selected by default, so the dialog mirrors the old "commit everything" default while staying explicit. */
export const defaultSelection = (changes: GitChangeInfo[]): string[] => changes.map((c) => c.path)

export const toggleStage = (selected: string[], path: string): string[] =>
  selected.includes(path) ? selected.filter((p) => p !== path) : [...selected, path]

export const allSelected = (selected: string[], changes: GitChangeInfo[]): boolean =>
  changes.length > 0 && changes.every((c) => selected.includes(c.path))

/** Select all when some or none are ticked; clear when every change is already ticked. */
export const toggleAll = (selected: string[], changes: GitChangeInfo[]): string[] =>
  allSelected(selected, changes) ? [] : changes.map((c) => c.path)

/** A commit needs a message and at least one file to stage (or something already staged outside the dialog). */
export function canCommit(message: string, selectedCount: number, alreadyStaged: boolean): boolean {
  return message.trim().length > 0 && (selectedCount > 0 || alreadyStaged)
}

/** Human label for a `git status --porcelain` XY code. */
export function statusLabel(status: string): string {
  if (status === '??') return 'New'
  const codes = status.replace(/\s/g, '')
  if (codes.includes('R')) return 'Renamed'
  if (codes.includes('A')) return 'Added'
  if (codes.includes('D')) return 'Deleted'
  if (codes.includes('M')) return 'Modified'
  return 'Changed'
}
