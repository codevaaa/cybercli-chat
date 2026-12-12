import rateLimit from 'express-rate-limit'
import { getPlan } from '../../config/plans.js'
import { CodicRateLimitStore } from '../CodicRateLimitStore.js'
import { APINEX_MODELS, APINEX_SUBSCRIPTION_MODELS, apinexId } from '../llm/apinex.js'
import { publicBrowserModels, providerModelTier } from '../llm/browserProviders.js'
import { hasKeys } from '../llm/keyPool.js'

// Shared turn plumbing for /api/v1/codic (installed Codic 0.1.x) and
// /api/v1/coder (Codic desktop + cybercoder). Behavior here must stay
// identical for both routers.

const modelCatalog = [
  { id: 'auto', name: 'Auto', description: 'Routes the request through Codeva’s model gateway.', tier: 'fast' },
  { id: 'codeva/ravan', name: 'Ravan', description: 'Codeva coding model route.', tier: 'reasoning' },
  { id: 'codeva/abhimanyu', name: 'Abhimanyu', description: 'Codeva general assistant route.', tier: 'balanced' },
  { id: 'codeva/madhav', name: 'Madhav', description: 'Codeva reasoning model route.', tier: 'reasoning' },
  { id: 'codeva/yudhishthir', name: 'Yudhishthir', description: 'Codeva review and policy route.', tier: 'reasoning' },
  { id: 'codeva/bheem', name: 'Bheem', description: 'Codeva coding model route.', tier: 'balanced' },
  { id: 'codeva/arjun', name: 'Arjun', description: 'Codeva fast response route.', tier: 'fast' },
  { id: 'codeva/nakul', name: 'Nakul', description: 'Codeva frontend assistance route.', tier: 'fast' },
  { id: 'codeva/sahadeva', name: 'Sahadeva', description: 'Codeva analysis route.', tier: 'reasoning' },
  { id: 'codeva/chanakya', name: 'Chanakya', description: 'Codeva strategy route.', tier: 'reasoning' },
  { id: 'codeva/shiv', name: 'Shiv', description: 'Codeva security review route.', tier: 'reasoning' },
]

export const modelAliases = {
  ravan: 'opencode/default',
  abhimanyu: 'seek100/default',
  madhav: 'freemodel/default',
  yudhishthir: 'aihubmix/default',
  bheem: 'unorouter/default',
  arjun: 'llm7/default',
  nakul: 'radox/default',
  sahadeva: 'gemini/default',
  chanakya: 'apinex/default',
  shiv: 'openrouter/default',
  auto: 'auto',
}

/** Every model route a coder client may select. */
export function getCoderCatalog() {
  return [
    ...modelCatalog,
    ...publicBrowserModels().map(model => {
      const configured = model.id === 'apinex/default'
        ? process.env.APINEX_MODEL || 'free/gpt-6-luna'
        : model.name.slice(model.name.indexOf(' · ') + 3)
      return {
        id: model.id,
        name: model.name,
        description: model.description,
        tier: providerModelTier(configured),
      }
    }),
    ...(hasKeys('apinex') ? APINEX_MODELS.map(id => ({
      id: apinexId(id),
      name: `APINex · ${id.slice(5)}`,
      description: 'APINex server-side model route',
      tier: APINEX_SUBSCRIPTION_MODELS.has(id) ? 'reasoning' : 'balanced',
    })) : []),
  ]
}

