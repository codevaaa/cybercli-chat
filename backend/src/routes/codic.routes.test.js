import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import request from 'supertest'
import { createHash, randomBytes } from 'node:crypto'

const providerCalls = []
const usageCalls = []
const deviceRows = new Map()
const deviceToken = 'fixture.' + Buffer.from(JSON.stringify({
  sub: 'user-codic-test', session_id: '4d592802-0bd3-467f-aa6e-35668bd0ea52',
})).toString('base64url') + '.fixture'
const handoffRows = new Map()
let plan = 'pro'
let quota = { monthly_token_limit: 500_000, tokens_used_this_month: 0, resets_at: null }
let providerMode = 'success'
let providerClosed = false

const auth = (req, res, next) => {
  const users = {
    'Bearer codic-test': 'user-codic-test',
    ['Bearer ' + deviceToken]: 'user-codic-test',
    'Bearer other-user': 'user-other',
    'Bearer codic-rate-test': 'user-codic-rate-test',
  }
  const id = users[req.headers.authorization]
  if (!id) return res.status(401).json({ error: 'Unauthorized' })
  req.user = { id, plan }
  return next()
}

mock.module('../middleware/auth.js', { namedExports: { requireAuth: auth } })
mock.module('../models/UsageAnalytics.js', {
  defaultExport: {
    getOrCreate: async () => ({
      quota,
      trackUsage: async (...args) => { usageCalls.push(args) },
    }),
  },
})
mock.module('../models/CodicDevice.js', {
  defaultExport: {
    findOneAndUpdate: (filter, update) => ({
      select: () => ({
        lean: async () => {
          const key = `${filter.user_id}:${filter.device_id}`
          const row = {
            device_id: filter.device_id,
            platform: update.$set.platform,
            app_version: update.$set.app_version,
            display_name: update.$set.display_name,
            created_at: new Date('2026-01-01T00:00:00Z'),
            last_seen_at: update.$set.last_seen_at,
            revoked_at: null,
          }
          deviceRows.set(key, row)
          return row
        },
      }),
    }),
    updateOne: async filter => {
      const key = `${filter.user_id}:${filter.device_id}`
      const row = deviceRows.get(key)
      if (!row || row.revoked_at) return { matchedCount: 0 }
      row.revoked_at = new Date()
      return { matchedCount: 1 }
    },
  },
})
mock.module('../models/CodicAuthHandoff.js', {
  defaultExport: {
    create: async value => {
      const row = { ...value, _id: randomBytes(12).toString('hex') }
      handoffRows.set(row.ticket_hash, row)
      return row
    },
    findOne: filter => ({
      lean: async () => {
        const row = handoffRows.get(filter.ticket_hash)
        return row && row.expires_at > filter.expires_at.$gt ? row : null
      },
    }),
    findOneAndDelete: filter => ({
      lean: async () => {
        const row = handoffRows.get(filter.ticket_hash)
        if (!row || row._id !== filter._id || row.challenge !== filter.challenge || row.expires_at <= filter.expires_at.$gt) return null
        handoffRows.delete(filter.ticket_hash)
        return row
      },
    }),
  },
})
const sharedRateLimitRows = new Map()
mock.module('../services/CodicRateLimitStore.js', {
  namedExports: {
    CodicRateLimitStore: class {
      constructor({ prefix }) { this.prefix = prefix; this.windowMs = 60_000 }
      init(options) { this.windowMs = options.windowMs }
      async increment(key) {
        const id = `${this.prefix}:${key}`
        const now = Date.now()
        const bucket = sharedRateLimitRows.get(id)
        const next = !bucket || bucket.resetTime <= now
          ? { totalHits: 1, resetTime: now + this.windowMs }
          : { totalHits: bucket.totalHits + 1, resetTime: bucket.resetTime }
        sharedRateLimitRows.set(id, next)
        return { totalHits: next.totalHits, resetTime: new Date(next.resetTime) }
      }
      async decrement(key) {
        const id = `${this.prefix}:${key}`
        const bucket = sharedRateLimitRows.get(id)
        if (bucket) bucket.totalHits = Math.max(0, bucket.totalHits - 1)
      }
      async resetKey(key) { sharedRateLimitRows.delete(`${this.prefix}:${key}`) }
      async resetAll() {}
      shutdown() {}
    },
  },
})
mock.module('../services/llm/gateway.js', {
  namedExports: {
    llmGateway: {
      async *complete(options) {
        providerCalls.push(options)
        providerClosed = false
        try {
          if (providerMode === 'error') {
            yield { type: 'error', content: 'upstream secret must not be forwarded' }
            return
          }
          if (providerMode === 'wait') {
            await new Promise(resolve => options.signal.addEventListener('abort', resolve, { once: true }))
            return
          }
          if (providerMode === 'unrequested-tool') {
            yield { type: 'tool_calls_delta', tool_calls: [{ index: 0, id: 'call-2', type: 'function', function: { name: 'shell_exec', arguments: '{}' } }] }
            yield { type: 'finish', finish_reason: 'tool_calls' }
            yield { type: 'done' }
            return
          }
          yield { type: 'info', content: 'Connected.', provider: 'openrouter', model: 'model-x' }
          yield { type: 'token', content: 'Hello' }
          yield { type: 'tool_calls_delta', tool_calls: [{ index: 0, id: 'call-1', type: 'function', function: { name: 'read_', arguments: '{"path":' } }] }
          yield { type: 'tool_calls_delta', tool_calls: [{ index: 0, type: 'function', function: { name: 'file', arguments: '"README.md"}' } }] }
          yield { type: 'finish', finish_reason: 'tool_calls' }
          if (providerMode === 'zero') yield {type:'usage',usage:{prompt_tokens:0,completion_tokens:0}}
          if (providerMode === 'partial') throw new Error('interrupted')
          if (providerMode === 'exact-usage') {
            yield { type: 'usage', usage: { prompt_tokens: 7, completion_tokens: 3 }, provider: 'openrouter', model: 'model-x' }
          }
          yield { type: 'done' }
        } finally {
          providerClosed = true
        }
      },
    },
  },
})

