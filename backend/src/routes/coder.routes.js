import { Router } from 'express'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import UsageAnalytics from '../models/UsageAnalytics.js'
import UserSettings from '../models/UserSettings.js'
import { codicReleaseCatalog } from '../services/downloads/codicRelease.js'
import { requireAuth } from '../middleware/auth.js'
import { llmGateway } from '../services/llm/gateway.js'
import { browserProviders } from '../services/llm/browserProviders.js'
import { getPoolStats, hasKeys } from '../services/llm/keyPool.js'
import { getPlan } from '../config/plans.js'
import { performWebSearch } from '../utils/webSearch.js'
import { buildModelCatalog } from '../services/coder/catalog.js'
import { createTurnLimiter, checkQuota, estimateTokens, getCoderCatalog, resolveCoderModel } from '../services/coder/turnCore.js'
import { inputToChatMessages, toolsToChatTools, streamResponse } from '../services/coder/responses.js'

// Model gateway for Codic desktop and the cybercoder CLI. The backend only
// samples models; every tool runs on the client.

const router = Router()
const SERVICE_VERSION = '1.0.0'
const MAX_MESSAGE_CHARS = 240_000
const MAX_TOOL_COUNT = 64
const MAX_TOOL_SCHEMA_CHARS = 96_000
const MAX_IMAGES = 8
const MAX_IMAGE_URL_CHARS = 4_000_000
const DEFAULT_HEARTBEAT_MS = 15_000

const fail = (res, status, code, message, extra = {}) => res.status(status).json({ error: { code, message }, ...extra })

const turnLimiter = createTurnLimiter('coder-turns', {
  error: { code: 'RATE_LIMITED', message: 'Hourly request limit reached. Please try again later.' },
})

const textPart = z.object({ type: z.enum(['input_text', 'output_text']), text: z.string().max(MAX_MESSAGE_CHARS) })
const imagePart = z.object({ type: z.literal('input_image'), image_url: z.string().max(MAX_IMAGE_URL_CHARS) })

const inputItemSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('message'),
    role: z.enum(['user', 'assistant', 'developer', 'system']),
    content: z.union([z.string().max(MAX_MESSAGE_CHARS), z.array(z.union([textPart, imagePart])).max(64)]),
  }),
  z.object({
    type: z.literal('function_call'),
    call_id: z.string().min(1).max(200),
    name: z.string().min(1).max(128),
    arguments: z.string().max(80_000).optional().default('{}'),
  }),
  z.object({
    type: z.literal('function_call_output'),
    call_id: z.string().min(1).max(200),
    output: z.string().max(MAX_MESSAGE_CHARS),
  }),
  z.object({
    type: z.literal('reasoning'),
    summary: z.array(z.object({ type: z.string(), text: z.string().max(MAX_MESSAGE_CHARS) })).optional(),
  }),
])

const toolSchema = z.object({
  type: z.literal('function'),
  name: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  description: z.string().max(4_000).optional(),
  parameters: z.record(z.string(), z.unknown()).optional(),
})

const inputChars = items => items.reduce((total, item) => {
  if (item.type === 'message') {
    if (typeof item.content === 'string') return total + item.content.length
    return total + item.content.reduce((sum, part) => sum + (part.type === 'input_image' ? 0 : part.text.length), 0)
  }
  if (item.type === 'function_call') return total + item.arguments.length + item.name.length
  if (item.type === 'function_call_output') return total + item.output.length
  return total
}, 0)

const imageCount = items => items.reduce((total, item) => total + (item.type === 'message' && Array.isArray(item.content)
  ? item.content.filter(part => part.type === 'input_image').length : 0), 0)

