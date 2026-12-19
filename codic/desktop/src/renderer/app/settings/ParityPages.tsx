import { useAppServerQuery } from '../appServerClient'
import type { ModelInfo } from '../protocol'
import { ProjectActionDialog, ProjectIconDialog } from '../dialogs/FormDialogs'
import { parseActions } from '../dialogs/dialogLogic'
import { useEffect, useState } from 'react'
import { Devices } from '../account/AccountControls'
import type { ScheduledTask } from '../../../shared/contracts'
import { describeRecurrence, isLocalWebhookUrl, isSecretEnvName } from '../../../shared/scheduleTriggers'
import { settingsClient, useDesktopSettings } from '../settingsClient'
import { useProviderStatus } from '../status/ProviderStatusBanner'
import { McpPage, ProjectSelect, Row, Section, SkillsPage, Unavailable, useProjects } from './SpecialPages'

const set = (patch: Record<string, unknown>) => void settingsClient.set(patch)

function Switch({ checked, label, onToggle }: { checked: boolean; label: string; onToggle(): void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className={`cx-switch${checked ? ' on' : ''}`} onClick={onToggle}><span className="cx-switch-thumb" /></button>
  )
}

const asStringArray = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
const asStringRecord = (v: unknown): Record<string, string> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, string>) : {})

export function ProjectPage() {
  const values = useDesktopSettings()
  const ctl = useProjects()
  const names = asStringRecord(values['project-names'])
  const pinned = asStringArray(values['pinned-project-paths'])
  const archived = asStringArray(values['archived-project-paths'])
  const path = ctl.selected
  const [dialog,setDialog] = useState<string | null>(null)
  const projectModels = asStringRecord(values['project-models'])
  const models = useAppServerQuery<{data:ModelInfo[]}>('model/list',{})
  const actions = parseActions(asStringRecord(values['project-actions'])[path])
  const [name, setName] = useState('')
  useEffect(() => { setName(names[path] ?? '') }, [path, values['project-names']]) // eslint-disable-line react-hooks/exhaustive-deps

  const commitName = () => {
    const next = { ...names }
    if (name.trim()) next[path] = name.trim(); else delete next[path]
    set({ 'project-names': next })
  }
  const toggleMembership = (key: string, list: string[]) => set({ [key]: list.includes(path) ? list.filter((p) => p !== path) : [...list, path] })

  return (
    <Section title="Project settings" hint="These preferences apply to the selected project.">
      <ProjectSelect ctl={ctl} />
      {!ctl.projects.length ? (
        <p className="cx-empty">No projects yet. Open a folder from the Projects screen to add one.</p>
      ) : (
        <>
          <Row label="Display name" desc="Shown in the sidebar and the Projects list.">
            <input className="cx-input" aria-label="Display name" value={name} disabled={!path} placeholder="Folder name" onChange={(e) => setName(e.target.value)} onBlur={commitName} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
          </Row>
          <Row label="Project icon"><button className="cx-button" onClick={()=>setDialog('icon')}>Choose icon</button></Row>
          <Row label="Model" desc="Default for new chats in this project.">
            <select aria-label="Project model" className="cx-select" value={projectModels[path] ?? ''} onChange={e=>set({'project-models':{...projectModels,[path]:e.target.value}})}>
              <option value="">Account default</option>
              {models.data?.data.filter(m=>!m.locked && !asStringArray(values['hidden-models']).includes(m.slug)).map(m=><option key={m.slug} value={m.slug}>{m.displayName}</option>)}
            </select>
          </Row>
          <Row label="Actions"><button className="cx-button" onClick={()=>setDialog('add')}>+ Add action</button></Row>
          {actions.map(a=><Row key={a.id} label={a.name}><button className="cx-button" onClick={()=>setDialog(a.id)}>Edit</button></Row>)}
          {dialog === 'icon' ? <ProjectIconDialog cwd={path} onClose={()=>setDialog(null)}/> : dialog && <ProjectActionDialog cwd={path} editing={actions.find(a=>a.id===dialog)} onClose={()=>setDialog(null)}/>}
          <Row label="Pin to top" desc="Keep this project above the others."><Switch checked={pinned.includes(path)} label="Pin project" onToggle={() => toggleMembership('pinned-project-paths', pinned)} /></Row>
          <Row label="Hide from lists" desc="Archived projects stay on disk but leave the sidebar."><Switch checked={archived.includes(path)} label="Archive project" onToggle={() => toggleMembership('archived-project-paths', archived)} /></Row>
          <Row label="All projects"><button type="button" className="cx-button" onClick={() => { window.location.hash = '#/projects' }}>Open Projects</button></Row>
        </>
      )}
    </Section>
  )
}