const { default: codicRouter } = await import('./codic.routes.js')
const app = express()
app.use(express.json({ limit: '10mb' }))
app.use('/codic', codicRouter)

const authorized = request => request.set('Authorization', 'Bearer codic-test')
const authorizedAsOtherUser = request => request.set('Authorization', 'Bearer other-user')
const authorizedForRateTest = request => request.set('Authorization', 'Bearer codic-rate-test')
const validTurn = {
  model: 'auto',
  messages: [{ role: 'user', content: 'Inspect this project.' }],
  tools: [{ type: 'function', function: { name: 'read_file', parameters: { type: 'object', properties: {} } } }],
}

test('Codic auth handoff encrypts website sessions and redeems each ticket once with its PKCE verifier', async () => {
  const previousKey = process.env.CODEVA_CODIC_HANDOFF_KEY
  process.env.CODEVA_CODIC_HANDOFF_KEY = Buffer.alloc(32, 7).toString('base64')
  try {
    const verifier = randomBytes(32).toString('base64url')
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    const refreshToken = 'refresh-token-fixture-long-enough'
    const issued = await authorized(request(app).post('/codic/auth-handoffs').send({ challenge, refreshToken })).expect(201)
    assert.match(issued.body.ticket, /^[A-Za-z0-9_-]{43}$/)
    const stored = [...handoffRows.values()].at(-1)
    assert.ok(stored.encrypted_session)
    assert.equal(stored.encrypted_session.includes('codic-test'), false)
    assert.equal(stored.encrypted_session.includes(refreshToken), false)
    await request(app).post('/codic/auth-handoffs/redeem').send({ ticket: issued.body.ticket, verifier: randomBytes(32).toString('base64url') }).expect(400)
    const redeemed = await request(app).post('/codic/auth-handoffs/redeem').send({ ticket: issued.body.ticket, verifier }).expect(200)
    assert.deepEqual(redeemed.body.session, { access_token: 'codic-test', refresh_token: refreshToken })
    assert.equal(redeemed.headers['cache-control'], 'no-store')
    await request(app).post('/codic/auth-handoffs/redeem').send({ ticket: issued.body.ticket, verifier }).expect(410)
    await request(app).post('/codic/auth-handoffs').send({ challenge, refreshToken }).expect(401)
  } finally {
    if (previousKey === undefined) delete process.env.CODEVA_CODIC_HANDOFF_KEY
    else process.env.CODEVA_CODIC_HANDOFF_KEY = previousKey
  }
})

