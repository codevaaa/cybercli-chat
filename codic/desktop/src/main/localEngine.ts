import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { AppServerMessage, CodicCheckpointSummary, CodicRuntimeEvent, ModelOption } from '../shared/contracts.js'

/**
 * In-process agent service. It answers the same JSON-RPC style methods the renderer sends to the app-server, and runs
 * turns through CodicRuntimeBridge. The renderer cannot tell which one is behind the bridge.
 */

type Rec = Record<string, any>
type Role = 'user' | 'assistant'

export interface EngineRuntime {
  startTask(request: {
    workspacePath: string
    prompt: string
    model: string
    reasoningEffort?: 'low' | 'medium' | 'high'
    approvalPolicy?: 'ask' | 'safe-reads' | 'full-access'
    messages?: Array<{ role: Role; content: string }>
    taskId?: string
  }): { taskId: string }
  cancelTask(taskId: string): void
  resolveApproval(request: { taskId: string; approvalId: string; decision: 'allow' | 'deny' }): boolean
  listCheckpoints(taskId: string, workspacePath: string): CodicCheckpointSummary[]
  restoreCheckpoint(taskId: string, workspacePath: string, seq: number): { restored: number; deleted: number }
}

export interface LocalEngineOptions {
  runtime: EngineRuntime
  emit(message: AppServerMessage): void
  loadModels(): Promise<{ models: ModelOption[]; plan?: string }>
  loadAccount(): Promise<Rec>
  /** JSON file for threads and config. Omit for an in-memory engine (tests). */
  stateFile?: string
  /** True when a path is inside a project the user added. */
  isAllowedPath(target: string): boolean
  newId?: () => string
  now?: () => number
}

interface StoredTurn { id: string; items: Rec[]; status: 'completed' | 'interrupted' | 'failed' | 'inProgress'; error: { message: string } | null; taskIds: string[]; checkpoints: CodicCheckpointSummary[]; usage?: { input: number; output: number } }
interface StoredThread {
  id: string; preview: string; modelProvider: string; createdAt: number; updatedAt: number; path: null; cwd: string
  forkedFromId: string | null; name: string | null; archived: boolean; model: string | null; approvalPolicy: string | null; sandbox: string | null
  turns: StoredTurn[]
}
interface Run {
  threadId: string; turnId: string; taskId: string; workspace: string; model: string; effort: 'low' | 'medium' | 'high'
  approval: 'ask' | 'safe-reads' | 'full-access'; planMode: boolean; prompt: string
  messageId: string | null; messageText: string; fullText: string; seq: number
  tools: Map<string, { itemId: string; startedAt: number }>
  steer: { text: string } | null
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const GIT_READ_SUBCOMMANDS = new Set(['diff', 'status', 'log', 'show', 'rev-parse', 'ls-files', 'remote', 'branch', 'worktree', 'config'])
const PLAN_PREFIX = 'Plan mode. Investigate with read-only tools and reply with a short, numbered plan. Do not edit files or run commands that change anything.\n\n'
const MAX_HISTORY_MESSAGES = 40

const unsupported = (what: string) => new Error(`${what} is not available in this build yet.`)

/** Turns a raw gateway or network failure into text the user can act on. */
export function describeRunError(message: string | undefined): string {
  const raw = (message ?? '').trim()
  if (/auth_issue|provider[_ ]unavailable|temporarily unavailable|degraded|upstream|\b50[234]\b|ECONNRESET|ENOTFOUND|fetch failed|timed out|timeout/i.test(raw)) {
    return 'The model provider is unavailable right now. Try another model or retry in a moment.'
  }
  if (/\b401\b|sign in|unauthori[sz]ed/i.test(raw)) return 'Sign in to your Codeva account to use Codic’s model service.'
  if (/\b429\b|rate limit|quota|limit reached/i.test(raw)) return 'You reached a usage limit. Check Usage in your account menu, then retry later.'
  return raw || 'The task stopped before it finished.'
}

/** Reads a git command from the renderer and keeps it read-only. */
export function checkGitReadCommand(command: unknown): string[] {
  if (!Array.isArray(command) || command.length < 2 || command.some((c) => typeof c !== 'string' || c.includes('\0')) || command[0] !== 'git') throw new Error('Only read-only git commands can be run here.')
  const args = command.slice(1) as string[]
  const sub = args[0]
  if (!GIT_READ_SUBCOMMANDS.has(sub)) throw new Error('That git command is not allowed here.')
  if (args.some((a) => /^(--output|--exec-path|--ext-diff|-c|--config|--upload-pack|--receive-pack)(=|$)/.test(a))) throw new Error('That git option is not allowed here.')
  if (sub === 'worktree' && args[1] !== 'list') throw new Error('Use the worktree controls to change worktrees.')
  if (sub === 'config' && !(args[1] === '--get' || args[1] === '--get-all' || args[1] === '--list')) throw new Error('That git command is not allowed here.')
  if (sub === 'remote' && args.length > 1 && !['-v', 'get-url', 'show'].includes(args[1])) throw new Error('That git command is not allowed here.')
  if (sub === 'branch' && args.slice(1).some((a) => !/^(--list|-a|-r|-v|-vv|--show-current)$/.test(a))) throw new Error('That git command is not allowed here.')
  return sub === 'diff' ? [sub, '--no-ext-diff', ...args.slice(1)] : args
}

export class LocalEngine {
  private threads = new Map<string, StoredThread>()
  private config: Rec = {}
  private runsByTask = new Map<string, Run>()
  private runsByThread = new Map<string, Run>()
  private approvals = new Map<string, { taskId: string; threadId: string }>()
  private sessionApproved = new Set<string>()
  private readonly newId: () => string
  private readonly now: () => number