/** Maps a public model id (`codeva/ravan`, `ravan`, or a route id) to the gateway model id. */
export function resolveCoderModel(model) {
  const normalized = String(model).toLowerCase().replace(/^codeva\//, '')
  return modelAliases[normalized] || model
}

/** Hourly per-user request limiter for turns; `message` keeps each API's historic body. */
export function createTurnLimiter(prefix, message = {
  error: 'Codic hourly request limit reached. Please try again later.',
  code: 'CODIC_RATE_LIMITED',
}) {
  return rateLimit({
    windowMs: 60 * 60 * 1000,
    max: req => getPlan(req.user?.plan).requestsPerHour,
    keyGenerator: req => String(req.user.id),
    store: new CodicRateLimitStore({ prefix }),
    passOnStoreError: false,
    standardHeaders: true,
    legacyHeaders: false,
    message,
  })
}

const messageTextLength = message => {
  const content = typeof message.content === 'string' ? message.content.length
    : Array.isArray(message.content) ? message.content.reduce((sum, part) => sum + (part.type === 'image_url' ? 1024 : part.text?.length || 0), 0) : 0
  const calls = message.tool_calls ? JSON.stringify(message.tool_calls).length : 0
  return content + calls
}

export function estimateTokens(messages, tools) {
  const toolChars = tools?.length ? JSON.stringify(tools).length : 0
  return Math.max(1, Math.ceil(messages.reduce((total, message) => total + messageTextLength(message), toolChars) / 4))
}

/**
 * Monthly token quota check. `ok` is false when the quota is exhausted or the
 * input alone would not fit in what remains.
 */
export function checkQuota(analytics, inputEstimate) {
  const limit = Number(analytics?.quota?.monthly_token_limit)
  const used = Number(analytics?.quota?.tokens_used_this_month || 0)
  const remaining = Number.isFinite(limit) ? Math.max(0, limit - used) : Infinity
  const ok = !(Number.isFinite(limit) && (used >= limit || inputEstimate >= remaining))
  return { ok, limit, used, remaining, resetsAt: analytics?.quota?.resets_at || null }
}

/** Accumulates streamed `tool_calls` deltas and validates them against the request's tools. */
export class ToolCallAccumulator {
  constructor() {
    this.calls = new Map()
    this.chars = 0
  }

  add(delta) {
    const existingById = delta.id && [...this.calls.entries()].find(([, call]) => call.id === delta.id)
    const fallbackKey = delta.id || (this.calls.size === 1 ? this.calls.keys().next().value : `tool-${this.calls.size}`)
    const key = Number.isInteger(delta.index) ? delta.index : (existingById?.[0] ?? fallbackKey)
    const current = this.calls.get(key) || { id: '', name: '', arguments: '', processed: false }
    if (delta.id) current.id = delta.id
    if (delta.function?.name) current.name += delta.function.name
    if (delta.function?.arguments) current.arguments += delta.function.arguments
    this.calls.set(key, current)
    this.chars += JSON.stringify(delta).length
  }

  /**
   * Validates every call not yet flushed. `results` keeps stream order and holds
   * either `{call:{id,name,input,rawArguments}}` or `{error:{code,message}}`.
   */
  flush(allowedNames) {
    const allowed = allowedNames ? new Set(allowedNames) : new Set()
    const results = []
    for (const toolCall of this.calls.values()) {
      if (toolCall.processed) continue
      toolCall.processed = true
      if (!toolCall.id || !toolCall.name || !allowed.has(toolCall.name)) {
        results.push({ error: { code: 'INVALID_TOOL_CALL', message: 'The model returned a tool call that is not available for this request.' } })
        continue
      }
      let input
      try {
        input = toolCall.arguments ? JSON.parse(toolCall.arguments) : {}
      } catch {
        results.push({ error: { code: 'INVALID_TOOL_ARGUMENTS', message: 'The model returned incomplete tool arguments. Please retry this turn.' } })
        continue
      }
      if (!input || typeof input !== 'object' || Array.isArray(input)) {
        results.push({ error: { code: 'INVALID_TOOL_ARGUMENTS', message: 'The model returned invalid tool arguments. Please retry this turn.' } })
        continue
      }
      results.push({ call: { id: toolCall.id, name: toolCall.name, input, rawArguments: toolCall.arguments || '{}' } })
    }
    return {
      results,
      calls: results.filter(item => item.call).map(item => item.call),
      errors: results.filter(item => item.error).map(item => item.error),
    }
  }
}
