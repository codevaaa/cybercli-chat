import { z } from 'zod'
import { meterTurn } from './meter.js'
import UsageAnalytics from '../../models/UsageAnalytics.js'
import { getPlan } from '../../config/plans.js'
import { llmGateway } from '../llm/gateway.js'
import { streamLifetime } from '../llm/streamLifetime.js'
import { requestLifetime } from '../llm/requestLifetime.js'
import { normalizeMultimodalContent } from '../llm/multimodal.js'
import {
  getCoderCatalog as getModelCatalog, resolveCoderModel as resolveModel,
  createTurnLimiter, checkQuota, estimateTokens as messageTokensEstimate, ToolCallAccumulator,
} from './turnCore.js'

const MAX_MESSAGE_CHARS = 240_000
const MAX_IMAGES = 3
const MAX_IMAGE_BYTES = 2 * 1024 * 1024
const MAX_IMAGE_URL_CHARS = Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 'data:image/jpeg;base64,'.length
const MAX_TOOL_COUNT = 64
const MAX_TOOL_SCHEMA_CHARS = 96_000

// The API-wide limiter is intentionally generous for ordinary metadata and
// UI traffic. Model turns can incur provider cost, so enforce the plan's
// documented hourly budget at the authenticated user boundary as well.
export const codicTurnLimiter = createTurnLimiter('codic-turns')

const toolCallSchema = z.object({
  id: z.string().min(1).max(200),
  type: z.literal('function'),
  function: z.object({
    name: z.string().min(1).max(128),
    arguments: z.string().max(80_000).optional(),
  }),
})

// Only inline attachments are accepted. Never fetch client-supplied URLs or
// forward paths to a provider. Check file signatures without decoding pixels.
const pngSignature = Buffer.from('89504e470d0a1a0a', 'hex')
const pngEnd = Buffer.from('0000000049454e44ae426082', 'hex')
function validInlineImage(url) {
  if (url.length > MAX_IMAGE_URL_CHARS) return false
  const header = /^data:image\/(png|jpeg|webp);base64,/.exec(url)
  if (!header) return false
  const encoded = url.slice(header[0].length)
  if (!encoded || encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return false
  const bytes = Buffer.from(encoded, 'base64')
  if (bytes.length > MAX_IMAGE_BYTES || bytes.toString('base64') !== encoded) return false
  switch (header[1]) {
    case 'png':
      return bytes.length >= 57 && bytes.subarray(0, 8).equals(pngSignature)
        && bytes.readUInt32BE(8) === 13 && bytes.toString('latin1', 12, 16) === 'IHDR'
        && bytes.subarray(-12).equals(pngEnd)
    case 'jpeg':
      return bytes.length >= 12 && bytes.readUInt16BE(0) === 0xffd8 && bytes[2] === 0xff
        && bytes.readUInt16BE(bytes.length - 2) === 0xffd9
    case 'webp':
      return bytes.length >= 20 && bytes.toString('latin1', 0, 4) === 'RIFF'
        && bytes.readUInt32LE(4) === bytes.length - 8 && bytes.toString('latin1', 8, 12) === 'WEBP'
        && ['VP8 ', 'VP8L', 'VP8X'].includes(bytes.toString('latin1', 12, 16))
    default:
      return false
  }
}

const contentParts = z.array(z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string().max(MAX_MESSAGE_CHARS) }).strict(),
  z.object({
    type: z.literal('image_url'),
    image_url: z.object({ url: z.string().max(MAX_IMAGE_URL_CHARS) }).strict(),
  }).strict(),
])).min(1).max(64)

