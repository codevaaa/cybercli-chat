import { useEffect, useMemo, useRef, useState } from 'react'
import type { SlashAction } from '../../../shared/slashCommands'
import { COMMAND_EVENT } from '../commandEvents'
import { callAppServer } from '../appServerClient'
import { Composer, type ComposerSubmit } from '../composer/Composer'
import type { FollowUpMode } from '../composer/composerLogic'
import { lastCodeBlock } from '../markdown'
import { threadTitle, type ThreadItem } from '../protocol'
import { interrupt, readThread, respondToRequest, resumeThread, send, threadActions, wireQueueDrain } from '../session'
import { settingsClient, useDesktopSettings } from '../settingsClient'
import { formatBudget, parseGoal, serializeGoal } from './goalLogic'
import { threadItems, useThreadState } from '../threadStore'
import { ProviderStatusBanner } from '../status/ProviderStatusBanner'
import { ApprovalCard, ItemView, itemsToMarkdown, PlanChecklist, UserInputCard } from './ThreadItems'

/** Text an item contributes to find-in-chat. */
export function itemSearchText(item: ThreadItem): string {
  switch (item.type) {
    case 'userMessage': return item.content.map((c) => (c.type === 'text' ? c.text : '')).join(' ')
    case 'agentMessage': return item.text
    case 'reasoning': return item.summary.join(' ')
    case 'plan': return item.text
    case 'commandExecution': return `${item.command} ${item.aggregatedOutput ?? ''}`
    case 'fileChange': return item.changes.map((c) => c.path).join(' ')
    case 'mcpToolCall': return `${item.server} ${item.tool}`
    case 'webSearch': return item.query
    default: return ''
  }
}

