import { useEffect, useState } from 'react'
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
  return (
    <>
      <Section title="Snapshots" hint="Capture a picture of the workspace to share or keep for later.">
        <Row label="Format">
          <select className="cx-select" aria-label="Snapshot format" value={format} onChange={(e) => set({ snapshotFormat: e.target.value })}>
            <option value="png">PNG image</option><option value="jpeg">JPEG image</option><option value="markdown">Markdown summary</option>
          </select>
        </Row>
        <Row label="Capture after each turn" desc="Save a snapshot automatically when a chat finishes a turn."><Switch checked={auto} label="Capture after each turn" onToggle={() => set({ snapshotAutoCapture: !auto })} /></Row>
        <Row label="Snapshot folder" desc="Snapshots are written to the Codic data folder."><button type="button" className="cx-button" onClick={() => void window.codic.shell.open('user-data')}>Open folder</button></Row>
      </Section>
      <Section title="Recent snapshots">
        <p className="cx-empty">No snapshots captured yet.</p>
      </Section>
    </>
  )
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
      <Section title="Devices" hint="Link this computer to your Codic account to hand off chats between devices.">
        <Row label="This device" desc="Register to receive hand-offs, or sign the device out.">
          <button type="button" className="cx-button" onClick={() => void device(() => window.codic.api.registerDevice(), 'This device is registered.')}>Register device</button>
          <button type="button" className="cx-button" onClick={() => void device(() => window.codic.api.revokeDevice(), 'This device was signed out.')}>Sign out device</button>
        </Row>
        <p className="cx-empty">No other devices are linked to this account.</p>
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
  const saved = (() => { try { return project && all[project] ? JSON.parse(all[project]) as { url?: string; secretEnv?: string } : null } catch { return null } })()
  const [url, setUrl] = useState('')
  const [secretEnv, setSecretEnv] = useState('')
  const [msg, setMsg] = useState('')
  useEffect(() => { setUrl(saved?.url ?? ''); setSecretEnv(saved?.secretEnv ?? ''); setMsg('') }, [project]) // eslint-disable-line react-hooks/exhaustive-deps
  const save = () => {
    if (!isLocalWebhookUrl(url)) { setMsg('Enter a local http(s) URL (localhost or 127.0.0.1).'); return }
    if (!isSecretEnvName(secretEnv)) { setMsg('Enter the NAME of the environment variable holding the secret, e.g. CODIC_WEBHOOK_SECRET.'); return }
    set({ 'scheduled-task-webhooks': { ...all, [project]: JSON.stringify({ url, secretEnv }) } }); setMsg('Saved.')
  }
  const clear = () => { const next = { ...all }; delete next[project]; set({ 'scheduled-task-webhooks': next }); setUrl(''); setSecretEnv(''); setMsg('Cleared.') }
  return (
    <Section title="Signed webhook trigger" hint="When a scheduled task runs, Codic signs a payload (HMAC-SHA256) for a local endpoint. Delivery is simulated in this build (seamed).">
      <Row label="Endpoint" desc="Local only."><input className="cx-input" aria-label="Webhook URL" placeholder="http://localhost:8787/codic" value={url} disabled={!project} onChange={(e) => setUrl(e.target.value)} /></Row>
      <Row label="Secret env var" desc="The variable name that holds the signing secret."><input className="cx-input" aria-label="Secret env var" placeholder="CODIC_WEBHOOK_SECRET" value={secretEnv} disabled={!project} onChange={(e) => setSecretEnv(e.target.value)} /></Row>
      <Row label=""><button type="button" className="cx-button primary" disabled={!project} onClick={save}>Save webhook</button><button type="button" className="cx-button" disabled={!project || !saved} onClick={clear}>Clear</button></Row>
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
      <Section title="Remote connections" hint="Run Codic against another machine.">
        <p className="cx-empty">This build runs on the local machine. Remote servers, pairing links and tunnels are not available yet.</p>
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
