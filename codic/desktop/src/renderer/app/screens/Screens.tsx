import { useEffect, useState, type ReactNode } from 'react'
import type { SlashAction } from '../../../shared/slashCommands'
import type { GitStatusInfo, ScheduledTask, WorkspaceInfo } from '../../../shared/contracts'
import { describeRecurrence, isValidIntervalMinutes, RECURRENCE_OPTIONS } from '../../../shared/scheduleTriggers'
import { callAppServer, useAppServerQuery } from '../appServerClient'
import { ProviderStatusBanner } from '../status/ProviderStatusBanner'
import { Composer, type ComposerSubmit } from '../composer/Composer'
import { threadTitle, toMs, type Thread } from '../protocol'
import { send, startThread, threadActions } from '../session'
import { settingsClient, useDesktopSettings } from '../settingsClient'
import { ConfirmDialog } from '../dialogs/Dialog'
import { arrangeProjects, projectMenuItems, togglePath, type ProjectRow } from './projectModel'
import { startWithoutProject } from './scratchWorkspace'
import { McpPage, SkillsPage } from '../settings/SpecialPages'

export function useProjects() {
  const [projects, setProjects] = useState<WorkspaceInfo[]>([])
  const [error, setError] = useState('')
  const reload = () => { void window.codic?.workspace.listProjects().then(setProjects).catch((e) => setError(e instanceof Error ? e.message : String(e))) }
  useEffect(reload, [])
  return { projects, error, reload }
}

function ScreenFrame({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="cx-screen">
      <header className="cx-screen-head"><h1 className="cx-page-title">{title}</h1><div className="cx-actions">{actions}</div></header>
      <div className="cx-screen-body">{children}</div>
    </div>
  )
}

const PROMPT_SUGGESTIONS = ['Explain this codebase and how it is organized', 'Find and fix a bug in the most recently changed file', 'Write tests for the main module', 'Review my uncommitted changes']

/** The workspace/branch row under the composer: the branch Codic would work on, read from window.codic.git. */
function CurrentCheckout({ cwd }: { cwd: string }) {
  const [status, setStatus] = useState<GitStatusInfo | null>(null)
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    let active = true
    setLoaded(false)
    const api = window.codic?.git
    if (!api) { setLoaded(true); return () => { active = false } }
    void api.status(cwd)
      .then((s) => { if (active) { setStatus(s); setLoaded(true) } })
      .catch(() => { if (active) { setStatus(null); setLoaded(true) } })
    return () => { active = false }
  }, [cwd])
  if (!loaded) return null
  const branch = status?.isRepository ? status.branch ?? 'detached HEAD' : 'Not a Git repository'
  return (
    <div className="cx-checkout-row">
      <span className="cx-muted">Current checkout</span>
      <span className="cx-checkout-branch">{branch}</span>
      {status?.isRepository && (status.ahead > 0 || status.behind > 0) && <span className="cx-muted">+{status.ahead} / -{status.behind}</span>}
    </div>
  )
}

