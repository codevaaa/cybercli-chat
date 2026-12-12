import { afterEach, describe, expect, it } from 'vitest'
import { AppServerHost, RESTART_BACKOFF_MS } from './appServerHost.js'

// A tiny JSON-RPC server speaking newline-delimited JSON, run with the current node binary.
const FAKE_SERVER = `
let buf = ''
const send = (m) => process.stdout.write(JSON.stringify(m) + '\\n')
process.stdin.setEncoding('utf8')
process.stdin.on('data', (c) => {
  buf += c
  let i
  while ((i = buf.indexOf('\\n')) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1)
    if (!line.trim()) continue
    const m = JSON.parse(line)
    if (m.method === 'initialize') send({ jsonrpc: '2.0', id: m.id, result: { serverInfo: { name: 'fake' } } })
    else if (m.method === 'thread/list') send({ jsonrpc: '2.0', id: m.id, result: { data: [] } })
    else if (m.method === 'config/read') {
      send({ jsonrpc: '2.0', id: m.id, result: { config: {} } })
      send({ jsonrpc: '2.0', id: 900, method: 'account/accessToken/read' })
    } else if (m.method === 'turn/start') {
      send({ jsonrpc: '2.0', id: m.id, result: { turn: { id: 't1' } } })
      send({ jsonrpc: '2.0', id: 901, method: 'item/commandExecution/requestApproval', params: { command: 'ls' } })
      send({ jsonrpc: '2.0', method: 'turn/started', params: { turnId: 't1' } })
    } else if (m.id === 900) send({ jsonrpc: '2.0', method: 'test/token', params: m.result })
    else if (m.id === 901) send({ jsonrpc: '2.0', method: 'test/approval', params: m.result })
    else if (m.method === 'test/crash') process.exit(3)
  }
})
`

const hosts: AppServerHost[] = []
afterEach(async () => { await Promise.all(hosts.splice(0).map((h) => h.stop())) })

function makeHost(getAccessToken: () => Promise<string | null> = async () => 'tok-123') {
  const messages: Array<{ kind: string; method: string; id?: number | string; params: unknown }> = []
  const states: string[] = []
  const host = new AppServerHost({
    command: process.execPath,
    args: ['-e', FAKE_SERVER],
    getAccessToken,
    onMessage: (m) => messages.push(m),
    onConnectionChange: (s) => states.push(s),
  })
  hosts.push(host)
  return { host, messages, states }
}

const waitFor = async (cond: () => boolean, ms = 4000) => {
  const start = Date.now()
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error('timed out waiting for condition')
    await new Promise((r) => setTimeout(r, 10))
  }
}

describe('AppServerHost', () => {
  it('initializes, forwards allowlisted requests and rejects others without touching the process', async () => {
    const { host, states } = makeHost()
    await host.start()
    expect(states).toContain('connected')
    await expect(host.request('thread/list', {})).resolves.toEqual({ data: [] })
    await expect(host.request('initialize', {})).rejects.toThrow(/not allowed/i)
    await expect(host.request('account/accessToken/read')).rejects.toThrow(/not allowed/i)
  })

  it('answers account/accessToken/read from main and never forwards it to the renderer', async () => {
    const { host, messages } = makeHost(async () => 'tok-123')
    await host.start()
    await host.request('config/read', {})
    await waitFor(() => messages.some((m) => m.method === 'test/token'))
    expect(messages.find((m) => m.method === 'test/token')?.params).toEqual({ accessToken: 'tok-123' })
    expect(messages.some((m) => m.method === 'account/accessToken/read')).toBe(false)
  })

  it('routes approvals to the renderer and only accepts a response once for a known request', async () => {
    const { host, messages } = makeHost()
    await host.start()
    await host.request('turn/start', {})
    await waitFor(() => messages.some((m) => m.kind === 'request'))
    const req = messages.find((m) => m.kind === 'request')!
    expect(req.method).toBe('item/commandExecution/requestApproval')
    expect(host.respond(req.id, 'account/accessToken/read', { accessToken: 'x' })).toBe(false)
    expect(host.respond(req.id, req.method, { decision: 'accept' })).toBe(true)
    expect(host.respond(req.id, req.method, { decision: 'accept' })).toBe(false)
    await waitFor(() => messages.some((m) => m.method === 'test/approval'))
    expect(messages.find((m) => m.method === 'test/approval')?.params).toEqual({ decision: 'accept' })
  })

  it('reports a failed token read as null instead of throwing', async () => {
    const { host, messages } = makeHost(async () => { throw new Error('no session') })
    await host.start()
    await host.request('config/read', {})
    await waitFor(() => messages.some((m) => m.method === 'test/token'))
    expect(messages.find((m) => m.method === 'test/token')?.params).toEqual({ accessToken: null })
  })

  it('uses the documented restart backoff', () => {
    expect([...RESTART_BACKOFF_MS]).toEqual([100, 250, 500, 1000, 2500, 5000])
  })
})