  constructor(private readonly opts: LocalEngineOptions) {
    this.newId = opts.newId ?? randomUUID
    this.now = opts.now ?? Date.now
    this.load()
  }

  // ---- persistence -------------------------------------------------------------------------------------------
  private load(): void {
    const file = this.opts.stateFile
    if (!file || !existsSync(file)) return
    try {
      const data = JSON.parse(readFileSync(file, 'utf8')) as { threads?: StoredThread[]; config?: Rec }
      for (const t of data.threads ?? []) {
        for (const turn of t.turns) {
          // A turn that was running when the app closed cannot continue.
          if (turn.status === 'inProgress') { turn.status = 'interrupted'; turn.error = { message: 'Codic closed before this task finished.' } }
          turn.taskIds ??= []
          turn.checkpoints ??= []
        }
        this.threads.set(t.id, t)
      }
      if (data.config && typeof data.config === 'object') this.config = data.config
    } catch { /* A damaged state file starts fresh; the original is left untouched until the next save. */ }
  }

  private save(): void {
    const file = this.opts.stateFile
    if (!file) return
    try {
      mkdirSync(path.dirname(file), { recursive: true })
      const tmp = `${file}.tmp`
      writeFileSync(tmp, JSON.stringify({ version: 1, threads: [...this.threads.values()], config: this.config }), { mode: 0o600 })
      renameSync(tmp, file)
    } catch { /* A failed save must not interrupt a running turn. */ }
  }

  // ---- helpers -----------------------------------------------------------------------------------------------
  private sec(): number { return Math.floor(this.now() / 1000) }
  private notify(method: string, params: Rec): void { this.opts.emit({ kind: 'notification', method, params }) }
  private thread(id: unknown): StoredThread {
    const t = typeof id === 'string' ? this.threads.get(id) : undefined
    if (!t) throw new Error('That chat no longer exists.')
    return t
  }
  private view(t: StoredThread, withTurns: boolean): Rec {
    const active = this.runsByThread.get(t.id)
    const { archived: _a, model: _m, approvalPolicy: _p, sandbox: _s, turns, ...rest } = t
    return {
      ...rest,
      status: active ? { type: 'active', activeFlags: [...this.approvals.values()].some((a) => a.threadId === t.id) ? ['waitingOnApproval'] : [] } : { type: 'idle' },
      turns: withTurns ? turns.map(({ taskIds: _t, checkpoints: _c, usage: _u, ...turn }) => turn) : [],
    }
  }
  private storedTurn(run: Run): StoredTurn | undefined { return this.threads.get(run.threadId)?.turns.find((x) => x.id === run.turnId) }
  private putItem(run: Run, item: Rec): void {
    const turn = this.storedTurn(run)
    if (!turn) return
    const i = turn.items.findIndex((x) => x.id === item.id)
    if (i < 0) turn.items.push(item); else turn.items[i] = item
  }
  private emitItem(run: Run, kind: 'item/started' | 'item/completed', item: Rec): void {
    this.putItem(run, item)
    this.notify(kind, { threadId: run.threadId, turnId: run.turnId, item })
  }

