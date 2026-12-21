import { reportText, supportFields } from './supportReport'
import {arrangeModels,swapModelRows,toggleFavorite,visibilityChange} from '../composer/modelMenu'
import { ProviderManager } from './ProviderManager'
import { McpManager } from './McpManager'
import { useEffect, useState, type ReactNode } from 'react'
import { callAppServer, getPath, useAppServerQuery, useAppServerState, writeConfigValue } from '../appServerClient'
import { settingsClient, useDesktopSettings } from '../settingsClient'
import { FieldRow } from './FieldControls'
import { WORKTREE_FIELDS, visibleFields } from './pages'
import { PrivacyControls } from '../account/AccountControls'
import { useUpdateState } from '../account/AccountChip'
import { BrandMark } from '../BrandMark'
import { DEFAULT_HELPERS, HELPER_LIMITS } from '../../../shared/swarm'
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
      <Section title="Custom instructions" hint="Applied to new turns in the Codic workspace.">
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
  const cfg = useAppServerQuery<{ config: Rec; mcpConfigOnly?: boolean }>('config/read', {})
  const [draft, setDraft] = useState<{ id: string; type: 'stdio' | 'http'; command: string; args: string; url: string; bearer: string } | null>(null)
  const [msg, setMsg] = useState('')
  const servers = (getPath(cfg.data?.config, 'mcp_servers') ?? {}) as Record<string, Rec>
  const statusByName = new Map(asArray(status.data?.data).map((s) => [String(s.name), s]))
  if (cfg.data?.mcpConfigOnly && !Object.keys(servers).length) return <McpManager/>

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
      {cfg.data?.mcpConfigOnly && <McpManager/>}
      {cfg.data?.mcpConfigOnly && <p className="cx-notice">Legacy entries below are stored separately for external runtimes. To run a tool here, add its HTTPS endpoint above.</p>}
      <Section title={cfg.data?.mcpConfigOnly ? 'External runtime configuration' : 'Servers'}>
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
  const [filter,setFilter] = useState('')
  const [source,setSource] = useState('all')
  const [busy,setBusy] = useState(false)
  const [report,setReport] = useState<{added:number;updated:number;unchanged:number;excluded:number;skipped:string[]}>()
  const [msg, setMsg] = useState('')
  const skills = asArray(q.data?.data).flatMap((entry) => (Array.isArray(entry.skills) ? (entry.skills as Rec[]) : [entry]))
  const visible = skills.filter(s=>(source==='all' || s.scope===source) && [s.name,s.description,s.scope].join(' ').toLowerCase().includes(filter.trim().toLowerCase()))
  const refresh = async () => {
    setBusy(true)
    setMsg('')
    setReport(undefined)
    try {
      setReport(await callAppServer('skills/import',{}))
      setFilter('')
      setSource('imported')
      q.reload()
    } catch(e) { setMsg(e instanceof Error ? e.message : 'Skills could not be imported.') }
    finally { setBusy(false) }
  }
  if (q.loading && !q.data) return <p className="cx-muted">Loading skills...</p>
  if (q.error) return <Unavailable error={q.error} />
  return (
    <>
      <Section title="Skills on this device">
        <Row label="Import from ~/.agents/skills" desc="Create local codic- copies with their supporting files. Refresh preserves your edits. Import runs no scripts.">
          <button type="button" disabled={busy} className="cx-button" onClick={()=>void refresh()}>{busy?'Importing…':skills.some(s=>s.scope==='imported')?'Refresh skills':'Import skills'}</button>
        </Row>
        {report && <div role="status" className="cx-row-text" style={{padding:'8px 16px'}}>
          <span>{report.added} added · {report.updated} updated · {report.unchanged} unchanged · {report.skipped.length} skipped · {report.excluded} items excluded</span>
          {report.skipped.map(reason=><small key={reason}>{reason}</small>)}
        </div>}
        {msg && <p role="alert" className="cx-error">{msg}</p>}
      </Section>
      <Section title={`Installed skills · ${skills.length}`} hint="Type /skill: in chat or choose a skill from +. Sending shares the selected instructions and relevant notes with your model for that turn.">
        <div className="cx-row">
          <input type="search" className="cx-input" aria-label="Filter skills" placeholder="Filter skills" value={filter} onChange={e=>setFilter(e.target.value)}/>
          <select className="cx-select" aria-label="Skill source" value={source} onChange={e=>setSource(e.target.value)}>
            <option value="all">All sources</option><option value="built-in">Built-in</option><option value="imported">Imported</option><option value="user">Personal</option>
          </select>
        </div>
        {!visible.length && <p className="cx-empty">No matching skills. Try another name or source.</p>}
        {visible.map((s) => (
          <Row key={String(s.path ?? s.name)} label={String(s.name)} desc={String(s.description ?? '')}>
            <span className="cx-badge">{String(s.scope ?? 'user')}</span>
            <button type="button" role="switch" aria-checked={s.enabled !== false} aria-label={`Enable ${s.name}`} className={`cx-switch${s.enabled !== false ? ' on' : ''}`}
              disabled={busy} onClick={() => void callAppServer('skills/config/write', { path: s.path, enabled: s.enabled === false }).then(q.reload).catch((e) => setMsg(String(e?.message ?? e)))}><span className="cx-switch-thumb" /></button>
          </Row>
        ))}
      </Section>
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
  const [saveError,setSaveError]=useState('')
  const prefs = useDesktopSettings()
  const [filter, setFilter] = useState('')
  const q = useAppServerQuery<{ data?: Rec[]; models?: Rec[] }>('model/list', { modelProvider: id })
  if (q.loading) return <p className="cx-muted">Loading models...</p>
  if (q.error) return <p className="cx-muted">Models unavailable ({q.error}).</p>
  const models = asArray(q.data?.data ?? q.data?.models)
  if (!models.length) return <p className="cx-empty">No models reported.</p>
  const hidden = prefs['hidden-models'] as string[]
  const favorites = prefs['favorite-models'] as string[]
  const order = prefs['model-order'] as string[]
  const ranks=new Map(order.map((key,index)=>[key,index]))
  const catalog=models.map(m=>({
    slug:String(m.slug??m.id??m.name), displayName:String(m.displayName??m.name??m.slug??m.id),
    description:String(m.description??''), locked:!!m.locked
  })).sort((a,b)=>(ranks.get(a.slug)??order.length)-(ranks.get(b.slug)??order.length))
  const groups=arrangeModels(catalog,favorites,filter)
  const matched=[...groups.favorites,...groups.others]
  const keys=matched.filter(m=>!m.locked).map(m=>m.slug)
  const visibility=visibilityChange(hidden,keys)
  const save=async(key:string,value:string[])=>{
    setSaveError('')
    if(!await settingsClient.set({[key]:value})) setSaveError(settingsClient.lastError??'Unable to save model preferences.')
  }
  const query=filter.trim()
  return <div className="cx-provider-models">
    <div className="cx-actions">
      <input type="search" aria-label="Filter models" placeholder="Filter models" className="cx-input" value={filter} onChange={e=>setFilter(e.target.value)}/>
      <small aria-live="polite">{matched.length}{query?' of '+catalog.length:''} models · {groups.favorites.length} favorites</small>
      <button className="cx-link" disabled={!keys.length} onClick={()=>void save('hidden-models',visibility.next)}>{visibility.enable?'Enable':'Disable'} {query?'matches':'all'}</button>
    </div>
    {saveError && <p className="cx-error" role="alert">{saveError}</p>}
    {!matched.length && <p className="cx-muted">No models match. <button className="cx-link" onClick={()=>setFilter('')}>Clear filter</button></p>}
    {(['favorites','others'] as const).map(group=>{
      const rows=groups[group]
      const pinned=group==='favorites'
      if(!rows.length) return null
      const move=(a:string,b:string)=>void save(pinned?'favorite-models':'model-order',
        swapModelRows(pinned?favorites:order,pinned?[]:catalog.map(m=>m.slug),a,b))
      return <section key={group} aria-label={pinned?'Favorites':'Other models'}>
        <h5>{pinned?'Favorites':groups.favorites.length?'Other models':'All models'}</h5>
        {rows.map((m,i)=><div key={m.slug} className="cx-model-option">
          <button aria-pressed={pinned} aria-label={'Favorite '+m.displayName} className="cx-link" onClick={()=>void save('favorite-models',toggleFavorite(favorites,m.slug))}>{pinned?'★':'☆'}</button>
          <span title={m.displayName+' · '+m.slug}>{m.displayName} <small>{m.slug}</small></span>
          <button className="cx-link" aria-label={'Move up '+m.displayName} disabled={!i} onClick={()=>move(m.slug,rows[i-1].slug)}>↑</button>
          <button className="cx-link" aria-label={'Move down '+m.displayName} disabled={i===rows.length-1} onClick={()=>move(m.slug,rows[i+1].slug)}>↓</button>
          {m.locked ? <small>Unavailable</small> : <button type="button" role="switch" className={'cx-switch'+(hidden.includes(m.slug)?'':' on')} aria-label={'Show '+m.displayName} aria-checked={!hidden.includes(m.slug)} onClick={()=>void save('hidden-models',visibilityChange(hidden,[m.slug]).next)}><span className="cx-switch-thumb"/></button>}
        </div>)}
      </section>
    })}
  </div>
}

