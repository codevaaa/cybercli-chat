import { useEffect, useState, type ReactNode } from 'react'
import { callAppServer, getPath, useAppServerQuery, useAppServerState, writeConfigValue } from '../appServerClient'
import { settingsClient, useDesktopSettings } from '../settingsClient'
import { FieldRow } from './FieldControls'
import { WORKTREE_FIELDS, visibleFields } from './pages'
import { BrandMark } from '../BrandMark'
import { useProviderStatus } from '../status/ProviderStatusBanner'
import type { CodicAccountSummary, CodicUsageReport, GitWorktreeInfo, WorkspaceInfo } from '../../../shared/contracts'

type Rec = Record<string, any>
const asArray = (v: unknown): Rec[] => (Array.isArray(v) ? (v as Rec[]) : [])

export function Unavailable({ error }: { error: string }) {
  return <p className="cx-notice" role="status">{error}</p>
}

export function Section({ title, children, hint }: { title?: string; children: ReactNode; hint?: string }) {
  return (
    <section className="cx-section">
      {title && <h3 className="cx-section-title">{title}</h3>}
      {hint && <p className="cx-muted">{hint}</p>}
      <div className="cx-card">{children}</div>
    </section>
  )
}

export function Row({ label, desc, children }: { label: string; desc?: string; children: ReactNode }) {
  return (
    <div className="cx-row">
      <div className="cx-row-text"><span className="cx-row-label">{label}</span>{desc && <span className="cx-row-desc">{desc}</span>}</div>
      <div className="cx-row-control">{children}</div>
    </div>
  )
}

/** Select bound to one config.toml key through config/value/write. */
function ConfigSelect({ config, keyPath, label, desc, options, origin }: { config: Rec; keyPath: string; label: string; desc?: string; options: Array<[string, string]>; origin?: string }) {
  const current = getPath(config, keyPath)
  const [value, setValue] = useState(current === undefined ? '' : String(current))
  const [error, setError] = useState('')
  useEffect(() => setValue(current === undefined ? '' : String(current)), [current])
  return (
    <Row label={label} desc={desc}>
      <select className="cx-select" aria-label={label} value={value}
        onChange={(e) => {
          const next = e.target.value
          setValue(next)
          setError('')
          writeConfigValue(keyPath, next === 'true' ? true : next === 'false' ? false : next).catch((err) => { setValue(current === undefined ? '' : String(current)); setError(err instanceof Error ? err.message : 'Not saved') })
        }}>
        {current === undefined && <option value="">Default</option>}
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      {origin && origin !== 'user' && <span className="cx-badge" title="Set by another configuration layer">{origin}</span>}
      {error && <span role="alert" className="cx-error">{error}</span>}
    </Row>
  )
}

export function ConfigurationPage() {
  const q = useAppServerQuery<{ config: Rec; origins: Rec }>('config/read', { includeLayers: false })
  if (q.loading) return <p className="cx-muted">Loading configuration...</p>
  if (q.error || !q.data) return <Unavailable error={q.error ?? 'Configuration is unavailable.'} />
  const { config, origins } = q.data
  const o = (k: string) => (typeof origins?.[k] === 'string' ? (origins[k] as string) : undefined)
  return (
    <>
      <Section title="Permissions">
        <ConfigSelect config={config} keyPath="approval_policy" label="Approval policy" desc="When Codic asks before running commands." origin={o('approval_policy')}
          options={[['untrusted', 'Untrusted'], ['on-failure', 'On failure'], ['on-request', 'On request'], ['never', 'Never']]} />
        <ConfigSelect config={config} keyPath="sandbox_mode" label="Sandbox" desc="Enforced by policy. There is no OS-level isolation in this build." origin={o('sandbox_mode')}
          options={[['read-only', 'Read only'], ['workspace-write', 'Workspace write'], ['danger-full-access', 'Full access']]} />
        {getPath(config, 'sandbox_mode') === 'workspace-write' && (
          <ConfigSelect config={config} keyPath="sandbox_workspace_write.network_access" label="Allow network access" options={[['false', 'No'], ['true', 'Yes']]} origin={o('sandbox_workspace_write.network_access')} />
        )}
      </Section>
      <Section title="Model behavior">
        <ConfigSelect config={config} keyPath="web_search" label="Web search" options={[['disabled', 'Disabled'], ['live', 'Live']]} origin={o('web_search')} />
        <ConfigSelect config={config} keyPath="model_verbosity" label="Output detail" options={[['low', 'Low'], ['medium', 'Medium'], ['high', 'High']]} origin={o('model_verbosity')} />
        <ConfigSelect config={config} keyPath="model_reasoning_summary" label="Reasoning summary" options={[['auto', 'Auto'], ['concise', 'Concise'], ['detailed', 'Detailed'], ['none', 'None']]} origin={o('model_reasoning_summary')} />
        <ConfigSelect config={config} keyPath="model_reasoning_effort" label="Default reasoning effort" options={[['minimal', 'Minimal'], ['low', 'Light'], ['medium', 'Medium'], ['high', 'High'], ['xhigh', 'Extra High']]} origin={o('model_reasoning_effort')} />
      </Section>
      <Section title="config.toml">
        <Row label="Open config.toml" desc="Edit every option by hand. Changes apply to new chats.">
          <button type="button" className="cx-button" onClick={() => void window.codic.shell.open('config-toml')}>Open</button>
        </Row>
      </Section>
    </>
  )
}