  private history(thread: StoredThread, excludeTurnId?: string): Array<{ role: Role; content: string }> {
    const messages: Array<{ role: Role; content: string }> = []
    for (const turn of thread.turns) {
      if (turn.id === excludeTurnId || turn.status === 'inProgress') continue
      const user = turn.items.filter((i) => i.type === 'userMessage').map((i) => inputText(i.content)).join('\n').trim()
      const assistant = turn.items.filter((i) => i.type === 'agentMessage').map((i) => String(i.text ?? '')).join('\n\n').trim()
      if (user) messages.push({ role: 'user', content: user })
      if (assistant) messages.push({ role: 'assistant', content: assistant })
    }
    return messages.slice(-MAX_HISTORY_MESSAGES)
  }

  // ---- requests ----------------------------------------------------------------------------------------------
  async request(method: string, params: unknown): Promise<unknown> {
    const p = (params && typeof params === 'object' ? params : {}) as Rec
    switch (method) {
      case 'thread/start': return this.threadStart(p)
      case 'thread/resume': case 'thread/read': return { thread: this.view(this.thread(p.threadId), true) }
      case 'thread/list': return this.threadList(p)
      case 'thread/loaded/list': return { data: [...this.runsByThread.keys()] }
      case 'thread/name/set': {
        const t = this.thread(p.threadId)
        t.name = typeof p.name === 'string' ? p.name.trim().slice(0, 120) || null : null
        this.save(); this.notify('thread/name/updated', { threadId: t.id, name: t.name })
        return {}
      }
      case 'thread/archive': case 'thread/unarchive': {
        const t = this.thread(p.threadId)
        if (this.runsByThread.has(t.id)) throw new Error('Stop the running task before archiving this chat.')
        t.archived = method === 'thread/archive'
        this.save(); this.notify(t.archived ? 'thread/archived' : 'thread/unarchived', { threadId: t.id })
        return {}
      }
      case 'thread/delete': {
        const t = this.thread(p.threadId)
        if (this.runsByThread.has(t.id)) throw new Error('Stop the running task before deleting this chat.')
        this.threads.delete(t.id)
        this.save(); this.notify('thread/deleted', { threadId: t.id })
        return {}
      }
      case 'thread/fork': return this.threadFork(p)
      case 'thread/rollback': {
        const t = this.thread(p.threadId)
        if (this.runsByThread.has(t.id)) throw new Error('Stop the running task first.')
        const n = Math.max(1, Math.min(t.turns.length, Number(p.numTurns) || 1))
        t.turns.splice(t.turns.length - n, n)
        t.updatedAt = this.sec(); this.save()
        return { thread: this.view(t, true) }
      }
      case 'turn/start': return this.turnStart(p)
      case 'turn/steer': return this.turnSteer(p)
      case 'turn/interrupt': {
        const run = this.runsByThread.get(String(p.threadId))
        if (run) this.opts.runtime.cancelTask(run.taskId)
        return {}
      }
      case 'codic/checkpoint/list': {
        const t = this.thread(p.threadId)
        return { data: t.turns.flatMap((turn) => turn.checkpoints.map((c) => ({ ...c, turnId: turn.id }))) }
      }
      case 'codic/checkpoint/restore': return this.checkpointRestore(p)
      case 'model/list': return this.modelList()
      case 'modelProvider/list': return { data: [{ id: 'codeva', name: 'Codeva gateway' }] }
      case 'permissionProfile/list': return { data: [{ id: 'default' }, { id: 'read-only' }, { id: 'full-access' }] }
      case 'collaborationMode/list': return { data: [{ id: 'default', name: 'Code' }, { id: 'plan', name: 'Plan' }] }
      case 'experimentalFeature/list': return { data: [] }
      case 'config/read': return { config: this.config, origins: {} }
      case 'config/value/write': this.writeConfig(p.keyPath, p.value); return { status: 'ok' }
      case 'config/batchWrite': {
        const edits = Array.isArray(p.edits) ? p.edits : []
        for (const e of edits) this.writeConfig((e as Rec).keyPath, (e as Rec).value)
        return { status: 'ok' }
      }
      case 'account/read': return this.accountRead()
      case 'account/rateLimits/read': return this.rateLimits()
      case 'mcpServerStatus/list': case 'skills/list': case 'hooks/list': return { data: [] }
      case 'config/mcpServer/reload': return {}
      case 'fs/readDirectory': return this.readDirectory(p)
      case 'fs/readFile': return this.readFile(p)
      case 'command/exec': return this.exec(p)
      case 'thread/compact/start': throw unsupported('Compacting a chat')
      case 'thread/shellCommand': throw unsupported('Running a shell command in a chat')
      case 'review/start': throw unsupported('Review mode')
      case 'gitDiffToRemote': throw unsupported('Diff to remote')
      case 'account/login/start': case 'account/logout': throw new Error('Use the account menu to sign in or out.')
      case 'mcpServer/tool/call': throw unsupported('Calling MCP tools')
      case 'skills/config/write': throw unsupported('Editing skills')
      case 'fuzzyFileSearch/sessionStart': case 'fuzzyFileSearch/sessionUpdate': case 'fuzzyFileSearch/sessionStop': throw unsupported('Fuzzy file search')
      default: throw new Error(`Method not supported: ${method}`)
    }
  }

