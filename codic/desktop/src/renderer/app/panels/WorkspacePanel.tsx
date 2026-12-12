import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { callAppServer } from '../appServerClient'
import { DiffFiles } from '../thread/DiffView'
import { ConfirmDialog } from '../dialogs/Dialog'
import { send } from '../session'
import { useDesktopSettings, settingsClient } from '../settingsClient'
import { useThreadState } from '../threadStore'

const TerminalPanel = lazy(() => import('../../TerminalPanel'))

export type PanelTab = 'review' | 'terminal' | 'files'

interface ExecResult { exitCode: number | null; stdout: string; stderr: string }

/** Comments typed in the review panel become one follow-up message for the agent. */
export function commentsToPrompt(comments: Array<{ path: string; body: string }>): string {
  if (!comments.length) return ''
  return ['Please address these review comments:', ...comments.map((c) => `- ${c.path}: ${c.body.trim()}`)].join('\n')
}

function ReviewTab({ threadId, cwd }: { threadId: string | null; cwd: string | null }) {
  const state = useThreadState()
  const settings = useDesktopSettings()
  const view = settings['review-diff-view'] === 'split' ? 'split' : 'unified'
  const [source, setSource] = useState<'turn' | 'git'>(settings['git-review-mode'] === 'last-turn-only' ? 'turn' : 'git')
  const [gitDiff, setGitDiff] = useState('')
  const [gitError, setGitError] = useState('')
  const [comments, setComments] = useState<Array<{ path: string; body: string }>>([])
  const [draftFor, setDraftFor] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [msg, setMsg] = useState('')

  const turnId = threadId ? (state.activeTurn[threadId] ?? state.threads[threadId]?.turns.at(-1)?.id ?? null) : null
  const turnDiff = turnId ? state.turnDiffs[turnId] ?? '' : ''

  const refresh = () => {
    if (!cwd) return
    setGitError('')
    callAppServer<ExecResult>('command/exec', { command: ['git', 'diff', '--no-color', 'HEAD'], cwd })
      .then((r) => { if (r.exitCode !== 0) setGitError(r.stderr.trim() || 'git diff failed'); else setGitDiff(r.stdout) })
      .catch((e) => setGitError(e instanceof Error ? e.message : String(e)))
  }
  useEffect(() => { if (source === 'git') refresh() }, [source, cwd]) // eslint-disable-line react-hooks/exhaustive-deps

  const sendComments = async () => {
    if (!threadId || !comments.length) return
    try {
      await send(threadId, [{ type: 'text', text: commentsToPrompt(comments) }], {}, (settings.followUpQueueMode as 'queue' | 'steer' | 'interrupt') ?? 'steer')
      setComments([]); setMsg('Comments sent.')
    } catch (e) { setMsg(e instanceof Error ? e.message : String(e)) }
  }

  return (
    <div className="cx-review">
      <div className="cx-toolbar">
        <select className="cx-select" aria-label="Diff source" value={source} onChange={(e) => setSource(e.target.value as 'turn' | 'git')}>
          <option value="git">Working tree</option><option value="turn">Last turn</option>
        </select>
        <select className="cx-select" aria-label="Diff view" value={view} onChange={(e) => void settingsClient.set({ 'review-diff-view': e.target.value })}>
          <option value="unified">Unified</option><option value="split">Split</option>
        </select>
        {source === 'git' && <button type="button" className="cx-button" onClick={refresh}>Refresh</button>}
      </div>
      {!cwd && <p className="cx-empty">Open a chat with a project folder to see changes.</p>}
      {source === 'git' && gitError && <p className="cx-notice">{gitError}</p>}
      {cwd && <DiffFiles diff={source === 'git' ? gitDiff : turnDiff} view={view} onComment={(p) => { setDraftFor(p); setDraft('') }} />}
      {draftFor && (
        <div className="cx-form">
          <label>Comment on {draftFor}<textarea className="cx-input cx-textarea" rows={3} value={draft} onChange={(e) => setDraft(e.target.value)} /></label>
          <div className="cx-actions">
            <button type="button" className="cx-button primary" disabled={!draft.trim()} onClick={() => { setComments((c) => [...c, { path: draftFor, body: draft }]); setDraftFor(null) }}>Add</button>
            <button type="button" className="cx-button" onClick={() => setDraftFor(null)}>Cancel</button>
          </div>
        </div>
      )}
      {comments.length > 0 && (
        <div className="cx-card">
          {comments.map((c, i) => <div key={i} className="cx-row"><div className="cx-row-text"><span className="cx-row-label">{c.path}</span><span className="cx-row-desc">{c.body}</span></div>
            <div className="cx-row-control"><button type="button" className="cx-link" onClick={() => setComments((all) => all.filter((_, j) => j !== i))}>Remove</button></div></div>)}
          <div className="cx-actions"><button type="button" className="cx-button primary" disabled={!threadId} onClick={() => void sendComments()}>Send comments to agent</button></div>
        </div>
      )}
      {msg && <p className="cx-muted" role="status">{msg}</p>}
    </div>
  )
}

