import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { isAllowedAppServerMethod, RENDERER_ANSWERABLE_SERVER_REQUESTS } from '../shared/appServerAllowlist.js'

export const RESTART_BACKOFF_MS = [100, 250, 500, 1000, 2500, 5000] as const

type Json = Record<string, unknown>

export interface AppServerHostOptions {
  /** Executable that runs the server. In Electron: process.execPath with ELECTRON_RUN_AS_NODE=1. */
  command: string
  args: string[]
  env?: NodeJS.ProcessEnv
  cwd?: string
  /** Answers `account/accessToken/read`. Tokens never go through env vars, argv or logs. */
  getAccessToken: () => Promise<string | null>
  /** Receives notifications and renderer-answerable server requests. */
  onMessage: (message: { kind: 'notification' | 'request'; method: string; id?: number | string; params: unknown }) => void
  onConnectionChange?: (state: 'connecting' | 'connected' | 'disconnected' | 'failed') => void
  clientInfo?: { name: string; version: string }
  requestTimeoutMs?: number
  /** Test hook. */
  spawnFn?: typeof spawn
}

interface Pending { resolve(v: unknown): void; reject(e: Error): void; timer: NodeJS.Timeout }

/** Spawns the cybercoder app-server, speaks newline-delimited JSON-RPC to it and restarts it with backoff. */
export class AppServerHost {
  private child: ChildProcess | null = null
  private buffer = ''
  private nextId = 1
  private pending = new Map<number, Pending>()
  private serverRequests = new Map<string | number, true>()
  private restartAttempt = 0
  private stopped = true
  private ready: Promise<void> | null = null
  private restartTimer: NodeJS.Timeout | null = null

  constructor(private opts: AppServerHostOptions) {}

  get running(): boolean { return !!this.child && !this.stopped }

  start(): Promise<void> {
    this.stopped = false
    return this.ensureStarted()
  }

  private ensureStarted(): Promise<void> {
    if (this.ready) return this.ready
    this.opts.onConnectionChange?.('connecting')
    this.ready = new Promise<void>((resolve, reject) => {
      const spawnFn = this.opts.spawnFn ?? spawn
      let child: ChildProcess
      try {
        child = spawnFn(this.opts.command, this.opts.args, {
          cwd: this.opts.cwd && existsSync(this.opts.cwd) ? this.opts.cwd : undefined,
          env: { ...process.env, ...this.opts.env },
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
        })
      } catch (e) {
        reject(e instanceof Error ? e : new Error(String(e)))
        return
      }
      this.child = child
      this.buffer = ''
      child.stdout?.setEncoding('utf8')
      child.stdout?.on('data', (chunk: string) => this.onData(chunk))
      // stderr is drained and discarded so a chatty server cannot block; the server never writes secrets there.
      child.stderr?.on('data', () => undefined)
      child.once('error', (err) => { this.handleExit(child); reject(err) })
      child.once('exit', () => this.handleExit(child))
      this.rawRequest('initialize', { clientInfo: this.opts.clientInfo ?? { name: 'codic-desktop', version: '0' }, capabilities: {} }, 15_000)
        .then(() => {
          this.rawNotify('initialized')
          this.restartAttempt = 0
          this.opts.onConnectionChange?.('connected')
          resolve()
        })
        .catch((e) => { reject(e instanceof Error ? e : new Error(String(e))) })
    })
    const attempt = this.ready
    attempt.catch(() => { if (this.ready === attempt) this.ready = null })
    return attempt
  }

