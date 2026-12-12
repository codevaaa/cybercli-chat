#!/usr/bin/env node
// Provider/model matrix: runs three small probes against every configured
// provider route (direct) or through POST /api/v1/coder/responses (http).
// Never prints environment values; every error is redacted before output.
import '../src/config/env.js'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { SecretScanner } from '../src/services/secretScanner.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_OUT = path.resolve(HERE, '..', '..', '.agents', 'tasks', 'codex-clone', 'provider-matrix.json')
const PROBES = ['ok', 'tool', 'roundtrip']
const ECHO_TOOL = { name: 'echo', description: 'Echo the given text back.', parameters: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } }

const USAGE = `Usage: node scripts/provider-matrix.js [--direct | --http <baseUrl>] [options]

Modes:
  --direct            Call each configured provider/model route directly (default).
  --http <baseUrl>    Call POST <baseUrl>/coder/responses for every unlocked model.
                      Example base URL: http://localhost:5000/api/v1
                      The bearer token is read from env CODER_TEST_TOKEN.

Options:
  --only <provider>   Only probe this provider (direct) or model slug prefix (http). Repeatable.
  --probes <list>     Comma-separated subset of: ${PROBES.join(',')}
  --concurrency <n>   Probes in flight at once (default 4, max 8).
  --timeout <ms>      Per-probe timeout (default 20000).
  --out <file>        Results file (default .agents/tasks/codex-clone/provider-matrix.json).
  --dry-run           List the probes that would run; make no network calls.
  --help              Show this message.`

export function parseArgs(argv) {
  const args = { mode: 'direct', baseUrl: '', only: [], probes: PROBES, concurrency: 4, timeoutMs: 20_000, out: DEFAULT_OUT, dryRun: false, help: false }
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i]
    const value = () => {
      const next = argv[i + 1]
      if (next === undefined || next.startsWith('--')) throw new Error(`${flag} needs a value`)
      i += 1
      return next
    }
    if (flag === '--help' || flag === '-h') args.help = true
    else if (flag === '--direct') args.mode = 'direct'
    else if (flag === '--http') { args.mode = 'http'; args.baseUrl = value().replace(/\/+$/, '') }
    else if (flag === '--only') args.only.push(value().toLowerCase())
    else if (flag === '--probes') {
      args.probes = value().split(',').map(item => item.trim()).filter(Boolean)
      const unknown = args.probes.filter(probe => !PROBES.includes(probe))
      if (unknown.length) throw new Error(`Unknown probe: ${unknown.join(', ')}`)
    } else if (flag === '--concurrency') args.concurrency = Math.min(8, Math.max(1, Number.parseInt(value(), 10) || 4))
    else if (flag === '--timeout') args.timeoutMs = Math.max(1000, Number.parseInt(value(), 10) || 20_000)
    else if (flag === '--out') args.out = path.resolve(value())
    else if (flag === '--dry-run') args.dryRun = true
    else throw new Error(`Unknown option: ${flag}`)
  }
  return args
}

const SECRET_ENV_NAME = /KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL/i

