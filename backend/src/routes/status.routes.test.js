import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import request from 'supertest'
import { startProviderCanaries } from '../services/llm/providerCanary.js'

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
    getPoolStats: () => poolStats,
  },
})

process.env.ADMIN_USER_IDS = 'status-admin'
process.env.SUPABASE_URL = 'https://supabase.example.test'
process.env.SUPABASE_SERVICE_KEY = 'test-service-key'

const { default: statusRouter } = await import('./status.routes.js')
const app = express()
app.use('/status', statusRouter)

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

test('public status reports withheld routing without exposing or triggering generation checks', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.now() })
  t.mock.method(globalThis, 'fetch', async () => new Response('{}'))
  process.env.LLM_CANARY_ROUTES = 'seek100/default'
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
  assert.equal(calls, 3)
})
