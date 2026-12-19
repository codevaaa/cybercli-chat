import { useEffect, useState } from 'react'
import type { AccountPrivacy, RegisteredDevice } from '../../../shared/contracts'

function useAccountData<T>(read: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    let current = true
    setBusy(true)
    setError('')
    void Promise.resolve().then(read).then(result => {
      if (current) setData(result)
    }).catch(e => {
      if (current) setError(e instanceof Error ? e.message : 'Account data unavailable.')
    }).finally(() => { if (current) setBusy(false) })
    return () => { current = false }
  }, [revision])
  const update = async (change: () => Promise<T>) => {
    if (busy) return
    setBusy(true)
    setError('')
    try { setData(await change()) }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not save your changes.') }
    finally { setBusy(false) }
  }
  const message = error ? <div className="cx-row" role="alert">
    {/sign in/i.test(error) ? <a href="#/login" className="cx-link">Sign in to Codic</a>
      : <>{error}<button type="button" className="cx-link" onClick={() => setRevision(n => n + 1)}>Retry</button></>}
  </div> : busy && !data ? <p className="cx-empty" role="status">Loading…</p> : null
  return { data, busy, message, update, refresh: () => setRevision(n => n + 1) }
}

export function Devices() {
  const { data, busy, message, update, refresh } = useAccountData<RegisteredDevice[]>(() => window.codic.account.devices())
  const [confirm, setConfirm] = useState<string | null>(null)
  const remove = async (id: string) => {
    await window.codic.account.removeDevice(id)
    setConfirm(null)
    return (data ?? []).filter(d => d.device_id !== id)
  }
  return <>
    {message}
    {data && <div className="cx-row">
      <span className="cx-row-text">{data.length ? 'Devices on this account' : 'No registered devices'}</span>
      <button type="button" className="cx-link" disabled={busy} onClick={refresh}>Refresh</button>
    </div>}
    {data?.map(d => <div key={d.device_id} className="cx-row">
      <div className="cx-row-text">
        <span className="cx-row-label">{d.display_name || d.platform}</span>
        <span className="cx-row-desc">{d.platform} · v{d.app_version} · Last seen {new Date(d.last_seen_at).toLocaleString()}</span>
        {confirm === d.device_id && <span className="cx-row-desc">Remove this device? It will need to sign in again to access Codeva.</span>}
      </div>
      {d.current ? <span className="cx-badge">This device</span> : confirm === d.device_id
        ? <div className="cx-row-control">
          <button type="button" disabled={busy} className="cx-button" onClick={() => setConfirm(null)}>Cancel</button>
          <button type="button" disabled={busy} className="cx-button danger" onClick={() => void update(() => remove(d.device_id))}>Confirm removal</button>
        </div>
        : <button type="button" disabled={busy} className="cx-link" onClick={() => setConfirm(d.device_id)}>Remove</button>}
    </div>)}
  </>
}

const preferences: Array<[keyof AccountPrivacy, string]> = [
  ['shareUsage', 'Share usage analytics'],
  ['improveModels', 'Help improve models'],
  ['saveHistory', 'Save chat history on Codeva'],
]

export function PrivacyControls() {
  const { data, busy, message, update } = useAccountData<AccountPrivacy>(() => window.codic.account.privacy())
  return <>
    {message}
    {data && preferences.map(([key, label]) => <div className="cx-row" key={key}>
      <span className="cx-row-text">{label}</span>
      <button type="button" role="switch" aria-label={label} aria-checked={data[key]} disabled={busy}
        className={'cx-switch' + (data[key] ? ' on' : '')}
        onClick={() => void update(() => window.codic.account.privacy({ [key]: !data[key] }))}>
        <span className="cx-switch-thumb" />
      </button>
    </div>)}
  </>
}
