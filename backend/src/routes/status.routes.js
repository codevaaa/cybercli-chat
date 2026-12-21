import { Router } from 'express'
import mongoose from 'mongoose'
import { getPoolStats, getKey, hasKeys } from '../services/llm/keyPool.js'
import { requireAuth } from '../middleware/auth.js'
import { automaticBrowserModels, browserProviders, providerDefinitions, providerReadiness } from '../services/llm/browserProviders.js'
import { generationSnapshot } from '../services/llm/modelMetrics.js'
import { APINEX_MODELS, apinexId } from '../services/llm/apinex.js'
import { automaticStatus, canaryReports } from '../services/llm/providerCanary.js'

import { publicModels } from '../services/llm/publicModels.js'
import { configuredAlias } from '../services/llm/codevaRoutes.js'
import { readHistory } from '../services/llm/modelHistory.js'

const router = Router()

// ── Cache layer (60s TTL) ──────────────────────────────────────────────────────
let pendingCheck = null
let cachedResult = null
let cacheTimestamp = 0
const CACHE_TTL_MS = 60_000

const PROVIDER_CONFIGS = [
  ...providerDefinitions().map(({ provider, name, baseURL }) => ({
    name,
    type: 'OpenAI-compatible chat API',
    provider,
    pingUrl: provider === "cantrustai" ? `${baseURL}/agent/models` : `${baseURL.replace(/\/$/, '')}/models`,
    method: 'GET',
    headers: key => provider === "cantrustai" ? {} : ({ Authorization: `Bearer ${key}` }),
  })),
  {
    name: 'Council',
    type: 'Multi-provider synthesis layer',
    provider: 'council',
    pingUrl: null,
    method: null,
  },
]

// Provider model-list endpoints only prove that the endpoint is reachable. They
// do not prove that a Codic completion can be generated.
async function pingProvider(config) {
  // Use the key pool to get the current active key for this provider
  const key = config.provider === 'council' ? null : getKey(config.keyProvider || config.provider)

  // Council is a virtual layer
  if (config.provider === 'council') {
    return { status: 'unknown', availability: 'unverified', configured: null, verified: false, probe: 'not_run', latency: null, reason: 'completion_probe_not_implemented' }
  }

  if (!key && getPoolStats()[config.provider]?.inCooldown) {
    return { status: 'degraded', availability: 'unknown', configured: true, verified: false, probe: 'not_run', latency: null, reason: 'temporarily_unavailable' }
  }
  if (!key) {
    return { status: 'unknown', availability: 'not_configured', configured: false, verified: false, probe: 'not_run', latency: null, reason: 'no_api_key' }
  }

  const url = config.pingUrl
  const headers = config.headers ? config.headers(key) : {}

  const start = performance.now()
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 8000)

  try {
    const res = await fetch(url, {
      method: config.method || 'GET',
      headers,
      redirect: 'error',
      signal: controller.signal,
    })
    await res.body?.cancel()
    const latency = Math.round(performance.now() - start)

    if (res.ok || res.status === 200) {
      return { status: 'unknown', availability: 'unverified', configured: true, verified: false, probe: 'model_catalog_reachable', latency, reason: 'completion_not_tested' }
    }
    if (res.status === 429) {
      return { status: 'degraded', availability: 'unknown', configured: true, verified: false, probe: 'rate_limited', latency, reason: 'rate_limited' }
    }
    if (res.status === 401 || res.status === 403) {
      return { status: 'degraded', availability: 'unknown', configured: true, verified: false, probe: 'authentication_failed', latency, reason: 'auth_issue' }
    }
    return { status: 'unknown', availability: 'unknown', configured: true, verified: false, probe: 'http_error', latency, reason: `http_${res.status}` }
  } catch (err) {
    const latency = Math.round(performance.now() - start)
    if (err.name === 'AbortError') {
      return { status: 'unknown', availability: 'unknown', configured: true, verified: false, probe: 'timeout', latency, reason: 'timeout' }
    }
    return { status: 'unknown', availability: 'unknown', configured: true, verified: false, probe: 'network_error', latency, reason: 'network_error' }
  } finally {
    clearTimeout(timeout)
  }
}

