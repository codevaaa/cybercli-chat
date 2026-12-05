import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import express from 'express'
import request from 'supertest'

const gatewayCalls = []
const usageCalls = []
let plan = 'pro'
let quota = { monthly_token_limit: 500_000, tokens_used_this_month: 0, resets_at: null }
let mode = 'tool'
let lastSignal = null
let compactResult = { content: 'Goal: fix tests.', tokens_in: 120, tokens_out: 12, model: 'm', provider: 'p' }
let searchResults = []

mock.module('../middleware/auth.js', {
  namedExports: {
    requireAuth: (req, res, next) => {
      const users = {
        'Bearer coder-test': { id: 'user-1', email: 'user@example.com' },
        'Bearer cw-key': { id: 'user-2', email: 'api-user-xx@codeva.local', viaApiKey: true },
      }
      const user = users[req.headers.authorization]
      if (!user) return res.status(401).json({ error: 'Unauthorized' })
      req.user = { ...user, plan }
      return next()
    },
  },
})
let settingsDoc = null
let settingsUpdate = null
mock.module('../models/UserSettings.js', {
  defaultExport: {
    findOne: async () => settingsDoc,
    findOneAndUpdate: async (query, update) => { settingsUpdate = update; return { ...settingsDoc, ...update.$set } },
  },
})
mock.module('../services/downloads/codicRelease.js', {
  namedExports: { codicReleaseCatalog: async () => ({ downloads: [{ platform: 'windows', available: true }] }) },
})
mock.module('../models/UsageAnalytics.js', {
  defaultExport: {
    getOrCreate: async () => ({ quota, current_period_start: new Date('2026-01-01T00:00:00Z'), daily_usage: [{ date: new Date(), requests_count: 3, tokens_input: 10, tokens_output: 5 }], model_usage: [{ model: 'llama', provider: 'groq', total_requests: 3, total_tokens: 15 }], trackUsage: async (...args) => { usageCalls.push(args) } }),
  },
})
const rateRows = new Map()
mock.module('../services/CodicRateLimitStore.js', {
  namedExports: {
    CodicRateLimitStore: class {
      constructor({ prefix }) { this.prefix = prefix; this.windowMs = 60_000 }
      init(options) { this.windowMs = options.windowMs }
      async increment(key) {
        const id = `${this.prefix}:${key}`
        const bucket = rateRows.get(id)
        const next = !bucket || bucket.resetTime <= Date.now()
          ? { totalHits: 1, resetTime: Date.now() + this.windowMs }
          : { totalHits: bucket.totalHits + 1, resetTime: bucket.resetTime }
        rateRows.set(id, next)
        return { totalHits: next.totalHits, resetTime: new Date(next.resetTime) }
      }
      async decrement() {}
      async resetKey(key) { rateRows.delete(`${this.prefix}:${key}`) }
      async resetAll() { rateRows.clear() }
      shutdown() {}
    },
  },
})
mock.module('../services/llm/keyPool.js', {
  namedExports: {
    hasKeys: provider => provider === 'groq',
    getPoolStats: () => ({ groq: { total: 1, available: 1, inCooldown: 0, totalSuccess: 3, totalFailure: 0 } }),
  },
})
mock.module('../utils/webSearch.js', {
  namedExports: { performWebSearch: async () => searchResults },
})
mock.module('../services/llm/gateway.js', {
  namedExports: {
    TOOL_CAPABLE_PROVIDERS: new Set(['groq', 'openrouter', 'opencode']),
    llmGateway: {
      async *complete(options) {
        gatewayCalls.push(options)
        lastSignal = options.signal
        if (mode === 'wait') {
          yield { type: 'info', content: 'Connected.', provider: 'groq', model: 'm' }
          yield { type: 'token', content: 'first' }
          await new Promise(resolve => options.signal.addEventListener('abort', resolve, { once: true }))
          return
        }
        if (mode === 'error') {
          yield { type: 'error', content: 'upstream secret' }
          return
        }
        if (mode === 'throw') throw new Error('gateway exploded with secret')
        yield { type: 'info', content: 'Connected.', provider: 'groq', model: 'llama' }
        yield { type: 'reasoning', content: 'thinking' }
        yield { type: 'token', content: 'Hello' }
        yield { type: 'tool_calls_delta', tool_calls: [{ index: 0, id: 'call-1', function: { name: 'read_', arguments: '{"path":' } }] }
        yield { type: 'tool_calls_delta', tool_calls: [{ index: 0, function: { name: 'file', arguments: '"README.md"}' } }] }
        yield { type: 'finish', finish_reason: 'tool_calls' }
        yield { type: 'usage', usage: { inputTokens: 11, outputTokens: 4 }, provider: 'groq', model: 'llama' }
        yield { type: 'done' }
      },
      async completeNonStream(options) {
        gatewayCalls.push(options)
        return compactResult
      },
    },
  },
})

