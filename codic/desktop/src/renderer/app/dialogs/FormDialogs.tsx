import { useState } from 'react'
import type { ScheduledTask } from '../../../shared/contracts'
import { isValidIntervalMinutes, RECURRENCE_OPTIONS } from '../../../shared/scheduleTriggers'
import { settingsClient, useDesktopSettings } from '../settingsClient'
import { Dialog } from './Dialog'
import { parseActions, parsePullRequestUrl, PROJECT_ICON_CHOICES, removeAction, serializeActions, upsertAction, validateAction, type ProjectAction } from './dialogLogic'
const setRecord = (key: string, current: unknown, k: string, value: string | null) => {
  const next = { ...((current as Record<string, string>) ?? {}) }
  if (value === null) delete next[k]; else next[k] = value
  return settingsClient.set({ [key]: next })
}
export function ProjectActionDialog({ cwd, editing, onClose }: { cwd: string; editing?: ProjectAction | null; onClose(): void }) {
  const settings = useDesktopSettings()
  const [name, setName] = useState(editing?.name ?? '')
  const [command, setCommand] = useState(editing?.command ?? '')
  const [error, setError] = useState('')
  const list = parseActions((settings['project-actions'] as Record<string, string>)?.[cwd])
  const save = async () => {
    const problem = validateAction(name, command)
    if (problem) { setError(problem); return }
    const action = { id: editing?.id ?? `a${Date.now().toString(36)}`, name: name.trim(), command: command.trim() }
    if (await setRecord('project-actions', settings['project-actions'], cwd, serializeActions(upsertAction(list, action)))) onClose()
    else setError(settingsClient.lastError ?? 'The action could not be saved.')
  }
  return (
    <Dialog title={editing ? 'Edit action' : 'Add action'} onClose={onClose}>
      <form className="cx-form" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <label>Name<input className="cx-input" data-autofocus value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Run tests" /></label>
        <label>Command<input className="cx-input" value={command} onChange={(e) => setCommand(e.target.value)} placeholder="npm test" /></label>
        <p className="cx-muted">Runs in the project folder from the top-right menu.</p>
        {error && <p className="cx-error" role="alert">{error}</p>}
        <div className="cx-actions cx-modal-actions">
          {editing && <button type="button" className="cx-button danger" onClick={() => { void setRecord('project-actions', settings['project-actions'], cwd, serializeActions(removeAction(list, editing.id))).then(onClose) }}>Delete</button>}
          <button type="button" className="cx-button" onClick={onClose}>Cancel</button>
          <button type="submit" className="cx-button primary">Save</button>
        </div>
      </form>
    </Dialog>
  )
}
export function ProjectIconDialog({ cwd, onClose }: { cwd: string; onClose(): void }) {
  const settings = useDesktopSettings()
  const current = (settings['project-icons'] as Record<string, string>)?.[cwd]
  return (
    <Dialog title="Project icon" onClose={onClose}>
      <div className="cx-swatches" role="radiogroup" aria-label="Icon colour">
        {PROJECT_ICON_CHOICES.map((c) => (
          <button key={c.id} type="button" role="radio" aria-checked={current === c.id} aria-label={c.label} className={`cx-swatch${current === c.id ? ' on' : ''}`} style={{ background: c.color }}
            onClick={() => { void setRecord('project-icons', settings['project-icons'], cwd, c.id).then(onClose) }} />
        ))}
      </div>
      <div className="cx-actions cx-modal-actions">
        <button type="button" className="cx-button" onClick={() => { void setRecord('project-icons', settings['project-icons'], cwd, null).then(onClose) }}>Reset</button>
        <button type="button" className="cx-button" onClick={onClose}>Close</button>
      </div>
    </Dialog>
  )
}
export function LinkPullRequestDialog({ threadId, onClose }: { threadId: string; onClose(): void }) {
  const settings = useDesktopSettings()
  const existing = (settings['thread-linked-pull-requests'] as Record<string, string>)?.[threadId] ?? ''
  const [url, setUrl] = useState(existing)
  const [error, setError] = useState('')
  const save = async () => {
    const link = parsePullRequestUrl(url)
    if (!link) { setError('Paste an https link to a pull request or merge request.'); return }
    if (await setRecord('thread-linked-pull-requests', settings['thread-linked-pull-requests'], threadId, link.url)) onClose()
  }
  return (
    <Dialog title="Link a pull request" onClose={onClose}>
      <form className="cx-form" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <label>Pull request link<input className="cx-input" data-autofocus value={url} onChange={(e) => { setUrl(e.target.value); setError('') }} placeholder="https://github.com/owner/repo/pull/12" /></label>
        {error && <p className="cx-error" role="alert">{error}</p>}
        <div className="cx-actions cx-modal-actions">
          {existing && <button type="button" className="cx-button danger" onClick={() => { void setRecord('thread-linked-pull-requests', settings['thread-linked-pull-requests'], threadId, null).then(onClose) }}>Unlink</button>}
          <button type="button" className="cx-button" onClick={onClose}>Cancel</button>
          <button type="submit" className="cx-button primary">Link</button>
        </div>
      </form>
    </Dialog>
  )
}
const defaultWhen = () => { const d = new Date(Date.now() + 3_600_000); d.setSeconds(0, 0); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16) }
export function ScheduledTaskDialog({ cwd, onClose, onSaved }: { cwd: string; onClose(): void; onSaved(): void }) {
  const [title, setTitle] = useState('')
  const [prompt, setPrompt] = useState('')
  const [recurrence, setRecurrence] = useState<ScheduledTask['recurrence']>('daily')
  const [intervalMinutes, setIntervalMinutes] = useState(60)
  const [when, setWhen] = useState(defaultWhen)
  const [error, setError] = useState('')
  const save = async () => {
    const at = new Date(when)
    if (!title.trim() || !prompt.trim()) { setError('Enter a title and a prompt.'); return }
    if (!Number.isFinite(at.getTime())) { setError('Choose a valid run time.'); return }
    if (recurrence === 'interval' && !isValidIntervalMinutes(intervalMinutes)) { setError('Choose an interval between 1 and 10080 minutes.'); return }
    try {
      await window.codic.schedules.create({ workspacePath: cwd, sourceThreadId: null, title: title.trim(), prompt: prompt.trim(), model: 'auto', reasoningEffort: 'medium', recurrence, intervalMinutes: recurrence === 'interval' ? intervalMinutes : null, nextRunAt: at.toISOString() })
      onSaved(); onClose()
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }
  return (
    <Dialog title="New scheduled task" onClose={onClose}>
      <form className="cx-form" onSubmit={(e) => { e.preventDefault(); void save() }}>
        <label>Title<input className="cx-input" data-autofocus value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label>Prompt<textarea className="cx-input" rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} /></label>
        <label>Repeat<select className="cx-select" value={recurrence} onChange={(e) => setRecurrence(e.target.value as ScheduledTask['recurrence'])}>{RECURRENCE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
        {recurrence === 'interval' && <label>Every (minutes)<input className="cx-input" type="number" min={1} max={10080} value={intervalMinutes} onChange={(e) => setIntervalMinutes(Math.max(1, Number(e.target.value) || 1))} /></label>}
        <label>First run<input className="cx-input" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></label>
        {error && <p className="cx-error" role="alert">{error}</p>}
        <div className="cx-actions cx-modal-actions"><button type="button" className="cx-button" onClick={onClose}>Cancel</button><button type="submit" className="cx-button primary">Create</button></div>
      </form>
    </Dialog>
  )
}