export function ProvidersPage() {
  const seconds=Number(useDesktopSettings()['provider-health-seconds']??300)
  const cfg = useAppServerQuery<{ config: Rec; customProviders?: boolean }>('config/read', {})
  const status = useProviderStatus()
  if (cfg.loading) return <p className="cx-muted">Loading providers...</p>
  if (cfg.error) return <Unavailable error={cfg.error} />
  const subagents = (getPath(cfg.data?.config, 'subagents') ?? getPath(cfg.data?.config, 'agents')) as Record<string, Rec> | undefined
  const subagentEntries = subagents && typeof subagents === 'object' && !Array.isArray(subagents) ? Object.entries(subagents) : []
  return (
    <>
      <ProviderManager models={id=><ProviderModels id={id}/>}/>
      <Section title="Subagents" hint="One coordinator combines the findings and handles approved edits. Each read-only helper uses your model and counts toward your usage.">
        <ConfigSelect config={{parallel_helpers: DEFAULT_HELPERS, ...cfg.data?.config}} keyPath="parallel_helpers" label="Parallel helpers" desc="Sets the maximum for the next turn. Codic can choose fewer helpers. Use /swarm followed by a task to request the full team once." options={[['0', 'Off'], ...HELPER_LIMITS.map((n):[string,string]=>[String(n), n===DEFAULT_HELPERS ? '3 · Default' : String(n)])]} />
        <Row label="Swarm roles" desc="Research, planning, code review, architecture, testing, accessibility, performance and integration. The team fills these roles in order up to your limit."><code>/swarm</code></Row>
        {subagentEntries.map(([name, s]) => <Row key={name} label={name} desc={String(s?.description ?? s?.instructions ?? '')}><span className="cx-badge">{String(s?.model ?? 'inherits')}</span></Row>)}
      </Section>
      <Section title="Usage providers" hint="Model service reachability, from the status endpoint.">
        <Row label="Status"><span className="cx-badge" data-level={status?.level ?? 'unknown'}>{status ? status.level : 'checking'}</span></Row>
        {status?.affected.map((a) => <Row key={a.name} label={a.name} desc={`Affected: ${a.reason}`}><span className="cx-badge" data-level="down">unavailable</span></Row>)}
        {status && (status.level === 'degraded' || status.level === 'down') && <Row label=""><span className="cx-muted">{status.message}</span></Row>}
        <Row label="Usage report" desc="Requests and tokens per model."><button type="button" className="cx-button" onClick={() => { window.location.hash = '#/settings/usage' }}>Open usage</button></Row>
      </Section>
      <Section title="Advanced">
        <Row label="Health check interval" desc="Refresh Codeva status in the background. Use Test connection to check a custom endpoint manually.">
          <select className="cx-select" aria-label="Health check interval" value={seconds}
            onChange={e=>void settingsClient.set({'provider-health-seconds':Number(e.target.value)})}>
            {[0,30,60,120,300,600,1800,3600].map(n=><option key={n} value={n}>{n?n+' seconds':'Off'}</option>)}
          </select>
        </Row>
      </Section>
    </>
  )
}