const { default: coderRouter } = await import('./coder.routes.js')
const app = express()
app.use(express.json())
app.use('/coder', coderRouter)

const auth = req => req.set('Authorization', 'Bearer coder-test')
const sse = text => text.split('\n\n').filter(block => block.startsWith('data: ')).map(block => JSON.parse(block.slice(6)))
const turn = {
  model: 'auto',
  instructions: 'You are a coder.',
  input: [{ type: 'message', role: 'user', content: 'Read the readme.' }],
  tools: [{ type: 'function', name: 'read_file', description: 'Read', parameters: { type: 'object', properties: {} } }],
}
const reset = () => {
  gatewayCalls.length = 0
  usageCalls.length = 0
  rateRows.clear()
  plan = 'pro'
  quota = { monthly_token_limit: 500_000, tokens_used_this_month: 0, resets_at: null }
  mode = 'tool'
}

test('health needs no auth and every response is no-store', async () => {
  const res = await request(app).get('/coder/health').expect(200)
  assert.equal(res.body.ok, true)
  assert.equal(typeof res.body.version, 'string')
  assert.equal(res.headers['cache-control'], 'no-store')
})

test('authenticated endpoints reject requests without credentials', async () => {
  await request(app).get('/coder/models').expect(401)
  await request(app).get('/coder/account').expect(401)
  await request(app).get('/coder/providers').expect(401)
  await request(app).post('/coder/responses').send(turn).expect(401)
  await request(app).post('/coder/compact').send({ input: turn.input }).expect(401)
  await request(app).post('/coder/web-search').send({ query: 'x' }).expect(401)
})

test('models returns ModelInfo entries with a default and plan locks', async () => {
  reset()
  plan = 'free'
  const res = await auth(request(app).get('/coder/models')).expect(200)
  assert.equal(res.body.defaultModel, 'auto')
  const madhav = res.body.models.find(model => model.slug === 'codeva/madhav')
  assert.equal(madhav.locked, true)
  assert.equal(res.body.models.find(model => model.slug === 'auto').locked, false)
  for (const field of ['slug', 'displayName', 'contextWindow', 'supportedReasoningEfforts', 'inputModalities', 'visibility']) assert.ok(field in madhav)
})

test('account reports plan and limits and hides the synthetic API-key email', async () => {
  reset()
  quota = { monthly_token_limit: 1000, tokens_used_this_month: 250, resets_at: '2026-02-01T00:00:00.000Z' }
  const jwt = await auth(request(app).get('/coder/account')).expect(200)
  assert.deepEqual(jwt.body.user, { id: 'user-1', email: 'user@example.com', plan: 'pro', viaApiKey: false })
  assert.deepEqual(jwt.body.limits.monthlyTokens, { limit: 1000, used: 250, remaining: 750, resetsAt: '2026-02-01T00:00:00.000Z' })
  assert.equal(jwt.body.limits.requestsPerHour, 500)
  const key = await request(app).get('/coder/account').set('Authorization', 'Bearer cw-key').expect(200)
  assert.equal(key.body.user.viaApiKey, true)
  assert.equal('email' in key.body.user, false)
})

