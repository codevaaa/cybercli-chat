import { useEffect, useState, useSyncExternalStore } from 'react'
import type { CodicUpdateCheck } from '../../../shared/contracts'
import { toasts, type Toast } from './toastStore'
export function UpdateToast() {
  const [state, setState] = useState<CodicUpdateCheck | null>(null)
  const [dismissed, setDismissed] = useState('')
  useEffect(() => {
    const app = window.codic?.app
    if (!app) return
    let readInitial = true
    const off = app.onUpdateState(next => { readInitial = false; setState(next) })
    void app.getUpdateState().then(next => { if (readInitial) setState(next) }).catch(() => undefined)
    return () => { readInitial = false; off() }
  }, [])
  if (!state || !['available', 'manual', 'downloading', 'downloaded', 'error'].includes(state.phase)) return null
  const error = state.phase === 'error'
  const key = error ? `error:${state.checkedAt}:${state.message}` : `${state.phase}:${state.latestVersion}`
  if (dismissed === key) return null
  const app = window.codic.app
  const failed = (error: Error) => toasts.push({ kind: 'error', title: 'Update could not continue', body: error.message, actionHash: '#/settings/about', actionLabel: 'Settings' })
  return (
    <div className="cx-toast cx-update-toast" data-kind={error ? 'error' : undefined} role={error ? 'alert' : 'status'}>
      <div className="cx-toast-text">
        <strong>{error ? 'Update could not continue' : state.phase === 'downloaded' ? 'Update ready' : state.phase === 'downloading' ? `Downloading update${state.percent !== null ? ` (${Math.round(state.percent)}%)` : ''}` : 'Update available'}</strong>
        <span className="cx-muted">{error || !state.latestVersion ? state.message : `Codic ${state.latestVersion}`}</span>
      </div>
      {error && <button type="button" className="cx-button" onClick={() => { setDismissed(key); window.location.hash = '#/settings/about' }}>Settings</button>}
      {state.phase === 'manual' && <button type="button" className="cx-button primary" onClick={() => void app.openWebsite('/downloads/codic').catch(failed)}>Open downloads</button>}
      {state.phase === 'available' && <button type="button" className="cx-button primary" onClick={() => void app.downloadUpdate().catch(failed)}>Download</button>}
      {state.phase === 'downloaded' && <button type="button" className="cx-button primary" onClick={() => void app.installUpdate().catch(failed)}>Restart to update</button>}
      <button type="button" className="cx-link" aria-label="Dismiss update notice" onClick={() => setDismissed(key)}>&times;</button>
    </div>
  )
}
function ToastItem({ toast }: { toast: Toast }) {
  const { id, sticky, kind, title, body, actionHash, actionLabel } = toast
  useEffect(() => {
    if (sticky) return
    const timer = window.setTimeout(() => toasts.dismiss(id), 8000)
    return () => window.clearTimeout(timer)
  }, [id, sticky])
  return (
    <div className="cx-toast" data-kind={kind} role={kind === 'error' ? 'alert' : 'status'}>
      <div className="cx-toast-text"><strong>{title}</strong>{body && <span className="cx-muted">{body}</span>}</div>
      {actionHash && <button type="button" className="cx-button" onClick={() => { window.location.hash = actionHash; toasts.dismiss(id) }}>{actionLabel ?? 'Open'}</button>}
      <button type="button" className="cx-link" aria-label="Dismiss" onClick={() => toasts.dismiss(id)}>&times;</button>
    </div>
  )
}
export function ToastHost() {
  const list = useSyncExternalStore(toasts.subscribe, toasts.getSnapshot, toasts.getSnapshot)
  return (
    <div className="cx-toast-host" aria-live="polite">
      {list.map(t => <ToastItem key={t.id} toast={t} />)}
      <UpdateToast />
    </div>
  )
}