test('free Codic turns debit once even with zero counters or an interrupted reply', async () => {
  plan = 'free'
  try {
    for (const mode of ['zero','partial']) {
      providerMode = mode
      const before = usageCalls.length
      const response = await authorized(request(app).post('/codic/turns').send({...validTurn,model:'codeva/arjun'})).expect(200)
      assert.equal(usageCalls.length, before+1)
      assert.ok(usageCalls.at(-1)[2] > 0 && usageCalls.at(-1)[3] > 0)
      if (mode === 'zero') assert.match(response.text, /"estimated":true/)
    }
  } finally {
    plan = 'pro'
    providerMode = 'success'
  }
})

test('Codic model catalog is authenticated and marks plan-locked models', async () => {
  await request(app).get('/codic/models').expect(401)
  plan = 'free'
  const free = await authorized(request(app).get('/codic/models')).expect(200)
  assert.equal(free.body.plan, 'free')
  assert.equal(free.body.models.find(model => model.id === 'auto').locked, false)
  assert.equal(free.body.models.find(model => model.id === 'codeva/madhav').locked, true)
  assert.equal(free.body.limits.monthlyTokens.limit, 500_000)
  assert.equal(free.body.limits.monthlyTokens.remaining, 500_000)
  const before = providerCalls.length
  await authorized(request(app).post('/codic/turns').send({ ...validTurn, model: 'codeva/madhav' })).expect(403)
  assert.equal(providerCalls.length, before)
  plan = 'pro'
  const pro = await authorized(request(app).get('/codic/models')).expect(200)
  assert.equal(pro.body.models.find(model => model.id === 'codeva/madhav').locked, false)
})

test('Codic device listing requires authentication', async () => {
  await request(app).get('/codic/devices').expect(401)
})

test('Codic devices register idempotently and can only be revoked by their owner', async () => {
  const deviceId = '8ecfdac0-7589-4dc1-9d14-2df3a0f82d7a'
  const registered = await request(app).post('/codic/devices').set('Authorization', 'Bearer ' + deviceToken).send({
    deviceId, platform: 'windows', appVersion: '0.1.0', displayName: 'Development PC',
  }).expect(200)
  assert.equal(registered.body.device.device_id, deviceId)
  assert.equal(registered.body.device.platform, 'windows')
  assert.equal(registered.body.device.token, undefined)
  await authorizedAsOtherUser(request(app).delete(`/codic/devices/${deviceId}`)).expect(404)
  await authorized(request(app).post('/codic/devices').send({ deviceId, platform: 'bad-os', appVersion: '0.1.0' })).expect(400)
  await authorized(request(app).post('/codic/devices').send({ deviceId, platform: 'windows', appVersion: '0.1' })).expect(400)
  await authorized(request(app).delete(`/codic/devices/${deviceId}`)).expect(200, { revoked: true, deviceId })
  await authorized(request(app).delete(`/codic/devices/${deviceId}`)).expect(404)
  await authorized(request(app).delete('/codic/devices/not-a-uuid')).expect(400)
})

test('Codic turn validates input before gateway calls and rejects unknown models', async () => {
  const before = providerCalls.length
  await request(app).post('/codic/turns').send(validTurn).expect(401)
  await authorized(request(app).post('/codic/turns').send({ messages: [] })).expect(400)
  await authorized(request(app).post('/codic/turns').send({ messages: validTurn.messages, tool_choice: 'required' })).expect(400)
  await authorized(request(app).post('/codic/turns').send({ ...validTurn, model: 'dossier/frontier' })).expect(400)
  await authorized(request(app).post('/codic/turns').send({
    ...validTurn,
    tool_choice: { type: 'function', function: { name: 'missing' } },
  })).expect(400)
  assert.equal(providerCalls.length, before)
})