const responsesSchema = z.object({
  model: z.string().trim().min(1).max(160).optional().default('auto'),
  instructions: z.string().max(64_000).optional(),
  input: z.array(inputItemSchema).min(1).max(512),
  tools: z.array(toolSchema).max(MAX_TOOL_COUNT).optional(),
  tool_choice: z.enum(['auto', 'none', 'required']).optional(),
  parallel_tool_calls: z.boolean().optional(),
  reasoning: z.object({
    effort: z.enum(['none', 'minimal', 'low', 'medium', 'high', 'xhigh']).optional(),
    summary: z.enum(['auto', 'concise', 'detailed', 'none']).optional(),
  }).optional(),
  text: z.object({ verbosity: z.enum(['low', 'medium', 'high']).optional() }).optional(),
  max_output_tokens: z.number().int().min(1).max(32_768).optional(),
  temperature: z.number().min(0).max(2).optional().default(0.4),
  prompt_cache_key: z.string().max(200).optional(),
}).strict().superRefine((body, ctx) => {
  if (inputChars(body.input) + (body.instructions?.length || 0) > MAX_MESSAGE_CHARS) {
    ctx.addIssue({ code: 'custom', message: `Conversation context exceeds ${MAX_MESSAGE_CHARS} characters.` })
  }
  if (imageCount(body.input) > MAX_IMAGES) ctx.addIssue({ code: 'custom', message: `At most ${MAX_IMAGES} images are allowed per request.` })
  if (body.tools && JSON.stringify(body.tools).length > MAX_TOOL_SCHEMA_CHARS) {
    ctx.addIssue({ code: 'custom', message: 'Tool definitions are too large.' })
  }
  if (body.tool_choice === 'required' && !body.tools?.length) {
    ctx.addIssue({ code: 'custom', message: 'tool_choice "required" needs at least one tool.' })
  }
})

const compactSchema = z.object({
  model: z.string().trim().min(1).max(160).optional().default('auto'),
  instructions: z.string().max(16_000).optional(),
  input: z.array(inputItemSchema).min(1).max(1024),
}).strict().superRefine((body, ctx) => {
  if (inputChars(body.input) > MAX_MESSAGE_CHARS) ctx.addIssue({ code: 'custom', message: `History exceeds ${MAX_MESSAGE_CHARS} characters.` })
})

const searchSchema = z.object({
  query: z.string().trim().min(1).max(500),
  maxResults: z.number().int().min(1).max(10).optional().default(5),
}).strict()

const COMPACT_INSTRUCTION = [
  'You are compacting a coding-agent conversation so work can continue in a fresh context.',
  'Write a handoff summary that preserves: the user\'s goal and constraints, decisions made, files read or changed (with paths), commands run and their outcomes, open problems, and the next steps.',
  'Use plain text with short sections. Do not invent facts that are not in the transcript. Do not call tools.',
].join(' ')

// Effort levels the gateway understands; "none"/"minimal" mean no extra effort.
const gatewayEffort = effort => (effort === 'xhigh' ? 'high' : ['low', 'medium', 'high'].includes(effort) ? effort : 'low')

const providerStatus = stats => {
  if (!stats || stats.total === 0) return 'unknown'
  if (stats.available === 0) return 'down'
  if (stats.totalFailure > 0 && stats.totalFailure >= stats.totalSuccess) return 'degraded'
  return stats.totalSuccess > 0 ? 'ok' : 'unknown'
}

const transcriptOf = input => input.map(item => {
  if (item.type === 'message') {
    const text = typeof item.content === 'string' ? item.content
      : item.content.map(part => (part.type === 'input_image' ? '[image]' : part.text)).join('\n')
    return `${item.role}: ${text}`
  }
  if (item.type === 'function_call') return `tool call ${item.name}(${item.arguments})`
  if (item.type === 'function_call_output') return `tool result: ${item.output}`
  return ''
}).filter(Boolean).join('\n\n')