const messageSchema = z.object({
  role: z.enum(['system', 'user', 'assistant', 'tool']),
  content: z.union([z.string().max(MAX_MESSAGE_CHARS), contentParts, z.null()]).optional(),
  name: z.string().max(128).optional(),
  tool_call_id: z.string().max(200).optional(),
  tool_calls: z.array(toolCallSchema).max(MAX_TOOL_COUNT).optional(),
}).superRefine((message, ctx) => {
  // The gateway also recognizes legacy inline Markdown images. Count and
  // validate them before any turn reaches the provider.
  const parts = normalizeMultimodalContent(message.content)
  if (Array.isArray(parts) && message.role !== 'user') {
    ctx.addIssue({ code: 'custom', message: 'Only user messages may include attachments.' })
  }
  const hasContent = Array.isArray(parts) ? parts.some(part => part.type === 'image_url' || part.text.trim()) : parts.trim()
  if (['user', 'system'].includes(message.role) && !hasContent) {
    ctx.addIssue({ code: 'custom', message: 'Provide message content.' })
  }
  if (message.role === 'assistant' && !message.content && !message.tool_calls?.length) {
    ctx.addIssue({ code: 'custom', message: 'Assistant messages need content or tool calls.' })
  }
  if (message.role === 'tool' && !message.tool_call_id) {
    ctx.addIssue({ code: 'custom', message: 'Tool results need a tool_call_id.' })
  }
  if (message.role !== 'assistant' && message.tool_calls?.length) {
    ctx.addIssue({ code: 'custom', message: 'Only assistant messages can contain tool calls.' })
  }
})

const functionToolSchema = z.object({
  type: z.literal('function'),
  function: z.object({
    name: z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/),
    description: z.string().max(4_000).optional(),
    parameters: z.record(z.string(), z.unknown()),
  }),
})

const turnSchema = z.object({
  // Codic always streams. The CLI uses the hint to select SSE or JSON.
  stream: z.boolean().optional(),
  model: z.string().trim().min(1).max(160).optional().default('auto'),
  effort: z.enum(['low', 'medium', 'high']).optional().default('low'),
  messages: z.array(messageSchema).min(1).max(64),
  tools: z.array(functionToolSchema).max(MAX_TOOL_COUNT).optional(),
  tool_choice: z.union([
    z.enum(['auto', 'none', 'required']),
    z.object({ type: z.literal('function'), function: z.object({ name: z.string().min(1).max(128) }) }),
  ]).optional(),
  temperature: z.number().min(0).max(2).optional().default(0.4),
  max_tokens: z.number().int().min(1).max(32_768).optional(),
  system: z.string().max(32_000).optional(),
}).strict().superRefine((body, ctx) => {
  let messageChars = 0
  let imageCount = 0
  for (const message of body.messages) {
    if (message.tool_calls) messageChars += JSON.stringify(message.tool_calls).length
    if (typeof message.content === 'string') messageChars += message.content.length
    const parts = normalizeMultimodalContent(message.content)
    if (!Array.isArray(parts)) continue
    for (const part of parts) {
      if (part.type === 'text') {
        if (Array.isArray(message.content)) messageChars += part.text.length
      } else if (++imageCount > MAX_IMAGES) {
        ctx.addIssue({ code: 'custom', message: 'Attach at most 3 images per turn.' })
        return
      } else if (!validInlineImage(part.image_url.url)) {
        ctx.addIssue({ code: 'custom', message: 'Attach an inline PNG, JPEG or WebP image up to 2 MiB.' })
        return
      }
    }
    message.content = parts
  }
  if (messageChars > MAX_MESSAGE_CHARS) {
    ctx.addIssue({ code: 'custom', message: `Conversation context exceeds ${MAX_MESSAGE_CHARS} characters.` })
  }
  if (body.tools && JSON.stringify(body.tools).length > MAX_TOOL_SCHEMA_CHARS) {
    ctx.addIssue({ code: 'custom', message: 'Tool definitions are too large.' })
  }
  if ((body.tool_choice === 'required' && !body.tools?.length) ||
      (body.tool_choice?.type === 'function' && !body.tools?.some(tool => tool.function.name === body.tool_choice.function.name))) {
    ctx.addIssue({ code: 'custom', message: 'tool_choice must refer to a tool in the request.' })
  }
})

const emitEvent = (res, event) => {
  if (res.writableEnded || res.destroyed) return false
  return res.write(`data: ${JSON.stringify(event)}\n\n`)
}