export function PersonalizationPage() {
  const q = useAppServerQuery<{ config: Rec }>('config/read', {})
  const [text, setText] = useState('')
  const [saved, setSaved] = useState('')
  const [msg, setMsg] = useState('')
  useEffect(() => { const v = getPath(q.data?.config, 'developer_instructions'); const s = typeof v === 'string' ? v : ''; setText(s); setSaved(s) }, [q.data])
  if (q.loading) return <p className="cx-muted">Loading...</p>
  return (
    <>
      {q.error && <Unavailable error={q.error} />}
      <Section title="Custom instructions" hint="Added to every chat as developer instructions (developer_instructions in config.toml).">
        <div className="cx-row stacked">
          <textarea className="cx-input cx-textarea" aria-label="Custom instructions" rows={8} value={text} disabled={!!q.error} onChange={(e) => setText(e.target.value)} />
          <div className="cx-actions">
            <button type="button" className="cx-button primary" disabled={text === saved || !!q.error}
              onClick={() => { writeConfigValue('developer_instructions', text).then(() => { setSaved(text); setMsg('Saved.') }).catch((e) => setMsg(e instanceof Error ? e.message : 'Not saved')) }}>Save</button>
            {msg && <span role="status" className="cx-muted">{msg}</span>}
          </div>
        </div>
      </Section>
      <Section title="AGENTS.md">
        <Row label="User-level AGENTS.md" desc="Applies to every project. Project AGENTS.md files add to it.">
          <button type="button" className="cx-button" onClick={() => void window.codic.shell.open('agents-md')}>Open in editor</button>
        </Row>
      </Section>
    </>
  )
}