export function ThreadView({ threadId, onSlashNavigate, onOpenPanel }: { threadId: string; onSlashNavigate(route: string): void; onOpenPanel(tab: 'review' | 'terminal' | 'files'): void }) {
  const state = useThreadState()
  const settings = useDesktopSettings()
  const [loadError, setLoadError] = useState('')
  const [notice, setNotice] = useState('')
  const [findOpen, setFindOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [renaming, setRenaming] = useState<string | null>(null)
  const [goalOpen, setGoalOpen] = useState(false)
  const [goalDraft, setGoalDraft] = useState('')
  const [budgetDraft, setBudgetDraft] = useState<number | ''>('')
  const [checkpoints, setCheckpoints] = useState<Array<{ seq: number; label: string; turnId: string }>>([])
  const scrollRef = useRef<HTMLDivElement>(null)
  const thread = state.threads[threadId]
  const turns = threadItems(state, threadId)
  const activeTurn = state.activeTurn[threadId] ?? null
  const pending = state.pending.filter((r) => r.threadId === threadId || r.threadId === null)
  const plain = settings.composerPlainTextMode === true
  const diffView = settings['review-diff-view'] === 'split' ? 'split' : 'unified'

  useEffect(() => { wireQueueDrain() }, [])
  useEffect(() => {
    let active = true
    setLoadError('')
    // Resume loads the thread into the agent; if the server cannot resume, fall back to a read-only view.
    resumeThread(threadId).catch(() => readThread(threadId)).catch((e) => { if (active) setLoadError(e instanceof Error ? e.message : String(e)) })
    return () => { active = false }
  }, [threadId])

  useEffect(() => { void window.codic?.shell?.setKeepAwake(!!activeTurn).catch(() => undefined) }, [activeTurn])
  // Checkpoints exist only on the in-process engine; a server without them simply returns an error that is ignored.
  useEffect(() => { if (!activeTurn) void callAppServer<{ data: Array<{ seq: number; label: string; turnId: string }> }>('codic/checkpoint/list', { threadId }).then((r) => setCheckpoints(r.data ?? [])).catch(() => setCheckpoints([])) }, [threadId, activeTurn])

  // Keep the newest output in view while a turn streams.
  const itemCount = turns.reduce((n, t) => n + t.items.length, 0)
  useEffect(() => { const el = scrollRef.current; if (el && activeTurn) el.scrollTop = el.scrollHeight }, [itemCount, activeTurn, state.items])

  const allItems = useMemo(() => turns.flatMap((t) => t.items), [turns])
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? new Set(allItems.filter((it) => itemSearchText(it).toLowerCase().includes(q)).map((it) => it.id)) : null
  }, [allItems, query])

  // Approval keys: Enter approves, Escape declines the oldest pending request (when focus is not in a text field).
  useEffect(() => {
    const req = pending.find((r) => r.method !== 'item/tool/requestUserInput')
    if (!req) return
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT' || t.isContentEditable)) return
      if (e.key === 'Enter') { e.preventDefault(); void respondToRequest(req, 'accept').catch((er) => setNotice(String(er.message))) }
      else if (e.key === 'Escape') { e.preventDefault(); void respondToRequest(req, 'decline').catch((er) => setNotice(String(er.message))) }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [pending])

  useEffect(() => {
    const on = (e: Event) => {
      const id = (e as CustomEvent<{ id: string }>).detail?.id
      if (id === 'findInThread') setFindOpen(true)
      else if (id === 'copyConversationMarkdown') void window.codic.history.copyText(itemsToMarkdown(allItems)).then(() => setNotice('Copied as Markdown.'))
      else if (id === 'copyLastCodeBlock') {
        const last = [...allItems].reverse().find((i) => i.type === 'agentMessage' && lastCodeBlock(i.text))
        const code = last && last.type === 'agentMessage' ? lastCodeBlock(last.text) : null
        if (code) void window.codic.history.copyText(code).then(() => setNotice('Code block copied.'))
      } else if (id === 'archiveThread') void threadActions.archive(threadId).then(() => { window.location.hash = '#/new' }).catch((er) => setNotice(String(er.message)))
      else if (id === 'forkThread') void threadActions.fork(threadId).then((t) => { window.location.hash = `#/local/${encodeURIComponent(t.id)}` }).catch((er) => setNotice(String(er.message)))
      else if (id === 'renameThread') setRenaming(thread ? threadTitle(thread) : '')
    }
    window.addEventListener(COMMAND_EVENT, on)
    return () => window.removeEventListener(COMMAND_EVENT, on)
  }, [allItems, threadId, thread])

  const onSubmit = async (p: ComposerSubmit) => {
    const r = await send(threadId, p.input, { model: p.model, effort: p.effort, approvalPolicy: p.approvalPolicy, sandbox: p.sandbox, planMode: p.planMode }, p.mode ?? (settings.followUpQueueMode as FollowUpMode) ?? 'steer')
    if (r === 'queued') setNotice('Queued. It will be sent when the current turn finishes.')
  }

  const onSlash = (a: SlashAction) => {
    const fail = (e: unknown) => setNotice(e instanceof Error ? e.message : String(e))
    switch (a.type) {
      case 'new-thread': window.location.hash = '#/new'; break
      case 'fork-thread': void threadActions.fork(threadId).then((t) => { window.location.hash = `#/local/${encodeURIComponent(t.id)}` }).catch(fail); break
      case 'compact': void threadActions.compact(threadId).catch(fail); break
      case 'rename-thread': void threadActions.rename(threadId, a.name).then(() => readThread(threadId)).catch(fail); break
      case 'archive-thread': void threadActions.archive(threadId).then(() => { window.location.hash = '#/new' }).catch(fail); break
      case 'delete-thread': if (window.confirm('Delete this chat permanently?')) void threadActions.remove(threadId).then(() => { window.location.hash = '#/new' }).catch(fail); break
      case 'start-review': void threadActions.review(threadId).catch(fail); break
      case 'show-diff': onOpenPanel('review'); break
      case 'navigate': onSlashNavigate(a.route); break
      case 'show-usage': onSlashNavigate('/settings/usage'); break
      case 'show-status': setNotice(`Thread ${threadId} \u00b7 ${thread?.cwd ?? ''} \u00b7 provider ${thread?.modelProvider || 'codeva'} \u00b7 sandbox: policy (no OS isolation)`); break
      case 'init-agents-md': void send(threadId, [{ type: 'text', text: 'Create an AGENTS.md at the repository root that documents how to build, test and contribute to this project. Keep it short and accurate.' }], {}, 'queue').catch(fail); break
      case 'feedback': void window.codic.app.openWebsite('/contact'); break
      default: break
    }
  }

  const usage = state.usage[threadId]
  const title = thread ? threadTitle(thread) : 'Chat'
  const goals = (settings['thread-goals'] as Record<string, string>) ?? {}
  const goal = parseGoal(goals[threadId])
  const openGoal = () => { setGoalDraft(goal?.goal ?? ''); setBudgetDraft(goal?.budgetCredits ?? ''); setGoalOpen(true) }
  const saveGoal = () => {
    const next = { ...goals }
    if (goalDraft.trim()) next[threadId] = serializeGoal(goalDraft, budgetDraft === '' ? null : Number(budgetDraft)); else delete next[threadId]
    void settingsClient.set({ 'thread-goals': next }).then(() => setGoalOpen(false)).catch((e) => setNotice(e instanceof Error ? e.message : String(e)))
  }
  const runAction = (p: Promise<unknown>, ok: string) => p.then(() => setNotice(ok)).catch((e) => setNotice(e instanceof Error ? e.message : String(e)))

  return (
    <div className="cx-thread">
      <header className="cx-thread-head">
        {renaming !== null ? (
          <form onSubmit={(e) => { e.preventDefault(); const n = renaming.trim(); setRenaming(null); if (n) void threadActions.rename(threadId, n).then(() => readThread(threadId)).catch((er) => setNotice(String(er.message))) }}>
            <input autoFocus className="cx-input" aria-label="Chat name" value={renaming} onChange={(e) => setRenaming(e.target.value)} onBlur={() => setRenaming(null)} />
          </form>
        ) : <h1 className="cx-thread-title" title={title} onDoubleClick={() => setRenaming(title)}>{title}</h1>}
        <span className="cx-muted cx-thread-cwd" title={thread?.cwd}>{thread?.cwd}</span>
        <div className="cx-thread-actions">
          <button type="button" className="cx-link" onClick={() => onOpenPanel('review')}>Changes</button>
          <button type="button" className="cx-link" onClick={() => onOpenPanel('terminal')}>Terminal</button>
          <button type="button" className="cx-link" onClick={() => onOpenPanel('files')}>Files</button>
          <button type="button" className="cx-link" disabled={!!activeTurn} title="Summarise the conversation to free context" onClick={() => void runAction(threadActions.compact(threadId), 'Compacting the conversation to free context.')}>Compact</button>
          <button type="button" className="cx-link" disabled={!!activeTurn} title="Review uncommitted changes" onClick={() => { onOpenPanel('review'); void runAction(threadActions.review(threadId), 'Started a review of the uncommitted changes.') }}>Review</button>
          <button type="button" className="cx-link" aria-pressed={goalOpen} onClick={() => (goalOpen ? setGoalOpen(false) : openGoal())}>Goal</button>
        </div>
      </header>
      {goalOpen && (
        <div className="cx-goal-form cx-form" role="group" aria-label="Goal and budget">
          <label>Goal<textarea className="cx-input cx-textarea" rows={2} value={goalDraft} onChange={(e) => setGoalDraft(e.target.value)} placeholder="What should this chat accomplish?" /></label>
          <label>Budget (credits)<input className="cx-input" type="number" min={0} value={budgetDraft} onChange={(e) => setBudgetDraft(e.target.value === '' ? '' : Math.max(0, Math.floor(Number(e.target.value) || 0)))} placeholder="Optional cap" /></label>
          <p className="cx-muted">Budget tracking is simulated in this build; Codic does not stop a turn at the cap yet.</p>
          <div className="cx-actions"><button type="button" className="cx-button primary" onClick={saveGoal}>Save goal</button><button type="button" className="cx-button" onClick={() => setGoalOpen(false)}>Cancel</button></div>
        </div>
      )}
      {goal && !goalOpen && (
        <div className="cx-banner cx-goal-banner">Goal: {goal.goal} &middot; {formatBudget(goal.budgetCredits)} <button type="button" className="cx-link" onClick={openGoal}>Edit</button></div>
      )}
      {findOpen && (
        <div className="cx-findbar" role="search">
          <input autoFocus className="cx-input" aria-label="Find in chat" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setFindOpen(false); setQuery('') } }} />
          <span className="cx-muted">{matches ? `${matches.size} match${matches.size === 1 ? '' : 'es'}` : ''}</span>
          <button type="button" className="cx-link" onClick={() => { setFindOpen(false); setQuery('') }}>Close</button>
        </div>
      )}
      <div className="cx-transcript" ref={scrollRef} aria-live="polite">
        {loadError && <p className="cx-notice" role="alert">{loadError}</p>}
        {turns.map(({ turn, items, status, error }) => (
          <section key={turn.id} className="cx-turn" data-status={status}>
            {items.map((it) => (
              <div key={it.id} className={matches ? (matches.has(it.id) ? 'cx-match' : 'cx-dim') : undefined}>
                <ItemView item={it} plain={plain} diffView={diffView} />
              </div>
            ))}
            {state.plans[turn.id]?.length ? <PlanChecklist steps={state.plans[turn.id]} /> : null}
            {!activeTurn && checkpoints.filter((c) => c.turnId === turn.id).map((c) => (
              <div key={c.seq} className="cx-banner">
                Checkpoint: {c.label}{' '}
                <button type="button" className="cx-link" onClick={() => {
                  if (!window.confirm('Restore your files to this checkpoint? Changes made after it are undone.')) return
                  callAppServer<{ restored: number; deleted: number }>('codic/checkpoint/restore', { threadId, turnId: turn.id, seq: c.seq })
                    .then((r) => setNotice(`Restored ${r.restored} file${r.restored === 1 ? '' : 's'}${r.deleted ? `, removed ${r.deleted}` : ''}.`))
                    .catch((e) => setNotice(e instanceof Error ? e.message : String(e)))
                }}>Restore</button>
              </div>
            ))}
            {!activeTurn && status === 'completed' && turn.id === turns[turns.length - 1]?.turn.id && items[items.length - 1]?.type === 'plan' && (
              <div className="cx-banner">
                <button type="button" className="cx-button primary" onClick={() => void send(threadId, [{ type: 'text', text: 'Implement the plan above.' }], {}, 'queue').catch((e) => setNotice(e instanceof Error ? e.message : String(e)))}>Implement this plan</button>
              </div>
            )}
            {status === 'interrupted' && <div className="cx-banner">Turn interrupted.</div>}
            {status === 'failed' && <div className="cx-banner cx-error" role="alert">Turn failed{error ? `: ${error}` : '.'}</div>}
          </section>
        ))}
        {activeTurn && <div className="cx-working" aria-live="polite">Working...</div>}
        {pending.map((req) => req.method === 'item/tool/requestUserInput'
          ? <UserInputCard key={String(req.id)} req={req} onAnswer={(answers) => void respondToRequest(req, { answers }).catch((e) => setNotice(String(e.message)))} />
          : <ApprovalCard key={String(req.id)} req={req} onDecide={(d) => void respondToRequest(req, d).catch((e) => setNotice(String(e.message)))} />)}
        {state.errors.length > 0 && <p className="cx-error" role="alert">{state.errors[state.errors.length - 1]}</p>}
      </div>
      {notice && <p className="cx-notice" role="status" onClick={() => setNotice('')}>{notice}</p>}
      <ProviderStatusBanner />
      <Composer cwd={thread?.cwd ?? null} running={!!activeTurn} onSubmit={onSubmit} onSlash={onSlash} onStop={() => void interrupt(threadId).catch((e) => setNotice(String(e.message)))}
        contextUsage={usage ? { used: usage.totalTokens, window: usage.contextWindow } : null} />
    </div>
  )
}