// ── Check MongoDB health ────────────────────────────────────────────────────────
async function checkMongo() {
  const start = performance.now()
  try {
    const state = mongoose.connection.readyState
    // 0=disconnected, 1=connected, 2=connecting, 3=disconnecting
    if (state === 1) {
      await mongoose.connection.db.admin().ping({ timeoutMS: 5000 })
      const latency = Math.round(performance.now() - start)
      return { status: 'operational', latency }
    }
    return { status: 'down', latency: 0, reason: `state_${state}` }
  } catch (err) {
    return { status: 'down', latency: Math.round(performance.now() - start), reason: 'ping_failed' }
  }
}

// ── Check Supabase health ───────────────────────────────────────────────────────
async function checkSupabase() {
  const start = performance.now()
  const url = process.env.SUPABASE_URL
  if (!url) return { status: 'down', latency: 0, reason: 'no_url' }
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 5000)
  try {
    const res = await fetch(`${url}/rest/v1/`, {
      headers: {
        apikey: process.env.SUPABASE_SERVICE_KEY || '',
        Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY || ''}`,
      },
      redirect: 'error',
      signal: controller.signal,
    })
    await res.body?.cancel()
    const latency = Math.round(performance.now() - start)
    return { status: res.ok || res.status === 200 ? 'operational' : 'degraded', latency }
  } catch (err) {
    return { status: 'down', latency: Math.round(performance.now() - start), reason: err.name === 'AbortError' ? 'timeout' : 'network_error' }
  } finally {
    clearTimeout(timeout)
  }
}

// ── Compute overall status ─────────────────────────────────────────────────────
function computeOverall(infra) {
  // Provider probes only fetch model catalogs; without a completion probe,
  // provider health cannot make the overall AI service "operational".
  const allStatuses = [infra.mongodb.status, infra.supabase.status]
  const downCount = allStatuses.filter(s => s === 'down').length
  const degradedCount = allStatuses.filter(s => s === 'degraded').length

  if (downCount >= 2) return 'major_outage'
  if (downCount >= 1) return 'partial_outage'
  if (degradedCount >= 2) return 'degraded'
  if (degradedCount === 1) return 'degraded'
  return 'unknown'
}

// ── Main status endpoint ────────────────────────────────────────────────────────
async function checkStatus() {
  const [providerResults, mongoResult, supabaseResult] = await Promise.all([
    Promise.allSettled(PROVIDER_CONFIGS.map(async config => ({
      name: config.name,
      type: config.type,
      provider: config.provider,
      ...await pingProvider(config),
    }))),
    checkMongo(),
    checkSupabase(),
  ])

  const clusters = providerResults.map((r) => {
    if (r.status === 'fulfilled') return r.value
    return {
      name: 'Unknown',
      type: 'Unknown',
      provider: 'unknown',
      status: 'unknown',
      availability: 'unknown',
      configured: null,
      verified: false,
      probe: 'error',
      latency: null,
      reason: 'promise_rejected',
    }
  })

  const infrastructure = {
    mongodb: mongoResult,
    supabase: supabaseResult,
    api: { status: 'operational', uptime: process.uptime() },
  }

  const overall = computeOverall(infrastructure)

  const automaticCount = automaticBrowserModels().length
  const result = {
    overall,
    routing: { automaticCount, automatic: automaticStatus(automaticCount) },
    // Keep this legacy field for clients, but do not claim a synthetic SLA.
    sla90Day: null,
    timestamp: new Date().toISOString(),
    availability: 'unverified',
    verification: {
      codicCompletion: 'not_checked',
      providerProbe: 'model_catalog_only',
      historicalUptime: 'not_available',
      incidentHistory: 'not_tracked',
    },
    clusters,
    infrastructure,
    incidents: null,
    incidentsAvailable: false,
  }

  // Cache the result
  cachedResult = result
  cacheTimestamp = Date.now()

  return result
}

router.get('/', async (req, res) => {
  if (cachedResult && Date.now() - cacheTimestamp < CACHE_TTL_MS) {
    return res.json(cachedResult)
  }

  // Share the first refresh after expiry across callers, including during cold starts.
  try {
    pendingCheck ??= checkStatus().finally(() => { pendingCheck = null })
    return res.json(await pendingCheck)
  } catch {
    return res.status(500).json({
      overall: 'unknown',
      error: 'Failed to check system status',
      timestamp: new Date().toISOString(),
    })
  }
})

// No outbound probes on dashboard refresh. Only public models from /models
// are eligible, never local routes, internal aliases or client credentials.
function publicCatalog() {
  const catalog = browserProviders().filter(route => route.configured)
  if (hasKeys('apinex')) {
    for (const model of APINEX_MODELS) {
      catalog.push({ id: apinexId(model), provider: 'apinex', name: 'APINex', model })
    }
  }
  return catalog
}

// Keep aggregation keyed by the actual route. Only aliases cross the public boundary.
function publicStats(result) {
  const routes = browserProviders()
  const aliases = new Map()
  for (const item of publicModels) {
    const route = configuredAlias(item.id, routes)
    if (!route) continue
    if (!aliases.has(route)) aliases.set(route, [])
    aliases.get(route).push(item)
  }
  return { ...result, models: result.models.flatMap(row => {
    const group = aliases.get(row.id)
    if (!group) return []
    // One physical stream is counted once even when several public names share it.
    const alias = group[0]
    const shared = group.filter(m => process.env['CODEVA_' + m.name.toUpperCase() + '_ROUTE'] === row.id)
    return [{ ...row, id: alias.id, model: shared.length > 1 ? shared.map(m => m.name).join(' / ') : alias.name,
      provider: 'Codeva' }]
  }) }
}

router.get('/models', (req, res) => {
  const snapshot = generationSnapshot(publicCatalog())
  const automaticCount = snapshot.models.filter(item => item.automatic).length
  res.set('Cache-Control', 'no-store')
  res.json({ ...publicStats(snapshot), routing: { automaticCount, automatic: automaticStatus(automaticCount) } })
})

const requireStatusAdmin = (req, res, next) => {
  const adminIds = (process.env.ADMIN_USER_IDS || '').split(',').map(value => value.trim()).filter(Boolean)
  if (req.user?.viaApiKey || !req.user?.id || !adminIds.includes(req.user.id)) {
    return res.status(403).json({ error: 'Admin access required' })
  }
  return next()
}

const historyCache = new Map()
function history(admin) {
  return async (req, res) => {
    res.set('Cache-Control', 'no-store')
    const range = req.query.range ?? '24h'
    if (!['24h', '7d'].includes(range)) return res.status(400).json({ error: 'Invalid time range' })
    const catalog = publicCatalog()
    const key = (admin ? 'admin/' : 'public/') + range
    const version = JSON.stringify(catalog.map(r => [r.id,r.model]))
    try {
      let cached = historyCache.get(key)
      if (cached?.version !== version || cached.until < Date.now()) {
        cached = { version, until: Date.now() + 60000, result: readHistory(catalog, range, admin) }
        historyCache.set(key, cached)
      }
      const result = await cached.result
      if (result) return res.json(admin ? result : publicStats(result))
    } catch { /* Do not expose database errors. */ }
    res.status(503).json({ error: 'Model history unavailable' })
  }
}
router.get('/models/history', history(false))
router.get('/costs', requireAuth, requireStatusAdmin, history(true))

// Retain the legacy operator route while keeping provider key counts and
// activity data out of the public status API.
router.get('/keys', requireAuth, requireStatusAdmin, (req, res) => {
  res.set('Cache-Control', 'no-store')
  res.json({ pool: getPoolStats(), canaries: canaryReports(), readiness: providerReadiness(), timestamp: new Date().toISOString() })
})

export default router
