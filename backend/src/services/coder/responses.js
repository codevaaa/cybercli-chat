import { ToolCallAccumulator } from './turnCore.js'

// Translation between the Codex-style Responses wire format used by
// /api/v1/coder and the Chat Completions messages the gateway speaks.

const textOf = part => (typeof part === 'string' ? part : typeof part?.text === 'string' ? part.text : '')

const imageUrlOf = part => (typeof part.image_url === 'string' ? part.image_url : part.image_url?.url || '')

function userContent(content) {
  if (typeof content === 'string') return content
  const parts = []
  for (const part of content || []) {
    if (part.type === 'input_image') parts.push({ type: 'image_url', image_url: { url: imageUrlOf(part) } })
    else parts.push({ type: 'text', text: textOf(part) })
  }
  return parts.every(part => part.type === 'text') ? parts.map(part => part.text).join('\n') : parts
}

const assistantText = content => (typeof content === 'string' ? content : (content || []).map(textOf).join(''))

/** Converts `{instructions, input}` into gateway chat messages. */
export function inputToChatMessages({ instructions, input = [] }) {
  const messages = []
  if (instructions) messages.push({ role: 'system', content: instructions, _skip_inject: true })

  for (const item of input) {
    if (item.type === 'reasoning') continue
    if (item.type === 'message') {
      if (item.role === 'developer' || item.role === 'system') {
        messages.push({ role: 'system', content: assistantText(item.content), _skip_inject: true })
      } else if (item.role === 'assistant') {
        messages.push({ role: 'assistant', content: assistantText(item.content) })
      } else {
        messages.push({ role: 'user', content: userContent(item.content) })
      }
    } else if (item.type === 'function_call') {
      const call = { id: item.call_id, type: 'function', function: { name: item.name, arguments: item.arguments || '{}' } }
      const previous = messages[messages.length - 1]
      if (previous?.role === 'assistant') {
        previous.tool_calls = [...(previous.tool_calls || []), call]
      } else {
        messages.push({ role: 'assistant', content: null, tool_calls: [call] })
      }
    } else if (item.type === 'function_call_output') {
      messages.push({ role: 'tool', tool_call_id: item.call_id, content: String(item.output ?? '') })
    }
  }
  return messages
}

/** Converts Responses `tools` into Chat Completions tools. */
export function toolsToChatTools(tools) {
  if (!tools?.length) return undefined
  return tools.map(tool => ({
    type: 'function',
    function: {
      name: tool.name,
      ...(tool.description ? { description: tool.description } : {}),
      parameters: tool.parameters || { type: 'object', properties: {} },
    },
  }))
}

/**
 * Maps a gateway chunk stream to Responses SSE event objects.
 * `onRoute({provider, model})` receives routing metadata for usage tracking
 * only; it is never placed in an event.
 */
export async function* streamResponse({ gatewayStream, allowedTools = [], responseId, model, inputEstimate = 1, onRoute }) {
  const messageId = `msg_${responseId}`
  const reasoningId = `rs_${responseId}`
  const calls = new ToolCallAccumulator()
  let text = ''
  let reasoningChars = 0
  let messageDone = false
  let sawDone = false
  let finishReason = 'stop'
  let providerUsage = null
  let failure = null

  const fail = (code, message) => { failure ||= { code, message } }
  const drainMessage = function* () {
    if (messageDone || !text) return
    messageDone = true
    yield {
      type: 'response.output_item.done',
      item: { type: 'message', id: messageId, role: 'assistant', content: [{ type: 'output_text', text }] },
    }
  }
  const drainCalls = function* () {
    const { results } = calls.flush(allowedTools)
    for (const item of results) {
      if (item.error) {
        fail(item.error.code, item.error.message)
        continue
      }
      yield* drainMessage()
      yield {
        type: 'response.output_item.done',
        item: { type: 'function_call', id: `fc_${item.call.id}`, call_id: item.call.id, name: item.call.name, arguments: item.call.rawArguments },
      }
    }
  }

  yield { type: 'response.created', response: { id: responseId, model, provider_family: 'codeva' } }

  for await (const chunk of gatewayStream) {
    if (chunk.type === 'token') {
      if (typeof chunk.content === 'string' && chunk.content) {
        text += chunk.content
        yield { type: 'response.output_text.delta', item_id: messageId, delta: chunk.content }
      }
    } else if (chunk.type === 'reasoning') {
      if (typeof chunk.content === 'string' && chunk.content) {
        reasoningChars += chunk.content.length
        yield { type: 'response.reasoning_summary_text.delta', item_id: reasoningId, delta: chunk.content }
      }
    } else if (chunk.type === 'tool_calls_delta') {
      for (const delta of chunk.tool_calls || []) calls.add(delta)
    } else if (chunk.type === 'finish') {
      finishReason = chunk.finish_reason || 'stop'
      yield* drainCalls()
    } else if (chunk.type === 'usage') {
      const source = chunk.usage || chunk
      const input = Number(source.inputTokens ?? source.prompt_tokens)
      const output = Number(source.outputTokens ?? source.completion_tokens)
      if (Number.isFinite(input) && input >= 0 && Number.isFinite(output) && output >= 0) {
        providerUsage = { input, output, reasoning: source.reasoningTokens, cached: source.cachedTokens }
      }
      if (chunk.provider || chunk.model) onRoute?.({ provider: chunk.provider, model: chunk.model })
    } else if (chunk.type === 'info') {
      if (chunk.provider || chunk.model) onRoute?.({ provider: chunk.provider, model: chunk.model })
    } else if (chunk.type === 'error') {
      fail('PROVIDER_UNAVAILABLE', 'The model service is temporarily unavailable. Please try again.')
    } else if (chunk.type === 'done') {
      sawDone = true
      yield* drainCalls()
    }
  }

  if (!sawDone && !failure) fail('UPSTREAM_INCOMPLETE', 'The model service ended the turn before completion. Please retry.')
  yield* drainMessage()

  if (failure) {
    yield { type: 'response.failed', response: { id: responseId, status: 'failed' }, error: failure }
    return
  }

  const estimated = !providerUsage
  const usage = estimated
    ? { input_tokens: inputEstimate, output_tokens: Math.max(0, Math.ceil((text.length + calls.chars) / 4)), estimated: true }
    : { input_tokens: providerUsage.input, output_tokens: providerUsage.output, estimated: false }
  if (!estimated && Number.isFinite(Number(providerUsage.reasoning))) usage.reasoning_output_tokens = Number(providerUsage.reasoning)
  if (!estimated && Number.isFinite(Number(providerUsage.cached))) usage.cached_input_tokens = Number(providerUsage.cached)
  if (estimated && reasoningChars) usage.reasoning_output_tokens = Math.ceil(reasoningChars / 4)

  const truncated = finishReason === 'length'
  yield {
    type: 'response.completed',
    response: {
      id: responseId,
      status: truncated ? 'incomplete' : 'completed',
      ...(truncated ? { incomplete_details: { reason: 'max_output_tokens' } } : {}),
      usage,
    },
  }
}
