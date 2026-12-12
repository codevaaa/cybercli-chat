import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createChatStream, streamMetaEvents, reasoningEffortParams } from './gateway.js'

const fakeClient = handler => {
  const calls = []
  return {
    calls,
    chat: { completions: { create: async (params, options) => { calls.push({ params, options }); return handler(params, options, calls.length) } } },
  }
}

test('createChatStream requests usage and always streams', async () => {
  const client = fakeClient(() => 'stream')
  const stream = await createChatStream(client, { model: 'm', messages: [] }, { signal: undefined })
  assert.equal(stream, 'stream')
  assert.equal(client.calls[0].params.stream, true)
  assert.deepEqual(client.calls[0].params.stream_options, { include_usage: true })
})

test('createChatStream omits stream_options when includeUsage is false', async () => {
  const client = fakeClient(() => 'stream')
  await createChatStream(client, { model: 'm' }, { includeUsage: false })
  assert.equal('stream_options' in client.calls[0].params, false)
  assert.equal(client.calls[0].params.stream, true)
})

test('createChatStream retries once without stream_options after a 400 that names it', async () => {
  const client = fakeClient((params, options, n) => {
    if (n === 1) throw Object.assign(new Error('Unknown parameter: stream_options'), { status: 400 })
    return 'second'
  })
  assert.equal(await createChatStream(client, { model: 'm' }, {}), 'second')
  assert.equal(client.calls.length, 2)
  assert.equal('stream_options' in client.calls[1].params, false)
})

test('createChatStream does not retry unrelated errors', async () => {
  const client = fakeClient(() => { throw Object.assign(new Error('bad model'), { status: 400 }) })
  await assert.rejects(createChatStream(client, { model: 'm' }, {}), /bad model/)
  assert.equal(client.calls.length, 1)
  const server = fakeClient(() => { throw Object.assign(new Error('stream_options'), { status: 500 }) })
  await assert.rejects(createChatStream(server, { model: 'm' }, {}))
  assert.equal(server.calls.length, 1)
})

test('createChatStream forwards the abort signal and does not retry after abort', async () => {
  const controller = new AbortController()
  const client = fakeClient(() => { controller.abort(); throw Object.assign(new Error('stream_options aborted'), { status: 400 }) })
  await assert.rejects(createChatStream(client, { model: 'm' }, { signal: controller.signal }))
  assert.equal(client.calls.length, 1)
  assert.equal(client.calls[0].options.signal, controller.signal)
})

test('streamMetaEvents maps usage and both reasoning field names', () => {
  const usage = streamMetaEvents({
    choices: [],
    usage: { prompt_tokens: 10, completion_tokens: 4, completion_tokens_details: { reasoning_tokens: 2 }, prompt_tokens_details: { cached_tokens: 6 } },
  }, true, 'groq', 'llama')
  assert.deepEqual(usage, [{
    type: 'usage',
    usage: { inputTokens: 10, outputTokens: 4, reasoningTokens: 2, cachedTokens: 6 },
    provider: 'groq',
    model: 'llama',
  }])
  assert.deepEqual(streamMetaEvents({ choices: [{ delta: { reasoning_content: 'think' } }] }, true, 'p', 'm'), [{ type: 'reasoning', content: 'think' }])
  assert.deepEqual(streamMetaEvents({ choices: [{ delta: { reasoning: 'hmm' } }] }, true, 'p', 'm'), [{ type: 'reasoning', content: 'hmm' }])
})

test('streamMetaEvents is silent unless the caller opted in or the data is absent', () => {
  const chunk = { choices: [{ delta: { reasoning_content: 'x' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }
  assert.deepEqual(streamMetaEvents(chunk, false, 'p', 'm'), [])
  assert.deepEqual(streamMetaEvents({ choices: [{ delta: { content: 'hi' } }] }, true, 'p', 'm'), [])
  assert.deepEqual(streamMetaEvents({ choices: [], usage: { prompt_tokens: 'x' } }, true, 'p', 'm'), [])
})

test('reasoningEffortParams only applies to OpenAI reasoning models', () => {
  assert.deepEqual(reasoningEffortParams('openrouter', 'openai/o3-mini', 'high'), { reasoning_effort: 'high' })
  assert.deepEqual(reasoningEffortParams('openai', 'gpt-5-mini', 'low'), { reasoning_effort: 'low' })
  assert.deepEqual(reasoningEffortParams('groq', 'llama-3.3-70b-versatile', 'high'), {})
  assert.deepEqual(reasoningEffortParams('openrouter', 'openai/gpt-4o-mini', 'high'), {})
  assert.deepEqual(reasoningEffortParams('openrouter', 'openai/o3-mini', 'xhigh'), {})
})