test('providers lists status without any key or count fields', async () => {
  const env = { GROQ_API_KEY: process.env.GROQ_API_KEY, GROQ_MODEL: process.env.GROQ_MODEL }
  process.env.GROQ_API_KEY = 'not-a-real-key'
  process.env.GROQ_MODEL = 'llama-3.3-70b-versatile'
  try {
    const res = await auth(request(app).get('/coder/providers')).expect(200)
    const groq = res.body.providers.find(provider => provider.id === 'groq')
    assert.equal(groq.configured, true)
    assert.equal(groq.status, 'ok')
    const names = new Set()
    const walk = value => { if (value && typeof value === 'object') for (const [name, child] of Object.entries(value)) { names.add(name); walk(child) } }
    walk(res.body)
    for (const name of names) assert.doesNotMatch(name, /key|count/i)
    assert.equal(JSON.stringify(res.body).includes('not-a-real-key'), false)
    assert.equal(res.body.providers.find(provider => provider.id === 'openrouter').status, 'unknown')
  } finally {
    for (const [name, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
})

test('responses streams text, reasoning, a validated tool call, and completed with usage', async () => {
  reset()
  const res = await auth(request(app).post('/coder/responses').send({ ...turn, reasoning: { effort: 'high' }, prompt_cache_key: 't1' })).expect(200)
  assert.match(res.headers['content-type'], /text\/event-stream/)
  const events = sse(res.text)
  assert.deepEqual(events.map(event => event.type), [
    'response.created', 'response.reasoning_summary_text.delta', 'response.output_text.delta',
    'response.output_item.done', 'response.output_item.done', 'response.completed',
  ])
  assert.equal(events[0].response.provider_family, 'codeva')
  assert.equal(events[3].item.type, 'message')
  assert.deepEqual(events[4].item, { type: 'function_call', id: 'fc_call-1', call_id: 'call-1', name: 'read_file', arguments: '{"path":"README.md"}' })
  assert.deepEqual(events[5].response.usage, { input_tokens: 11, output_tokens: 4, estimated: false })
  assert.equal(JSON.stringify(events).includes('groq'), false)

  const call = gatewayCalls[0]
  assert.equal(call.wantMeta, true)
  assert.equal(call.effort, 'high')
  assert.equal(call.messages[0].role, 'system')
  assert.equal(call.tools[0].function.name, 'read_file')
  assert.deepEqual(usageCalls[0].slice(0, 4), ['llama', 'groq', 11, 4])
})

test('responses validates strictly', async () => {
  reset()
  const bad = async body => (await auth(request(app).post('/coder/responses').send(body)).expect(400)).body
  assert.equal((await bad({ ...turn, extra: 1 })).error.code, 'INVALID_REQUEST')
  await bad({ model: 'auto', input: [] })
  await bad({ ...turn, tools: [{ type: 'function', name: 'bad name', parameters: {} }] })
  await bad({ ...turn, tool_choice: 'required', tools: undefined })
  await bad({ ...turn, model: 'not-a-model' })
  assert.equal(gatewayCalls.length, 0)
})

test('a locked model returns 403 MODEL_LOCKED before streaming', async () => {
  reset()
  plan = 'free'
  const res = await auth(request(app).post('/coder/responses').send({ ...turn, model: 'codeva/madhav' })).expect(403)
  assert.equal(res.body.error.code, 'MODEL_LOCKED')
  assert.equal(gatewayCalls.length, 0)
})

test('an exhausted monthly quota returns 429 QUOTA_EXCEEDED', async () => {
  reset()
  quota = { monthly_token_limit: 1000, tokens_used_this_month: 1000, resets_at: null }
  const res = await auth(request(app).post('/coder/responses').send(turn)).expect(429)
  assert.equal(res.body.error.code, 'QUOTA_EXCEEDED')
  assert.equal(res.body.quota.remaining, 0)
  assert.equal(gatewayCalls.length, 0)
})

test('the hourly turn limit returns 429 RATE_LIMITED with Retry-After', async () => {
  reset()
  plan = 'free'
  rateRows.set('coder-turns:user-1', { totalHits: 50, resetTime: Date.now() + 60_000 })
  const res = await auth(request(app).post('/coder/responses').send(turn)).expect(429)
  assert.equal(res.body.error.code, 'RATE_LIMITED')
  assert.ok(res.headers['retry-after'])
})

test('a provider error becomes response.failed with a generic message', async () => {
  reset()
  mode = 'error'
  const events = sse((await auth(request(app).post('/coder/responses').send(turn)).expect(200)).text)
  assert.equal(events.at(-1).type, 'response.failed')
  assert.equal(events.at(-1).error.code, 'PROVIDER_UNAVAILABLE')
  assert.equal(JSON.stringify(events).includes('secret'), false)
  assert.equal(usageCalls.length, 0)
})

test('a gateway exception becomes TURN_FAILED without its message', async () => {
  reset()
  mode = 'throw'
  const events = sse((await auth(request(app).post('/coder/responses').send(turn)).expect(200)).text)
  assert.equal(events.at(-1).error.code, 'TURN_FAILED')
  assert.equal(JSON.stringify(events).includes('secret'), false)
})

test('a client that disconnects aborts the gateway stream', async () => {
  reset()
  mode = 'wait'
  lastSignal = null
  const server = app.listen(0)
  try {
    await new Promise(resolve => {
      const req = http.request({
        port: server.address().port, path: '/coder/responses', method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer coder-test' },
      }, res => {
        res.once('data', () => { req.destroy(); resolve() })
      })
      req.on('error', () => {})
      req.end(JSON.stringify(turn))
    })
    for (let i = 0; i < 50 && !lastSignal?.aborted; i += 1) await new Promise(resolve => setTimeout(resolve, 20))
    assert.equal(lastSignal?.aborted, true)
    assert.equal(usageCalls.length, 0)
  } finally {
    server.close()
  }
})

test('compact returns a summary with usage and validates input', async () => {
  reset()
  const res = await auth(request(app).post('/coder/compact').send({
    model: 'auto',
    input: [
      { type: 'message', role: 'user', content: 'fix the tests' },
      { type: 'function_call', call_id: 'c1', name: 'shell', arguments: '{"cmd":"npm test"}' },
      { type: 'function_call_output', call_id: 'c1', output: '2 failed' },
    ],
  })).expect(200)
  assert.deepEqual(res.body, { summary: 'Goal: fix tests.', usage: { input_tokens: 120, output_tokens: 12, estimated: false } })
  const sent = gatewayCalls[0].messages
  assert.match(sent[1].content, /tool result: 2 failed/)
  await auth(request(app).post('/coder/compact').send({ input: [] })).expect(400)
  compactResult = { error: 'upstream secret' }
  const failed = await auth(request(app).post('/coder/compact').send({ input: turn.input })).expect(502)
  assert.equal(failed.body.error.code, 'PROVIDER_UNAVAILABLE')
  assert.equal(JSON.stringify(failed.body).includes('secret'), false)
  compactResult = { content: 'Goal: fix tests.', tokens_in: 120, tokens_out: 12, model: 'm', provider: 'p' }
})

test('web-search maps results and caps maxResults', async () => {
  reset()
  searchResults = Array.from({ length: 8 }, (_, i) => ({ title: `T${i}`, link: `https://example.com/${i}`, snippet: `S${i}` }))
  const res = await auth(request(app).post('/coder/web-search').send({ query: 'node test runner', maxResults: 3 })).expect(200)
  assert.deepEqual(res.body.results, [
    { title: 'T0', url: 'https://example.com/0', snippet: 'S0' },
    { title: 'T1', url: 'https://example.com/1', snippet: 'S1' },
    { title: 'T2', url: 'https://example.com/2', snippet: 'S2' },
  ])
  await auth(request(app).post('/coder/web-search').send({ query: '' })).expect(400)
  await auth(request(app).post('/coder/web-search').send({ query: 'x', maxResults: 11 })).expect(400)
})
test('account reports credits and the billing period', async () => {
  reset()
  quota = { monthly_token_limit: 500_000, tokens_used_this_month: 12_500, resets_at: new Date('2026-02-01T00:00:00Z') }
  const res = await auth(request(app).get('/coder/account')).expect(200)
  assert.deepEqual(res.body.limits.credits, { label: 'Credits', total: 500, used: 13, remaining: 487 })
  assert.equal(res.body.period.resetsAt, '2026-02-01T00:00:00.000Z')
})
test('usage returns a daily and per-model breakdown', async () => {
  const res = await auth(request(app).get('/coder/usage?days=7')).expect(200)
  assert.equal(res.body.totals.requests, 3)
  assert.equal(res.body.byModel[0].model, 'llama')
  await auth(request(app).get('/coder/usage?days=500')).expect(400)
  await request(app).get('/coder/usage').expect(401)
})
test('privacy preferences read and update', async () => {
  settingsDoc = { share_usage: true, improve_ai: false }
  const read = await auth(request(app).get('/coder/privacy')).expect(200)
  assert.deepEqual(read.body.privacy, { shareUsage: true, improveModels: false, saveHistory: true })
  const written = await auth(request(app).put('/coder/privacy').send({ improveModels: true })).expect(200)
  assert.deepEqual(settingsUpdate.$set, { improve_ai: true })
  assert.equal(written.body.privacy.improveModels, true)
  await auth(request(app).put('/coder/privacy').send({})).expect(400)
  await auth(request(app).put('/coder/privacy').send({ other: true })).expect(400)
})
test('downloads list is public', async () => {
  const res = await request(app).get('/coder/downloads').expect(200)
  assert.equal(res.body.downloads[0].platform, 'windows')
})
test('text generation returns a clean title and commit message', async () => {
  reset()
  compactResult = { content: '"Fix login redirect"', model: 'm', provider: 'p' }
  const res = await auth(request(app).post('/coder/text').send({ kind: 'title', content: 'Fix the login redirect bug' })).expect(200)
  assert.equal(res.body.text, 'Fix login redirect')
  assert.equal(gatewayCalls.at(-1).max_tokens, 40)
  await auth(request(app).post('/coder/text').send({ kind: 'poem', content: 'x' })).expect(400)
  await request(app).post('/coder/text').send({ kind: 'title', content: 'x' }).expect(401)
})