export function SnapshotsPage() {
  const values = useDesktopSettings()
  const format = typeof values.snapshotFormat === 'string' ? values.snapshotFormat : 'png'
  const auto = values.snapshotAutoCapture === true
  const [recent,setRecent] = useState<string[]>([])
  const [error,setError] = useState('')
  const show = (file?:string) => void window.codic.snapshots.show(file).catch(e=>setError(e.message))
  useEffect(() => {
    if (!window.codic?.snapshots) { setError('Snapshots require the desktop app.'); return }
    void window.codic.snapshots.list().then(setRecent).catch(e=>setError(e.message))
  },[])
  return (
    <>
      <Section title="Snapshots" hint="Use Snapshot or Ctrl+Shift+S in a chat. Images capture the visible transcript. Markdown saves the conversation text locally.">
        <Row label="Format">
          <select className="cx-select" aria-label="Snapshot format" value={format} onChange={(e) => set({ snapshotFormat: e.target.value })}>
            <option value="png">PNG image</option><option value="jpeg">JPEG image</option><option value="markdown">Markdown transcript</option>
          </select>
        </Row>
        <Row label="Capture after each turn" desc="Save the visible chat on this device when a turn completes."><Switch checked={auto} label="Capture after each turn" onToggle={() => set({ snapshotAutoCapture: !auto })} /></Row>
        <Row label="Snapshot folder" desc="Snapshots are written to the Codic data folder."><button type="button" className="cx-button" disabled={!window.codic?.snapshots} onClick={() => show()}>Open folder</button></Row>
      </Section>
      <Section title="Recent snapshots">
        {error && <p className="cx-empty">{error}</p>}
        {!error && !recent.length && <p className="cx-empty">No snapshots captured yet.</p>}
        {recent.map(file=><Row key={file} label={file}><button className="cx-button" onClick={()=>show(file)}>Show in folder</button></Row>)}
      </Section>
    </>
  )
}

