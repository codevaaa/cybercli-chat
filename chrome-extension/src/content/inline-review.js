import { buildRevision } from '../lib/review.js'
import { insertText } from './page-actions.js'

export const styles = [
  ['shorter', 'Shorten'], ['simplify', 'Simplify'], ['formal', 'Professional'],
  ['casual', 'Friendly'], ['confident', 'Confident'], ['diplomatic', 'Diplomatic'],
]

export function scopeFor(field) {
  const { value, selectionStart, selectionEnd } = field
  const selected = selectionEnd > selectionStart
  const start = selected ? selectionStart : 0
  const end = selected ? selectionEnd : value.length
  const text = value.slice(start, end)
  return { start, end, text, selected, valid: text.trim().length >= 2 && text.length <= 6000 }
}

export function inlineRevision(field, scope, mode, response) {
  if (!scope.valid || !styles.some(([id]) => id === mode) || response?.mode !== mode ||
    field.value.slice(scope.start, scope.end) !== scope.text) throw new Error('Review the selection and try again.')
  const revision = buildRevision(field.value, scope.start, scope.end, response)
  insertText(field.value, scope.start, scope.end, revision.replacement, field.maxLength, field.tagName === 'INPUT')
  return revision
}

export function issueKey(issue) {
  return JSON.stringify([issue.start, issue.end, issue.original, issue.suggestion])
}

// Keep only contiguous edits for this field. A new user edit breaks the chain.
export function createHistory(limit = 10) {
  const past = [], future = []
  function clear() { past.length = future.length = 0 }
  function record(before, after) {
    if (before === after) return
    if (past.length && past.at(-1).after !== before) clear()
    future.length = 0
    if (before.length + after.length > 100000) { clear(); return }
    past.push({ before, after })
    if (past.length > limit) past.shift()
  }
  const available = (value, redo) => redo ? future.at(-1)?.before === value : past.at(-1)?.after === value
  function restore(value, redo, replace) {
    if (!available(value, redo)) { clear(); return false }
    const source = redo ? future : past
    const target = redo ? past : future
    const edit = source.at(-1)
    if (!replace(redo ? edit.after : edit.before)) return false
    target.push(source.pop())
    return true
  }
  return { record, available, clear, restore }
}
