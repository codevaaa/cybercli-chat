import { useEffect, useState, useSyncExternalStore } from 'react'
import type { CodicUpdateCheck } from '../../../shared/contracts'
import { toasts } from './toastStore'
export function UpdateToast() {
  const [state, setState] = useState<CodicUpdateCheck | null>(null)
  const [dismissed, setDismissed] = useState('')
  useEffect(() => {
    const app = window.codic?.app
    if (!app) return
    void app.getUpdateState().then(setState).catch(() => undefined)
    return app.onUpdateState(setState)
  }, [])
  if (!state || !['available', 'manual', 'downloading', 'downloaded'].includes(state.phase) || dismissed === `${state.phase}:${state.latestVersion}`) return null
  const app = window.codic.app
  const failed = (error: Error) => toasts.push({ kind: 'error', title: 'Update could not continue', body: error.message, actionHash: '#/settings/about', actionLabel: 'Settings' })
  return (
    <div className="cx-toast cx-update-toast" role="status">
      <div className="cx-toast-text">
        <strong>{state.phase === 'downloaded' ? 'Update ready' : state.phase === 'downloading' ? `Downloading update${state.percent !== null ? ` (${Math.round(state.percent)}%)` : ''}` : 'Update available'}</strong>
        <span className="cx-muted">{state.latestVersion ? `Codic ${state.latestVersion}` : state.message}</span>
      </div>
      {state.phase === 'manual' && <button type="button" className="cx-button primary" onClick={() => void app.openWebsite('/downloads/codic').catch(failed)}>Open downloads</button>}
      {state.phase === 'available' && <button type="button" className="cx-button primary" onClick={() => void app.downloadUpdate().catch(failed)}>Download</button>}
      {state.phase === 'downloaded' && <button type="button" className="cx-button primary" onClick={() => void app.installUpdate().catch(failed)}>Restart to update</button>}
      <button type="button" className="cx-link" aria-label="Dismiss update notice" onClick={() => setDismissed(`${state.phase}:${state.latestVersion}`)}>&times;</button>
    </div>
  )
}
export function ToastHost() {
  const list = useSyncExternalStore(toasts.subscribe, toasts.getSnapshot, toasts.getSnapshot)
  useEffect(() => {
    const timers = list.filter((t) => !t.sticky).map((t) => window.setTimeout(() => toasts.dismiss(t.id), 8000))
    return () => timers.forEach(window.clearTimeout)
  }, [list])
  return (
    <div className="cx-toast-host" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className="cx-toast" data-kind={t.kind} role={t.kind === 'error' ? 'alert' : 'status'}>
          <div className="cx-toast-text"><strong>{t.title}</strong>{t.body && <span className="cx-muted">{t.body}</span>}</div>
          {t.actionHash && <button type="button" className="cx-button" onClick={() => { window.location.hash = t.actionHash as string; toasts.dismiss(t.id) }}>{t.actionLabel ?? 'Open'}</button>}
          <button type="button" className="cx-link" aria-label="Dismiss" onClick={() => toasts.dismiss(t.id)}>&times;</button>
        </div>
      ))}
      <UpdateToast />
    </div>
  )
}