export function HomeScreen() {
  const settings = useDesktopSettings()
  const { projects, reload } = useProjects()
  const [cwd, setCwd] = useState<string>('')
  const [notice, setNotice] = useState('')
  useEffect(() => { if (!cwd && projects[0]) setCwd(projects[0].path) }, [projects, cwd])

  const chooseFolder = async () => {
    const ws = await window.codic.workspace.choose().catch(() => null)
    if (ws) { setCwd(ws.path); reload() }
  }

  const startScratch = async () => {
    try { const ws = await startWithoutProject(); setCwd(ws.path); reload() }
    catch (e) { setNotice(e instanceof Error ? e.message : String(e)) }
  }

  const onSubmit = async (p: ComposerSubmit) => {
    if (!cwd) throw new Error('Choose a project folder first.')
    const thread = await startThread(cwd, { model: p.model, approvalPolicy: p.approvalPolicy, sandbox: p.sandbox })
    window.location.hash = `#/local/${encodeURIComponent(thread.id)}`
    await send(thread.id, p.input, { model: p.model, effort: p.effort, approvalPolicy: p.approvalPolicy, sandbox: p.sandbox, planMode: p.planMode }, 'steer')
  }
  const onSlash = (a: SlashAction) => {
    if (a.type === 'navigate') window.location.hash = `#${a.route}`
    else if (a.type === 'show-usage') window.location.hash = '#/settings/usage'
    else setNotice(`/${a.type.replace(/-/g, ' ')} needs an open chat.`)
  }

  return (
    <div className="cx-home">
      <div className="cx-home-center">
        <h1 className="cx-home-title">What should we work on?</h1>
        <p className="cx-home-subtitle cx-muted">{cwd || 'Choose a project folder to start a new chat.'}</p>
        <div className="cx-home-project">
          <select className="cx-select" aria-label="Project" value={cwd} onChange={(e) => setCwd(e.target.value)}>
            {!projects.length && <option value="">No project</option>}
            {projects.map((p) => <option key={p.path} value={p.path}>{p.name}</option>)}
          </select>
          <button type="button" className="cx-button" onClick={() => void chooseFolder()}>Add project</button>
          <button type="button" className="cx-link cx-home-scratch" onClick={() => void startScratch()}>Start without a project</button>
        </div>
        {cwd && <CurrentCheckout cwd={cwd} />}
        <ProviderStatusBanner />
        <Composer cwd={cwd || null} running={false} onSubmit={onSubmit} onSlash={onSlash} disabled={!cwd} disabledReason="Choose a project folder to start" />
        {notice && <p className="cx-notice" role="status">{notice}</p>}
        {settings['ambient-suggestions-enabled'] === true && cwd && (
          <ul className="cx-suggestions" aria-label="Suggestions">
            {PROMPT_SUGGESTIONS.map((s) => (
              <li key={s}><button type="button" className="cx-chip" onClick={() => void onSubmit({ input: [{ type: 'text', text: s }], model: null, effort: null, approvalPolicy: 'on-request', sandbox: 'workspace-write', planMode: false }).catch((e) => setNotice(e instanceof Error ? e.message : String(e)))}>{s}</button></li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

export function ProjectsScreen() {
  const { projects, error, reload } = useProjects()
  const settings = useDesktopSettings()
  const threads = useAppServerQuery<{ data: Thread[] }>('thread/list', { limit: 500 })
  const counts = new Map<string, number>()
  for (const t of threads.data?.data ?? []) counts.set(t.cwd, (counts.get(t.cwd) ?? 0) + 1)
  const names = (settings['project-names'] as Record<string, string>) ?? {}
  const pinned = (settings['pinned-project-paths'] as string[]) ?? []
  const archivedPaths = (settings['archived-project-paths'] as string[]) ?? []
  const { active, archived } = arrangeProjects(projects, { names, pinned, archived: archivedPaths })
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<{ path: string; name: string } | null>(null)
  const [confirmRemove, setConfirmRemove] = useState<ProjectRow | null>(null)
  const [showArchived, setShowArchived] = useState(false)

  const add = async (fresh: boolean) => { const ws = await (fresh ? window.codic.workspace.chooseNewProject() : window.codic.workspace.choose()).catch(() => null); if (ws) reload() }
  const setName = (path: string, raw: string) => { const next = { ...names }; const trimmed = raw.trim(); if (trimmed) next[path] = trimmed; else delete next[path]; void settingsClient.set({ 'project-names': next }) }
  const togglePin = (path: string) => void settingsClient.set({ 'pinned-project-paths': togglePath(pinned, path) })
  const toggleArchive = (path: string) => void settingsClient.set({ 'archived-project-paths': togglePath(archivedPaths, path) })
  const remove = (path: string) => { const nextNames = { ...names }; delete nextNames[path]; void settingsClient.set({ 'archived-project-paths': [...new Set([...archivedPaths, path])], 'pinned-project-paths': pinned.filter((p) => p !== path), 'project-names': nextNames }) }
  const act = (row: ProjectRow, id: string) => {
    setMenuFor(null)
    if (id === 'rename') setRenaming({ path: row.path, name: row.displayName })
    else if (id === 'pin') togglePin(row.path)
    else if (id === 'archive') toggleArchive(row.path)
    else if (id === 'delete') setConfirmRemove(row)
  }

  const row = (p: ProjectRow, isArchived: boolean) => (
    <div key={p.path} className="cx-row" onContextMenu={(e) => { e.preventDefault(); setMenuFor(p.path) }}>
      {renaming?.path === p.path ? (
        <form className="cx-row-text" onSubmit={(e) => { e.preventDefault(); const n = renaming.name; setRenaming(null); setName(p.path, n) }}>
          <input autoFocus className="cx-input" aria-label="Project name" value={renaming.name} onChange={(e) => setRenaming({ path: p.path, name: e.target.value })} onBlur={() => setRenaming(null)} />
        </form>
      ) : (
        <div className="cx-row-text"><span className="cx-row-label">{p.pinned && <span className="cx-badge" aria-label="Pinned">Pinned</span>}{p.pinned ? ' ' : ''}{p.displayName}</span><span className="cx-row-desc">{p.path}</span></div>
      )}
      <div className="cx-row-control">
        <span className="cx-badge">{counts.get(p.path) ?? 0} chats</span>
        {isArchived
          ? <button type="button" className="cx-link" onClick={() => toggleArchive(p.path)}>Unarchive</button>
          : <>
              <button type="button" className="cx-link" onClick={() => { void window.codic.workspace.selectSaved(p.path).then(() => { window.location.hash = '#/new' }) }}>New chat</button>
              <button type="button" className="cx-link" disabled={!counts.get(p.path)} onClick={() => {
                const ids = (threads.data?.data ?? []).filter((t) => t.cwd === p.path).map((t) => t.id)
                if (window.confirm(`Archive ${ids.length} chat(s) in ${p.displayName}?`)) void Promise.all(ids.map((id) => threadActions.archive(id))).then(threads.reload)
              }}>Archive all</button>
            </>}
        <div className="cx-menu-anchor">
          <button type="button" className="cx-link cx-project-more" aria-label={`More actions for ${p.displayName}`} aria-haspopup="menu" aria-expanded={menuFor === p.path} onClick={() => setMenuFor(menuFor === p.path ? null : p.path)}>&hellip;</button>
          {menuFor === p.path && (
            <ul className="cx-popover cx-project-menu" role="menu" onMouseLeave={() => setMenuFor(null)}>
              {projectMenuItems(p.pinned, isArchived).map((item) => (
                <li key={item.id} role="menuitem" tabIndex={0} className={item.danger ? 'danger' : ''}
                  onClick={() => act(p, item.id)} onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); act(p, item.id) } }}>{item.label}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  )

  return (
    <ScreenFrame title="Projects" actions={<><button type="button" className="cx-button" onClick={() => void add(false)}>Open folder</button><button type="button" className="cx-button" onClick={() => void add(true)}>New project</button></>}>
      {error && <p className="cx-notice">{error}</p>}
      <div className="cx-card">
        {!active.length && !archived.length && <p className="cx-empty">No projects yet. Open a folder to start.</p>}
        {!active.length && archived.length > 0 && <p className="cx-empty">Every project is archived.</p>}
        {active.map((p) => row(p, false))}
      </div>
      {archived.length > 0 && (
        <section className="cx-section">
          <button type="button" className="cx-link" aria-expanded={showArchived} onClick={() => setShowArchived((v) => !v)}>{showArchived ? 'Hide' : 'Show'} archived ({archived.length})</button>
          {showArchived && <div className="cx-card">{archived.map((p) => row(p, true))}</div>}
        </section>
      )}
      {confirmRemove && <ConfirmDialog id="removeProject" onCancel={() => setConfirmRemove(null)} onConfirm={() => { remove(confirmRemove.path); setConfirmRemove(null) }} />}
    </ScreenFrame>
  )
}

export function ArchiveScreen() {
  const q = useAppServerQuery<{ data: Thread[] }>('thread/list', { archived: true, limit: 500 })
  const [msg, setMsg] = useState('')
  const act = (p: Promise<unknown>) => p.then(q.reload).catch((e) => setMsg(e instanceof Error ? e.message : String(e)))
  return (
    <ScreenFrame title="Archive">
      {q.error && <p className="cx-notice">{q.error}</p>}
      <div className="cx-card">
        {!q.loading && !q.error && !(q.data?.data ?? []).length && <p className="cx-empty">No archived chats.</p>}
        {(q.data?.data ?? []).map((t) => (
          <div key={t.id} className="cx-row">
            <div className="cx-row-text"><span className="cx-row-label">{threadTitle(t)}</span><span className="cx-row-desc">{t.cwd} &middot; {new Date(toMs(t.updatedAt)).toLocaleString()}</span></div>
            <div className="cx-row-control">
              <button type="button" className="cx-link" onClick={() => act(threadActions.unarchive(t.id))}>Unarchive</button>
              <button type="button" className="cx-link danger" onClick={() => { if (window.confirm('Delete permanently?')) act(threadActions.remove(t.id)) }}>Delete</button>
            </div>
          </div>
        ))}
      </div>
      {msg && <p className="cx-error" role="alert">{msg}</p>}
    </ScreenFrame>
  )
}

export function SkillsScreen() {
  return (
    <ScreenFrame title="Skills" actions={<button type="button" className="cx-button" onClick={() => void window.codic.shell.open('cybercoder-home')}>Open skills folder</button>}>
      <p className="cx-muted">Skills are folders with a SKILL.md file in ~/.cybercoder/skills or a repository&apos;s .agents/skills. Mention one with $name in the composer.</p>
      <SkillsPage />
    </ScreenFrame>
  )
}

export function PluginsScreen() {
  return <ScreenFrame title="MCP servers and plugins"><McpPage /></ScreenFrame>
}

const nextRunDefault = () => { const d = new Date(Date.now() + 3600_000); d.setMinutes(0, 0, 0); return d.toISOString().slice(0, 16) }

export function AutomationsScreen() {
  const { projects } = useProjects()
  const [project, setProject] = useState('')
  const [tasks, setTasks] = useState<ScheduledTask[]>([])
  const [error, setError] = useState('')
  const [draft, setDraft] = useState<{ title: string; prompt: string; recurrence: ScheduledTask['recurrence']; intervalMinutes: number; when: string } | null>(null)
  useEffect(() => { if (!project && projects[0]) setProject(projects[0].path) }, [projects, project])
  const reload = () => { if (project) void window.codic.schedules.list(project).then(setTasks).catch((e) => setError(String(e?.message ?? e))) }
  useEffect(reload, [project]) // eslint-disable-line react-hooks/exhaustive-deps

  const create = async () => {
    if (!draft || !project || !draft.title.trim() || !draft.prompt.trim()) { setError('Add a title and a prompt.'); return }
    const when = new Date(draft.when)
    if (Number.isNaN(when.getTime())) { setError('Choose a valid time.'); return }
    if (draft.recurrence === 'interval' && !isValidIntervalMinutes(draft.intervalMinutes)) { setError('Choose an interval between 1 and 10080 minutes.'); return }
    try {
      await window.codic.schedules.create({ workspacePath: project, sourceThreadId: null, title: draft.title.trim(), prompt: draft.prompt.trim(), model: 'auto', reasoningEffort: 'medium', recurrence: draft.recurrence, intervalMinutes: draft.recurrence === 'interval' ? draft.intervalMinutes : null, nextRunAt: when.toISOString() })
      setDraft(null); setError(''); reload()
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }

  return (
    <ScreenFrame title="Automations" actions={<button type="button" className="cx-button" disabled={!project} onClick={() => setDraft({ title: '', prompt: '', recurrence: 'daily', intervalMinutes: 60, when: nextRunDefault() })}>New automation</button>}>
      <div className="cx-toolbar">
        <select className="cx-select" aria-label="Project" value={project} onChange={(e) => setProject(e.target.value)}>
          {!projects.length && <option value="">No projects</option>}
          {projects.map((p) => <option key={p.path} value={p.path}>{p.name}</option>)}
        </select>
      </div>
      {draft && (
        <div className="cx-card cx-form">
          <label>Title<input className="cx-input" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label>
          <label>Prompt<textarea className="cx-input cx-textarea" rows={4} value={draft.prompt} onChange={(e) => setDraft({ ...draft, prompt: e.target.value })} /></label>
          <label>Repeat<select className="cx-select" value={draft.recurrence} onChange={(e) => setDraft({ ...draft, recurrence: e.target.value as ScheduledTask['recurrence'] })}>{RECURRENCE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
          {draft.recurrence === 'interval' && <label>Every (minutes)<input className="cx-input" type="number" min={1} max={10080} value={draft.intervalMinutes} onChange={(e) => setDraft({ ...draft, intervalMinutes: Math.max(1, Number(e.target.value) || 1) })} /></label>}
          <label>First run<input className="cx-input" type="datetime-local" value={draft.when} onChange={(e) => setDraft({ ...draft, when: e.target.value })} /></label>
          <div className="cx-actions"><button type="button" className="cx-button primary" onClick={() => void create()}>Create</button><button type="button" className="cx-button" onClick={() => setDraft(null)}>Cancel</button></div>
        </div>
      )}
      <div className="cx-card">
        {!tasks.length && <p className="cx-empty">No automations for this project.</p>}
        {tasks.map((t) => (
          <div key={t.id} className="cx-row">
            <div className="cx-row-text"><span className="cx-row-label">{t.title}</span><span className="cx-row-desc">{describeRecurrence(t.recurrence, t.intervalMinutes)} &middot; next {new Date(t.nextRunAt).toLocaleString()}{t.lastRunAt ? ` \u00b7 last ${new Date(t.lastRunAt).toLocaleString()}` : ''}</span></div>
            <div className="cx-row-control">
              <button type="button" role="switch" aria-checked={t.enabled} aria-label={`Enable ${t.title}`} className={`cx-switch${t.enabled ? ' on' : ''}`} onClick={() => void window.codic.schedules.setEnabled({ workspacePath: project, scheduleId: t.id, enabled: !t.enabled }).then(reload)}><span className="cx-switch-thumb" /></button>
              <button type="button" className="cx-link danger" onClick={() => { if (window.confirm('Delete this automation?')) void window.codic.schedules.delete({ workspacePath: project, scheduleId: t.id }).then(reload) }}>Delete</button>
            </div>
          </div>
        ))}
      </div>
      {error && <p className="cx-error" role="alert">{error}</p>}
    </ScreenFrame>
  )
}

export function FirstRunScreen() {
  const [step, setStep] = useState<0 | 1>(0)
  const [cwd, setCwd] = useState('')
  const [mode, setMode] = useState<'default' | 'read-only'>('default')
  const [err, setErr] = useState('')
  const finish = async () => {
    try {
      await callAppServer('config/batchWrite', { edits: [
        { keyPath: 'approval_policy', value: 'on-request', mergeStrategy: 'replace' },
        { keyPath: 'sandbox_mode', value: mode === 'read-only' ? 'read-only' : 'workspace-write', mergeStrategy: 'replace' },
      ] })
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); return }
    window.localStorage.setItem('codic-first-run-complete', '1')
    window.location.hash = '#/new'
  }
  return (
    <ScreenFrame title="Welcome to Codic">
      {step === 0 ? (
        <div className="cx-card cx-form">
          <p>Pick a project folder. Codic reads and edits files there.</p>
          <div className="cx-actions">
            <button type="button" className="cx-button" onClick={() => void window.codic.workspace.choose().then((w) => { if (w) setCwd(w.path) })}>Choose folder...</button>
            <span className="cx-muted">{cwd || 'No folder chosen'}</span>
          </div>
          <div className="cx-actions"><button type="button" className="cx-button primary" disabled={!cwd} onClick={() => setStep(1)}>Next</button><button type="button" className="cx-link" onClick={() => setStep(1)}>Skip</button></div>
        </div>
      ) : (
        <div className="cx-card cx-form">
          <p>How careful should Codic be by default? You can change this in Settings &rsaquo; Configuration.</p>
          <label><input type="radio" name="mode" checked={mode === 'default'} onChange={() => setMode('default')} /> Default: edit files in the project, ask before other commands</label>
          <label><input type="radio" name="mode" checked={mode === 'read-only'} onChange={() => setMode('read-only')} /> Read only: ask before any change</label>
          <p className="cx-muted">The sandbox is enforced by policy. There is no OS-level isolation in this build.</p>
          <div className="cx-actions"><button type="button" className="cx-button primary" onClick={() => void finish()}>Finish</button><button type="button" className="cx-link" onClick={() => setStep(0)}>Back</button></div>
          {err && <p className="cx-error" role="alert">{err}</p>}
        </div>
      )}
    </ScreenFrame>
  )
}