export function McpPage() {
  const status = useAppServerQuery<{ data: Rec[] }>('mcpServerStatus/list', {})
  const cfg = useAppServerQuery<{ config: Rec }>('config/read', {})
  const [draft, setDraft] = useState<{ id: string; type: 'stdio' | 'http'; command: string; args: string; url: string; bearer: string } | null>(null)
  const [msg, setMsg] = useState('')
  const servers = (getPath(cfg.data?.config, 'mcp_servers') ?? {}) as Record<string, Rec>
  const statusByName = new Map(asArray(status.data?.data).map((s) => [String(s.name), s]))

  const save = async () => {
    if (!draft || !/^[A-Za-z0-9_-]{1,64}$/.test(draft.id)) { setMsg('Use letters, numbers, - and _ for the server name.'); return }
    const value: Rec = draft.type === 'stdio'
      ? { command: draft.command.trim(), args: draft.args.split(/\s+/).filter(Boolean) }
      : { url: draft.url.trim(), ...(draft.bearer.trim() ? { bearer_token_env_var: draft.bearer.trim() } : {}) }
    if ((draft.type === 'stdio' && !value.command) || (draft.type === 'http' && !value.url)) { setMsg('Fill in the command or URL.'); return }
    try { await writeConfigValue(`mcp_servers.${draft.id}`, value); setDraft(null); setMsg(''); cfg.reload(); status.reload() } catch (e) { setMsg(e instanceof Error ? e.message : 'Not saved') }
  }
  const toggle = (id: string, enabled: boolean) => writeConfigValue(`mcp_servers.${id}.enabled`, enabled).then(() => { cfg.reload(); status.reload() }).catch((e) => setMsg(String(e?.message ?? e)))
  const remove = (id: string) => {
    const rest = Object.fromEntries(Object.entries(servers).filter(([k]) => k !== id))
    writeConfigValue('mcp_servers', rest).then(() => { cfg.reload(); status.reload() }).catch((e) => setMsg(String(e?.message ?? e)))
  }

  return (
    <>
      {cfg.error && <Unavailable error={cfg.error} />}
      {status.error && !cfg.error && <p className="cx-muted">Live status is unavailable ({status.error}). Showing configured servers.</p>}
      <Section title="Servers">
        {Object.keys(servers).length === 0 && <p className="cx-empty">No MCP servers configured.</p>}
        {Object.entries(servers).map(([id, s]) => {
          const st = statusByName.get(id)
          return (
            <Row key={id} label={id} desc={s.url ? String(s.url) : [s.command, ...(Array.isArray(s.args) ? s.args : [])].filter(Boolean).join(' ')}>
              <span className="cx-badge">{st ? String(st.status ?? st.authStatus ?? 'running') : 'unknown'}</span>
              <button type="button" role="switch" aria-checked={s.enabled !== false} aria-label={`Enable ${id}`} className={`cx-switch${s.enabled !== false ? ' on' : ''}`} onClick={() => void toggle(id, s.enabled === false)}><span className="cx-switch-thumb" /></button>
              <button type="button" className="cx-link" onClick={() => remove(id)}>Remove</button>
            </Row>
          )
        })}
      </Section>
      {draft ? (
        <Section title="Add server">
          <div className="cx-form">
            <label>Name<input className="cx-input" value={draft.id} onChange={(e) => setDraft({ ...draft, id: e.target.value })} /></label>
            <label>Type<select className="cx-select" value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value as 'stdio' | 'http' })}><option value="stdio">STDIO</option><option value="http">Streamable HTTP</option></select></label>
            {draft.type === 'stdio' ? <>
              <label>Command<input className="cx-input" value={draft.command} onChange={(e) => setDraft({ ...draft, command: e.target.value })} /></label>
              <label>Arguments<input className="cx-input" value={draft.args} placeholder="space separated" onChange={(e) => setDraft({ ...draft, args: e.target.value })} /></label>
            </> : <>
              <label>URL<input className="cx-input" value={draft.url} onChange={(e) => setDraft({ ...draft, url: e.target.value })} /></label>
              <label>Bearer token env var<input className="cx-input" value={draft.bearer} placeholder="NAME of the variable, not the token" onChange={(e) => setDraft({ ...draft, bearer: e.target.value })} /></label>
            </>}
            <div className="cx-actions"><button type="button" className="cx-button primary" onClick={() => void save()}>Save</button><button type="button" className="cx-button" onClick={() => setDraft(null)}>Cancel</button></div>
          </div>
        </Section>
      ) : (
        <div className="cx-actions">
          <button type="button" className="cx-button" disabled={!!cfg.error} onClick={() => setDraft({ id: '', type: 'stdio', command: '', args: '', url: '', bearer: '' })}>Add server</button>
          <button type="button" className="cx-button" onClick={() => void callAppServer('config/mcpServer/reload', {}).then(() => status.reload()).catch((e) => setMsg(String(e?.message ?? e)))}>Reload</button>
        </div>
      )}
      {msg && <p role="alert" className="cx-error">{msg}</p>}
    </>
  )
}

export function SkillsPage() {
  const q = useAppServerQuery<{ data: Rec[] }>('skills/list', {})
  const [msg, setMsg] = useState('')
  const skills = asArray(q.data?.data).flatMap((entry) => (Array.isArray(entry.skills) ? (entry.skills as Rec[]) : [entry]))
  if (q.loading) return <p className="cx-muted">Loading skills...</p>
  if (q.error) return <Unavailable error={q.error} />
  return (
    <>
      <Section title="Installed skills">
        {skills.length === 0 && <p className="cx-empty">No skills found. Add a folder with a SKILL.md under ~/.cybercoder/skills.</p>}
        {skills.map((s) => (
          <Row key={String(s.path ?? s.name)} label={String(s.name)} desc={String(s.description ?? '')}>
            <span className="cx-badge">{String(s.scope ?? 'user')}</span>
            <button type="button" role="switch" aria-checked={s.enabled !== false} aria-label={`Enable ${s.name}`} className={`cx-switch${s.enabled !== false ? ' on' : ''}`}
              onClick={() => void callAppServer('skills/config/write', { path: s.path, enabled: s.enabled === false }).then(q.reload).catch((e) => setMsg(String(e?.message ?? e)))}><span className="cx-switch-thumb" /></button>
          </Row>
        ))}
      </Section>
      {msg && <p role="alert" className="cx-error">{msg}</p>}
    </>
  )
}

export function HooksPage() {
  const q = useAppServerQuery<{ data: Rec[] }>('hooks/list', {})
  if (q.loading) return <p className="cx-muted">Loading hooks...</p>
  if (q.error) return <Unavailable error={q.error} />
  const hooks = asArray(q.data?.data)
  return (
    <Section title="Hooks" hint="Hooks run commands at points in a turn. Edit the [hooks] table in config.toml to add one.">
      {hooks.length === 0 && <p className="cx-empty">No hooks configured.</p>}
      {hooks.map((h, i) => <Row key={i} label={String(h.event ?? h.name ?? 'hook')} desc={String(h.command ?? h.source ?? '')}><span className="cx-badge">{String(h.trust ?? h.type ?? 'command')}</span></Row>)}
    </Section>
  )
}

