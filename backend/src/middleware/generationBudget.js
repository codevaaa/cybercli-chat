import { getPlan } from '../config/plans.js'
import UsageAnalytics from '../models/UsageAnalytics.js'
import { CodicRateLimitStore } from '../services/CodicRateLimitStore.js'
import { checkQuota, estimateTokens } from '../services/coder/turnCore.js'
import { publicId } from '../services/llm/publicModels.js'

export const webTurns = new CodicRateLimitStore({ prefix: 'web-turn' })
webTurns.init({ windowMs: 3600000 })

// Limit in-flight work before starting upstream requests. Mongo holds the
// durable hourly and monthly counters, the process owns its own capacity.
const active = new Map()
let total = 0
const capacity = Math.min(512, Math.max(1, Number(process.env.WEB_MAX_IN_FLIGHT) || 48))

export async function generationBudget(req, res, next) {
  const plan = getPlan(req.user?.plan)
  const user = req.user?.id
  const key = user ? 'user:' + user : 'guest:' + req.ip
  const body = req.body || {}
  const messages = body.messages ?? (Array.isArray(body.tasks)
    ? body.tasks.map(t => ({ content: [t?.prompt,t?.system].filter(x => typeof x === 'string').join(' ') }))
    : [])
  if (!Array.isArray(messages) || !messages.length || messages.length > 256 ||
      messages.some(m => !m || typeof m !== 'object' || Array.isArray(m) ||
        (Array.isArray(m.content) && m.content.some(p => !p || typeof p !== 'object' ||
          (p.text != null && typeof p.text !== 'string')))) ||
      (body.system != null && typeof body.system !== 'string') ||
      (body.max_tokens != null && (!Number.isSafeInteger(body.max_tokens) || body.max_tokens < 1 || body.max_tokens > 32768))) {
    return res.status(400).json({ error: 'Invalid generation request.' })
  }
  const copies = req.path.endsWith('/compare') ? (Array.isArray(body.models) ? body.models.length : 3) : 1
  const input = estimateTokens(messages, body.tools) + Math.ceil((body.system?.length || 0) / 4)
  if (input >= plan.contextWindowCap) return res.status(413).json({ error: 'Shorten the conversation to fit your plan.' })
  if (total >= capacity || (active.get(key) || 0) >= plan.maxParallelAgents) {
    return res.set('Retry-After','2').status(429).json({ error: 'Too many active responses. Please retry shortly.' })
  }
  active.set(key,(active.get(key) || 0) + 1)
  total++
  let finished = false
  let ledger
  let tokensIn = 0, tokensOut = 0, chars = 0
  const start = Date.now()
  async function finish() {
    if (finished) return
    finished = true
    try {
      if (ledger && (chars || tokensOut)) {
        await ledger.trackUsage(publicId(body.model) || 'auto', 'Codeva', tokensIn || input,
          tokensOut || Math.ceil(chars / 4), 0, Date.now()-start)
      }
    } catch {
      console.error('Could not persist generation usage')
    } finally {
      total--
      const remaining = active.get(key) - 1
      if (remaining) active.set(key,remaining)
      else active.delete(key)
    }
  }
  res.once('finish',finish)
  res.once('close',finish)
  try {
    const [bucket, analytics] = await Promise.all([
      webTurns.increment(key), user ? UsageAnalytics.getOrCreate(user,plan.id) : null,
    ])
    if (finished || res.destroyed) return
    ledger = analytics
    if (bucket.totalHits > plan.requestsPerHour) {
      const retry = Math.max(1,Math.ceil((bucket.resetTime - Date.now()) / 1000))
      return res.set('Retry-After',String(retry)).status(429).json({ error: 'Hourly request limit reached.', retryAfter:retry })
    }
    const quota = checkQuota(ledger,(input+1)*copies-1)
    if (!quota.ok) return res.status(429).json({ error: 'Monthly token allowance reached.', resetsAt: quota.resetsAt })
    res.locals.budget = {
      maxTokens: Math.min(32768, Math.floor(quota.remaining / copies) - input, plan.contextWindowCap - input),
      chunk(chunk) {
        if (chunk.type === 'token' || chunk.type === 'revision') chars += chunk.content?.length || 0
        if (chunk.type === 'tool_calls_delta') chars += JSON.stringify(chunk.tool_calls || []).length
        if (chunk.type === 'usage') {
          const { inputTokens,outputTokens } = chunk.usage || {}
          if ([inputTokens,outputTokens].every(n=>Number.isSafeInteger(n) && n >= 0)) {
            tokensIn = inputTokens
            tokensOut = outputTokens
          }
        }
      },
      result(result) {
        if (!result || result.error) return
        const text = result.content || result.text || (result.tool_calls && JSON.stringify(result.tool_calls))
        if (!text) return
        tokensIn += Number.isSafeInteger(result.tokens_in) && result.tokens_in > 0 ? result.tokens_in : input
        tokensOut += Number.isSafeInteger(result.tokens_out) && result.tokens_out > 0 ? result.tokens_out : Math.ceil(text.length/4)
      },
    }
    next()
  } catch {
    if (!res.destroyed) res.status(503).json({ error: 'Usage service unavailable. Please retry shortly.' })
  }
}