  private handleExit(child: ChildProcess): void {
    if (this.child !== child) return
    this.child = null
    this.ready = null
    for (const [, p] of this.pending) { clearTimeout(p.timer); p.reject(new Error('app-server exited')) }
    this.pending.clear()
    this.serverRequests.clear()
    this.opts.onConnectionChange?.('disconnected')
    if (this.stopped) return
    const delay = RESTART_BACKOFF_MS[Math.min(this.restartAttempt, RESTART_BACKOFF_MS.length - 1)]
    this.restartAttempt += 1
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null
      if (this.stopped) return
      this.ensureStarted().catch(() => this.opts.onConnectionChange?.('failed'))
    }, delay)
    this.restartTimer.unref?.()
  }

  /** Request from the renderer. Rejects any method outside the allowlist. */
  async request(method: unknown, params?: unknown): Promise<unknown> {
    if (!isAllowedAppServerMethod(method)) throw new Error(`Method not allowed: ${String(method)}`)
    await this.ensureStarted()
    return this.rawRequest(method, params, this.opts.requestTimeoutMs ?? 10 * 60_000)
  }

  /** Renderer answers an approval or user-input request. */
  respond(id: unknown, method: unknown, result: unknown): boolean {
    if (typeof id !== 'number' && typeof id !== 'string') return false
    if (typeof method !== 'string' || !RENDERER_ANSWERABLE_SERVER_REQUESTS.has(method)) return false
    if (!this.serverRequests.delete(id)) return false
    this.write({ jsonrpc: '2.0', id, result })
    return true
  }

  async stop(): Promise<void> {
    this.stopped = true
    if (this.restartTimer) { clearTimeout(this.restartTimer); this.restartTimer = null }
    const child = this.child
    this.child = null
    this.ready = null
    for (const [, p] of this.pending) { clearTimeout(p.timer); p.reject(new Error('app-server stopped')) }
    this.pending.clear()
    if (child && !child.killed) { try { child.stdin?.end() } catch { /* ignore */ } child.kill() }
  }

  async restart(): Promise<void> {
    await this.stop()
    await this.start()
  }

  private rawRequest(method: string, params: unknown, timeoutMs: number): Promise<unknown> {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id); reject(new Error(`app-server request ${method} timed out`)) }, timeoutMs)
      timer.unref?.()
      this.pending.set(id, { resolve, reject, timer })
      this.write({ jsonrpc: '2.0', id, method, ...(params === undefined ? {} : { params }) })
    })
  }

  private rawNotify(method: string): void {
    this.write({ jsonrpc: '2.0', method })
  }

  private write(message: Json): void {
    try { this.child?.stdin?.write(JSON.stringify(message) + '\n') } catch { /* process is going away */ }
  }

  private onData(chunk: string): void {
    this.buffer += chunk
    let idx: number
    while ((idx = this.buffer.indexOf('\n')) >= 0) {
      const line = this.buffer.slice(0, idx).trim()
      this.buffer = this.buffer.slice(idx + 1)
      if (!line) continue
      let msg: Json
      try { msg = JSON.parse(line) as Json } catch { continue }
      void this.dispatch(msg)
    }
  }

  private async dispatch(msg: Json): Promise<void> {
    const method = typeof msg.method === 'string' ? msg.method : null
    const id = msg.id as number | string | undefined
    if (!method && id !== undefined) {
      const p = typeof id === 'number' ? this.pending.get(id) : undefined
      if (!p) return
      this.pending.delete(id as number)
      clearTimeout(p.timer)
      const err = msg.error as { message?: string } | undefined
      if (err) p.reject(new Error(err.message ?? 'app-server error'))
      else p.resolve(msg.result)
      return
    }
    if (!method) return
    if (id === undefined) { this.opts.onMessage({ kind: 'notification', method, params: msg.params }); return }
    if (method === 'account/accessToken/read') {
      let accessToken: string | null = null
      try { accessToken = await this.opts.getAccessToken() } catch { accessToken = null }
      this.write({ jsonrpc: '2.0', id, result: { accessToken } })
      return
    }
    if (RENDERER_ANSWERABLE_SERVER_REQUESTS.has(method)) {
      this.serverRequests.set(id, true)
      this.opts.onMessage({ kind: 'request', method, id, params: msg.params })
      return
    }
    this.write({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } })
  }
}
