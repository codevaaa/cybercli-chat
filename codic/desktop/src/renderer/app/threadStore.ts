import { useSyncExternalStore } from 'react'
import type { AppServerMessage } from '../../shared/contracts'
import type { PendingServerRequest, PlanStep, Thread, ThreadItem, TokenUsage, Turn, TurnStatus } from './protocol'

/** Normalized client state built from app-server responses and notifications. */
export interface ThreadState {
  threads: Record<string, Thread>
  /** Items per turn, keyed by turn id. */
  items: Record<string, ThreadItem[]>
  turnStatus: Record<string, TurnStatus>
  turnError: Record<string, string>
  /** Active turn per thread. */
  activeTurn: Record<string, string>
  plans: Record<string, PlanStep[]>
  turnDiffs: Record<string, string>
  usage: Record<string, TokenUsage>
  pending: PendingServerRequest[]
  errors: string[]
}

export const emptyState = (): ThreadState => ({ threads: {}, items: {}, turnStatus: {}, turnError: {}, activeTurn: {}, plans: {}, turnDiffs: {}, usage: {}, pending: [], errors: [] })

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)

function upsertItem(list: ThreadItem[], item: ThreadItem): ThreadItem[] {
  const i = list.findIndex((x) => x.id === item.id)
  if (i < 0) return [...list, item]
  const next = list.slice()
  next[i] = item
  return next
}

function patchItem(state: ThreadState, turnId: string, itemId: string, fn: (item: ThreadItem | undefined) => ThreadItem | null): ThreadState {
  const list = state.items[turnId] ?? []
  const cur = list.find((x) => x.id === itemId)
  const next = fn(cur)
  if (!next) return state
  return { ...state, items: { ...state.items, [turnId]: upsertItem(list, next) } }
}

/** Load a full thread (thread/read, thread/start, thread/resume responses). */
export function loadThread(state: ThreadState, thread: Thread): ThreadState {
  const items = { ...state.items }
  const turnStatus = { ...state.turnStatus }
  const turnError = { ...state.turnError }
  for (const t of thread.turns ?? []) {
    items[t.id] = t.items ?? []
    turnStatus[t.id] = t.status
    if (t.error?.message) turnError[t.id] = t.error.message
  }
  const activeTurn = { ...state.activeTurn }
  const running = (thread.turns ?? []).find((t) => t.status === 'inProgress')
  if (running) activeTurn[thread.id] = running.id
  else delete activeTurn[thread.id]
  const usage = thread.tokenUsage ? { ...state.usage, [thread.id]: thread.tokenUsage } : state.usage
  return { ...state, usage, threads: { ...state.threads, [thread.id]: { ...thread, turns: thread.turns ?? [] } }, items, turnStatus, turnError, activeTurn }
}

function ensureTurn(state: ThreadState, threadId: string, turn: Pick<Turn, 'id'> & Partial<Turn>): ThreadState {
  const thread = state.threads[threadId]
  if (!thread || thread.turns.some((t) => t.id === turn.id)) return state
  const nt: Turn = { id: turn.id, items: [], status: turn.status ?? 'inProgress', error: null }
  return { ...state, threads: { ...state.threads, [threadId]: { ...thread, turns: [...thread.turns, nt] } } }
}

