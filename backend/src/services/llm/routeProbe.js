// A synthetic function is requested but never executed. No customer inputs.
export async function verifyChatRoute(client, model) {
  const send = async (content, extra = {}) => {
    const result = await client.chat.completions.create({
      model, messages: [{ role: 'user', content }], stream: false, max_tokens: 256, ...extra,
    }, { maxRetries: 0, timeout: 20000 })
    if (result?.model && result.model !== model) return null
    return result?.choices?.[0]?.message
  }
  let text = false
  try {
    const reply = await send('Respond with just the word OK.')
    text = /^OK[.!]?$/i.test(reply?.content?.trim() || '')
    if (!text) return { text, tools: false, outcome: 'invalid_reply' }
    const response = await send('Call check_ready with value ok. Do not answer in text.', {
      tools: [{ type: 'function', function: { name: 'check_ready', description: 'Check readiness',
        parameters: { type: 'object', properties: { value: { type: 'string', enum: ['ok'] } },
          required: ['value'], additionalProperties: false } } }],
      tool_choice: 'auto',
    })
    const call = response?.tool_calls?.length === 1 && response.tool_calls[0]
    const args = JSON.parse(call?.function?.arguments || 'null')
    const tools = Boolean(call?.type === 'function' && call.id && call.function.name === 'check_ready' &&
      args?.value === 'ok' && Object.keys(args).length === 1)
    return { text, tools, outcome: tools ? 'ok' : 'invalid_tool' }
  } catch (error) {
    const code = error?.status
    const outcome = Number.isInteger(code) && code >= 400 && code <= 599 ? 'http_' + code : 'failed'
    return { text, tools: false, outcome }
  }
}
