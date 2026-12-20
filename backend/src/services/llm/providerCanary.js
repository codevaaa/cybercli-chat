// One bounded observation per opted-in route in this API process. Never retain
// provider responses, exception messages, credentials or chat traffic.
import { verifyChatRoute } from './routeProbe.js'

const latest = new Map()
const verifiedRoutes = () => new Set((process.env.LLM_TOOL_CANARY_ROUTES || '').split(',').map(id => id.trim()))
const intervalMs = 6 * 60 * 60 * 1000
const failureLimit = 3

export function toolProbePassed({ id, model }) {
  const result = latest.get(id)
  return result?.model === model && result?.tools === true
}

export function automaticWithheld({ id, model }) {
  const result = latest.get(id)
  if (verifiedRoutes().has(id)) return !toolProbePassed({ id, model })
  return result?.model === model && result?.withheld === true
}

export function automaticStatus(count) {
  if (count > 0) return 'configured'
  for (const report of latest.values()) if (report.withheld) return 'unavailable'
  return 'unconfigured'
}

export function canaryReports() {
  return Array.from(latest.values(), report => ({ ...report }))
}

async function probe({ id, provider, model }, getProviderClient) {
  const start = performance.now()
  let outcome = 'unavailable'
  const verifyTools = verifiedRoutes().has(id)
  try {
    // Use the configured provider directly. The chat gateway can add prompts,
    // retry or select a different model, invalidating the cost and health check.
    const connection = getProviderClient(provider)
    if (connection && verifyTools) {
      outcome = (await verifyChatRoute(connection.client, model)).outcome
    } else if (connection) {
      const response = await connection.client.chat.completions.create({
        model,
        messages: [{ role: 'user', content: 'Reply only with OK.' }],
        max_tokens: 8,
        stream: false,
      }, { maxRetries: 0, timeout: 10000 })
      const text = response?.choices?.[0]?.message?.content
      outcome = typeof text === 'string' && text.trim() ? 'ok' : 'empty'
    }
  } catch {
    outcome = 'failed'
  }
  const previous = latest.get(id)
  const failures = previous?.model === model ? previous.failures : 0
  const consecutive = outcome === 'ok' ? 0 : failures + 1
  latest.set(id, {
    id, model, outcome, latencyMs: Math.round(performance.now() - start),
    checkedAt: new Date().toISOString(), failures: consecutive, withheld: verifyTools ? outcome !== 'ok' : consecutive >= failureLimit,
    ...(verifyTools && { tools: outcome === 'ok' }),
  })
}

export function startProviderCanaries(routes, getProviderClient) {
  const enabled = new Set((process.env.LLM_CANARY_ROUTES || '').split(',').map(id => id.trim()))
  for (const id of verifiedRoutes()) enabled.add(id)
  // Capture the eligible catalog once at startup so a withheld route can
  // recover on a later check. Public requests never trigger a generation.
  const targets = routes.filter(route => route.configured && route.automatic &&
    route.tier === 'free' && enabled.has(route.id))
  if (!targets.length) return

  let checking = false
  async function check() {
    if (checking) return
    checking = true
    try {
      for (const route of targets) await probe(route, getProviderClient)
    } catch {
      console.warn('Provider canary check could not finish')
    } finally {
      checking = false
    }
  }
  void check()
  const timer = setInterval(check, intervalMs)
  timer.unref()
  return () => clearInterval(timer)
}
