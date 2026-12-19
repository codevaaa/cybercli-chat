import { test } from 'node:test'
import assert from 'node:assert/strict'
import { matchSpans, insertText } from './page-actions.js'

test('evidence matching handles literal punctuation, spaces, line breaks and Unicode offsets', () => {
  const text = 'अ 😃 One [1]. one\n  [1].'
  assert.deepEqual(matchSpans(text, 'one [1].').map(m => text.slice(m.start, m.end)), ['One [1].', 'one\n  [1].'])
  assert.deepEqual(matchSpans('test', '.*'), [])
  assert.equal(matchSpans('a'.repeat(300), 'a').length, 100)
  for (const phrase of ['', null, 'a'.repeat(251)]) assert.throws(() => matchSpans('test', phrase))
})
test('insertions replace exactly the selected range and enforce length and line constraints', () => {
  assert.equal(insertText('Hello 👋 world', 6, 8, 'dear', -1, false), 'Hello dear world')
  assert.equal(insertText('Hi', 2, 2, '!', 3, true), 'Hi!')
  assert.throws(() => insertText('Hi', 2, 2, '!', 2, false), /limit/)
  assert.throws(() => insertText('', 0, 0, 'one\ntwo', -1, true), /multi-line/)
  for (const text of [' ', null, 'a'.repeat(6001), '\0']) assert.throws(() => insertText('', 0, 0, text, -1, false))
})