/** Apply one app-server message. Pure; unknown messages leave the state unchanged. */
export function reduce(state: ThreadState, msg: AppServerMessage): ThreadState {
  const p = (msg.params ?? {}) as Record<string, any>
  const threadId = str(p.threadId) ?? str(p.thread?.id)
  const turnId = str(p.turnId) ?? str(p.turn?.id)

  if (msg.kind === 'request') {
    if (msg.id === undefined) return state
    const req: PendingServerRequest = { id: msg.id, method: msg.method, threadId, turnId, itemId: str(p.itemId), params: p }
    return { ...state, pending: [...state.pending.filter((r) => r.id !== msg.id), req] }
  }

  switch (msg.method) {
    case 'thread/started':
      return p.thread ? loadThread(state, p.thread as Thread) : state
    case 'thread/moved': {
      const t = threadId && state.threads[threadId]
      return t && typeof p.cwd==='string' ? {...state,threads:{...state.threads,[t.id]:{...t,cwd:p.cwd}}} : state
    }
    case 'thread/name/updated': {
      const t = threadId && state.threads[threadId]
      return t ? { ...state, threads: { ...state.threads, [t.id]: { ...t, name: str(p.name) ?? str(p.threadName) } } } : state
    }
    case 'thread/status/changed': {
      const t = threadId && state.threads[threadId]
      return t && p.status ? { ...state, threads: { ...state.threads, [t.id]: { ...t, status: p.status } } } : state
    }
    case 'thread/archived': case 'thread/deleted': {
      if (!threadId || !state.threads[threadId]) return state
      const { [threadId]: _gone, ...rest } = state.threads
      return { ...state, threads: rest }
    }
    case 'turn/started': {
      if (!threadId || !turnId) return state
      const s = ensureTurn(state, threadId, { id: turnId })
      return { ...s, turnStatus: { ...s.turnStatus, [turnId]: 'inProgress' }, activeTurn: { ...s.activeTurn, [threadId]: turnId } }
    }
    case 'turn/completed': {
      if (!turnId) return state
      const status: TurnStatus = (p.turn?.status as TurnStatus) ?? (p.status as TurnStatus) ?? 'completed'
      const activeTurn = { ...state.activeTurn }
      if (threadId && activeTurn[threadId] === turnId) delete activeTurn[threadId]
      const err = str(p.turn?.error?.message) ?? str(p.error?.message)
      return { ...state, turnStatus: { ...state.turnStatus, [turnId]: status }, activeTurn, turnError: err ? { ...state.turnError, [turnId]: err } : state.turnError }
    }
    case 'turn/plan/updated':
      return turnId && Array.isArray(p.plan) ? { ...state, plans: { ...state.plans, [turnId]: p.plan as PlanStep[] } } : state
    case 'turn/diff/updated':
      return turnId && typeof p.diff === 'string' ? { ...state, turnDiffs: { ...state.turnDiffs, [turnId]: p.diff } } : state
    case 'thread/tokenUsage/updated': {
      if (!threadId) return state
      const u = p.tokenUsage ?? p.usage ?? {}
      const last = u.total ?? u
      return { ...state, usage: { ...state.usage, [threadId]: {
        inputTokens: Number(last.inputTokens ?? 0), outputTokens: Number(last.outputTokens ?? 0),
        totalTokens: Number(last.totalTokens ?? Number(last.inputTokens ?? 0) + Number(last.outputTokens ?? 0)),
        contextWindow: typeof u.modelContextWindow === 'number' ? u.modelContextWindow : typeof u.contextWindow === 'number' ? u.contextWindow : null,
      } } }
    }
    case 'item/started': case 'item/completed': {
      if (!turnId || !p.item?.id) return state
      const s = threadId ? ensureTurn(state, threadId, { id: turnId }) : state
      return { ...s, items: { ...s.items, [turnId]: upsertItem(s.items[turnId] ?? [], p.item as ThreadItem) } }
    }
    case 'item/agentMessage/delta': {
      const itemId = str(p.itemId)
      if (!turnId || !itemId || typeof p.delta !== 'string') return state
      return patchItem(state, turnId, itemId, (cur) => cur?.type === 'agentMessage' ? { ...cur, text: cur.text + p.delta } : cur ? null : { type: 'agentMessage', id: itemId, text: p.delta })
    }
    case 'item/reasoning/summaryTextDelta': {
      const itemId = str(p.itemId)
      if (!turnId || !itemId || typeof p.delta !== 'string') return state
      const idx = typeof p.summaryIndex === 'number' ? p.summaryIndex : 0
      return patchItem(state, turnId, itemId, (cur) => {
        const base = cur?.type === 'reasoning' ? cur : cur ? null : { type: 'reasoning' as const, id: itemId, summary: [], content: [] }
        if (!base) return null
        const summary = base.summary.slice()
        while (summary.length <= idx) summary.push('')
        summary[idx] += p.delta
        return { ...base, summary }
      })
    }
    case 'item/commandExecution/outputDelta': {
      const itemId = str(p.itemId)
      if (!turnId || !itemId || typeof p.delta !== 'string') return state
      return patchItem(state, turnId, itemId, (cur) => (cur?.type === 'commandExecution' ? { ...cur, aggregatedOutput: (cur.aggregatedOutput ?? '') + p.delta } : null))
    }
    case 'serverRequest/resolved':
      return { ...state, pending: state.pending.filter((r) => r.id !== p.requestId) }
    case 'error': {
      const m = str(p.error?.message) ?? str(p.message)
      return m ? { ...state, errors: [...state.errors.slice(-9), m] } : state
    }
    default:
      return state
  }
}

/** Items for a thread in turn order. */
export function threadItems(state: ThreadState, threadId: string): Array<{ turn: Turn; items: ThreadItem[]; status: TurnStatus; error: string | null }> {
  const t = state.threads[threadId]
  if (!t) return []
  return t.turns.map((turn) => ({ turn, items: state.items[turn.id] ?? [], status: state.turnStatus[turn.id] ?? turn.status, error: state.turnError[turn.id] ?? null }))
}

// ---- singleton store bound to the preload bridge -------------------------------------------------------------
type Listener = () => void
let current = emptyState()
const listeners = new Set<Listener>()
let wired = false

function emit() { for (const l of listeners) l() }

export const threadStore = {
  get: () => current,
  dispatch(msg: AppServerMessage) { const next = reduce(current, msg); if (next !== current) { current = next; emit() } },
  load(thread: Thread) { current = loadThread(current, thread); emit() },
  resolvePending(id: number | string) { current = { ...current, pending: current.pending.filter((r) => r.id !== id) }; emit() },
  clearErrors() { current = { ...current, errors: [] }; emit() },
  subscribe(l: Listener) {
    if (!wired && typeof window !== 'undefined' && window.codic?.appServer) {
      wired = true
      window.codic.appServer.onMessage((m) => threadStore.dispatch(m))
    }
    listeners.add(l)
    return () => { listeners.delete(l) }
  },
  reset() { current = emptyState(); emit() },
}

export function useThreadState(): ThreadState {
  return useSyncExternalStore(threadStore.subscribe, threadStore.get, threadStore.get)
}