// The installed CLI expects token, tool_calls, usage and a [DONE] sentinel.
// Collect a JSON result only when its caller requests non-streaming.
function cliResponse(res, streaming) {
  const result = { content: '', tool_calls: [], usage: null }
  let error
  return event => {
    if (res.destroyed || res.writableEnded) return
    if (event.type === 'done') {
      if (streaming) return res.write('data: [DONE]\n\n')
      if (error) return res.status(502).json({ error })
      return res.json({ ...result, finish_reason: event.reason })
    }
    if (event.type === 'text') {
      if (streaming) return emitEvent(res, { type: 'token', content: event.text })
      result.content += event.text
    } else if (event.type === 'tool_call') {
      const { id, name, input } = event.toolCall
      const call = { id, type: 'function', function: { name, arguments: JSON.stringify(input) } }
      if (streaming) return emitEvent(res, { type: 'tool_calls', toolCalls: [call] })
      result.tool_calls.push(call)
    } else if (event.type === 'usage') {
      if (streaming) return emitEvent(res, event)
      result.usage = event
    } else if (event.type === 'error') {
      error = event.error.message
      if (streaming) return emitEvent(res, { type: 'error', content: error })
    }
  }
}

export async function serveTurn(req, res, next, { cli = false } = {}) {
  const parsed = turnSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid Codic turn.' })

  const body = parsed.data
  const catalogModel = getModelCatalog().find(model => model.id === body.model)
  if (!catalogModel) return res.status(400).json({ error: 'Choose a model from the Codic model list.' })
  const planConfig = getPlan(req.user?.plan)
  if (catalogModel.id !== 'auto' && !planConfig.allowedTiers.includes(catalogModel.tier)) {
    return res.status(403).json({ error: 'This model is not available on your current plan.', plan: planConfig.id, model: catalogModel.id })
  }
  const plan = planConfig.id
  const requestedModel = resolveModel(body.model)
  let analytics
  try {
    analytics = await UsageAnalytics.getOrCreate(req.user.id, plan)
  } catch (error) {
    return next(error)
  }

  const messages = body.system
    ? [{ role: 'system', content: body.system, _skip_inject: true }, ...body.messages]
    : body.messages.map(message => message.role === 'system' ? { ...message, _skip_inject: true } : message)
  const inputTokensEstimate = messageTokensEstimate(messages, body.tools)
  const quota = checkQuota(analytics, inputTokensEstimate)
  const remainingTokens = quota.remaining
  if (!quota.ok) {
    return res.status(429).json({
      error: 'Monthly token quota reached.',
      quota: { limit: quota.limit, used: quota.used, remaining: quota.remaining, resetsAt: analytics.quota.resets_at || null },
    })
  }

  if (res.destroyed) return
  const streaming = !cli || body.stream === true
  res.setHeader('Cache-Control', 'no-store, no-transform')
  if (streaming) {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
    res.setHeader('Connection', 'keep-alive')
    res.setHeader('X-Accel-Buffering', 'no')
    res.flushHeaders?.()
  }
  const send = cli ? cliResponse(res, streaming) : event => emitEvent(res, event)
  const lifetime = streaming ? streamLifetime(res) : requestLifetime(res)
  const startedAt = Date.now()
  let outputChars = 0
  let routedProvider = 'gateway'
  let routedModel = requestedModel
  let completed = false
  let failed = false
  let sawGatewayDone = false
  let finishReason = 'completed'
  let providerUsage = null
  const toolCalls = new ToolCallAccumulator()
  let settled = false
  async function settle() {
    if (settled) return
    const chars = outputChars + toolCalls.chars
    if (!chars && !completed && !(providerUsage?.outputTokens > 0)) return
    settled = true
    const measured = meterTurn(inputTokensEstimate, chars, providerUsage?.inputTokens, providerUsage?.outputTokens)
    const { input_tokens: inputTokens, output_tokens: outputTokens, estimated } = measured
    const elapsed = Date.now() - startedAt
    try {
      await analytics.trackUsage(routedModel, routedProvider, inputTokens, outputTokens, 0, elapsed, cli ? {} : { source: 'codic' })
      if (cli) await req.session.addAIInteraction('chat', undefined, routedModel, inputTokens, outputTokens, 0, elapsed)
    } catch {
      console.error('Could not persist coding turn usage')
      return
    }
    if (!res.destroyed && !lifetime.signal.aborted) {
      send({type:'usage', inputTokens, outputTokens, estimated, ...(estimated ? {source:'character_count'} : {})})
    }
  }

  const sendError = (code, message) => send({ type: 'error', error: { code, message } })
  const flushToolCalls = () => {
    for (const item of toolCalls.flush(body.tools?.map(tool => tool.function.name)).results) {
      if (item.error) {
        failed = true
        sendError(item.error.code, item.error.message)
      } else {
        send({ type: 'tool_call', toolCall: { id: item.call.id, name: item.call.name, input: item.call.input } })
      }
    }
  }

  try {
    const generator = llmGateway.complete({
      messages,
      model: requestedModel,
      temperature: body.temperature,
      effort: body.effort,
      wantMeta: true,
      plan,
      tools: body.tools,
      tool_choice: body.tool_choice,
      max_tokens: Number.isFinite(remainingTokens)
        ? Math.max(1, Math.min(body.max_tokens || 32_768, remainingTokens - inputTokensEstimate))
        : body.max_tokens,
      signal: lifetime.signal,
    })

    for await (const chunk of generator) {
      if (lifetime.signal.aborted || res.destroyed) break

      if (chunk.type === 'token') {
        outputChars += typeof chunk.content === 'string' ? chunk.content.length : 0
        lifetime.token?.()
        send({ type: 'text', text: chunk.content })
      } else if (chunk.type === 'tool_calls_delta') {
        for (const delta of chunk.tool_calls || []) toolCalls.add(delta)
      } else if (chunk.type === 'finish') {
        finishReason = chunk.finish_reason || 'stop'
        flushToolCalls()
      } else if (chunk.type === 'usage') {
        const usageSource = chunk.usage || chunk
        const inputTokens = Number(usageSource.inputTokens ?? usageSource.prompt_tokens ?? usageSource.tokens_in)
        const outputTokens = Number(usageSource.outputTokens ?? usageSource.completion_tokens ?? usageSource.tokens_out)
        if (Number.isFinite(inputTokens) && inputTokens >= 0 && Number.isFinite(outputTokens) && outputTokens >= 0) {
          providerUsage = { inputTokens, outputTokens }
          if (typeof chunk.provider === 'string') routedProvider = chunk.provider.slice(0, 80)
          if (typeof chunk.model === 'string') routedModel = chunk.model.slice(0, 160)
        }
      } else if (chunk.type === 'info') {
        if (chunk.provider) routedProvider = String(chunk.provider).slice(0, 80)
        if (chunk.model) routedModel = String(chunk.model).slice(0, 160)
      } else if (chunk.type === 'error') {
        failed = true
        finishReason = 'error'
        sendError('PROVIDER_UNAVAILABLE', 'The model service is temporarily unavailable. Please try again.')
      } else if (chunk.type === 'done') {
        sawGatewayDone = true
        flushToolCalls()
        completed = !failed
      }
    }

    if (lifetime.signal.aborted) {
      if (!res.destroyed && !streaming) res.status(504).json({ error: 'The request timed out.' })
      return
    }
    if (!sawGatewayDone && !failed) {
      failed = true
      finishReason = 'error'
      sendError('UPSTREAM_INCOMPLETE', 'The model service ended the turn before completion. Please retry.')
    }

    await settle()
    send({ type: 'done', reason: failed ? 'error' : finishReason })
  } catch (error) {
    if (!res.destroyed) {
      sendError('TURN_FAILED', 'The turn could not be completed. Please try again.')
      send({ type: 'done', reason: 'error' })
    }
    return
  } finally {
    lifetime.dispose()
    await settle()
    if (!res.destroyed && !res.writableEnded) res.end()
  }
}
