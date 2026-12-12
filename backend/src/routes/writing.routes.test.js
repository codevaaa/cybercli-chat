import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import request from 'supertest'
const gatewayCalls = []
let reply = { content: JSON.stringify({ tone: 'neutral', language: 'English', issues: [] }) }
mock.module('../middleware/auth.js', {
  namedExports: {
    requireAuth: (req, res, next) => {
      if (req.headers.authorization !== 'Bearer w-test') return res.status(401).json({ error: 'Unauthorized' })
      req.user = { id: 'user-1', plan: 'free' }
      return next()
    },
  },
})
mock.module('../services/llm/gateway.js', {
  namedExports: { llmGateway: { async completeNonStream(options) { gatewayCalls.push(options); return reply } } },
})
let creditBalance = { label: 'Credits', total: 500, used: 0, remaining: 500, resetsAt: null }
let canCharge = true
const chargeCalls = []
mock.module('../services/billing/credits.js', {
  namedExports: {
    estimateWritingCredits: () => 1,
    creditLedger: {
      async balance() { return creditBalance },
      async charge(userId, credits) { chargeCalls.push({ userId, credits }); return canCharge },
    },
  },
})
const { default: router, splitSentences } = await import('./writing.routes.js')
const app = express()
app.use(express.json())
app.use('/writing', router)
const post = body => request(app).post('/writing/check').set('Authorization', 'Bearer w-test').send(body)
test('health needs no auth', async () => {
  const res = await request(app).get('/writing/health').expect(200)
  assert.equal(res.body.ok, true)
})
test('check requires auth', async () => {
  await request(app).post('/writing/check').send({ text: 'Hello there.' }).expect(401)
})
test('splitSentences returns trimmed spans', () => {
  const text = 'First one. Second one!  Third'
  const spans = splitSentences(text)
  assert.deepEqual(spans.map(span => text.slice(span.start, span.end)), ['First one.', 'Second one!', 'Third'])
})
test('check returns sentence-level issues with absolute offsets and a requestId', async () => {
  gatewayCalls.length = 0
  reply = { content: JSON.stringify({ tone: 'casual', language: 'English', issues: [{ original: 'teh', suggestion: 'the', type: 'spelling', reason: 'typo' }] }) }
  const text = 'All good. I saw teh cat.'
  const res = await post({ text }).expect(200)
  assert.match(res.body.requestId, /^[0-9a-f-]{36}$/)
  const issue = res.body.issues[0]
  assert.equal(text.slice(issue.start, issue.end), 'teh')
  assert.equal(res.body.sentences.length, 2)
  assert.equal(res.body.sentences[0].issues.length, 0)
  assert.equal(res.body.sentences[1].issues.length, 1)
  assert.equal(gatewayCalls[0].task, 'writing')
})
test('check maps issues back when only a range is checked', async () => {
  reply = { content: JSON.stringify({ tone: 'neutral', language: 'English', issues: [{ original: 'teh', suggestion: 'the', type: 'spelling' }] }) }
  const text = 'Skip this part. I saw teh cat.'
  const res = await post({ text, range: { start: 16, end: text.length } }).expect(200)
  assert.equal(text.slice(res.body.issues[0].start, res.body.issues[0].end), 'teh')
})
test('check rejects invalid offsets and short or oversized text', async () => {
  for (const range of [{ start: -1, end: 5 }, { start: 5, end: 5 }, { start: 0, end: 999 }, { start: 1.5, end: 4 }, { start: 'a', end: 4 }, null]) {
    const res = await post({ text: 'Hello there world.', range }).expect(400)
    assert.ok(res.body.requestId)
  }
  await post({ text: 'x' }).expect(400)
  await post({ text: 'a'.repeat(6001) }).expect(400)
})
test('check never logs submitted text', async () => {
  const lines = []
  const originals = ['log', 'info', 'warn', 'error'].map(name => [name, console[name]])
  for (const [name] of originals) console[name] = (...args) => lines.push(args.join(' '))
  try {
    reply = { content: 'not json' }
    await post({ text: 'Secret sentence here.' }).expect(502)
  } finally {
    for (const [name, fn] of originals) console[name] = fn
  }
  assert.ok(!lines.some(line => line.includes('Secret sentence')))
})
test('a range split inside a Unicode pair is invalid and losing a last-credit race returns 429', async () => {
  const before = gatewayCalls.length
  await post({ text: 'abc🌏def', range: { start: 0, end: 4 } }).expect(400)
  assert.equal(gatewayCalls.length, before)
  reply = { content: '{"issues":[]}' }
  canCharge = false
  try {
    const res = await post({ text: 'Check this!' }).expect(429)
    assert.ok(Number(res.headers['retry-after']) > 0)
    assert.equal(res.body.issues, undefined)
    assert.equal(gatewayCalls.at(-1).signal.aborted, true)
  } finally { canCharge = true }
})
test('check hides provider failures', async () => {
  reply = { error: 'upstream secret' }
  const res = await post({ text: 'Hello there world.' }).expect(502)
  assert.ok(!JSON.stringify(res.body).includes('upstream secret'))
})
test('check returns 429 with Retry-After and charges nothing when credits are exhausted', async () => {
  const previous = creditBalance
  creditBalance = { label: 'Credits', total: 500, used: 500, remaining: 0, resetsAt: new Date(Date.now() + 120_000).toISOString() }
  chargeCalls.length = 0
  gatewayCalls.length = 0
  try {
    const res = await post({ text: 'Please check this sentence.' }).expect(429)
    assert.ok(res.body.requestId)
    assert.ok(Number(res.headers['retry-after']) > 0)
    assert.equal(chargeCalls.length, 0)
    assert.equal(gatewayCalls.length, 0)
  } finally {
    creditBalance = previous
  }
})
test('check within quota returns issues and charges the user without logging text', async () => {
  reply = { content: JSON.stringify({ tone: 'neutral', language: 'English', issues: [{ original: 'teh', suggestion: 'the', type: 'spelling' }] }) }
  chargeCalls.length = 0
  const lines = []
  const originals = ['log', 'info', 'warn', 'error'].map(name => [name, console[name]])
  for (const [name] of originals) console[name] = (...args) => lines.push(args.join(' '))
  const text = 'I saw teh secret cat.'
  try {
    const res = await post({ text }).expect(200)
    assert.equal(text.slice(res.body.issues[0].start, res.body.issues[0].end), 'teh')
    assert.equal(chargeCalls.length, 1)
    assert.equal(chargeCalls[0].userId, 'user-1')
    assert.ok(chargeCalls[0].credits >= 1)
  } finally {
    for (const [name, fn] of originals) console[name] = fn
  }
  assert.ok(!lines.some(line => line.includes('secret cat')))
})