function ProviderModels({ id }: { id: string }) {
  const q = useAppServerQuery<{ data?: Rec[]; models?: Rec[] }>('model/list', { modelProvider: id })
  if (q.loading) return <p className="cx-muted">Loading models...</p>
  if (q.error) return <p className="cx-muted">Models unavailable ({q.error}).</p>
  const models = asArray(q.data?.data ?? q.data?.models)
  if (!models.length) return <p className="cx-empty">No models reported.</p>
  return <div className="cx-chip-row">{models.slice(0, 40).map((m, i) => <span key={String(m.id ?? m.slug ?? m.name ?? i)} className="cx-badge">{String(m.id ?? m.slug ?? m.name ?? 'model')}</span>)}</div>
}

export function ProvidersPage() {
  const cfg = useAppServerQuery<{ config: Rec }>('config/read', {})
  const status = useProviderStatus()
  const [draft, setDraft] = useState<{ id: string; name: string; base_url: string; env_key: string; wire_api: string } | null>(null)
  const [detail, setDetail] = useState<string | null>(null)
  const [msg, setMsg] = useState('')
  if (cfg.loading) return <p className="cx-muted">Loading providers...</p>
  if (cfg.error) return <Unavailable error={cfg.error} />
  const providers = (getPath(cfg.data?.config, 'model_providers') ?? {}) as Record<string, Rec>
  const active = String(getPath(cfg.data?.config, 'model_provider') ?? 'codeva')
  const subagents = (getPath(cfg.data?.config, 'subagents') ?? getPath(cfg.data?.config, 'agents')) as Record<string, Rec> | undefined
  const subagentEntries = subagents && typeof subagents === 'object' && !Array.isArray(subagents) ? Object.entries(subagents) : []
  const detailName = detail === 'codeva' ? 'Codeva' : String(providers[detail ?? '']?.name ?? detail ?? '')
  const openDetail = (id: string) => setDetail((d) => (d === id ? null : id))

  const test = async (id: string) => {
    setMsg(`Testing ${id}...`)
    try { await callAppServer('model/list', { modelProvider: id }); setMsg(`${id}: connection works.`) } catch (e) { setMsg(`${id}: ${e instanceof Error ? e.message : 'failed'}`) }
  }
  const save = async () => {
    if (!draft || !/^[A-Za-z0-9_-]{1,64}$/.test(draft.id)) { setMsg('Use letters, numbers, - and _ for the provider id.'); return }
    if (!/^https?:\/\//.test(draft.base_url)) { setMsg('Base URL must start with http:// or https://.'); return }
    if (draft.env_key && !/^[A-Z_][A-Z0-9_]*$/.test(draft.env_key)) { setMsg('Enter the NAME of the environment variable that holds the key, not the key itself.'); return }
    try {
      await writeConfigValue(`model_providers.${draft.id}`, { name: draft.name || draft.id, base_url: draft.base_url, ...(draft.env_key ? { env_key: draft.env_key } : {}), wire_api: draft.wire_api })
      setDraft(null); setMsg(''); cfg.reload()
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Not saved') }
  }
  return (
    <>
      <Section title="Providers">
        <Row label="Codeva" desc="Built-in provider. Uses your Codeva account."><span className="cx-badge">{active === 'codeva' ? 'default' : 'available'}</span>
          <button type="button" className="cx-link" aria-expanded={detail === 'codeva'} onClick={() => openDetail('codeva')}>Details</button>
          {active !== 'codeva' && <button type="button" className="cx-link" onClick={() => void writeConfigValue('model_provider', 'codeva').then(cfg.reload)}>Make default</button>}</Row>
        {Object.entries(providers).map(([id, p]) => (
          <Row key={id} label={String(p.name ?? id)} desc={String(p.base_url ?? '')}>
            {active === id ? <span className="cx-badge">default</span> : <button type="button" className="cx-link" onClick={() => void writeConfigValue('model_provider', id).then(cfg.reload)}>Make default</button>}
            <button type="button" className="cx-link" aria-expanded={detail === id} onClick={() => openDetail(id)}>Details</button>
            <button type="button" className="cx-link" onClick={() => void test(id)}>Test</button>
            <button type="button" className="cx-link" disabled={active === id} title={active === id ? 'Choose another default first' : undefined}
              onClick={() => void writeConfigValue('model_providers', Object.fromEntries(Object.entries(providers).filter(([k]) => k !== id))).then(cfg.reload)}>Delete</button>
          </Row>
        ))}
      </Section>
      {detail && (
        <Section title={`Provider details: ${detailName}`}>
          {detail !== 'codeva' && <>
            <Row label="Base URL"><span className="cx-muted">{String(providers[detail]?.base_url ?? '\u2014')}</span></Row>
            <Row label="Wire API"><span className="cx-muted">{String(providers[detail]?.wire_api ?? 'chat')}</span></Row>
            <Row label="API key variable"><span className="cx-muted">{String(providers[detail]?.env_key ?? 'None')}</span></Row>
          </>}
          <div className="cx-row stacked"><span className="cx-row-label">Models</span><ProviderModels id={detail} /></div>
        </Section>
      )}
      <Section title="Subagents" hint="Specialised agents the main agent can delegate to. Defined in config.toml.">
        {!subagentEntries.length && <p className="cx-empty">No subagents configured. Add a [subagents] table in config.toml to define one.</p>}
        {subagentEntries.map(([name, s]) => <Row key={name} label={name} desc={String(s?.description ?? s?.instructions ?? '')}><span className="cx-badge">{String(s?.model ?? 'inherits')}</span></Row>)}
      </Section>
      <Section title="Usage providers" hint="Model service reachability, from the status endpoint.">
        <Row label="Status"><span className="cx-badge" data-level={status?.level ?? 'unknown'}>{status ? status.level : 'checking'}</span></Row>
        {status?.affected.map((a) => <Row key={a.name} label={a.name} desc={`Affected: ${a.reason}`}><span className="cx-badge" data-level="down">unavailable</span></Row>)}
        {status && (status.level === 'degraded' || status.level === 'down') && <Row label=""><span className="cx-muted">{status.message}</span></Row>}
        <Row label="Usage report" desc="Requests and tokens per model."><button type="button" className="cx-button" onClick={() => { window.location.hash = '#/settings/usage' }}>Open usage</button></Row>
      </Section>
      {draft ? (
        <Section title="Add provider">
          <div className="cx-form">
            <label>Id<input className="cx-input" value={draft.id} onChange={(e) => setDraft({ ...draft, id: e.target.value })} /></label>
            <label>Name<input className="cx-input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
            <label>Base URL<input className="cx-input" value={draft.base_url} onChange={(e) => setDraft({ ...draft, base_url: e.target.value })} /></label>
            <label>API key variable<input className="cx-input" value={draft.env_key} placeholder="e.g. MY_PROVIDER_KEY" onChange={(e) => setDraft({ ...draft, env_key: e.target.value })} /></label>
            <label>Wire API<select className="cx-select" value={draft.wire_api} onChange={(e) => setDraft({ ...draft, wire_api: e.target.value })}><option value="chat">Chat completions</option><option value="responses">Responses</option></select></label>
            <div className="cx-actions"><button type="button" className="cx-button primary" onClick={() => void save()}>Save</button><button type="button" className="cx-button" onClick={() => setDraft(null)}>Cancel</button></div>
          </div>
        </Section>
      ) : <div className="cx-actions"><button type="button" className="cx-button" onClick={() => setDraft({ id: '', name: '', base_url: '', env_key: '', wire_api: 'chat' })}>Add provider</button></div>}
      <Section title="Advanced">
        <Row label="Default provider"><span className="cx-muted">{active}</span></Row>
        <Row label="config.toml" desc="Edit providers, models and subagents by hand."><button type="button" className="cx-button" onClick={() => void window.codic.shell.open('config-toml')}>Open</button></Row>
      </Section>
      {msg && <p role="status" className="cx-muted">{msg}</p>}
    </>
  )
}

export function useProjects(): { projects: WorkspaceInfo[]; selected: string; setSelected(p: string): void } {
  const [projects, setProjects] = useState<WorkspaceInfo[]>([])
  const [selected, setSelected] = useState('')
  useEffect(() => {
    void window.codic?.workspace.listProjects().then((p) => { setProjects(p); setSelected((s) => s || p[0]?.path || '') }).catch(() => undefined)
  }, [])
  return { projects, selected, setSelected }
}

export const ProjectSelect = ({ ctl }: { ctl: ReturnType<typeof useProjects> }) => (
  <Row label="Project">
    <select className="cx-select" aria-label="Project" value={ctl.selected} onChange={(e) => ctl.setSelected(e.target.value)}>
      {ctl.projects.length === 0 && <option value="">No projects yet</option>}
      {ctl.projects.map((p) => <option key={p.path} value={p.path}>{p.name}</option>)}
    </select>
  </Row>
)

export function WorktreesPage() {
  const values = useDesktopSettings()
  const ctl = useProjects()
  const [list, setList] = useState<GitWorktreeInfo[]>([])
  const [err, setErr] = useState('')
  const [branch, setBranch] = useState('')
  const [busy, setBusy] = useState(false)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!ctl.selected) { setList([]); return }
    window.codic.git.listWorktrees(ctl.selected)
      .then((r) => { setErr(''); setList(r) })
      .catch((e) => { setList([]); setErr(e instanceof Error ? e.message : 'Could not list worktrees.') })
  }, [ctl.selected, tick])
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true)
    try { await fn(); setErr(''); setTick((t) => t + 1) } catch (e) { setErr(e instanceof Error ? e.message : 'The worktree action failed.') } finally { setBusy(false) }
  }
  const fields = visibleFields(WORKTREE_FIELDS, values, 'any')
  return (
    <>
      <Section title="Cleanup">{fields.map((f) => <FieldRow key={f.key} field={f} value={values[f.key]} />)}</Section>
      <Section title="Worktrees"><ProjectSelect ctl={ctl} />
        <Row label="New worktree" desc="Creates a folder and a new branch from the current one.">
          <input className="cx-input" aria-label="Branch name" placeholder="feature/name" value={branch} onChange={(e) => setBranch(e.target.value)} />
          <button type="button" className="cx-button" disabled={busy || !ctl.selected || !branch.trim()} onClick={() => void act(async () => { await window.codic.git.createWorktree({ workspacePath: ctl.selected, branch: branch.trim() }); setBranch('') })}>Create</button>
        </Row>
        {err && <Unavailable error={err} />}
        {!err && list.length === 0 && <p className="cx-empty">No worktrees.</p>}
        {list.map((w) => (
          <Row key={w.path} label={w.path.split(/[\\/]/).pop() || w.path} desc={`${w.branch ?? 'detached'} \u00b7 ${w.path}`}>
            {w.isMain ? <span className="cx-badge">Main</span>
              : <button type="button" className="cx-link danger" disabled={busy} onClick={() => { if (window.confirm('Remove this worktree folder? Uncommitted changes in it will block removal.')) void act(() => window.codic.git.removeWorktree({ workspacePath: ctl.selected, worktreePath: w.path })) }}>Remove</button>}
          </Row>
        ))}
      </Section>
    </>
  )
}

