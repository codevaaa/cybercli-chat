// Only the authenticated, text-only voice route may select this small, fixed model.
// The route owns the persona, rate limit and shared token budget.
export async function* voiceReply(options, open, fallback) {
  const { messages, signal, outputBudget } = options
  const route = open?.('cantrustai')
  if (!route) return yield* fallback(options)
  const context = messages.slice(-16,-1).map(({role,content})=>({role,content:content.slice(-1600)}))
  const prompt = messages.at(-1).content
  const controller = new AbortController()
  // Only fail over before the first spoken token. A partial reply must not
  // be replayed or billed twice if the caller interrupts.
  const deadline = setTimeout(()=>controller.abort(), 1800)
  let started = false
  let idle
  try {
    const stream = await route.client.chat.completions.create({
      model:'anthropic/claude-haiku-5.5',
      messages:[{role:'system',content:prompt}, ...context],
      temperature:0.5, max_tokens:Math.min(outputBudget,120), stream:true,
      stream_options:{include_usage:true},
    }, {signal:AbortSignal.any([signal,controller.signal]), maxRetries:0, timeout:10000})
    for await (const chunk of stream) {
      if (signal.aborted) return
      if (chunk.error) throw new Error('Voice unavailable')
      const content = chunk.choices?.[0]?.delta?.content
      if (typeof content === 'string' && content) {
        clearTimeout(deadline)
        clearTimeout(idle)
        idle=setTimeout(()=>controller.abort(),6500)
        started = true
        yield {type:'token',content}
      }
      const {prompt_tokens:inputTokens, completion_tokens:outputTokens} = chunk.usage || {}
      if (started && [inputTokens,outputTokens].every(n=>Number.isSafeInteger(n) && n>0)) {
        yield {type:'usage',usage:{inputTokens,outputTokens}}
      }
    }
    if (!started) throw new Error('No voice reply')
    route.reportSuccess()
    yield {type:'done'}
    return
  } catch (error) {
    if (signal.aborted) return
    route.reportFailure(error.status || (controller.signal.aborted ? 504 : 503))
    // Never start a second completion after speech began.
    const connectionLost=['APIConnectionError','APIConnectionTimeoutError'].includes(error.name) ||
      ['ECONNRESET','ETIMEDOUT','EAI_AGAIN'].includes(error.code || error.cause?.code)
    if (started || (!controller.signal.aborted && !connectionLost && ![400,401,402,403,404,408,429,500,502,503,504].includes(error.status))) throw error
  } finally {
    clearTimeout(deadline)
    clearTimeout(idle)
    controller.abort()
  }
  yield* fallback(options)
}
