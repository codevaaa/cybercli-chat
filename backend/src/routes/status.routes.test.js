import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import request from 'supertest'
import { startProviderCanaries } from '../services/llm/providerCanary.js'
import { providerDefinitions } from '../services/llm/browserProviders.js'
import { beginGeneration } from '../services/llm/modelMetrics.js'

// Isolate the catalog from the operator's shell. Node runs each test file in a
// separate process. Do not initialize provider clients or load credential files.
for (const { provider } of providerDefinitions()) {
  for (const name of Object.keys(process.env)) {
    if (name.startsWith(provider.toUpperCase() + '_')) delete process.env[name]
  }
}

const providerKeys = new Map([
  ['openrouter', 'test-openrouter-key'],
  ['seek100', 'test-seek100-key'],
  ['freemodel', 'test-freemodel-key'],
  ['gemini', 'test-gemini-key'],
])
const poolStats = {
  openrouter: { total: 1, available: 1, inCooldown: 0, totalSuccess: 2, totalFailure: 0 },
}

mock.module('../middleware/auth.js', {
  namedExports: {
    requireAuth(req, res, next) {
      const token = req.headers.authorization?.replace(/^Bearer\s+/i, '')
      if (!token) return res.status(401).json({ error: 'Missing authorization header' })
      req.user = {
        id: token === 'admin-session' || token === 'admin-api-key' ? 'status-admin' : 'ordinary-user',
        ...(token === 'admin-api-key' ? { viaApiKey: true } : {}),
      }
      return next()
    },
  },
})
mock.module('mongoose', {
  defaultExport: {
    connection: {
      readyState: 1,
      db: { admin: () => ({ ping: async () => ({ ok: 1 }) }) },
    },
  },
})
mock.module('../services/llm/keyPool.js', {
  namedExports: {
    getKey: provider => providerKeys.get(provider) || null,
    hasKeys: provider => providerKeys.has(provider),
    getPoolStats: () => poolStats,
  },
})

process.env.ADMIN_USER_IDS = 'status-admin'
process.env.SUPABASE_URL = 'https://supabase.example.test'
process.env.SUPABASE_SERVICE_KEY = 'test-service-key'

const { default: statusRouter } = await import('./status.routes.js')
const app = express()
app.use('/status', statusRouter)

test('model traffic is observed locally and projected onto configured public models only', async t => {
  const fetches = t.mock.method(globalThis, 'fetch', async () => new Response('{}'))
  const empty = await request(app).get('/status/models').expect(200)
  assert.deepEqual(empty.body.models, [])
  assert.equal(empty.body.totals.latencyMs, null)
  process.env.SEEK100_API_KEY = 'test-credential'
  t.after(() => { delete process.env.SEEK100_API_KEY })
  beginGeneration('seek100', 'deepseek-v4.1-flash-free')(true)
  beginGeneration('seek100', 'private-model')(true)
  const response = await request(app).get('/status/models').expect(200)
  assert.equal(response.headers['cache-control'], 'no-store')
  assert.equal(response.body.models.length, 1)
  assert.equal(response.body.models[0].rpm, 1)
  assert.equal(response.body.models[0].id, 'codeva/abhimanyu')
  process.env.CODEVA_ABHIMANYU_ROUTE = process.env.CODEVA_ARJUN_ROUTE = 'seek100/default'
  try {
    const shared = await request(app).get('/status/models').expect(200)
    assert.equal(shared.body.models.length, 1)
    assert.equal(shared.body.models[0].model, 'Abhimanyu / Arjun')
    assert.equal(shared.body.totals.completed, response.body.totals.completed)
  } finally {
    delete process.env.CODEVA_ABHIMANYU_ROUTE
    delete process.env.CODEVA_ARJUN_ROUTE
  }
  assert.doesNotMatch(response.text,/deepseek|seek100/i)
  assert.equal(response.body.totals.completed, 1)
  assert.equal(response.body.routing.automatic, 'configured')
  assert.doesNotMatch(response.text, /private-model|test-credential|API_KEY|https:/)
  assert.equal(fetches.mock.callCount(), 0)
})