interface DirEntry { name: string; isDirectory: boolean }

function FileTree({ root }: { root: string }) {
  const [open, setOpen] = useState<Record<string, DirEntry[] | 'loading' | string>>({})
  const sep = root.includes('\\') ? '\\' : '/'
  const load = (dir: string) => {
    setOpen((o) => ({ ...o, [dir]: 'loading' }))
    callAppServer<{ entries: DirEntry[] }>('fs/readDirectory', { path: dir })
      .then((r) => setOpen((o) => ({ ...o, [dir]: r.entries.filter((e) => e.name !== '.git' && e.name !== 'node_modules') })))
      .catch((e) => setOpen((o) => ({ ...o, [dir]: e instanceof Error ? e.message : 'error' })))
  }
  useEffect(() => { load(root) }, [root]) // eslint-disable-line react-hooks/exhaustive-deps
  const render = (dir: string, depth: number): ReactNode => {
    const v = open[dir]
    if (v === undefined) return null
    if (v === 'loading') return <div className="cx-muted" style={{ paddingLeft: depth * 12 }}>Loading...</div>
    if (typeof v === 'string') return <div className="cx-error" style={{ paddingLeft: depth * 12 }}>{v}</div>
    return (
      <ul className="cx-tree">
        {v.map((e) => {
          const p = `${dir}${dir.endsWith(sep) ? '' : sep}${e.name}`
          return (
            <li key={p}>
              <button type="button" className="cx-tree-item" style={{ paddingLeft: depth * 12 + 6 }}
                onClick={() => { if (!e.isDirectory) return; if (open[p] !== undefined) setOpen((o) => { const { [p]: _x, ...rest } = o; return rest }); else load(p) }}>
                <span aria-hidden="true">{e.isDirectory ? (open[p] !== undefined ? '\u25be' : '\u25b8') : '\u00a0'}</span> {e.name}
              </button>
              {e.isDirectory && render(p, depth + 1)}
            </li>
          )
        })}
      </ul>
    )
  }
  return <div className="cx-files">{render(root, 0)}</div>
}

export function WorkspacePanel({ tab, onTab, onClose, threadId, cwd }: { tab: PanelTab; onTab(t: PanelTab): void; onClose(): void; threadId: string | null; cwd: string | null }) {
  const [confirmCloseTerminal, setConfirmCloseTerminal] = useState(false)
  // Closing the panel while a live terminal is open ends the shell, so confirm first.
  const requestClose = () => { if (tab === 'terminal' && cwd) setConfirmCloseTerminal(true); else onClose() }
  return (
    <aside className="cx-panel" aria-label="Workspace panel">
      <div className="cx-panel-tabs" role="tablist">
        {(['review', 'terminal', 'files'] as PanelTab[]).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={`cx-tab${tab === t ? ' active' : ''}`} onClick={() => onTab(t)}>{t === 'review' ? 'Changes' : t === 'terminal' ? 'Terminal' : 'Files'}</button>
        ))}
        <button type="button" className="cx-link cx-panel-close" aria-label="Close panel" onClick={requestClose}>&times;</button>
      </div>
      <div className="cx-panel-body" role="tabpanel">
        {tab === 'review' && <ReviewTab threadId={threadId} cwd={cwd} />}
        {tab === 'terminal' && (cwd ? <Suspense fallback={null}><TerminalPanel workspace={{ path: cwd, name: cwd.split(/[\\/]/).pop() || cwd }} /></Suspense> : <p className="cx-empty">Open a chat with a project folder to use the terminal.</p>)}
        {tab === 'files' && (cwd ? <FileTree root={cwd} /> : <p className="cx-empty">No project folder.</p>)}
      </div>
      {confirmCloseTerminal && <ConfirmDialog id="closeTerminal" onCancel={() => setConfirmCloseTerminal(false)} onConfirm={() => { setConfirmCloseTerminal(false); onClose() }} />}
    </aside>
  )
}