export function EnvironmentsPage() {
  const values = useDesktopSettings()
  const ctl = useProjects()
  const scripts = (values['local-environment-scripts'] ?? {}) as Record<string, string>
  const [setup, setSetup] = useState('')
  const [cleanup, setCleanup] = useState('')
  useEffect(() => { setSetup(scripts[`${ctl.selected}::setup`] ?? ''); setCleanup(scripts[`${ctl.selected}::cleanup`] ?? '') }, [ctl.selected, values['local-environment-scripts']]) // eslint-disable-line react-hooks/exhaustive-deps
  const commit = (suffix: 'setup' | 'cleanup', text: string) => {
    if (!ctl.selected) return
    const next = { ...scripts }
    if (text.trim()) next[`${ctl.selected}::${suffix}`] = text; else delete next[`${ctl.selected}::${suffix}`]
    void settingsClient.set({ 'local-environment-scripts': next })
  }
  return (
    <Section title="Local environment" hint="Scripts run at the project root when a worktree is created or removed.">
      <ProjectSelect ctl={ctl} />
      <div className="cx-row stacked"><label className="cx-row-label" htmlFor="env-setup">Setup script</label>
        <textarea id="env-setup" className="cx-input cx-textarea" rows={5} value={setup} disabled={!ctl.selected} onChange={(e) => setSetup(e.target.value)} onBlur={() => commit('setup', setup)} /></div>
      <div className="cx-row stacked"><label className="cx-row-label" htmlFor="env-cleanup">Cleanup script</label>
        <textarea id="env-cleanup" className="cx-input cx-textarea" rows={5} value={cleanup} disabled={!ctl.selected} onChange={(e) => setCleanup(e.target.value)} onBlur={() => commit('cleanup', cleanup)} /></div>
    </Section>
  )
}