test('public status distinguishes provider configuration from completion availability', async () => {
  const originalFetch = globalThis.fetch
  let fetches = 0
  globalThis.fetch = async (input,options) => {
    assert.equal(options.redirect,'error')
    fetches++
    const url = String(input)
    if (url.includes('openrouter.ai')) return new Response('{}', { status: 200 })
    if (url.includes('100milionseek.top')) return new Response('{}', { status: 200 })
    if (url.includes('freemodel.in')) return new Response('{}', { status: 429 })
    if (url.includes('generativelanguage.googleapis.com')) return new Response('{}', { status: 401 })
    if (url.includes('supabase.example.test')) return new Response('{}', { status: 200 })
    throw new Error('Unexpected test URL')
  }

  try {
    const [response,second] = await Promise.all([1,2].map(()=>request(app).get('/status').expect(200)))
    assert.deepEqual(second.body,response.body)
    assert.equal(fetches,5)
    assert.equal(response.body.overall, 'unknown')
    assert.equal(response.body.availability, 'unverified')
    assert.equal('readiness' in response.body, false)
    assert.deepEqual(response.body.routing, {automaticCount: 0, automatic: 'unconfigured'})
    assert.deepEqual(response.body.verification, {
      codicCompletion: 'not_checked',
      providerProbe: 'model_catalog_only',
      historicalUptime: 'not_available',
      incidentHistory: 'not_tracked',
    })
    assert.equal(response.body.sla90Day, null)
    assert.equal(response.body.incidents, null)
    assert.equal(response.body.incidentsAvailable, false)

    const openrouter = response.body.clusters.find(cluster => cluster.provider === 'openrouter')
    assert.deepEqual({
      status: openrouter.status,
      availability: openrouter.availability,
      configured: openrouter.configured,
      verified: openrouter.verified,
      probe: openrouter.probe,
      reason: openrouter.reason,
    }, {
      status: 'unknown',
      availability: 'unverified',
      configured: true,
      verified: false,
      probe: 'model_catalog_reachable',
      reason: 'completion_not_tested',
    })
    assert.equal('uptime' in openrouter, false)
    assert.equal('load' in openrouter, false)

    const seek = response.body.clusters.find(cluster => cluster.provider === 'seek100')
    assert.equal(seek.availability, 'unverified')
    assert.equal(seek.probe, 'model_catalog_reachable')

    const freemodel = response.body.clusters.find(cluster => cluster.provider === 'freemodel')
    assert.equal(freemodel.availability, 'unknown')
    assert.equal(freemodel.probe, 'rate_limited')

    const unconfigured = response.body.clusters.find(cluster => cluster.provider === 'unorouter')
    assert.equal(unconfigured.status, 'unknown')
    assert.equal(unconfigured.availability, 'not_configured')
    assert.equal(unconfigured.configured, false)
    assert.equal(unconfigured.verified, false)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('provider key-pool inventory requires an admin website session', async () => {
  await request(app).get('/status/keys').expect(401)
  await request(app).get('/status/keys').set('Authorization', 'Bearer ordinary-session').expect(403)
  await request(app).get('/status/keys').set('Authorization', 'Bearer admin-api-key').expect(403)

  const response = await request(app).get('/status/keys').set('Authorization', 'Bearer admin-session').expect(200)
  assert.deepEqual(response.body.pool, poolStats)
  assert.deepEqual(response.body.canaries, [])
  assert.equal(response.headers['cache-control'], 'no-store')
})

test('admin readiness explains automatic routing and never returns model inputs or rotates a key', async t => {
  const config = {
    FREEMODEL_API_KEY1: 'test-credential', FREEMODEL_MODELS: 'private-extra|free|tools',
    CROWLLM_API_KEY50: 'test-credential', CROWLLM_MODEL: 'bad model value',
    CANTRUSTAI_API_KEY: 'test-credential', CANTRUSTAI_MODEL: 'private-model', CANTRUSTAI_TIER: 'free',
    CANTRUSTAI_AUTOMATIC: 'true', CANTRUSTAI_SUPPORTS_TOOLS: 'true',
    GROQ_API_KEY: 'test-credential', GROQ_MODEL: 'manual', GROQ_TIER: 'free',
    RADOX_API_KEY: 'test-credential', RADOX_MODEL: 'private-premium', RADOX_AUTOMATIC: 'true',
    GEMINI_API_KEY: 'test-credential', GEMINI_MODEL: 'duplicate', GEMINI_TIER: 'premium',
    OPENROUTER_API_KEY: 'test-credential', OPENROUTER_MODEL: 'duplicate', OPENROUTER_TIER: 'free', OPENROUTER_AUTOMATIC: 'true',
  }
  Object.assign(process.env, config)
  t.after(() => { for (const key of Object.keys(config)) delete process.env[key] })
  const keyReads = t.mock.method(providerKeys, 'get')
  const fetches = t.mock.method(globalThis, 'fetch', async () => { throw new Error('Unexpected request') })
  const response = await request(app).get('/status/keys').set('Authorization', 'Bearer admin-session').expect(200)
  assert.equal(keyReads.mock.callCount(), 0)
  assert.equal(fetches.mock.callCount(), 0)
  assert.doesNotMatch(response.text, /test-credential|private-|bad model value|_API_KEY|https:/)
  const rows = response.body.readiness
  assert.equal(rows.length, providerDefinitions().length)
  const row = provider => rows.find(entry => entry.provider === provider)
  assert.equal(row('seek100').reason, 'missing_credential')
  assert.equal(row('freemodel').reason, 'missing_model')
  assert.equal(row('freemodel').additionalManualModels, 1)
  assert.equal(row('freemodel').additionalToolModels, 1)
  assert.equal(row('crowllm').reason, 'invalid_model')
  assert.equal(row('groq').reason, 'manual_only')
  assert.equal(row('groq').toolsAllowed, true)
  assert.equal(row('radox').reason, 'non_free_tier')
  assert.equal(row('openrouter').reason, 'conflicting_tier')
  assert.deepEqual(rows.filter(r => r.automatic), [{
    provider: 'cantrustai', hasCredential: true, modelState: 'valid', tier: 'free',
    automatic: true, reason: 'automatic', toolsAllowed: true, additionalManualModels: 0, additionalToolModels: 0,
  }])
})

test('public status reports withheld routing without exposing or triggering generation checks', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.now() })
  t.mock.method(globalThis, 'fetch', async () => new Response('{}'))
  Object.assign(process.env, { LLM_CANARY_ROUTES: 'seek100/default', SEEK100_API_KEY: 'fixture-only',
    SEEK100_MODEL: 'synthetic-only', SEEK100_TIER: 'free', SEEK100_AUTOMATIC: 'true' })
  const route = { id: 'seek100/default', model: 'synthetic-only', provider: 'seek100', configured: true, tier: 'free', automatic: true }
  let calls = 0
  const stop = startProviderCanaries([route], () => {
    calls++
    return null
  })
  t.after(stop)
  for (let i = 0; i < 2; i++) {
    await Promise.resolve()
    t.mock.timers.tick(6 * 60 * 60 * 1000)
  }
  const status = await request(app).get('/status').expect(200)
  assert.equal(status.body.routing.automatic, 'unavailable')
  assert.ok(!JSON.stringify(status.body).includes('synthetic-only'))
  const admin = await request(app).get('/status/keys').set('Authorization', 'Bearer admin-session').expect(200)
  assert.equal(admin.body.canaries[0].model, 'synthetic-only')
  assert.equal(admin.body.canaries[0].withheld, true)
  assert.equal(admin.body.readiness.find(r => r.provider === 'seek100').reason, 'withheld')
  assert.equal(calls, 3)
})

test('historical queries accept bounded windows and protect billing totals', async () => {
  process.env.ADMIN_USER_IDS = 'status-admin'
  await request(app).get('/status/models/history?range=all').expect(400)
  await request(app).get('/status/models/history').expect(503)
  await request(app).get('/status/costs').expect(401)
  await request(app).get('/status/costs').set('Authorization','Bearer admin-api-key').expect(403)
  await request(app).get('/status/costs').set('Authorization','Bearer admin-session').expect(503)
})