/** Removes secrets from a message: known patterns, bearer tokens, long opaque strings, and env secret values. */
export function redact(text) {
  let out = SecretScanner.redact(String(text ?? ''))
  for (const [name, value] of Object.entries(process.env)) {
    if (SECRET_ENV_NAME.test(name) && typeof value === 'string' && value.length >= 8) out = out.split(value).join('[redacted]')
  }
  return out
    .replace(/Bearer\s+[^\s"']+/gi, 'Bearer [redacted]')
    .replace(/\bsk-[A-Za-z0-9_-]{8,}/g, '[redacted]')
    .replace(/[A-Za-z0-9+/_=-]{32,}/g, '[redacted]')
    .slice(0, 300)
}

const probeMessages = probe => {
  if (probe === 'ok') return [{ role: 'user', content: 'Reply with exactly OK' }]
  if (probe === 'tool') return [{ role: 'user', content: 'Call the echo tool with text "pineapple". Do not reply with text.' }]
  return [
    { role: 'user', content: 'Call the echo tool with text "pineapple".' },
    { role: 'assistant', content: null, tool_calls: [{ id: 'call_probe_1', type: 'function', function: { name: 'echo', arguments: '{"text":"pineapple"}' } }] },
    { role: 'tool', tool_call_id: 'call_probe_1', content: 'pineapple' },
    { role: 'user', content: 'What word did the tool return? Reply with that word only.' },
  ]
}

/** Judges one probe from the collected text, tool calls, and usage flag. */
export function judge(probe, { text, toolCalls }) {
  if (probe === 'ok') return { ok: /\bok\b/i.test(text), toolCallOk: null }
  if (probe === 'tool') {
    const call = toolCalls.find(item => item.name === 'echo')
    let parsed = null
    try { parsed = call ? JSON.parse(call.arguments || '{}') : null } catch { parsed = null }
    const toolCallOk = Boolean(parsed && typeof parsed.text === 'string')
    return { ok: toolCallOk, toolCallOk }
  }
  return { ok: /pineapple/i.test(text), toolCallOk: null }
}

async function runDirectProbe({ provider, model }, probe, timeoutMs, deps) {
  const handle = deps.getProviderClient(provider)
  if (!handle) throw new Error('provider client unavailable')
  const signal = AbortSignal.timeout(timeoutMs)
  const tools = probe === 'ok' ? {} : {
    tools: [{ type: 'function', function: ECHO_TOOL }],
    ...(probe === 'tool' ? { tool_choice: { type: 'function', function: { name: 'echo' } } } : {}),
  }
  let text = ''
  let usageReported = false
  const calls = new Map()
  try {
    const stream = await deps.createChatStream(handle.client, { model, messages: probeMessages(probe), temperature: 0, max_tokens: 256, ...tools }, { signal })
    for await (const chunk of stream) {
      if (chunk.usage) usageReported = true
      const delta = chunk.choices?.[0]?.delta
      if (typeof delta?.content === 'string') text += delta.content
      for (const call of delta?.tool_calls || []) {
        const key = Number.isInteger(call.index) ? call.index : calls.size
        const current = calls.get(key) || { name: '', arguments: '' }
        current.name += call.function?.name || ''
        current.arguments += call.function?.arguments || ''
        calls.set(key, current)
      }
    }
    handle.reportSuccess()
  } catch (error) {
    if (!signal.aborted) handle.reportFailure(Number.isInteger(error?.status) ? error.status : 500)
    throw signal.aborted ? new Error(`timed out after ${timeoutMs} ms`) : error
  }
  return { text, toolCalls: [...calls.values()], usageReported }
}

/** Parses a Responses SSE body into text, function calls, usage, and a failure. */
export function parseResponsesSse(body) {
  const result = { text: '', toolCalls: [], usageReported: false, error: null }
  for (const block of String(body).split('\n\n')) {
    if (!block.startsWith('data: ')) continue
    let event
    try { event = JSON.parse(block.slice(6)) } catch { continue }
    if (event.type === 'response.output_text.delta') result.text += event.delta || ''
    else if (event.type === 'response.output_item.done' && event.item?.type === 'function_call') result.toolCalls.push({ name: event.item.name, arguments: event.item.arguments })
    else if (event.type === 'response.completed') result.usageReported = event.response?.usage?.estimated === false
    else if (event.type === 'response.failed' || event.type === 'error') result.error = event.error?.code || 'failed'
  }
  return result
}

const chatToInput = messages => messages.flatMap(message => {
  if (message.role === 'tool') return [{ type: 'function_call_output', call_id: message.tool_call_id, output: message.content }]
  const items = message.content ? [{ type: 'message', role: message.role, content: message.content }] : []
  for (const call of message.tool_calls || []) items.push({ type: 'function_call', call_id: call.id, name: call.function.name, arguments: call.function.arguments })
  return items
})

async function runHttpProbe({ model }, probe, timeoutMs, { baseUrl, token, fetchImpl = fetch }) {
  const res = await fetchImpl(`${baseUrl}/coder/responses`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      model,
      input: chatToInput(probeMessages(probe)),
      temperature: 0,
      max_output_tokens: 256,
      ...(probe === 'ok' ? {} : { tools: [{ type: 'function', ...ECHO_TOOL }], ...(probe === 'tool' ? { tool_choice: 'required' } : {}) }),
    }),
    signal: AbortSignal.timeout(timeoutMs),
  })
  const body = await res.text()
  if (!res.ok) {
    let code = `HTTP ${res.status}`
    try { code += ` ${JSON.parse(body).error?.code || ''}` } catch { /* non-JSON error body */ }
    throw new Error(code.trim())
  }
  const parsed = parseResponsesSse(body)
  if (parsed.error) throw new Error(parsed.error)
  return parsed
}

/** Runs `tasks` with at most `limit` in flight, keeping result order. */
export async function pool(tasks, limit) {
  const results = new Array(tasks.length)
  let next = 0
  const worker = async () => {
    while (next < tasks.length) {
      const index = next
      next += 1
      results[index] = await tasks[index]()
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker))
  return results
}