export function ArchivedChatsPage() {
  const q = useAppServerQuery<{ data: Rec[] }>('thread/list', { archived: true, limit: 200 })
  const [msg, setMsg] = useState('')
  if (q.loading) return <p className="cx-muted">Loading archived chats...</p>
  if (q.error) return <Unavailable error={q.error} />
  const threads = asArray(q.data?.data)
  const act = (method: string, id: string) => callAppServer(method, { threadId: id }).then(q.reload).catch((e) => setMsg(String(e?.message ?? e)))
  return (
    <>
      <Section title="Archived chats">
        {threads.length === 0 && <p className="cx-empty">No archived chats.</p>}
        {threads.map((t) => (
          <Row key={String(t.id)} label={String(t.name || t.preview || t.id).slice(0, 80)} desc={`${t.cwd ?? ''} \u00b7 ${t.updatedAt ? new Date(Number(t.updatedAt) * (Number(t.updatedAt) < 1e12 ? 1000 : 1)).toLocaleDateString() : ''}`}>
            <button type="button" className="cx-link" onClick={() => void act('thread/unarchive', String(t.id))}>Unarchive</button>
            <button type="button" className="cx-link danger" onClick={() => { if (window.confirm('Delete this chat permanently?')) void act('thread/delete', String(t.id)) }}>Delete</button>
          </Row>
        ))}
      </Section>
      {msg && <p role="alert" className="cx-error">{msg}</p>}
    </>
  )
}