  /** Answers an approval request. `decision` follows the renderer's ApprovalDecision values. */
  respond(id: unknown, _method: unknown, result: unknown): boolean {
    if (typeof id !== 'string') return false
    const entry = this.approvals.get(id)
    if (!entry) return false
    this.approvals.delete(id)
    const decision = (result as Rec | null)?.decision
    if (decision === 'acceptForSession') this.sessionApproved.add(entry.threadId)
    const allow = decision === 'accept' || decision === 'acceptForSession'
    this.notify('serverRequest/resolved', { requestId: id, threadId: entry.threadId })
    return this.opts.runtime.resolveApproval({ taskId: entry.taskId, approvalId: id, decision: allow ? 'allow' : 'deny' })
  }

  hasActiveRun(): boolean { return this.runsByTask.size > 0 }

  stopAll(): void { for (const run of [...this.runsByTask.values()]) this.opts.runtime.cancelTask(run.taskId) }

  // ---- thread methods ----------------------------------------------------------------------------------------
  private threadStart(p: Rec): Rec {
    const cwd = typeof p.cwd === 'string' ? p.cwd : ''
    if (!cwd || !this.opts.isAllowedPath(cwd)) throw new Error('Choose a project folder first.')
    const t: StoredThread = {
      id: this.newId(), preview: '', modelProvider: 'codeva', createdAt: this.sec(), updatedAt: this.sec(), path: null, cwd,
      forkedFromId: null, name: null, archived: false,
      model: typeof p.model === 'string' ? p.model : null, approvalPolicy: typeof p.approvalPolicy === 'string' ? p.approvalPolicy : null, sandbox: typeof p.sandbox === 'string' ? p.sandbox : null,
      turns: [],
    }
    this.threads.set(t.id, t)
    this.save()
    const thread = this.view(t, true)
    this.notify('thread/started', { thread })
    return { thread }
  }

  private threadList(p: Rec): Rec {
    const wantArchived = p.archived === true
    const limit = Math.max(1, Math.min(1000, Number(p.limit) || 200))
    const data = [...this.threads.values()]
      .filter((t) => t.archived === wantArchived && (typeof p.cwd !== 'string' || t.cwd === p.cwd))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, limit)
      .map((t) => this.view(t, false))
    return { data, nextCursor: null }
  }

  private threadFork(p: Rec): Rec {
    const source = this.thread(p.threadId)
    if (this.runsByThread.has(source.id)) throw new Error('Wait for the running task to finish before forking this chat.')
    const copy: StoredThread = {
      ...structuredClone(source), id: this.newId(), forkedFromId: source.id, archived: false, createdAt: this.sec(), updatedAt: this.sec(),
      name: source.name ? `${source.name} (fork)` : null,
    }
    for (const turn of copy.turns) { turn.checkpoints = []; turn.taskIds = [] }
    this.threads.set(copy.id, copy)
    this.save()
    const thread = this.view(copy, true)
    this.notify('thread/started', { thread })
    return { thread }
  }