const inlinePng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
const inlineWebp = 'data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA'
const imagePart = url => ({ type: 'image_url', image_url: { url } })
const textPart = text => ({ type: 'text', text })
const withMessages = (...messages) => authorized(request(app).post('/codic/turns').send({ ...validTurn, messages }))
const user = content => ({ role: 'user', content })

test('inline images retain order and metadata through Codic without echoing attachment bytes', async () => {
  const parts = [textPart('Review this.'), imagePart(inlinePng), textPart('Compare.'), imagePart(inlineWebp)]
  const response = await withMessages(user(parts)).expect(200)
  assert.deepEqual(providerCalls.at(-1).messages[0].content, parts)
  assert.doesNotMatch(response.text, /base64|iVBORw0KGgo/)
  assert.ok(usageCalls.at(-1)[2] >= 512)
  await withMessages(user([imagePart(inlinePng)])).expect(200)
  await withMessages(user(`![screen](${inlinePng})`)).expect(200)
  assert.deepEqual(providerCalls.at(-1).messages[0].content, [imagePart(inlinePng)])
})

test('inline image validation applies per turn, only to user parts, before the provider call', async () => {
  const before = providerCalls.length
  for (const url of [
    'https://example.test/photo.jpg', 'file:///photo.jpg', 'data:image/svg+xml;base64,AAAA',
    'data:image/png;base64,ZmFrZQ==', inlinePng.replace('png', 'jpeg'),
    inlineWebp.replace('UklG', 'QUJD'), inlinePng.slice(0, -4), inlinePng.slice(0, -1),
    inlinePng.replace('iVBOR', 'iV_OR'), inlinePng.replace('YII=', 'YIJ='),
  ]) {
    const response = await withMessages(user([imagePart(url)])).expect(400)
    assert.ok(!response.text.includes(url))
  }
  for (const role of ['system', 'assistant', 'tool']) {
    await withMessages({ role, content: [imagePart(inlinePng)] }).expect(400)
  }
  await withMessages(user([textPart(' ')])).expect(400)
  await withMessages(user([textPart('a'.repeat(120_000)), imagePart(inlinePng)]), user('b'.repeat(120_001))).expect(400)
  await withMessages(user([imagePart(inlinePng), imagePart(inlinePng)]),
    user(`![a](${inlinePng}) ![b](${inlinePng})`)).expect(400)
  assert.equal(providerCalls.length, before)
})

test('three 2 MiB images fit the production JSON limit and a single extra byte is rejected', async () => {
  // Use JPEG signatures and a synthetic body so the boundary test stays small on disk.
  const jpeg = length => {
    const bytes = Buffer.alloc(length)
    bytes.set([0xff, 0xd8, 0xff, 0xe0])
    bytes.set([0xff, 0xd9], length - 2)
    return imagePart('data:image/jpeg;base64,' + bytes.toString('base64'))
  }
  const limit = 2 * 1024 * 1024
  const image = jpeg(limit)
  await withMessages(user([image, image, image, textPart('a'.repeat(240_000))])).expect(200)
  const before = providerCalls.length
  await withMessages(user([jpeg(limit + 1)])).expect(400)
  assert.equal(providerCalls.length, before)
})

