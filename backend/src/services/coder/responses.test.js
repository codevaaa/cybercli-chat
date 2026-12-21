import { test, mock } from 'node:test'
import assert from 'node:assert/strict'

mock.module('../CodicRateLimitStore.js', {
  namedExports: { CodicRateLimitStore: class { constructor() {} init() {} async increment() { return { totalHits: 1 } } async decrement() {} async resetKey() {} async resetAll() {} shutdown() {} } },
})

const { inputToChatMessages, toolsToChatTools, streamResponse } = await import('./responses.js')

async function* chunks(list) { for (const chunk of list) yield chunk }
const collect = async (list, options = {}) => {
  const events = []
  for await (const event of streamResponse({ gatewayStream: chunks(list), allowedTools: ['echo', 'read_file'], responseId: 'r1', model: 'auto', inputEstimate: 5, ...options })) events.push(event)
  return events
}
const types = events => events.map(event => event.type)

test('inputToChatMessages converts every item kind and drops reasoning', () => {
  const messages = inputToChatMessages({
    instructions: 'be brief',
    input: [
      { type: 'message', role: 'developer', content: 'dev note' },
      { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'hi' }, { type: 'input_text', text: 'there' }] },
      { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'look' }, { type: 'input_image', image_url: 'data:image/png;base64,AAAA' }] },
      { type: 'reasoning', summary: [{ type: 'summary_text', text: 'thought' }] },
      { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'calling' }] },
      { type: 'function_call', call_id: 'c1', name: 'echo', arguments: '{"text":"a"}' },
      { type: 'function_call', call_id: 'c2', name: 'echo', arguments: '{"text":"b"}' },
      { type: 'function_call_output', call_id: 'c1', output: 'a' },
      { type: 'function_call_output', call_id: 'c2', output: 'b' },
    ],
  })
  assert.deepEqual(messages[0], { role: 'system', content: 'be brief', _skip_inject: true })
  assert.deepEqual(messages[1], { role: 'system', content: 'dev note', _skip_inject: true })
  assert.deepEqual(messages[2], { role: 'user', content: 'hi\nthere' })
  assert.deepEqual(messages[3].content, [{ type: 'text', text: 'look' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } }])
  assert.equal(messages[4].role, 'assistant')
  assert.equal(messages[4].content, 'calling')
  assert.deepEqual(messages[4].tool_calls.map(call => call.id), ['c1', 'c2'])
  assert.deepEqual(messages.slice(5), [
    { role: 'tool', tool_call_id: 'c1', content: 'a' },
    { role: 'tool', tool_call_id: 'c2', content: 'b' },
  ])
  assert.equal(messages.length, 7)
})

test('a function_call with no preceding assistant message gets its own assistant message', () => {
  const messages = inputToChatMessages({ input: [{ type: 'function_call', call_id: 'c1', name: 'echo', arguments: '' }] })
  assert.deepEqual(messages, [{ role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'echo', arguments: '{}' } }] }])
})

test('toolsToChatTools wraps tools and returns undefined for none', () => {
  assert.equal(toolsToChatTools([]), undefined)
  assert.deepEqual(toolsToChatTools([{ type: 'function', name: 'echo', description: 'd', parameters: { type: 'object' } }]),
    [{ type: 'function', function: { name: 'echo', description: 'd', parameters: { type: 'object' } } }])
})

test('text stream emits deltas, one message item, and completed with estimated usage', async () => {
  const events = await collect([
    { type: 'info', provider: 'groq', model: 'x' },
    { type: 'token', content: 'Hel' }, { type: 'token', content: 'lo' },
    { type: 'finish', finish_reason: 'stop' }, { type: 'done' },
  ])
  assert.deepEqual(types(events), ['response.created', 'response.output_text.delta', 'response.output_text.delta', 'response.output_item.done', 'response.completed'])
  assert.deepEqual(events[0].response, { id: 'r1', model: 'auto', provider_family: 'codeva' })
  assert.equal(events[3].item.content[0].text, 'Hello')
  assert.equal(events[4].response.status, 'completed')
  assert.deepEqual(events[4].response.usage, { input_tokens: 5, output_tokens: 2, estimated: true })
  assert.equal(JSON.stringify(events).includes('groq'), false)
})