export function StoragePage() {
  const active = useAppServerQuery<{ data: Rec[] }>('thread/list', { limit: 500 })
  const archived = useAppServerQuery<{ data: Rec[] }>('thread/list', { archived: true, limit: 500 })
  const [days, setDays] = useState(90)
  const [msg, setMsg] = useState('')
  if (active.error) return <Unavailable error={active.error} />
  const old = asArray(archived.data?.data).filter((t) => {
    const u = Number(t.updatedAt); const ms = u < 1e12 ? u * 1000 : u
    return Date.now() - ms > days * 86_400_000
  })
  return (
    <>
      <Section title="Chats on this device">
        <Row label="Active chats"><span>{asArray(active.data?.data).length}</span></Row>
        <Row label="Archived chats"><span>{asArray(archived.data?.data).length}</span></Row>
        <Row label="Data folder" desc="Rollouts, config and logs live here."><button type="button" className="cx-button" onClick={() => void window.codic.shell.open('cybercoder-home')}>Open</button></Row>
      </Section>
      <Section title="Clean up">
        <Row label="Delete archived chats older than" desc={`${old.length} chat${old.length === 1 ? '' : 's'} match.`}>
          <span className="cx-number"><input className="cx-input" type="number" min={1} max={3650} value={days} aria-label="Days" onChange={(e) => setDays(Math.max(1, Number(e.target.value) || 1))} /><span className="cx-unit">days</span></span>
          <button type="button" className="cx-button danger" disabled={!old.length}
            onClick={() => { if (!window.confirm(`Permanently delete ${old.length} archived chat(s)?`)) return; void Promise.all(old.map((t) => callAppServer('thread/delete', { threadId: t.id }))).then(() => { setMsg('Deleted.'); archived.reload() }).catch((e) => setMsg(String(e?.message ?? e))) }}>Delete</button>
        </Row>
      </Section>
      {msg && <p role="status" className="cx-muted">{msg}</p>}
    </>
  )
}

export function AccountPage() {
  const q = useAppServerQuery<{ user: Rec | null }>('account/read', {})
  return (
    <Section title="Account">
      {q.error && <Unavailable error={q.error} />}
      <Row label="Email"><span>{String(q.data?.user?.email ?? 'Not signed in')}</span></Row>
      <Row label="Plan"><span>{String(q.data?.user?.plan ?? '\u2014')}</span></Row>
      <Row label="Sign out" desc="Removes the saved Codeva session from this device.">
        <button type="button" className="cx-button danger" onClick={() => void window.codic.auth.removeItem('codic-auth').then(() => { window.location.hash = '#/'; window.location.reload() })}>Sign out</button>
      </Row>
    </Section>
  )
}

const fmtNumber = (n: number) => new Intl.NumberFormat().format(Math.round(n))