const TOKENS_PER_CREDIT = 1000
// Credits are the user-facing unit of the plan's monthly token allowance.
const creditsOf = (limit, used) => {
  const safeUsed = Number.isFinite(used) ? used : 0
  const total = limit === null ? null : Math.floor(limit / TOKENS_PER_CREDIT)
  const spent = Math.ceil(safeUsed / TOKENS_PER_CREDIT)
  return { label: 'Credits', total, used: spent, remaining: total === null ? null : Math.max(0, total - spent) }
}
const periodOf = analytics => ({
  start: analytics?.current_period_start || null,
  end: analytics?.current_period_end || analytics?.quota?.resets_at || null,
  resetsAt: analytics?.quota?.resets_at || analytics?.current_period_end || null,
})
const privacySchema = z.object({
  shareUsage: z.boolean().optional(),
  improveModels: z.boolean().optional(),
  saveHistory: z.boolean().optional(),
}).strict().refine(value => Object.keys(value).length > 0, { message: 'Provide at least one privacy preference.' })
const privacyOf = settings => ({
  shareUsage: Boolean(settings?.share_usage),
  improveModels: Boolean(settings?.improve_ai),
  saveHistory: settings?.save_history !== false,
})
const usageQuerySchema = z.object({ days: z.coerce.number().int().min(1).max(90).optional().default(30) })
const textSchema = z.object({
  kind: z.enum(['title', 'commit_message']),
  content: z.string().trim().min(1).max(24_000),
  model: z.string().trim().min(1).max(160).optional().default('auto'),
}).strict()
const TEXT_INSTRUCTIONS = {
  title: 'Write a short conversation title of at most 6 words for the content. Return only the title, with no quotes or punctuation at the end.',
  commit_message: 'Write a conventional commit message for the diff or change description. First line at most 72 characters, optional short body. Return only the message.',
}
const emit = (res, event) => {
  if (res.writableEnded || res.destroyed) return false
  return res.write(`data: ${JSON.stringify(event)}\n\n`)
}

router.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store')
  next()
})

router.get('/health', (req, res) => res.json({ ok: true, version: SERVICE_VERSION }))

router.get('/downloads', async (req, res) => {
  try {
    return res.json(await codicReleaseCatalog())
  } catch {
    return fail(res, 502, 'PROVIDER_UNAVAILABLE', 'The download list is temporarily unavailable.')
  }
})
router.use(requireAuth)

router.get('/models', (req, res) => {
  const { models, defaultModel } = buildModelCatalog(req.user?.plan)
  res.json({ models, defaultModel })
})

router.get('/account', async (req, res, next) => {
  try {
    const plan = getPlan(req.user?.plan)
    const analytics = await UsageAnalytics.getOrCreate(req.user.id)
    const limit = Number(analytics?.quota?.monthly_token_limit)
    const used = Number(analytics?.quota?.tokens_used_this_month || 0)
    const finiteLimit = Number.isFinite(limit)
    return res.json({
      user: {
        id: req.user.id,
        ...(req.user.viaApiKey || !req.user.email ? {} : { email: req.user.email }),
        plan: plan.id,
        viaApiKey: Boolean(req.user.viaApiKey),
      },
      limits: {
        requestsPerHour: plan.requestsPerHour,
        credits: creditsOf(finiteLimit ? limit : null, used),
        monthlyTokens: {
          limit: finiteLimit ? limit : null,
          used: Number.isFinite(used) ? used : 0,
          remaining: finiteLimit ? Math.max(0, limit - used) : null,
          resetsAt: analytics?.quota?.resets_at || null,
        },
      },
      period: periodOf(analytics),
    })
  } catch (error) {
    return next(error)
  }
})