test('provider usage replaces the estimate and reports the route through onRoute only', async () => {
  const routes = []
  const events = await collect([
    { type: 'token', content: 'x' }, { type: 'finish', finish_reason: 'stop' },
    { type: 'usage', usage: { inputTokens: 9, outputTokens: 3, reasoningTokens: 1, cachedTokens: 4 }, provider: 'groq', model: 'm' },
    { type: 'done' },
  ], { onRoute: route => routes.push(route) })
  assert.deepEqual(events.at(-1).response.usage, { input_tokens: 9, output_tokens: 3, estimated: false, reasoning_output_tokens: 1, cached_input_tokens: 4 })
  assert.deepEqual(routes, [{ provider: 'groq', model: 'm' }])
})

test('reasoning chunks become reasoning summary deltas', async () => {
  const events = await collect([{ type: 'reasoning', content: 'think' }, { type: 'token', content: 'a' }, { type: 'finish', finish_reason: 'stop' }, { type: 'done' }])
  const delta = events.find(event => event.type === 'response.reasoning_summary_text.delta')
  assert.deepEqual(delta, { type: 'response.reasoning_summary_text.delta', item_id: 'rs_r1', delta: 'think' })
})

test('two parallel tool calls produce two function_call items after the message', async () => {
  const events = await collect([
    { type: 'token', content: 'ok' },
    { type: 'tool_calls_delta', tool_calls: [{ index: 0, id: 'a', function: { name: 'echo', arguments: '{"text":' } }, { index: 1, id: 'b', function: { name: 'read_file', arguments: '{"path":"x"}' } }] },
    { type: 'tool_calls_delta', tool_calls: [{ index: 0, function: { arguments: '"hi"}' } }] },
    { type: 'finish', finish_reason: 'tool_calls' }, { type: 'done' },
  ])
  const items = events.filter(event => event.type === 'response.output_item.done').map(event => event.item)
  assert.deepEqual(items.map(item => item.type), ['message', 'function_call', 'function_call'])
  assert.deepEqual(items[1], { type: 'function_call', id: 'fc_a', call_id: 'a', name: 'echo', arguments: '{"text":"hi"}' })
  assert.equal(items[2].call_id, 'b')
  assert.equal(events.at(-1).type, 'response.completed')
})

test('a tool that was not requested fails the response with INVALID_TOOL_CALL', async () => {
  const events = await collect([
    { type: 'tool_calls_delta', tool_calls: [{ index: 0, id: 'a', function: { name: 'shell_exec', arguments: '{}' } }] },
    { type: 'finish', finish_reason: 'tool_calls' }, { type: 'done' },
  ])
  assert.equal(events.at(-1).type, 'response.failed')
  assert.equal(events.at(-1).error.code, 'INVALID_TOOL_CALL')
  assert.equal(types(events).includes('response.completed'), false)
})

test('truncated tool arguments fail with INVALID_TOOL_ARGUMENTS', async () => {
  const events = await collect([
    { type: 'tool_calls_delta', tool_calls: [{ index: 0, id: 'a', function: { name: 'echo', arguments: '{"text":' } }] },
    { type: 'finish', finish_reason: 'length' }, { type: 'done' },
  ])
  assert.equal(events.at(-1).error.code, 'INVALID_TOOL_ARGUMENTS')
})

test('finish_reason length completes as incomplete with max_output_tokens', async () => {
  const events = await collect([{ type: 'token', content: 'cut' }, { type: 'finish', finish_reason: 'length' }, { type: 'done' }])
  assert.deepEqual(events.at(-1).response.incomplete_details, { reason: 'max_output_tokens' })
  assert.equal(events.at(-1).response.status, 'incomplete')
})

test('provider error yields response.failed without upstream text', async () => {
  const events = await collect([{ type: 'error', content: 'secret upstream detail' }])
  assert.equal(events.at(-1).type, 'response.failed')
  assert.equal(events.at(-1).error.code, 'PROVIDER_UNAVAILABLE')
  assert.equal(JSON.stringify(events).includes('secret'), false)
})

test('a stream that ends without done fails with UPSTREAM_INCOMPLETE but keeps partial text', async () => {
  const events = await collect([{ type: 'token', content: 'part' }])
  assert.equal(events.at(-1).error.code, 'UPSTREAM_INCOMPLETE')
  assert.ok(events.some(event => event.type === 'response.output_item.done' && event.item.content[0].text === 'part'))
})

test('zero counters estimate missing tokens and preserve measured input',async()=>{
  const events=await collect([{type:'token',content:'Hello'}, {type:'usage',usage:{inputTokens:19,outputTokens:0}}, {type:'done'}])
  assert.deepEqual(events.at(-1).response.usage,{input_tokens:19,output_tokens:2,estimated:true})
})