  private checkpointRestore(p: Rec): Rec {
    const t = this.thread(p.threadId)
    if (this.runsByThread.has(t.id)) throw new Error('Stop the running task before restoring a checkpoint.')
    const turn = t.turns.find((x) => x.id === p.turnId)
    const seq = Number(p.seq)
    const owner = turn?.checkpoints.find((c) => c.seq === seq)
    if (!turn || !owner || !turn.taskIds.length) throw new Error('That checkpoint is no longer available.')
    return this.opts.runtime.restoreCheckpoint(turn.taskIds[turn.taskIds.length - 1], t.cwd, seq)
  }

  // ---- turns -------------------------------------------------------------------------------------------------
  private approvalFor(t: StoredThread, p: Rec): 'ask' | 'safe-reads' | 'full-access' {
    const policy = typeof p.approvalPolicy === 'string' ? p.approvalPolicy : t.approvalPolicy
    const sandbox = typeof p.sandboxPolicy?.type === 'string' ? p.sandboxPolicy.type : t.sandbox
    if (policy === 'never' || sandbox === 'dangerFullAccess' || sandbox === 'danger-full-access') return 'full-access'
    if (sandbox === 'readOnly' || sandbox === 'read-only') return 'safe-reads'
    return 'ask'
  }

  private turnStart(p: Rec): Rec {
    const t = this.thread(p.threadId)
    if (this.runsByThread.has(t.id)) throw new Error('A task is already running in this chat.')
    const input = Array.isArray(p.input) ? (p.input as Rec[]) : []
    const text = inputText(input).trim()
    if (!text) throw new Error('Write a prompt before starting a task.')
    if (!this.opts.isAllowedPath(t.cwd)) throw new Error('That project folder is no longer available.')
    const planMode = p.collaborationMode === 'plan'
    const effort = p.effort === 'low' || p.effort === 'high' ? p.effort : 'medium'
    const turn: StoredTurn = { id: this.newId(), items: [], status: 'inProgress', error: null, taskIds: [], checkpoints: [] }
    const run: Run = {
      threadId: t.id, turnId: turn.id, taskId: this.newId(), workspace: t.cwd, model: (typeof p.model === 'string' && p.model) || t.model || 'auto', effort,
      approval: this.approvalFor(t, p), planMode, prompt: text, messageId: null, messageText: '', fullText: '', seq: 0, tools: new Map(), steer: null,
    }
    const messages = [...this.history(t), { role: 'user' as const, content: planMode ? PLAN_PREFIX + text : text }]
    turn.taskIds.push(run.taskId)
    t.turns.push(turn)
    if (!t.preview) t.preview = text.slice(0, 160)
    t.updatedAt = this.sec()
    this.runsByTask.set(run.taskId, run)
    this.runsByThread.set(t.id, run)
    this.notify('turn/started', { threadId: t.id, turn: { id: turn.id, status: 'inProgress' } })
    this.emitItem(run, 'item/completed', { type: 'userMessage', id: `${turn.id}-user`, content: input })
    try {
      this.opts.runtime.startTask({ workspacePath: run.workspace, prompt: text, model: run.model, reasoningEffort: effort, approvalPolicy: run.approval, messages, taskId: run.taskId })
    } catch (error) {
      if (this.runsByTask.has(run.taskId)) this.finish(run, 'error', error instanceof Error ? error.message : undefined)
      throw error
    }
    this.save()
    return { turn: { id: turn.id, status: 'inProgress', items: [], error: null } }
  }

  private turnSteer(p: Rec): Rec {
    const run = this.runsByThread.get(String(p.threadId))
    if (!run || run.turnId !== p.expectedTurnId) throw new Error('The task already finished. Send your message as a new prompt.')
    const text = inputText(Array.isArray(p.input) ? (p.input as Rec[]) : []).trim()
    if (!text) throw new Error('Write a message to steer the task.')
    if (run.steer) throw new Error('Your previous steering message is still being applied.')
    run.steer = { text }
    this.emitItem(run, 'item/completed', { type: 'userMessage', id: `${run.turnId}-steer-${++run.seq}`, content: [{ type: 'text', text }] })
    this.opts.runtime.cancelTask(run.taskId)
    return { turnId: run.turnId }
  }