router.get('/usage', async (req, res, next) => {
  const parsed = usageQuerySchema.safeParse(req.query)
  if (!parsed.success) return fail(res, 400, 'INVALID_REQUEST', parsed.error.issues[0]?.message || 'Invalid request.')
  try {
    const analytics = await UsageAnalytics.getOrCreate(req.user.id)
    const since = Date.now() - parsed.data.days * 86_400_000
    const daily = (analytics?.daily_usage || [])
      .filter(day => new Date(day.date).getTime() >= since)
      .map(day => ({
        date: new Date(day.date).toISOString().slice(0, 10),
        requests: day.requests_count || 0,
        inputTokens: day.tokens_input || 0,
        outputTokens: day.tokens_output || 0,
      }))
    const byModel = (analytics?.model_usage || []).map(item => ({
      model: String(item.model || '').slice(0, 160),
      provider: String(item.provider || '').slice(0, 80),
      requests: item.total_requests || 0,
      tokens: item.total_tokens || 0,
    }))
    const totals = daily.reduce((sum, day) => ({
      requests: sum.requests + day.requests,
      inputTokens: sum.inputTokens + day.inputTokens,
      outputTokens: sum.outputTokens + day.outputTokens,
    }), { requests: 0, inputTokens: 0, outputTokens: 0 })
    return res.json({ days: parsed.data.days, totals, daily, byModel, period: periodOf(analytics) })
  } catch (error) {
    return next(error)
  }
})
router.get('/privacy', async (req, res, next) => {
  try {
    return res.json({ privacy: privacyOf(await UserSettings.findOne({ user_id: req.user.id })) })
  } catch (error) {
    return next(error)
  }
})
router.put('/privacy', async (req, res, next) => {
  const parsed = privacySchema.safeParse(req.body)
  if (!parsed.success) return fail(res, 400, 'INVALID_REQUEST', parsed.error.issues[0]?.message || 'Invalid request.')
  const fields = { shareUsage: 'share_usage', improveModels: 'improve_ai', saveHistory: 'save_history' }
  const update = Object.fromEntries(Object.entries(parsed.data).map(([key, value]) => [fields[key], value]))
  try {
    const settings = await UserSettings.findOneAndUpdate({ user_id: req.user.id }, { $set: update }, { new: true, upsert: true })
    return res.json({ privacy: privacyOf(settings) })
  } catch (error) {
    return next(error)
  }
})
router.post('/text', turnLimiter, async (req, res, next) => {
  const parsed = textSchema.safeParse(req.body)
  if (!parsed.success) return fail(res, 400, 'INVALID_REQUEST', parsed.error.issues[0]?.message || 'Invalid request.')
  const body = parsed.data
  const messages = [
    { role: 'system', content: TEXT_INSTRUCTIONS[body.kind], _skip_inject: true },
    { role: 'user', content: body.content },
  ]
  let context
  try {
    context = await authorizeModelCall(req, res, body.model, estimateTokens(messages))
  } catch (error) {
    return next(error)
  }
  if (!context) return undefined
  try {
    const result = await llmGateway.completeNonStream({
      messages,
      model: resolveCoderModel(body.model),
      temperature: 0.3,
      plan: context.plan.id,
      max_tokens: body.kind === 'title' ? 40 : 400,
      signal: AbortSignal.timeout(60_000),
    })
    if (!result || result.error || typeof result.content !== 'string' || !result.content.trim()) {
      return fail(res, 502, 'PROVIDER_UNAVAILABLE', 'The model service is temporarily unavailable. Please try again.')
    }
    const text = result.content.trim().replace(/^["']+|["']+$/g, '')
    return res.json({ kind: body.kind, text: body.kind === 'title' ? text.split('\n')[0].slice(0, 80) : text.slice(0, 2000) })
  } catch {
    return fail(res, 502, 'PROVIDER_UNAVAILABLE', 'The model service is temporarily unavailable. Please try again.')
  }
})
router.get('/providers', (req, res) => {
  const providers = browserProviders().map(item => {
    const configured = item.configured && hasKeys(item.provider)
    return {
      id: item.provider,
      displayName: item.name,
      configured,
      status: configured ? providerStatus(getPoolStats()[item.provider]) : 'unknown',
      lastCheckedAt: null,
    }
  })
  res.json({ providers })
})

router.post('/web-search', async (req, res) => {
  const parsed = searchSchema.safeParse(req.body)
  if (!parsed.success) return fail(res, 400, 'INVALID_REQUEST', parsed.error.issues[0]?.message || 'Invalid search request.')
  try {
    const found = await performWebSearch(parsed.data.query)
    const results = found.slice(0, parsed.data.maxResults).map(item => ({
      title: String(item.title || '').slice(0, 300),
      url: String(item.link || item.url || ''),
      snippet: String(item.snippet || '').slice(0, 1000),
    }))
    return res.json({ results })
  } catch {
    return fail(res, 502, 'PROVIDER_UNAVAILABLE', 'Web search is temporarily unavailable.')
  }
})

/** Shared pre-flight for model-calling endpoints; returns null after sending an error. */
async function authorizeModelCall(req, res, modelId, inputEstimate) {
  const catalogModel = getCoderCatalog().find(model => model.id === modelId)
  if (!catalogModel) {
    fail(res, 400, 'INVALID_REQUEST', 'Choose a model from the model list.')
    return null
  }
  const plan = getPlan(req.user?.plan)
  if (catalogModel.id !== 'auto' && !plan.allowedTiers.includes(catalogModel.tier)) {
    fail(res, 403, 'MODEL_LOCKED', 'This model is not available on your current plan.', { plan: plan.id, model: catalogModel.id })
    return null
  }
  const analytics = await UsageAnalytics.getOrCreate(req.user.id)
  const quota = checkQuota(analytics, inputEstimate)
  if (!quota.ok) {
    fail(res, 429, 'QUOTA_EXCEEDED', 'Monthly token quota reached.', {
      quota: { limit: quota.limit, used: quota.used, remaining: quota.remaining, resetsAt: quota.resetsAt },
    })
    return null
  }
  return { plan, analytics, quota }
}

router.post('/responses', turnLimiter, async (req, res, next) => {
  const parsed = responsesSchema.safeParse(req.body)
  if (!parsed.success) return fail(res, 400, 'INVALID_REQUEST', parsed.error.issues[0]?.message || 'Invalid request.')
  const body = parsed.data

  const messages = inputToChatMessages({ instructions: body.instructions, input: body.input })
  const inputEstimate = estimateTokens(messages)
  let context
  try {
    context = await authorizeModelCall(req, res, body.model, inputEstimate)
  } catch (error) {
    return next(error)
  }
  if (!context) return undefined

  const requestedModel = resolveCoderModel(body.model)
  const remaining = context.quota.remaining
  const responseId = `resp_${randomUUID()}`
  const allowedTools = body.tools?.map(tool => tool.name) || []

  res.status(200)
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
  res.setHeader('Cache-Control', 'no-cache, no-transform')
  res.setHeader('Connection', 'keep-alive')
  res.setHeader('X-Accel-Buffering', 'no')
  res.flushHeaders?.()

  const abort = new AbortController()
  const heartbeatMs = Number(process.env.CODER_SSE_HEARTBEAT_MS) || DEFAULT_HEARTBEAT_MS
  const heartbeat = setInterval(() => {
    if (!res.writableEnded && !res.destroyed) res.write(': ping\n\n')
  }, heartbeatMs)
  const onClose = () => { clearInterval(heartbeat); abort.abort() }
  res.once('close', onClose)

  const startedAt = Date.now()
  const route = { provider: 'gateway', model: requestedModel }
  let completedUsage = null

  try {
    const gatewayStream = llmGateway.complete({
      messages,
      model: requestedModel,
      temperature: body.temperature,
      effort: gatewayEffort(body.reasoning?.effort),
      reasoningEffort: ['low', 'medium', 'high'].includes(body.reasoning?.effort) ? body.reasoning.effort : undefined,
      wantMeta: true,
      plan: context.plan.id,
      tools: toolsToChatTools(body.tools),
      tool_choice: body.tools?.length ? body.tool_choice : undefined,
      max_tokens: Number.isFinite(remaining)
        ? Math.max(1, Math.min(body.max_output_tokens || 32_768, remaining - inputEstimate))
        : body.max_output_tokens,
      signal: abort.signal,
    })

    const events = streamResponse({
      gatewayStream,
      allowedTools,
      responseId,
      model: body.model,
      inputEstimate,
      onRoute: info => {
        if (typeof info.provider === 'string') route.provider = info.provider.slice(0, 80)
        if (typeof info.model === 'string') route.model = info.model.slice(0, 160)
      },
    })

    for await (const event of events) {
      if (abort.signal.aborted || res.destroyed) break
      if (event.type === 'response.completed') completedUsage = event.response.usage
      emit(res, event)
    }

    if (completedUsage && !abort.signal.aborted) {
      try {
        await context.analytics.trackUsage(route.model, route.provider, completedUsage.input_tokens, completedUsage.output_tokens, 0, Date.now() - startedAt)
      } catch {
        // Usage persistence failures must not surface database details.
      }
    }
  } catch {
    if (!abort.signal.aborted && !res.destroyed) {
      emit(res, { type: 'response.failed', response: { id: responseId, status: 'failed' }, error: { code: 'TURN_FAILED', message: 'The turn could not be completed. Please try again.' } })
    }
  } finally {
    clearInterval(heartbeat)
    res.removeListener('close', onClose)
    if (!res.destroyed && !res.writableEnded) res.end()
  }
  return undefined
})

router.post('/compact', turnLimiter, async (req, res, next) => {
  const parsed = compactSchema.safeParse(req.body)
  if (!parsed.success) return fail(res, 400, 'INVALID_REQUEST', parsed.error.issues[0]?.message || 'Invalid request.')
  const body = parsed.data
  const transcript = transcriptOf(body.input)
  const messages = [
    { role: 'system', content: [COMPACT_INSTRUCTION, body.instructions].filter(Boolean).join('\n\n'), _skip_inject: true },
    { role: 'user', content: `Conversation to summarize:\n\n${transcript}\n\nWrite the handoff summary now.` },
  ]
  const inputEstimate = estimateTokens(messages)
  let context
  try {
    context = await authorizeModelCall(req, res, body.model, inputEstimate)
  } catch (error) {
    return next(error)
  }
  if (!context) return undefined

  const abort = new AbortController()
  const onClose = () => abort.abort()
  res.once('close', onClose)
  try {
    const startedAt = Date.now()
    const result = await llmGateway.completeNonStream({
      messages,
      model: resolveCoderModel(body.model),
      temperature: 0.2,
      plan: context.plan.id,
      max_tokens: 4096,
      signal: abort.signal,
    })
    if (abort.signal.aborted) return undefined
    if (!result || result.error || typeof result.content !== 'string' || !result.content.trim()) {
      return fail(res, 502, 'PROVIDER_UNAVAILABLE', 'The model service is temporarily unavailable. Please try again.')
    }
    const exact = Number.isFinite(Number(result.tokens_in)) && Number(result.tokens_in) > 0 && !result.token_estimate
    const usage = {
      input_tokens: exact ? Number(result.tokens_in) : inputEstimate,
      output_tokens: exact ? Number(result.tokens_out) || 0 : Math.max(1, Math.ceil(result.content.length / 4)),
      estimated: !exact,
    }
    try {
      await context.analytics.trackUsage(String(result.model || body.model).slice(0, 160), String(result.provider || 'gateway').slice(0, 80), usage.input_tokens, usage.output_tokens, 0, Date.now() - startedAt)
    } catch {
      // Usage persistence failures must not surface database details.
    }
    return res.json({ summary: result.content.trim(), usage })
  } catch {
    if (abort.signal.aborted) return undefined
    return fail(res, 502, 'PROVIDER_UNAVAILABLE', 'The model service is temporarily unavailable. Please try again.')
  } finally {
    res.removeListener('close', onClose)
  }
})

export default router
