import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseArgs, redact, judge, parseResponsesSse, pool, main } from './provider-matrix.js'

test('parseArgs reads modes and options and rejects unknown flags', () => {
  const args = parseArgs(['--http', 'http://x/api/v1/', '--only', 'Groq', '--probes', 'ok,tool', '--concurrency', '20', '--dry-run'])
  assert.equal(args.mode, 'http')
  assert.equal(args.baseUrl, 'http://x/api/v1')
  assert.deepEqual(args.only, ['groq'])
  assert.deepEqual(args.probes, ['ok', 'tool'])
  assert.equal(args.concurrency, 8)
  assert.equal(args.dryRun, true)
  assert.equal(parseArgs([]).concurrency, 4)
  assert.equal(parseArgs([]).timeoutMs, 20_000)
  assert.throws(() => parseArgs(['--nope']), /Unknown option/)
  assert.throws(() => parseArgs(['--probes', 'bad']), /Unknown probe/)
  assert.throws(() => parseArgs(['--only']), /needs a value/)
})

test('redact strips bearer tokens, sk- keys, long tokens, and env secret values', () => {
  const previous = process.env.MATRIX_TEST_API_KEY
  process.env.MATRIX_TEST_API_KEY = 'plainsecretvalue'
  try {
    const out = redact('401 Bearer abc.def sk-abcdefghijk key=plainsecretvalue ' + 'Z'.repeat(40))
    assert.equal(out.includes('abc.def'), false)
    assert.equal(out.includes('sk-abcdefghijk'), false)
    assert.equal(out.includes('plainsecretvalue'), false)
    assert.equal(out.includes('Z'.repeat(40)), false)
    assert.match(out, /^401/)
  } finally {
    if (previous === undefined) delete process.env.MATRIX_TEST_API_KEY
    else process.env.MATRIX_TEST_API_KEY = previous
  }
})

test('judge scores each probe', () => {
  assert.equal(judge('ok', { text: 'OK', toolCalls: [] }).ok, true)
  assert.equal(judge('ok', { text: 'nope', toolCalls: [] }).ok, false)
  assert.deepEqual(judge('tool', { text: '', toolCalls: [{ name: 'echo', arguments: '{"text":"pineapple"}' }] }), { ok: true, toolCallOk: true })
  assert.deepEqual(judge('tool', { text: '', toolCalls: [{ name: 'echo', arguments: '{"text":' }] }), { ok: false, toolCallOk: false })
  assert.equal(judge('roundtrip', { text: 'Pineapple', toolCalls: [] }).ok, true)
})

test('parseResponsesSse collects text, calls, usage, and failures', () => {
  const body = [
    { type: 'response.created', response: {} },
    { type: 'response.output_text.delta', delta: 'O' },
    { type: 'response.output_text.delta', delta: 'K' },
    { type: 'response.output_item.done', item: { type: 'function_call', name: 'echo', arguments: '{}' } },
    { type: 'response.completed', response: { usage: { estimated: false } } },
  ].map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + ': ping\n\n'
  assert.deepEqual(parseResponsesSse(body), { text: 'OK', toolCalls: [{ name: 'echo', arguments: '{}' }], usageReported: true, error: null })
  assert.equal(parseResponsesSse(`data: ${JSON.stringify({ type: 'response.failed', error: { code: 'RATE_LIMITED' } })}\n\n`).error, 'RATE_LIMITED')
})

test('pool never runs more than the limit at once and keeps order', async () => {
  let active = 0
  let peak = 0
  const tasks = Array.from({ length: 10 }, (_, i) => async () => {
    active += 1
    peak = Math.max(peak, active)
    await new Promise(resolve => setTimeout(resolve, 5))
    active -= 1
    return i
  })
  assert.deepEqual(await pool(tasks, 4), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
  assert.equal(peak, 4)
})

test('main prints usage for --help and exits 2 for bad flags', async () => {
  const lines = []
  assert.equal(await main(['--help'], line => lines.push(line)), 0)
  assert.match(lines.join('\n'), /Usage: node scripts\/provider-matrix\.js/)
  assert.equal(await main(['--bogus'], () => {}), 2)
})

test('http dry run lists probes without a token or network', async () => {
  const lines = []
  const previous = process.env.CODER_TEST_TOKEN
  delete process.env.CODER_TEST_TOKEN
  try {
    assert.equal(await main(['--http', 'http://127.0.0.1:9', '--only', 'auto', '--dry-run'], line => lines.push(line)), 0)
  } finally {
    if (previous !== undefined) process.env.CODER_TEST_TOKEN = previous
  }
  assert.match(lines[0], /3 probe\(s\)/)
})