export function useProjects(): { projects: WorkspaceInfo[]; selected: string; setSelected(p: string): void } {
  const [projects, setProjects] = useState<WorkspaceInfo[]>([])
  const [selected, setSelected] = useState('')
  useEffect(() => {
    void window.codic?.workspace.listProjects().then((p) => { setProjects(p); setSelected((s) => s || p.find(item=>item.path===settingsClient.getSnapshot()['active-project-path'])?.path || p[0]?.path || '') }).catch(() => undefined)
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
    <><Section title="Account">
      {!q.data?.user && <div className="cx-row"><a className="cx-link" href="#/login">Sign in to Codic</a></div>}
      <Row label="Email"><span>{String(q.data?.user?.email ?? 'Not signed in')}</span></Row>
      <Row label="Plan"><span>{String(q.data?.user?.plan ?? '\u2014')}</span></Row>
      {q.data?.user && <Row label="Sign out" desc="Removes the saved Codeva session from this device.">
        <button type="button" className="cx-button danger" onClick={() => void window.codic.auth.removeItem('codic-auth').then(() => { window.location.hash = '#/'; window.location.reload() })}>Sign out</button>
      </Row>}
    </Section>
    {q.data?.user && <Section title="Account privacy" hint="Preferences saved with Codeva. Local chats and checkpoints remain on this computer."><PrivacyControls /></Section>}</>
  )
}

const fmtNumber = (n: number) => new Intl.NumberFormat().format(Math.round(n))

const short = new Intl.NumberFormat('en', {notation: 'compact', maximumFractionDigits: 2}).format

export function UsagePage() {
  const [provider, setProvider] = useState('')
  const [byDay,setByDay] = useState(false)
  const [limits,setLimits] = useState(false)
  const [refresh,setRefresh] = useState(0)
  const [days, setDays] = useState(30)
  const [report, setReport] = useState<CodicUsageReport | null>(null)
  const [account, setAccount] = useState<CodicAccountSummary | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let active = true
    setLoading(true); setError('')
    let pending = false
    const read = async (background = false) => {
      if (pending || (background && document.hidden)) return
      pending = true
      try {
        const [usage, summary] = await Promise.all([window.codic.account.getUsage(days), window.codic.account.getSummary()])
        if (active) { setReport(usage); setAccount(summary); setError('') }
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : 'Usage could not be loaded.')
      } finally {
        pending = false
        if (active) setLoading(false)
      }
    }
    void read()
    const resume = () => { void read(true) }
    const interval = window.setInterval(resume, 30_000)
    window.addEventListener('focus', resume)
    return () => {
      active = false
      window.clearInterval(interval)
      window.removeEventListener('focus', resume)
    }
  }, [days,refresh])
  if (loading) return <p className="cx-muted">Loading usage...</p>
  if (error || !report) return <div className="cx-empty"><Unavailable error={error || 'Usage is not available.'} /><a href="#/login">Sign in</a> <button className="cx-button" onClick={() => setRefresh(r=>r+1)}>Retry</button></div>
  const credits = account?.limits.credits
  const monthly = account?.limits.monthlyTokens
  const providers = [...new Set(report.byModel.map(m => m.provider).filter(Boolean))]
  const selected = providers.includes(provider) && report.providerDays ? provider : ''
  const rows = report.byModel.filter(m => !selected || selected === m.provider)
  const series = selected ? report.providerDays!.filter(d => d.provider === selected) : report.daily.map(d => ({...d, tokens:d.inputTokens + d.outputTokens}))
  const totals = report.totals
  const count = selected ? series.reduce((n,d) => n+d.tokens,0) : totals.inputTokens + totals.outputTokens
  const requests = selected ? series.reduce((n,d) => n+d.requests,0) : totals.requests
  const share = (n:number) => count ? (100*n/count).toFixed(1)+'%' : '0%'
  const end = Date.now()
  const timeline = Array.from({length:days}, (_,i) => {
    const date = new Date(end - (days-i-1)*86400000).toISOString().slice(0,10)
    const records = series.filter(d => d.date === date)
    return {date, tokens:records.reduce((n,d)=>n+d.tokens,0),requests:records.reduce((n,d)=>n+d.requests,0)}
  })
  const peak = Math.max(1,...timeline.map(d => d.tokens))
  const points = timeline.map(({tokens},i)=>[days === 1 ? 330 : 60+540*i/(days-1),200-180*tokens/peak])
  const breakdown = byDay ? timeline.slice().reverse().map(d => ({...d, name:d.date, sub:''})) : rows.map(m=>({...m,name:m.model || 'Unknown',sub:m.provider}))
  return <div className="cx-usage">
    <div className="cx-usage-tools">
      <span>Usage</span> / <span>Account</span> /
      <select aria-label="Provider" className="cx-select" disabled={limits || !report.providerDays} value={selected} onChange={e=>setProvider(e.target.value)}>
        <option value="">All providers</option>{providers.map(p => <option key={p}>{p}</option>)}
      </select>
      <div className="cx-segments"><button aria-pressed={!limits} onClick={()=>setLimits(false)}>Tokens</button><button aria-pressed={limits} onClick={()=>setLimits(true)}>Limits</button></div>
      {!limits && <div className="cx-segments">{[1,7,30,90].map(n => <button key={n} aria-pressed={n === days} onClick={()=>setDays(n)}>{n===1?'Today':n+' days'}</button>)}</div>}
      <button className="cx-link" aria-label="Refresh usage" onClick={()=>setRefresh(r=>r+1)}>↻</button>
    </div>
    {monthly && <div className="cx-usage-body" role="status" aria-label="Monthly token balance">
      <strong>{monthly.remaining === null ? 'Unlimited monthly tokens' : fmtNumber(monthly.remaining) + ' tokens left this month'}</strong>
      {monthly.limit !== null && monthly.limit > 0 && <div className="cx-token-bar" aria-hidden="true">
        <div style={{width:Math.min(100,100*monthly.used/monthly.limit)+'%'}}/>
      </div>}
      <small>{fmtNumber(monthly.used)} used{monthly.limit!==null ? ' of '+fmtNumber(monthly.limit) : ''} · Free and paid Codeva models share this allowance.</small>
    </div>}
    {limits ? <Section title="Credits">
        <Row label="Plan"><span>{account?.user.plan ?? '\u2014'}</span></Row>
        {credits && <Row label={credits.label} desc={credits.total === null ? 'No cap on this plan.' : `${fmtNumber(credits.used)} of ${fmtNumber(credits.total)} used`}><span>{credits.remaining === null ? 'Unlimited' : `${fmtNumber(credits.remaining)} left`}</span></Row>}
        {monthly?.resetsAt && <Row label="Resets"><span>{new Date(monthly.resetsAt).toLocaleDateString()}</span></Row>}
        <Row label="Usage and profile"><button type="button" className="cx-button" onClick={() => void window.codic.app.openWebsite('/codic/account')}>Open web account</button></Row>
        <Row label="Need more?"><button type="button" className="cx-button" onClick={() => void window.codic.app.openWebsite('/pricing')}>See plans</button></Row>
      </Section> : <div className="cx-usage-body">
      <p className="cx-muted">Codeva account activity · UTC calendar days</p>
      <div className="cx-usage-summary">
        <div><strong className="cx-token-count" title={fmtNumber(count)}>{short(count)}</strong><div>{fmtNumber(requests)} requests</div>
          {providers.filter(p=>!selected || p===selected).map(p=>{
            const n = rows.filter(m=>m.provider===p).reduce((v,m)=>v+m.tokens,0)
            return <div className="cx-provider-share" key={p}>{p}<strong>{short(n)}</strong><small>{share(n)} of tokens</small></div>
          })}
        </div>
        <div><h3>Daily processed tokens</h3>
          <svg viewBox="0 0 616 232" role="img" aria-label={'Daily tokens, peak ' + fmtNumber(peak)}>
            {[0,1,2,3].map(i=><g key={i}><text x="51" y={204-i*60} textAnchor="end">{short(Math.round(peak*i/3))}</text><path d={'M60 '+(200-i*60)+'h540'} stroke="var(--cx-border)"/></g>)}
            <polyline fill="none" points={points.map(p=>p.join(',')).join(' ')} stroke="var(--cx-accent)" strokeWidth="2.3"/>
            {points.map(([x,y],i)=><circle key={i} cx={x} cy={y} r={days>30?2:3.5} fill="var(--cx-accent)"><title>{timeline[i].date} · {fmtNumber(timeline[i].tokens)}</title></circle>)}
            <text x="60" y="222">{timeline[0].date}</text>{days>1 && <text x="600" y="222" textAnchor="end">{timeline[days-1].date}</text>}
          </svg>
        </div>
      </div>
      <h3>Totals</h3>
      <div className="cx-usage-totals">
        <div>Processed tokens<strong>{short(count)}</strong></div><div>Requests<strong>{short(requests)}</strong></div>
        {!selected && <><div>Input<strong>{short(totals.inputTokens)}</strong></div><div>Output<strong>{short(totals.outputTokens)}</strong></div></>}
      </div>
      {!selected && count > 0 && <><h3>Tokens by type</h3><div className="cx-token-bar"><div style={{width:share(totals.inputTokens)}}/></div><small>Input {share(totals.inputTokens)} · Output {share(totals.outputTokens)}</small></>}
      <h3>Breakdown <span className="cx-segments"><button aria-pressed={!byDay} onClick={()=>setByDay(false)}>Model</button><button aria-pressed={byDay} onClick={()=>setByDay(true)}>Day</button></span></h3>
      {!breakdown.length ? <p>No model activity in this period.</p> : <table><thead><tr><th>{byDay?'Day':'Model'}</th><th>Requests</th><th>Share</th><th>Tokens</th></tr></thead>
        <tbody>{breakdown.map(d=><tr key={JSON.stringify([d.sub,d.name])}><td>{d.name} <small>{d.sub}</small></td><td>{fmtNumber(d.requests)}</td><td>{share(d.tokens)}</td><td title={fmtNumber(d.tokens)}>{short(d.tokens)}</td></tr>)}</tbody>
      </table>}
    </div>}
  </div>
}