test('Codic SSE normalizes text and assembled tool calls and labels estimated usage', async () => {
  quota = { monthly_token_limit: 500_000, tokens_used_this_month: 0, resets_at: null }
  providerMode = 'success'
  const response = await authorized(request(app).post('/codic/turns').send({ ...validTurn, system: 'Be concise.' })).expect(200)
  const events = response.text.split('\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)))
  assert.ok(events.some(event => event.type === 'text' && event.text === 'Hello'))
  assert.ok(events.some(event => event.type === 'tool_call' && event.toolCall.id === 'call-1' && event.toolCall.name === 'read_file' && event.toolCall.input.path === 'README.md'))
  assert.ok(events.some(event => event.type === 'usage' && event.estimated === true && event.source === 'character_count'))
  assert.ok(events.some(event => event.type === 'done' && event.reason === 'tool_calls'))
  assert.equal(providerCalls.at(-1).plan, 'pro')
  assert.equal(providerCalls.at(-1).wantMeta, true)
  assert.equal(providerCalls.at(-1).messages[0]._skip_inject, true)
  assert.equal(providerCalls.at(-1).tools[0].function.name, 'read_file')
  assert.equal(usageCalls.at(-1)[1], 'openrouter')
})

test('Codic forwards a validated reasoning effort to the model gateway', async () => {
  const response = await authorized(request(app).post('/codic/turns').send({ ...validTurn, effort: 'high' })).expect(200)
  assert.equal(providerCalls.at(-1).effort, 'high')
  const invalid = await authorized(request(app).post('/codic/turns').send({ ...validTurn, effort: 'maximum' })).expect(400)
  assert.match(invalid.body.error, /low.*medium.*high/)
})

test('Codic forwards provider usage when the gateway supplies exact counts', async () => {
  providerMode = 'exact-usage'
  const response = await authorized(request(app).post('/codic/turns').send(validTurn)).expect(200)
  const events = response.text.split('\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)))
  assert.ok(events.some(event => event.type === 'usage' && event.inputTokens === 7 && event.outputTokens === 3 && event.estimated === false))
  assert.equal(usageCalls.at(-1)[2], 7)
  assert.equal(usageCalls.at(-1)[3], 3)
  assert.equal(usageCalls.at(-1)[6].source, 'codic')
  providerMode = 'success'
})

test('Codic rejects tool calls that were not declared by the client', async () => {
  providerMode = 'unrequested-tool'
  const response = await authorized(request(app).post('/codic/turns').send(validTurn)).expect(200)
  const events = response.text.split('\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)))
  assert.equal(events.some(event => event.type === 'tool_call'), false)
  assert.ok(events.some(event => event.type === 'error' && event.error.code === 'INVALID_TOOL_CALL'))
  assert.ok(events.some(event => event.type === 'done' && event.reason === 'error'))
  providerMode = 'success'
})

test('Codic quota exhaustion prevents provider calls', async () => {
  quota = { monthly_token_limit: 10, tokens_used_this_month: 10, resets_at: null }
  const before = providerCalls.length
  const response = await authorized(request(app).post('/codic/turns').send(validTurn)).expect(429)
  assert.equal(response.body.quota.remaining, 0)
  assert.equal(providerCalls.length, before)
  quota = { monthly_token_limit: 500_000, tokens_used_this_month: 0, resets_at: null }
})

test('Codic turns enforce the authenticated user plan hourly request limit', async () => {
  providerMode = 'success'
  plan = 'free'
  quota = { monthly_token_limit: 500_000, tokens_used_this_month: 0, resets_at: null }
  const before = providerCalls.length

  const responses = await Promise.all(Array.from({ length: 51 }, () =>
    authorizedForRateTest(request(app).post('/codic/turns').send(validTurn)),
  ))

  assert.equal(responses.filter(response => response.status === 200).length, 50)
  const limited = responses.filter(response => response.status === 429)
  assert.equal(limited.length, 1)
  assert.equal(limited[0].body.code, 'CODIC_RATE_LIMITED')
  assert.equal(providerCalls.length - before, 50)
  plan = 'pro'
})

test('Codic provider failures are sanitized and disconnect cancels the gateway stream', async () => {
  providerMode = 'error'
  const failed = await authorized(request(app).post('/codic/turns').send(validTurn)).expect(200)
  assert.ok(failed.text.includes('PROVIDER_UNAVAILABLE'))
  assert.ok(!failed.text.includes('upstream secret'))

  providerMode = 'wait'
  providerClosed = false
  const server = await new Promise(resolve => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance))
  })
  try {
    const controller = new AbortController()
    const pending = fetch(`http://127.0.0.1:${server.address().port}/codic/turns`, {
      method: 'POST',
      headers: { Authorization: 'Bearer codic-test', 'Content-Type': 'application/json' },
      body: JSON.stringify(validTurn),
      signal: controller.signal,
    })
    const response = await pending
    assert.equal(response.status, 200)
    controller.abort()
    for (let index = 0; index < 100 && !providerClosed; index += 1) await new Promise(resolve => setTimeout(resolve, 10))
    assert.equal(providerClosed, true)
  } finally {
    providerMode = 'success'
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  }
})
