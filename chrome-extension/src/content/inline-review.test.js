import test from 'node:test'
import assert from 'node:assert/strict'
import { issueKey, createHistory, inlineRevision, scopeFor, styles } from './inline-review.js'

const field = { value: 'Hi 👋 — can you help? Thanks!', tagName: 'TEXTAREA', maxLength: -1, selectionStart: 8, selectionEnd: 21 }
const scope = scopeFor(field)
const response = { mode: 'shorter', original: 'can you help?', rewritten: 'please help.' }

test('inline styles operate on the selected UTF-16 range only and preserve surrounding text', () => {
  assert.equal(scope.text, response.original)
  for (const [mode] of styles) {
    const revision = inlineRevision(field, scope, mode, { ...response, mode })
    assert.equal(revision.rewritten, 'Hi 👋 — please help. Thanks!')
  }
  assert.equal(scopeFor({ ...field, selectionStart: 4, selectionEnd: 4 }).text, field.value)
  assert.equal(scopeFor({ ...field, value: 'X'.repeat(6001), selectionEnd: 8 }).valid, false)
  assert.equal(scopeFor({ ...field, selectionEnd: 9 }).valid, false)
})

test('stale, malformed or incompatible inline revisions never replace a field', () => {
  for (const changed of [{ mode: 'invalid' }, { mode: 'formal' }, { original: 'stale' }, { rewritten: '' }, { rewritten: 'a'.repeat(6001) }]) {
    assert.throws(() => inlineRevision(field, scope, 'shorter', { ...response, ...changed }))
  }
  assert.throws(() => inlineRevision({ ...field, value: 'edited' }, scope, 'shorter', response))
  assert.throws(() => inlineRevision({ ...field, maxLength: 8 }, scope, 'shorter', response), /limit/)
  assert.throws(() => inlineRevision({ ...field, tagName: 'INPUT' }, scope, 'shorter', { ...response, rewritten: 'one\ntwo' }), /multi-line/)
})

test('repeated typos have separate dismissal identities', () => {
  const issue = { start: 0, end: 3, original: 'teh', suggestion: 'the' }
  assert.notEqual(issueKey(issue), issueKey({ ...issue, start: 6, end: 9 }))
  assert.equal(issueKey(issue), issueKey({ ...issue, source: 'local' }))
})

test('field history bounds memory, rejects stale changes, and drops redo on a new branch', () => {
  const history = createHistory(2)
  let field = 'D'
  const restore = (redo = false) => history.restore(field, redo, next => { field = next; return true })
  history.record('A', 'B'); history.record('B', 'C'); history.record('C', 'D')
  assert.equal(history.restore(field, false, () => false), false)
  assert.equal(restore(), true)
  assert.equal(restore(), true)
  assert.equal(field, 'B')
  assert.equal(history.available(field, false), false)
  assert.equal(restore(true), true)
  assert.equal(field, 'C')
  history.record('C', 'F')
  assert.equal(history.available('F', true), false)
  assert.equal(restore(), false)
  assert.equal(history.available('F', false), false)
  history.record('F', 'Z'.repeat(100001))
  assert.equal(history.available('Z'.repeat(100001), false), false)
})