function BrowserProfiles() {
  const values = useDesktopSettings()
  const profiles = asStringRecord(values['browser-profiles'])
  const entries = Object.entries(profiles)
  const selected = String(values['browser-profile'])
  const [edit, setEdit] = useState<{action:'create'|'rename'|'remove'; id:string} | null>(null)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const reset = () => { setError(''); setDraft(''); setEdit(null) }
  const save = async (patch: Record<string, unknown>) => {
    if (busy) return
    setBusy(true)
    try {
      if (await settingsClient.set(patch)) reset()
      else setError(settingsClient.lastError || 'Could not save browser preferences.')
    } finally { setBusy(false) }
  }
  const submit = () => {
    if (!edit || busy) return
    const { action, id } = edit
    if (action !== 'create' && !profiles[id]) return setError('This profile was removed. Cancel and select another.')
    if (action === 'remove') {
      const next = {...profiles}
      delete next[id]
      return void save({'browser-profiles':next, ...(selected === id ? {'browser-profile':'default'} : {})})
    }
    const name = draft.trim()
    if (!name || /[\x00-\x1f\x7f]/.test(name)) return setError('Enter a profile name using visible characters.')
    const taken = ['Default','Private',...entries.filter(([key])=>key!==id).map(([,label])=>label)]
    if (taken.some(label=>label.toLowerCase()===name.toLowerCase())) return setError('This name is taken. Choose another profile name.')
    if (action === 'create' && entries.length >= 12) return setError('Remove a profile to add another.')
    const key = action === 'create' ? 'profile-' + crypto.randomUUID() : id
    void save({'browser-profiles':{...profiles,[key]:name}, ...(action==='create' ? {'browser-profile':key} : {})})
  }
  const removing = edit?.action === 'remove'
  return <>
    <Row label="Browser profiles" desc="Tabs in each profile share a session until quit or sign-out. Private tabs each have their own session.">
      <button type="button" className="cx-button" disabled={busy || !!edit || entries.length >= 12}
        onClick={()=>{reset(); setEdit({action:'create',id:''})}}>Add profile</button>
    </Row>
    {edit && <form className="cx-row stacked" aria-label="Manage browser profile"
      onSubmit={e=>{e.preventDefault(); submit()}}
      onKeyDown={e=>{if(e.key==='Escape' && !busy){e.stopPropagation(); reset()}}}>
      {removing ? <span>Remove “{profiles[edit.id]}” from new tabs? Open tabs keep their session.{selected===edit.id ? ' New tabs will use Default.' : ''}</span> :
        <label className="cx-row-text">Browser profile name
          <input autoFocus className="cx-input" maxLength={32} disabled={busy} value={draft}
            placeholder="Work" onChange={e=>{setDraft(e.target.value); setError('')}}
            aria-invalid={!!error} aria-describedby={error?'browser-profile-error':undefined}/>
        </label>}
      {edit.action==='create' && <small className="cx-muted">New tabs will use this profile. Its name stays on this device.</small>}
      <div className="cx-actions">
        <button className={'cx-button '+(removing?'danger':'primary')} disabled={busy} type="submit">
          {removing?'Confirm removal':edit.action==='create'?'Create profile':'Save name'}
        </button>
        <button type="button" className="cx-link" autoFocus={removing} disabled={busy} onClick={reset}>Cancel</button>
      </div>
    </form>}
    {error && <p className="cx-row cx-error" id="browser-profile-error" role="alert">{error}</p>}
    {entries.map(([id,name])=><Row key={id} label={name} desc={selected===id?'Used for new tabs':undefined}>
      <button type="button" className="cx-link" disabled={busy || !!edit} aria-label={'Rename '+name}
        onClick={()=>{setError(''); setDraft(name); setEdit({action:'rename',id})}}>Rename</button>
      <button type="button" className="cx-link" disabled={busy || !!edit} aria-label={'Remove '+name}
        onClick={()=>{reset(); setEdit({action:'remove',id})}}>Remove</button>
    </Row>)}
    <Row label="Profile for new tabs" desc={entries.length>=12?'All 12 profiles are in use. Remove one to add another.':undefined}>
      <select className="cx-select" aria-label="Browser profile" style={{maxWidth:'100%'}} disabled={busy || !!edit} value={selected}
        onChange={e=>void save({'browser-profile':e.target.value})}>
        {selected!=='private' && selected!=='default' && !profiles[selected] && <option value={selected} disabled>Choose a profile</option>}
        <option value="default">Default</option><option value="private">Private</option>
        {entries.map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select>
    </Row>
  </>
}

export function IntegrationsPage() {
  const values = useDesktopSettings()
  const [msg, setMsg] = useState('')
  const linkTarget = typeof values['open-link-in-target-preference'] === 'string' ? (values['open-link-in-target-preference'] as string) : 'external-browser'
  const localTarget = typeof values['open-local-url-in-target-preference'] === 'string' ? (values['open-local-url-in-target-preference'] as string) : 'external-browser'
  const device = async (fn: () => Promise<void>, ok: string) => { try { await fn(); setMsg(ok) } catch (e) { setMsg(e instanceof Error ? e.message : 'The device action failed.') } }
  return (
    <>
      <Section title="Browser" hint="Codic can open links in its own tabbed browser or your default browser.">
        <BrowserProfiles/>
        <Row label="Default browser viewport" desc="Limit the page width for responsive previews.">
          <select className="cx-select" aria-label="Default browser viewport" value={String(values['browser-viewport'])} onChange={e => set({'browser-viewport': e.target.value})}>
            <option value="fill">Fill panel</option><option value="tablet">Tablet · 768 px</option><option value="phone">Phone · 390 px</option>
          </select>
        </Row>
        <Row label="Default browser zoom">
          <select className="cx-select" aria-label="Default browser zoom" value={String(values['browser-zoom'])} onChange={e => set({'browser-zoom': Number(e.target.value)})}>
            {[50,75,90,100,110,125,150,175,200].map(n => <option key={n} value={n}>{n}%</option>)}
          </select>
        </Row>
        <Row label="Web links open in">
          <select className="cx-select" aria-label="Web links open in" value={linkTarget} onChange={(e) => set({ 'open-link-in-target-preference': e.target.value })}>
            <option value="external-browser">Default browser</option><option value="in-app-browser">In-app browser</option>
          </select>
        </Row>
        <Row label="Local URLs open in">
          <select className="cx-select" aria-label="Local URLs open in" value={localTarget} onChange={(e) => set({ 'open-local-url-in-target-preference': e.target.value })}>
            <option value="external-browser">Default browser</option><option value="in-app-browser">In-app browser</option>
          </select>
        </Row>
        <Row label="In-app browser" desc="Open a new browser tab inside Codic."><button type="button" className="cx-button" onClick={() => { window.location.hash = '#/new-tab' }}>Open new tab</button></Row>
      </Section>
      <Section title="Devices" hint="View computers registered to your Codic account.">
        <Row label="This device" desc="Removing this device signs you out of Codic.">
          <button type="button" className="cx-button" onClick={() => void device(() => window.codic.api.registerDevice(), 'This device is registered.')}>Register device</button>
          <button type="button" className="cx-button" onClick={() => void device(() => window.codic.api.revokeDevice(), 'Device removed.')}>Remove and sign out</button>
        </Row>
        <Devices key={msg}/>
      </Section>
      {msg && <p role="status" className="cx-muted">{msg}</p>}
    </>
  )
}

export function PluginsPage() {
  return (
    <>
      <p className="cx-muted">Extend Codic with MCP servers and skills. MCP servers add tools the agent can call; skills add reusable instructions you mention with $name.</p>
      <McpPage />
      <SkillsPage />
    </>
  )
}

function WebhookTrigger({ project }: { project: string }) {
  const values = useDesktopSettings()
  const all = asStringRecord(values['scheduled-task-webhooks'])
  const saved = (() => { try { return project && all[project] ? JSON.parse(all[project]) as { url?: string; secretEnv?: string; delivery?:boolean; last?:string } : null } catch { return null } })()
  const [url, setUrl] = useState('')
  const [secretEnv, setSecretEnv] = useState('')
  const [msg, setMsg] = useState('')
  useEffect(() => { setUrl(saved?.url ?? ''); setSecretEnv(saved?.secretEnv ?? ''); setMsg('') }, [project]) // eslint-disable-line react-hooks/exhaustive-deps
  const save = () => {
    if (!isLocalWebhookUrl(url)) { setMsg('Enter a local http(s) URL (localhost or 127.0.0.1).'); return }
    if (!isSecretEnvName(secretEnv)) { setMsg('Enter the NAME of the environment variable holding the secret, e.g. CODIC_WEBHOOK_SECRET.'); return }
    void settingsClient.set({ 'scheduled-task-webhooks': { ...all, [project]: JSON.stringify({ url, secretEnv, delivery:true }) } }).then(ok=>setMsg(ok ? 'Delivery enabled.' : 'Could not save webhook.'))
  }
  const clear = () => { const next = { ...all }; delete next[project]; set({ 'scheduled-task-webhooks': next }); setUrl(''); setSecretEnv(''); setMsg('Cleared.') }
  return (
    <Section title="Signed webhook trigger" hint="Enable to POST the task title, task and schedule IDs and start time to this local endpoint. Codic signs the payload with HMAC-SHA256.">
      {saved && <Row label="Delivery"><small>{saved.delivery ? saved.last || "Enabled" : "Inactive until enabled"}</small></Row>}
      <Row label="Endpoint" desc="Local only."><input className="cx-input" aria-label="Webhook URL" placeholder="http://localhost:8787/codic" value={url} disabled={!project} onChange={(e) => setUrl(e.target.value)} /></Row>
      <Row label="Secret env var" desc="The variable name that holds the signing secret."><input className="cx-input" aria-label="Secret env var" placeholder="CODIC_WEBHOOK_SECRET" value={secretEnv} disabled={!project} onChange={(e) => setSecretEnv(e.target.value)} /></Row>
      <Row label=""><button type="button" className="cx-button primary" disabled={!project} onClick={save}>Enable delivery</button><button type="button" className="cx-button" disabled={!project || !saved} onClick={clear}>Clear</button></Row>
      {msg && <p role="status" className="cx-muted">{msg}</p>}
    </Section>
  )
}

export function ScheduledTasksPage() {
  const ctl = useProjects()
  const [tasks, setTasks] = useState<ScheduledTask[]>([])
  const [error, setError] = useState('')
  const reload = () => {
    if (!ctl.selected) { setTasks([]); return }
    window.codic.schedules.list(ctl.selected).then((t) => { setError(''); setTasks(t) }).catch((e) => { setTasks([]); setError(e instanceof Error ? e.message : 'Scheduled tasks could not be loaded.') })
  }
  useEffect(reload, [ctl.selected]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <Section title="Scheduled tasks" hint="Run a saved prompt on a schedule for a project. Repeat once, daily, weekly, or on a minute interval.">
        <ProjectSelect ctl={ctl} />
        <Row label="Create" desc="Full scheduling options live on the Automations screen."><button type="button" className="cx-button" disabled={!ctl.selected} onClick={() => { window.location.hash = '#/automations' }}>New automation</button></Row>
        {error && <Unavailable error={error} />}
        {!error && !tasks.length && <p className="cx-empty">No scheduled tasks for this project.</p>}
        {tasks.map((t) => (
          <Row key={t.id} label={t.title} desc={`${describeRecurrence(t.recurrence, t.intervalMinutes)} \u00b7 next ${new Date(t.nextRunAt).toLocaleString()}${t.lastRunAt ? ` \u00b7 last ${new Date(t.lastRunAt).toLocaleString()}` : ''}`}>
            <Switch checked={t.enabled} label={`Enable ${t.title}`} onToggle={() => void window.codic.schedules.setEnabled({ workspacePath: ctl.selected, scheduleId: t.id, enabled: !t.enabled }).then(reload)} />
            <button type="button" className="cx-link danger" onClick={() => { if (window.confirm('Delete this scheduled task?')) void window.codic.schedules.delete({ workspacePath: ctl.selected, scheduleId: t.id }).then(reload) }}>Delete</button>
          </Row>
        ))}
      </Section>
      <WebhookTrigger project={ctl.selected} />
    </>
  )
}

export function ConnectionsPage() {
  const values = useDesktopSettings()
  const status = useProviderStatus()
  const platform = window.codic?.app.getPlatform() ?? 'win32'
  const shellRaw = values.integratedTerminalShell
  const shell = typeof shellRaw === 'string' ? shellRaw : ''
  return (
    <>
      <Section title="Registered devices" hint="These devices have used your account. They cannot control this workspace.">
        <Devices />
      </Section>
      <Section title="Local backend">
        {platform === 'win32' ? (
          <Row label="Terminal shell" desc="Shell Codic uses for local commands.">
            <select className="cx-select" aria-label="Terminal shell" value={shell} onChange={(e) => set({ integratedTerminalShell: e.target.value === '' ? null : e.target.value })}>
              <option value="">System default</option><option value="powershell">PowerShell</option><option value="commandPrompt">Command Prompt</option><option value="gitBash">Git Bash</option><option value="wsl">WSL</option>
            </select>
          </Row>
        ) : (
          <Row label="Backend" desc="Codic runs commands on this computer."><span className="cx-muted">Local machine</span></Row>
        )}
        <Row label="Model gateway" desc="Reachability of the model providers.">
          <span className="cx-badge" data-level={status?.level ?? 'unknown'}>{status ? status.level : 'checking'}</span>
        </Row>
        <Row label="Devices" desc="Link other devices to your account."><button type="button" className="cx-button" onClick={() => { window.location.hash = '#/settings/integrations' }}>Open Integrations</button></Row>
      </Section>
      {status && (status.level === 'degraded' || status.level === 'down') && <Unavailable error={status.message} />}
    </>
  )
}