  private restartSteered(run: Run): void {
    const t = this.thread(run.threadId)
    const steer = run.steer!
    run.steer = null
    this.runsByTask.delete(run.taskId)
    run.taskId = this.newId()
    run.messageId = null
    run.messageText = ''
    run.tools.clear()
    this.runsByTask.set(run.taskId, run)
    this.storedTurn(run)?.taskIds.push(run.taskId)
    const messages: Array<{ role: Role; content: string }> = [
      ...this.history(t, run.turnId),
      { role: 'user', content: run.planMode ? PLAN_PREFIX + run.prompt : run.prompt },
      ...(run.fullText.trim() ? [{ role: 'assistant' as const, content: run.fullText.trim() }] : []),
      { role: 'user', content: steer.text },
    ]
    try {
      this.opts.runtime.startTask({ workspacePath: run.workspace, prompt: steer.text, model: run.model, reasoningEffort: run.effort, approvalPolicy: run.approval, messages, taskId: run.taskId })
    } catch (error) {
      if (this.runsByTask.has(run.taskId)) this.finish(run, 'error', error instanceof Error ? error.message : undefined)
    }
  }

  // ---- runtime events ----------------------------------------------------------------------------------------
  /** Feeds a runtime event for a task this engine started. Returns false for tasks that belong to someone else. */
  handleRuntimeEvent(event: CodicRuntimeEvent, taskId: string): boolean {
    const run = this.runsByTask.get(taskId)
    if (!run) return false
    switch (event.type) {
      case 'agent_event': this.onAgentEvent(run, event.event); break
      case 'approval_required': this.onApproval(run, event); break
      case 'tool_blocked': this.notify('error', { threadId: run.threadId, turnId: run.turnId, message: `${event.toolName} was blocked: ${event.reason}` }); break
      case 'checkpoint_created': {
        const turn = this.storedTurn(run)
        if (turn) { turn.checkpoints.push(event.checkpoint); this.save() }
        this.notify('codic/checkpoint/created', { threadId: run.threadId, turnId: run.turnId, checkpoint: event.checkpoint })
        break
      }
      case 'run_finished':
        if (event.reason === 'cancelled' && run.steer) this.restartSteered(run)
        else this.finish(run, event.reason, event.error)
        break
      default: break
    }
    return true
  }

  private closeMessage(run: Run): void {
    if (!run.messageId) return
    this.emitItem(run, 'item/completed', { type: 'agentMessage', id: run.messageId, text: run.messageText })
    run.messageId = null
    run.messageText = ''
  }

  private onAgentEvent(run: Run, e: Rec): void {
    switch (e.type) {
      case 'text': {
        if (typeof e.text !== 'string' || !e.text) return
        if (!run.messageId) {
          run.messageId = `${run.turnId}-msg-${++run.seq}`
          this.emitItem(run, 'item/started', { type: 'agentMessage', id: run.messageId, text: '' })
        }
        run.messageText += e.text
        run.fullText += e.text
        const stored = this.storedTurn(run)?.items.find((i) => i.id === run.messageId)
        if (stored) stored.text = run.messageText
        this.notify('item/agentMessage/delta', { threadId: run.threadId, turnId: run.turnId, itemId: run.messageId, delta: e.text })
        return
      }
      case 'tool_call': {
        this.closeMessage(run)
        const itemId = `${run.turnId}-tool-${String(e.id)}`
        run.tools.set(String(e.id), { itemId, startedAt: this.now() })
        this.emitItem(run, 'item/started', toolItem(itemId, String(e.name), (e.input ?? {}) as Rec, run.workspace))
        return
      }
      case 'tool_result': {
        const tool = run.tools.get(String(e.id))
        if (!tool) return
        const current = this.storedTurn(run)?.items.find((i) => i.id === tool.itemId)
        if (!current) return
        const ok = e.ok !== false
        const output = typeof e.output === 'string' ? e.output.slice(0, 200_000) : ''
        const durationMs = this.now() - tool.startedAt
        const status = ok ? 'completed' : 'failed'
        const next = current.type === 'commandExecution'
          ? { ...current, status, aggregatedOutput: output, exitCode: ok ? 0 : 1, durationMs }
          : current.type === 'fileChange' ? { ...current, status }
            : current.type === 'mcpToolCall' ? { ...current, status, durationMs, result: ok ? { output } : undefined, error: ok ? null : { message: output.slice(0, 500) } }
              : current
        this.emitItem(run, 'item/completed', next)
        return
      }
      case 'usage': {
        const t = this.threads.get(run.threadId)
        if (!t) return
        const input = Number(e.inputTokens) || 0
        const output = Number(e.outputTokens) || 0
        const turn = this.storedTurn(run)
        if (turn) { turn.usage ??= { input: 0, output: 0 }; turn.usage.input += input; turn.usage.output += output }
        const totals = t.turns.reduce((sum, x) => ({ input: sum.input + (x.usage?.input ?? 0), output: sum.output + (x.usage?.output ?? 0) }), { input: 0, output: 0 })
        this.notify('thread/tokenUsage/updated', { threadId: t.id, turnId: run.turnId, tokenUsage: { total: { inputTokens: totals.input, outputTokens: totals.output, totalTokens: totals.input + totals.output } } })
        return
      }
      default: return
    }
  }

