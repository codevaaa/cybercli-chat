import { useCallback, useEffect, useState } from 'react'
import type { GithubConnectionInfo } from '../../../shared/contracts'

export function useGithubConnection() {
  const [info, setInfo] = useState<GithubConnectionInfo | null>(null)
  const [loading, setLoading] = useState(true)
  const refresh = useCallback(() => {
    setLoading(true)
    const bridge = window.codic?.github
    if (!bridge) { setInfo({ connected: false, login: null }); setLoading(false); return }
    bridge.getConnection().then(setInfo).catch(() => setInfo({ connected: false, login: null })).finally(() => setLoading(false))
  }, [])
  useEffect(refresh, [refresh])
  return { info, loading, refresh }
}

/** Connect or disconnect GitHub. The token goes to the main process and is stored encrypted; it is never shown again. */
export function GithubConnectCard({ info, onChange }: { info: GithubConnectionInfo | null; onChange(): void }) {
  const [token, setToken] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const connect = async () => {
    setBusy(true); setError('')
    try { await window.codic.github.connect(token.trim()); setToken(''); onChange() } catch (e) { setError(e instanceof Error ? e.message : 'Could not connect GitHub.') } finally { setBusy(false) }
  }
  if (info?.connected) {
    return (
      <div className="cx-row">
        <div className="cx-row-text"><span className="cx-row-label">GitHub connected{info.login ? ` as ${info.login}` : ''}</span><span className="cx-row-desc">Pull requests are read with a token stored encrypted on this device.</span></div>
        <div className="cx-row-control"><button type="button" className="cx-button" onClick={() => void window.codic.github.disconnect().then(onChange)}>Disconnect</button></div>
      </div>
    )
  }
  return (
    <div className="cx-row stacked">
      <label className="cx-row-label" htmlFor="gh-token">GitHub personal access token</label>
      <span className="cx-row-desc">Create a token with read access to pull requests (fine-grained: Pull requests read, Metadata read). It is stored encrypted on this device.</span>
      <input id="gh-token" className="cx-input" type="password" autoComplete="off" spellCheck={false} placeholder="github_pat_..." value={token} onChange={(e) => setToken(e.target.value)} />
      <div className="cx-actions"><button type="button" className="cx-button primary" disabled={busy || token.trim().length < 20} onClick={() => void connect()}>{busy ? 'Checking...' : 'Connect GitHub'}</button></div>
      {error && <p role="alert" className="cx-error">{error}</p>}
    </div>
  )
}

export function GithubSettingsSection() {
  const { info, loading, refresh } = useGithubConnection()
  return (
    <section className="cx-section">
      <h3 className="cx-section-title">GitHub</h3>
      <div className="cx-card">{loading ? <p className="cx-muted">Checking connection...</p> : <GithubConnectCard info={info} onChange={refresh} />}</div>
    </section>
  )
}