function SupportPreview({ data }: { data: Awaited<ReturnType<typeof window.codic.app.getTaskManagerData>> }) {
  const state = useAppServerState()
  const [fields, setFields] = useState<ReturnType<typeof supportFields>>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const text = reportText(fields ?? [])
  const copy = async () => {
    setBusy(true)
    try {
      await window.codic.history.copyText(text)
      setMessage('Preview copied to clipboard.')
    } catch { setMessage('Could not copy. Select the preview text to copy manually.') }
    finally { setBusy(false) }
  }
  return <>
    <Row label="Support report" desc="Review a snapshot before copying it. Nothing is uploaded. Device totals are optional.">
      <button type="button" className="cx-button" disabled={busy} aria-expanded={!!fields}
        onClick={() => { setMessage(''); setFields(fields ? undefined : supportFields(data, state)) }}>
        {fields ? 'Close preview' : 'Preview report'}
      </button>
    </Row>
    {fields && <div className="cx-report">
      <fieldset disabled={busy}>
        <legend>Include in report</legend>
        {fields.map(field => <label key={field.key}>
          <input type="checkbox" checked={field.selected} onChange={() => {
            setFields(fields.map(item => item.key === field.key ? {...item, selected: !item.selected} : item))
            setMessage('')
          }} />
          {field.label}
        </label>)}
      </fieldset>
      <div>
        <pre aria-label="Report preview" tabIndex={0}>{text}</pre>
        <button className="cx-button primary" type="button" disabled={busy || text === '{}'} onClick={() => void copy()}>Copy preview</button>
        <p className="cx-muted" role="status">{message}</p>
      </div>
    </div>}
  </>
}