  private onApproval(run: Run, event: Extract<CodicRuntimeEvent, { type: 'approval_required' }>): void {
    if (this.sessionApproved.has(run.threadId)) {
      this.opts.runtime.resolveApproval({ taskId: run.taskId, approvalId: event.approvalId, decision: 'allow' })
      return
    }
    this.approvals.set(event.approvalId, { taskId: run.taskId, threadId: run.threadId })
    const input = event.input ?? {}
    const isCommand = event.toolName === 'run_command'
    this.opts.emit({
      kind: 'request',
      id: event.approvalId,
      method: isCommand ? 'item/commandExecution/requestApproval' : 'item/fileChange/requestApproval',
      params: isCommand
        ? { threadId: run.threadId, turnId: run.turnId, command: String(input.command ?? input.cmd ?? ''), cwd: run.workspace, reason: event.summary }
        : { threadId: run.threadId, turnId: run.turnId, changes: [{ path: String(input.path ?? input.file_path ?? event.toolName) }], reason: event.summary },
    })
  }

  private finish(run: Run, reason: 'end_turn' | 'max_iterations' | 'error' | 'cancelled', error?: string): void {
    this.closeMessage(run)
    this.runsByTask.delete(run.taskId)
    this.runsByThread.delete(run.threadId)
    for (const [id, a] of this.approvals) if (a.taskId === run.taskId) this.approvals.delete(id)
    const turn = this.storedTurn(run)
    const status = reason === 'end_turn' ? 'completed' : reason === 'cancelled' ? 'interrupted' : 'failed'
    const message = status === 'failed' ? describeRunError(reason === 'max_iterations' ? 'The task reached its step limit before it finished. Send a follow-up to continue.' : error) : null
    if (turn) {
      if (run.planMode && status === 'completed' && run.fullText.trim()) turn.items.push({ type: 'plan', id: `${run.turnId}-plan`, text: run.fullText.trim() })
      turn.status = status
      turn.error = message ? { message } : null
      if (run.planMode && status === 'completed' && run.fullText.trim()) this.notify('item/completed', { threadId: run.threadId, turnId: run.turnId, item: turn.items[turn.items.length - 1] })
    }
    const t = this.threads.get(run.threadId)
    if (t) t.updatedAt = this.sec()
    this.save()
    this.notify('turn/completed', { threadId: run.threadId, turn: { id: run.turnId, status, error: message ? { message } : null } })
  }

  // ---- other methods -----------------------------------------------------------------------------------------
  private async modelList(): Promise<Rec> {
    const { models } = await this.opts.loadModels()
    const data = models.map((m) => ({
      slug: m.id, displayName: m.name, description: m.provider ?? '', locked: m.locked === true || m.available === false,
      supportedReasoningEfforts: ['low', 'medium', 'high'], defaultReasoningEffort: 'medium',
    }))
    return { data, defaultModel: data.find((m) => !m.locked)?.slug ?? null }
  }

  private async accountRead(): Promise<Rec> {
    try {
      const account = await this.opts.loadAccount()
      return { user: account.user ? { id: account.user.id, email: account.user.email ?? null, plan: account.user.plan ?? null } : null }
    } catch { return { user: null } }
  }