export function UsagePage() {
  const [days, setDays] = useState(30)
  const [report, setReport] = useState<CodicUsageReport | null>(null)
  const [account, setAccount] = useState<CodicAccountSummary | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let active = true
    setLoading(true); setError('')
    Promise.all([window.codic.account.getUsage(days), window.codic.account.getSummary()])
      .then(([u, a]) => { if (active) { setReport(u); setAccount(a) } })
      .catch((e) => { if (active) setError(e instanceof Error ? e.message : 'Usage could not be loaded.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [days])
  if (loading) return <p className="cx-muted">Loading usage...</p>
  if (error || !report) return <Unavailable error={error || 'Usage is not available. Sign in and try again.'} />
  const credits = account?.limits.credits
  const monthly = account?.limits.monthlyTokens
  const peak = Math.max(1, ...report.daily.map((d) => d.inputTokens + d.outputTokens))
  return (
    <>
      <Section title="Credits">
        <Row label="Plan"><span>{account?.user.plan ?? '\u2014'}</span></Row>
        {credits && <Row label={credits.label} desc={credits.total === null ? 'No cap on this plan.' : `${fmtNumber(credits.used)} of ${fmtNumber(credits.total)} used`}><span>{credits.remaining === null ? 'Unlimited' : `${fmtNumber(credits.remaining)} left`}</span></Row>}
        {monthly?.resetsAt && <Row label="Resets"><span>{new Date(monthly.resetsAt).toLocaleDateString()}</span></Row>}
        <Row label="Need more?"><button type="button" className="cx-button" onClick={() => void window.codic.app.openWebsite('/pricing')}>See plans</button></Row>
      </Section>
      <Section title="Activity">
        <Row label="Period">
          <select className="cx-select" aria-label="Period" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option>
          </select>
        </Row>
        <Row label="Requests"><span>{fmtNumber(report.totals.requests)}</span></Row>
        <Row label="Input tokens"><span>{fmtNumber(report.totals.inputTokens)}</span></Row>
        <Row label="Output tokens"><span>{fmtNumber(report.totals.outputTokens)}</span></Row>
        {report.daily.length === 0 && <p className="cx-empty">No activity in this period.</p>}
        {report.daily.map((d) => {
          const total = d.inputTokens + d.outputTokens
          return (
            <Row key={d.date} label={d.date} desc={`${fmtNumber(d.requests)} request${d.requests === 1 ? '' : 's'}`}>
              <span role="img" aria-label={`${fmtNumber(total)} tokens`} style={{ display: 'inline-block', height: 8, width: `${Math.max(2, Math.round((total / peak) * 160))}px`, background: 'var(--cx-accent, #D97757)', borderRadius: 4 }} />
              <span className="cx-muted">{fmtNumber(total)}</span>
            </Row>
          )
        })}
      </Section>
      <Section title="By model">
        {report.byModel.length === 0 && <p className="cx-empty">No model usage yet.</p>}
        {report.byModel.map((m) => <Row key={`${m.provider}/${m.model}`} label={m.model || 'Unknown'} desc={m.provider || undefined}><span>{fmtNumber(m.tokens)} tokens &middot; {fmtNumber(m.requests)} requests</span></Row>)}
      </Section>
    </>
  )
}

export function DebugPage() {
  const state = useAppServerState()
  const [msg, setMsg] = useState('')
  const copyDiagnostics = async () => {
    const version = await window.codic.app.getVersion().catch(() => 'unknown')
    const text = JSON.stringify({ app: version, platform: window.codic.app.getPlatform(), agentService: state, userAgent: navigator.userAgent }, null, 2)
    await window.codic.history.copyText(text)
    setMsg('Diagnostics copied (no tokens or paths).')
  }
  return (
    <>
      <Section title="Agent service">
        <Row label="Status"><span className="cx-badge">{state}</span></Row>
        <Row label="Restart"><button type="button" className="cx-button" disabled={state === 'unavailable'} onClick={() => void window.codic.appServer.restart().catch((e) => setMsg(String(e?.message ?? e)))}>Restart</button></Row>
        <Row label="Logs"><button type="button" className="cx-button" onClick={() => void window.codic.shell.open('logs')}>Open folder</button></Row>
        <Row label="Diagnostics"><button type="button" className="cx-button" onClick={() => void copyDiagnostics()}>Copy</button></Row>
      </Section>
      <Section title="Performance">
        <Row label="Trace" desc="Record a Chromium performance trace, then stop to save it.">
          <button type="button" className="cx-button" onClick={() => void window.codic.app.startPerformanceTrace().then(() => setMsg('Trace running.'))}>Start</button>
          <button type="button" className="cx-button" onClick={() => void window.codic.app.stopPerformanceTrace().then((p) => setMsg(p ? `Saved: ${p}` : 'No trace was running.'))}>Stop</button>
        </Row>
      </Section>
      {msg && <p role="status" className="cx-muted">{msg}</p>}
    </>
  )
}

export function AboutPage() {
  const [version, setVersion] = useState('')
  useEffect(() => { void window.codic?.app.getVersion().then(setVersion).catch(() => undefined) }, [])
  return (
    <Section title="Codic">
      <div className="cx-about-brand">
        <BrandMark size="large" decorative />
        <div className="cx-about-brand-text"><strong>Codic</strong><span className="cx-muted">Coding workbench</span></div>
      </div>
      <Row label="Version"><span>{version || '\u2014'}</span></Row>
      <Row label="Updates"><button type="button" className="cx-button" onClick={() => void window.codic.app.checkForUpdates()}>Check for updates</button></Row>
    </Section>
  )
}
