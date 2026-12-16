import { test } from 'node:test'
import assert from 'node:assert/strict'
import { splitSentences, hashText } from './sentences.js'
import { isSensitiveField } from './field-dom.js'
import { localCheck } from './local-engine.js'
import { createChecker, classifyFailure, describeFailure, mergeIssues } from './checker.js'

const reply = (status, body) => ({ status, body: JSON.stringify(body) })

test('splitSentences returns trimmed spans that slice back to the sentences', () => {
  const text = 'First one. Second one!\nThird'
  const spans = splitSentences(text)
  assert.deepEqual(spans.map(s => text.slice(s.start, s.end)), ['First one.', 'Second one!', 'Third'])
  assert.equal(hashText('a'), hashText('a'))
  assert.notEqual(hashText('a'), hashText('b'))
})

test('local engine flags spelling, agreement, repeats, articles, spacing and capitals', () => {
  const find = text => localCheck(text).map(i => [i.original, i.suggestion])
  assert.deepEqual(find('I said teh word.'), [['teh', 'the']])
  assert.deepEqual(find('Teh end.'), [['Teh', 'The']])
  assert.deepEqual(find('These is fine.'), [['These is', 'These are']])
  assert.deepEqual(find('It is the the best.'), [['the the', 'the']])
  assert.deepEqual(find('We saw a apple.'), [['a', 'an']])
  assert.deepEqual(find('You should of gone.'), [['should of', 'should have']])
  assert.deepEqual(find('Hello , world.'), [[' ,', ',']])
  assert.deepEqual(find('First. second one.'), [['s', 'S']])
  assert.deepEqual(find('A clean sentence with a unit and an owl.'), [])
  assert.deepEqual(localCheck('Rare teh term.', ['teh']), [])
  for (const issue of localCheck('teh  cat')) assert.equal(issue.source, 'local')
})

test('checker sends only uncached sentences, with neighbour context and a sentence range', async () => {
  const calls = []
  const checker = createChecker({ request: async body => {
    calls.push(body)
    const at = body.text.indexOf('teh')
    return reply(200, { requestId: 'r1', tone: 'neutral', issues: at >= 0 ? [{ original: 'teh', suggestion: 'the', type: 'spelling', reason: 'x', start: at }] : [] })
  } })
  const text = 'Good start. Fix teh cat. Good end.'
  const first = await checker.check(text)
  assert.equal(first.complete, true)
  assert.equal(calls.length, 3)
  assert.deepEqual(first.issues.map(i => [i.start, i.end, i.original]), [[16, 19, 'teh']])
  const second = await checker.check(text)
  assert.equal(calls.length, 3, 'unchanged text is served from the cache')
  assert.equal(second.issues.length, 1)
  const edited = 'Good start. Fix teh cat. Good end. New one.'
  await checker.check(edited)
  assert.equal(calls.length, 4, 'only the added sentence is sent')
  const last = calls.at(-1)
  assert.equal(last.text.slice(last.range.start, last.range.end), 'New one.')
  assert.ok(last.text.includes('Good end.'))
  assert.deepEqual(checker.peek(edited).map(i => i.original), ['teh'])
})

test('checker drops issues that do not match the sentence and caps requests per pass', async () => {
  const checker = createChecker({ maxPerPass: 2, request: async () => reply(200, { issues: [{ original: 'zzz', suggestion: 'a', type: 'spelling', start: 0 }] }) })
  const result = await checker.check('One here. Two here. Three here.')
  assert.equal(result.issues.length, 0)
  assert.equal(result.more, true)
  assert.equal(checker.requests, 2)
})

test('failures are classified with status and request id', async () => {
  assert.equal(classifyFailure(reply(401, { error: 'no' })).kind, 'signed-out')
  const bad = classifyFailure(reply(502, { error: 'AI proofreading is temporarily unavailable.', requestId: 'abc123' }))
  assert.equal(bad.kind, 'unavailable')
  assert.equal(describeFailure(bad), 'AI proofreading is temporarily unavailable. (HTTP 502, id abc123)')
  assert.equal(classifyFailure({ error: 'The operation was aborted due to timeout' }).kind, 'timeout')
  assert.equal(classifyFailure({ error: 'timeout' }).kind, 'timeout')
  assert.equal(classifyFailure({ error: 'Failed to fetch' }).kind, 'offline')
  assert.equal(classifyFailure(reply(429, {})).kind, 'rate-limited')
  const checker = createChecker({ request: async () => reply(502, { requestId: 'zz9' }) })
  const result = await checker.check('Some text here.')
  assert.equal(result.failure.requestId, 'zz9')
  assert.equal(result.complete, false)
})

test('mergeIssues prefers AI results over overlapping local ones', () => {
  const ai = [{ start: 0, end: 3, source: 'ai', original: 'teh', suggestion: 'the' }]
  const local = [{ start: 0, end: 3, source: 'local' }, { start: 10, end: 12, source: 'local' }]
  assert.deepEqual(mergeIssues(ai, local).map(i => i.source), ['ai', 'local'])
})

test('sensitive fields are rejected by autocomplete, name or id', () => {
  assert.equal(isSensitiveField({ name: 'card_number' }), true)
  assert.equal(isSensitiveField({ id: 'api-token' }), true)
  assert.equal(isSensitiveField({ autocomplete: 'cc-csc' }), true)
  assert.equal(isSensitiveField({ name: 'cvv' }), true)
  assert.equal(isSensitiveField({ placeholder: 'Paste API key' }), true)
  assert.equal(isSensitiveField({ label: 'One-time code' }), true)
  assert.equal(isSensitiveField({ name: 'message', id: 'body' }), false)
})

test('consent revocation stops the request queue and discards late results', async () => {
  let calls = 0
  const checker = createChecker({ concurrency: 1, request: async () => {
    calls++
    checker.clear()
    return reply(200, { issues: [] })
  } })
  const result = await checker.check('One sentence. Another sentence.')
  assert.equal(result.complete, false)
  assert.equal(calls, 1)
  assert.equal(checker.size, 0)
})

test('a field marked private during checking cancels remaining requests and response caching', async () => {
  let valid = true
  const checker = createChecker({ concurrency: 1, request: async () => {
    valid = false
    return reply(200, { issues: [] })
  } })
  const result = await checker.check('One sentence. Another sentence.', { valid: () => valid })
  assert.equal(result.complete, false)
  assert.equal(checker.requests, 1)
  assert.equal(checker.size, 0)
})

test('partial coverage is reported, context fits the API limit, malformed changes cannot apply', async () => {
  const checker = createChecker({ request: async body => {
    assert.ok(body.text.length <= 6000)
    return reply(200, { issues: [null, {}, { start: 0, original: 'teh' }] })
  } })
  const result = await checker.check('teh. ' + 'a'.repeat(6100) + '. End.')
  assert.equal(result.complete, false)
  assert.equal(result.unchecked.length, 1)
  assert.deepEqual(result.issues, [])
  assert.deepEqual(localCheck('Constructor stays here.'), [])
})