function ResourceHistory() {
  const [data, setData] = useState<Awaited<ReturnType<typeof window.codic.app.getTaskManagerData>>>()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const load = async (action?: 'start' | 'erase' | 'cancel-queued') => {
    setPending(true)
    setError('')
    try {
      if (action) await window.codic.app.configureDiagnostics(action)
      setData(await window.codic.app.getTaskManagerData())
    } catch { setError('Cannot load device diagnostics. Check your sign-in and retry.') }
    finally { setPending(false) }
  }
  useEffect(() => { void load() }, [])
  const queue = data?.workspace
  return <Section title="Workspace activity">
    <Row label="Current snapshot" desc={data && queue ? `${queue.running}/${queue.slots} command and Git slots · ${queue.queued} waiting · ${data.terminals}/8 terminals · ${queue.failures} launch errors since startup` : 'Loading device totals…'}>
      <button className="cx-button" disabled={pending} onClick={() => void load()}>Refresh</button>
    </Row>
    {!!queue?.positions.length && <Row label="This window" desc={'Queued command positions · ' + queue.positions.join(', ')}>
      <button className="cx-button" disabled={pending} onClick={() => void load('cancel-queued')}>Cancel waiting commands</button>
    </Row>}
    <Row label={data?.recording ? 'Local recording on' : 'Local recording off'} desc="Save the last 360 one-minute samples on this device across restarts. Anyone using this Codic installation can see totals. No command text, file names or account data.">
      <button className="cx-button" disabled={!data || pending} onClick={() => void load(data?.recording ? 'erase' : 'start')}>{data?.recording ? 'Stop and erase' : 'Start recording'}</button>
    </Row>
    {data && !pending && !error && <SupportPreview data={data} />}
    {!!data?.samples.length && <>
      <div style={{overflow:'auto', maxHeight:240}}>
        <table style={{width:'100%', whiteSpace:'nowrap', textAlign:'right', borderSpacing:10, fontVariantNumeric:'tabular-nums'}}>
          <caption>Device time · newest first</caption>
          <thead><tr>{['Time','App processes','Private MB','CPU %','GPU process CPU %','GPU process MB','GPU exits','Tools','Shells','Queued','Launch errors'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{data.samples.map(row => <tr key={row.time}><td>{new Date(row.time).toLocaleString()}</td><td>{row.processes}</td><td>{row.privateMb ?? '—'}</td><td>{row.cpuPercent ?? '—'}</td><td>{row.gpuCpuPercent ?? '—'}</td><td>{row.gpuWorkingMb ?? '—'}</td><td>{row.gpuExits ?? '—'}</td><td>{row.children}</td><td>{row.terminals}</td><td>{row.queued}</td><td>{row.failures}</td></tr>)}</tbody>
        </table>
      </div>
      <p className="cx-muted">GPU columns show CPU and system memory used by the graphics process, plus unexpected exits since startup. Private memory covers Electron processes on Windows. Launch errors count tool and terminal failures since each app start.</p>
    </>}
    {error && <p role="alert">{error}</p>}
  </Section>
}

export function DebugPage() {
  const state = useAppServerState()
  const [msg, setMsg] = useState('')
  return (
    <>
      <Section title="Agent service">
        <Row label="Status"><span className="cx-badge">{state}</span></Row>
        <Row label="Restart"><button type="button" className="cx-button" disabled={state === 'unavailable'} onClick={() => void window.codic.appServer.restart().catch((e) => setMsg(String(e?.message ?? e)))}>Restart</button></Row>
        <Row label="Logs"><button type="button" className="cx-button" onClick={() => void window.codic.shell.open('logs')}>Open folder</button></Row>
      </Section>
      <ResourceHistory />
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
  const [error, setError] = useState('')
  const values = useDesktopSettings()
  const update = useUpdateState()
  const app = window.codic?.app
  const run = (request: () => Promise<unknown>) => {
    setError('')
    void request().catch(reason => setError(String(reason?.message || 'Try checking again.').replace(/^Error invoking remote method '[^']+': Error: /, '')))
  }
  const preference = (key: string, label: string, description: string) =>
    <FieldRow field={{ key, label, description, control: { type: 'toggle' } }} value={values[key]} />
  useEffect(() => { void window.codic?.app.getVersion().then(setVersion).catch(() => undefined) }, [])
  return (
    <>
    <Section title="Codic">
      <div className="cx-about-brand">
        <BrandMark size="large" decorative />
        <div className="cx-about-brand-text"><strong>Codic</strong><span className="cx-muted">Coding workbench</span></div>
      </div>
      <Row label="Version"><span>{version || '\u2014'}</span></Row>
    </Section>
    <Section title="Updates">
      <Row label={update?.checkedAt ? 'Last checked ' + new Date(update.checkedAt).toLocaleString() : 'Release status'} desc={update?.message}>
        {update?.phase === 'downloaded' ?
          <button className="cx-button primary" onClick={() => run(() => app.installUpdate())}>Restart and install</button> :
          update?.phase === 'available' ? <button className="cx-button primary" onClick={() => run(() => app.downloadUpdate())}>Download update</button> :
          update?.phase === 'downloading' ? <progress max={100} value={update.percent ?? 0} aria-label="Update progress" /> :
          <button type="button" className="cx-button" disabled={update?.phase === 'checking'} onClick={() => run(() => app.checkForUpdates())}>
            {update?.phase === 'checking' ? 'Checking…' : 'Check for updates'}
          </button>}
      </Row>
      {app?.getPlatform() === 'win32' && preference('automaticUpdateChecks', 'Check automatically', 'Check on startup and every six hours while Codic is running.')}
      {update?.canAutoUpdate ? <>
        {preference('automaticUpdateDownloads', 'Download updates automatically', 'Download signed Windows updates in the background.')}
        {preference('autoInstallUpdatesWhenIdle', 'Update app when idle', 'Restart after 15 idle minutes while Codic is in the tray with no active tasks or terminals.')}
      </> : <Row label="Manual installation" desc="Automatic installation requires a signed Windows build.">
        <button className="cx-button" onClick={() => run(() => app.openWebsite('/downloads/codic'))}>Open downloads</button>
      </Row>}
      {update?.phase === 'manual' && update.canAutoUpdate && <Row label="Manual release">
        <button className="cx-button" onClick={() => run(() => app.openWebsite('/downloads/codic'))}>Open downloads</button>
      </Row>}
    </Section>
    {error && <p className="cx-error" role="alert">{error}</p>}
    </>
  )
}
