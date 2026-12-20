import rateLimit from 'express-rate-limit'
import { getPlan } from '../../config/plans.js'
import { CodicRateLimitStore } from '../CodicRateLimitStore.js'
import { publicModels, autoMode } from '../llm/publicModels.js'

export { modelAliases, resolveCoderModel } from '../llm/codevaRoutes.js'

export function getCoderCatalog() {
  return [autoMode, ...publicModels].map(({id,name,tier,description}) => ({id,name,tier,description}))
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
