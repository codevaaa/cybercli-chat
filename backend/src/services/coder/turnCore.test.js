import { test, mock } from 'node:test'
import assert from 'node:assert/strict'

mock.module('../CodicRateLimitStore.js', {
  namedExports: {
    CodicRateLimitStore: class {
      constructor({ prefix }) { this.prefix = prefix }
      init() {}
      async increment() { return { totalHits: 1, resetTime: new Date(Date.now() + 1000) } }
      async decrement() {}
      async resetKey() {}
      async resetAll() {}
      shutdown() {}
    },
  },
})

const core = await import('./turnCore.js')

test('resolveCoderModel maps public names and passes unknown ids through', () => {
  assert.equal(core.resolveCoderModel('codeva/ravan'), 'opencode/default')
  assert.equal(core.resolveCoderModel('RAVAN'), 'opencode/default')
  assert.equal(core.resolveCoderModel('auto'), 'auto')
  assert.equal(core.resolveCoderModel('groq/default'), 'groq/default')
})

test('getCoderCatalog always lists auto first', () => {
  const catalog = core.getCoderCatalog()
  assert.equal(catalog[0].id, 'auto')
  assert.equal(catalog.length, 7)
  assert.ok(catalog.some(item => item.id === 'codeva/chanakya'))
})

test('estimateTokens counts content and tool calls, minimum 1', () => {
  assert.equal(core.estimateTokens([{ role: 'user', content: '' }]), 1)
  assert.equal(core.estimateTokens([{ role: 'user', content: 'a'.repeat(40) }]), 10)
  const withCalls = core.estimateTokens([{ role: 'assistant', content: null, tool_calls: [{ id: 'a', type: 'function', function: { name: 'x' } }] }])
  assert.ok(withCalls > 1)
  const mixed = [{ content: [{ type: 'text', text: 'abcd' }, { type: 'image_url' }] }]
  assert.equal(core.estimateTokens(mixed), 257)
  assert.ok(core.estimateTokens(mixed, [{ name: 'example' }]) > 257)
})

test('checkQuota rejects exhausted quota and inputs larger than the remainder', () => {
  const analytics = quota => ({ quota })
  assert.equal(core.checkQuota(analytics({ monthly_token_limit: 100, tokens_used_this_month: 100 }), 1).ok, false)
  assert.equal(core.checkQuota(analytics({ monthly_token_limit: 100, tokens_used_this_month: 90 }), 10).ok, false)
  const ok = core.checkQuota(analytics({ monthly_token_limit: 100, tokens_used_this_month: 50, resets_at: 'soon' }), 10)
  assert.deepEqual({ ok: ok.ok, remaining: ok.remaining, resetsAt: ok.resetsAt }, { ok: true, remaining: 50, resetsAt: 'soon' })
  const unlimited = core.checkQuota(analytics({}), 5)
  assert.equal(unlimited.ok, true)
  assert.equal(unlimited.remaining, Infinity)
})

test('ToolCallAccumulator merges deltas by index and validates against allowed tools', () => {
  const acc = new core.ToolCallAccumulator()
  acc.add({ index: 0, id: 'c1', function: { name: 'read_', arguments: '{"path":' } })
  acc.add({ index: 0, function: { name: 'file', arguments: '"a.txt"}' } })
  acc.add({ index: 1, id: 'c2', function: { name: 'echo', arguments: '' } })
  const first = acc.flush(['read_file', 'echo'])
  assert.deepEqual(first.errors, [])
  assert.deepEqual(first.calls.map(call => [call.id, call.name, call.input]), [['c1', 'read_file', { path: 'a.txt' }], ['c2', 'echo', {}]])
  assert.equal(acc.flush(['read_file']).results.length, 0)
  assert.ok(acc.chars > 0)
})

test('ToolCallAccumulator reports unknown tools, truncated JSON, and non-object arguments', () => {
  const acc = new core.ToolCallAccumulator()
  acc.add({ index: 0, id: 'a', function: { name: 'shell_exec', arguments: '{}' } })
  acc.add({ index: 1, id: 'b', function: { name: 'echo', arguments: '{"x":' } })
  acc.add({ index: 2, id: 'c', function: { name: 'echo', arguments: '[1]' } })
  const { errors, calls } = acc.flush(['echo'])
  assert.equal(calls.length, 0)
  assert.deepEqual(errors.map(error => error.code), ['INVALID_TOOL_CALL', 'INVALID_TOOL_ARGUMENTS', 'INVALID_TOOL_ARGUMENTS'])
  assert.equal(new core.ToolCallAccumulator().flush(undefined).results.length, 0)
})

test('ToolCallAccumulator rejects every call when no tools were requested', () => {
  const acc = new core.ToolCallAccumulator()
  acc.add({ index: 0, id: 'a', function: { name: 'echo', arguments: '{}' } })
  assert.equal(acc.flush(undefined).errors[0].code, 'INVALID_TOOL_CALL')
})

test('createTurnLimiter returns express middleware', () => {
  assert.equal(typeof core.createTurnLimiter('unit-test'), 'function')
})