async function listTargets(args) {
  if (args.mode === 'direct') {
    const { listModelRoutes, getProviderClient } = await import('../src/services/llm/gateway.js')
    // Only providers with a key and a usable route; creating a client makes no request.
    const configured = new Map()
    const isConfigured = provider => {
      if (!configured.has(provider)) configured.set(provider, Boolean(getProviderClient(provider)))
      return configured.get(provider)
    }
    const routes = listModelRoutes().filter(route => route.provider !== 'brahma' && isConfigured(route.provider))
    return routes.filter(route => !args.only.length || args.only.includes(route.provider.toLowerCase()))
  }
  if (args.dryRun) return args.only.map(slug => ({ provider: 'coder', model: slug }))
  const res = await fetch(`${args.baseUrl}/coder/models`, { headers: { Authorization: `Bearer ${process.env.CODER_TEST_TOKEN}` }, signal: AbortSignal.timeout(args.timeoutMs) })
  if (!res.ok) throw new Error(`GET /coder/models failed with HTTP ${res.status}`)
  const { models } = await res.json()
  return models
    .filter(model => !model.locked)
    .filter(model => !args.only.length || args.only.some(prefix => model.slug.toLowerCase().startsWith(prefix)))
    .map(model => ({ provider: 'coder', model: model.slug }))
}

const table = rows => {
  const headers = ['provider', 'model', 'probe', 'ok', 'latencyMs', 'usage', 'tool', 'error']
  const cells = rows.map(row => [row.provider, row.model, row.probe, row.ok ? 'yes' : 'NO', String(row.latencyMs), row.usageReported ? 'yes' : 'no',
    row.toolCallOk === null ? '-' : row.toolCallOk ? 'yes' : 'no', row.error || ''])
  const widths = headers.map((header, i) => Math.min(60, Math.max(header.length, ...cells.map(cell => cell[i].length))))
  const line = values => values.map((value, i) => value.slice(0, widths[i]).padEnd(widths[i])).join('  ')
  return [line(headers), line(widths.map(width => '-'.repeat(width))), ...cells.map(line)].join('\n')
}

export async function main(argv = process.argv.slice(2), log = console.log) {
  let args
  try {
    args = parseArgs(argv)
  } catch (error) {
    log(`${error.message}\n\n${USAGE}`)
    return 2
  }
  if (args.help) {
    log(USAGE)
    return 0
  }
  if (args.mode === 'http' && !args.dryRun && !process.env.CODER_TEST_TOKEN) {
    log('Set CODER_TEST_TOKEN to a Codeva API key or session token for --http mode.')
    return 2
  }

  const targets = await listTargets(args)
  const jobs = targets.flatMap(target => args.probes.map(probe => ({ target, probe })))
  if (args.dryRun) {
    log(`Dry run (${args.mode}): ${jobs.length} probe(s), concurrency ${args.concurrency}, timeout ${args.timeoutMs} ms`)
    for (const { target, probe } of jobs) log(`  ${target.provider}  ${target.model}  ${probe}`)
    return 0
  }

  const gateway = args.mode === 'direct' ? await import('../src/services/llm/gateway.js') : null
  const rows = await pool(jobs.map(({ target, probe }) => async () => {
    const startedAt = Date.now()
    const row = { provider: target.provider, model: target.model, probe, ok: false, latencyMs: 0, usageReported: false, toolCallOk: probe === 'tool' ? false : null, error: null }
    try {
      const outcome = args.mode === 'direct'
        ? await runDirectProbe(target, probe, args.timeoutMs, gateway)
        : await runHttpProbe(target, probe, args.timeoutMs, { baseUrl: args.baseUrl, token: process.env.CODER_TEST_TOKEN })
      const verdict = judge(probe, outcome)
      Object.assign(row, { ok: verdict.ok, toolCallOk: verdict.toolCallOk, usageReported: outcome.usageReported })
      if (!verdict.ok) row.error = redact(`unexpected output: ${(outcome.text || JSON.stringify(outcome.toolCalls)).slice(0, 120)}`)
    } catch (error) {
      row.error = redact(error?.status ? `HTTP ${error.status} ${error.message || ''}` : error?.message || 'failed')
    }
    row.latencyMs = Date.now() - startedAt
    return row
  }), args.concurrency)

  await mkdir(path.dirname(args.out), { recursive: true })
  await writeFile(args.out, `${JSON.stringify({ generatedAt: new Date().toISOString(), mode: args.mode, results: rows }, null, 2)}\n`)
  log(table(rows))
  const passed = rows.filter(row => row.ok).length
  log(`\n${passed}/${rows.length} probes passed. Results: ${args.out}`)
  return 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(code => { process.exitCode = code }, error => {
    console.error(redact(error?.message || 'provider matrix failed'))
    process.exitCode = 1
  })
}