  private async rateLimits(): Promise<Rec> {
    const account = await this.opts.loadAccount()
    const monthly = account.limits?.monthlyTokens
    const pct = (used: number, limit: number | null) => (limit && limit > 0 ? Math.min(100, (used / limit) * 100) : null)
    const resets = monthly?.resetsAt ? Math.floor(new Date(monthly.resetsAt).getTime() / 1000) : null
    return { rateLimits: monthly ? { secondary: { usedPercent: pct(Number(monthly.used) || 0, monthly.limit ?? null), resetsAt: resets } } : {} }
  }

  private writeConfig(keyPath: unknown, value: unknown): void {
    if (typeof keyPath !== 'string' || !keyPath) throw new Error('A config key is required.')
    const parts = keyPath.split('.')
    if (parts.some((part) => !part || FORBIDDEN_KEYS.has(part))) throw new Error('That config key is not valid.')
    let cur = this.config
    for (const part of parts.slice(0, -1)) {
      if (!cur[part] || typeof cur[part] !== 'object' || Array.isArray(cur[part])) cur[part] = {}
      cur = cur[part]
    }
    const last = parts[parts.length - 1]
    if (value === null || value === undefined) delete cur[last]; else cur[last] = value
    this.save()
  }

  private requireAllowedPath(target: unknown): string {
    if (typeof target !== 'string' || !target || target.includes('\0') || !this.opts.isAllowedPath(path.resolve(target))) throw new Error('That folder is outside your projects.')
    const resolved = path.resolve(target)
    // Follow symlinks so a link inside a project cannot reach outside it.
    let real = resolved
    try { real = realpathSync(resolved) } catch { /* not created yet */ }
    if (real !== resolved && !this.opts.isAllowedPath(real)) throw new Error('That folder is outside your projects.')
    return resolved
  }

  private readDirectory(p: Rec): Rec {
    const dir = this.requireAllowedPath(p.path)
    if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new Error('That folder is not available.')
    const entries = readdirSync(dir, { withFileTypes: true }).filter((d) => d.name !== '.git').slice(0, 1000)
      .map((d) => ({ name: d.name, isDirectory: d.isDirectory() }))
      .sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) || a.name.localeCompare(b.name))
    return { entries }
  }

  private readFile(p: Rec): Rec {
    const file = this.requireAllowedPath(p.path)
    if (!existsSync(file) || !statSync(file).isFile() || statSync(file).size > 1_000_000) throw new Error('That file is not available or is larger than 1 MB.')
    return { dataBase64: readFileSync(file).toString('base64') }
  }

  private exec(p: Rec): Promise<Rec> {
    const args = checkGitReadCommand(p.command)
    const cwd = this.requireAllowedPath(p.cwd)
    return new Promise((resolve) => {
      execFile('git', ['--no-pager', ...args], { cwd, windowsHide: true, timeout: 30_000, maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) => {
        const code = error && typeof (error as { code?: unknown }).code === 'number' ? (error as { code: number }).code : error ? 1 : 0
        resolve({ exitCode: code, stdout: String(stdout ?? ''), stderr: String(stderr ?? '') })
      })
    })
  }
}

function inputText(input: unknown): string {
  if (!Array.isArray(input)) return ''
  return input.map((c: Rec) => (c.type === 'text' ? String(c.text ?? '') : c.type === 'mention' ? `@${String(c.path ?? c.name ?? '')}` : '')).filter(Boolean).join('\n')
}

function toolItem(id: string, name: string, input: Rec, cwd: string): Rec {
  if (name === 'run_command') return { type: 'commandExecution', id, command: String(input.command ?? input.cmd ?? ''), cwd, status: 'inProgress', aggregatedOutput: null, exitCode: null, durationMs: null }
  if (name === 'write_file' || name === 'edit') return { type: 'fileChange', id, status: 'inProgress', changes: [{ path: String(input.path ?? input.file_path ?? ''), kind: { type: name === 'write_file' ? 'add' : 'update' }, diff: '' }] }
  if (name === 'web_search') return { type: 'webSearch', id, query: String(input.query ?? '') }
  return { type: 'mcpToolCall', id, server: 'codic', tool: name, arguments: input, status: 'inProgress', durationMs: null }
}
