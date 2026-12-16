import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analyzeDraft, wordLimit } from './insights.js'

test('blank drafts and punctuation have no inferred tone or sentences', () => {
  for (const text of ['', ' \n ', '…']) {
    const facts = analyzeDraft(text)
    assert.equal(facts.measured.sentences, 0)
    assert.equal(facts.average, 0)
    assert.equal(facts.longest, undefined)
    assert.equal(facts.tone, undefined)
    assert.equal(facts.clarity, undefined)
  }
})
test('word limits validate whole numbers and track the overage in words', () => {
  for (const n of ['0', -1, 1.5, 'x', 3001, undefined, null]) assert.equal(wordLimit(n), null)
  assert.equal(wordLimit('3000'), 3000)
  assert.equal(analyzeDraft('One two three.', { limit: '2' }).remaining, -1)
  assert.equal(analyzeDraft('One two three.', { limit: '3' }).remaining, 0)
  assert.equal(analyzeDraft('One two three.').remaining, null)
})
test('sentence guide adapts to audience without assigning a quality score', () => {
  const text = 'Start now. Word ' + 'word '.repeat(23) + 'end.'
  const facts = analyzeDraft(text, { audience: 'executive' })
  assert.equal(facts.longest.words, 25)
  assert.equal(facts.longest.number, 2)
  assert.equal(facts.longCount, 1)
  assert.equal(facts.average, 13.5)
  assert.equal(analyzeDraft(text, { audience: 'expert' }).longCount, 0)
  assert.equal(analyzeDraft(text, { audience: 'general' }).longCount, 0)
})
test('clarity passage offsets preserve mixed scripts, whitespace, emoji and repeated phrases', () => {
  const text = 'नमस्ते दुनिया। 😊\n  In order to finish, check the plan. In order to finish, check the plan.'
  const { clarity } = analyzeDraft(text)
  assert.equal(clarity.alternative, 'to')
  assert.equal(clarity.phrase, 'In order to')
  assert.equal(clarity.passage.start, text.indexOf('In order'))
  assert.equal(text.slice(clarity.passage.start, clarity.passage.end), 'In order to finish, check the plan.')
  assert.equal(analyzeDraft('The event is delayed due to the fact that it rained.').clarity.alternative, 'because')
})
test('tone guidance prioritizes more forceful wording and cites a specific passage', () => {
  assert.equal(analyzeDraft('Thanks for the update.').tone.mode, 'direct')
  assert.equal(analyzeDraft('Perhaps ask the team.').tone.mode, 'confident')
  const text = 'Thank you for your help. You must send this immediately.'
  const { tone } = analyzeDraft(text)
  assert.equal(tone.mode, 'diplomatic')
  assert.equal(tone.phrase, 'You must')
  assert.equal(text.slice(tone.passage.start, tone.passage.end), 'You must send this immediately.')
  assert.equal(analyzeDraft('कृपया मेरी मदद करें।').tone, undefined)
})
