import { useEffect, useState } from 'react'

export function WebsiteSignIn({ label }: { label: string }) {
  const [pending, setPending] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const failed = (event: Event) => {
      setBusy(false)
      setError((event as CustomEvent<string>).detail || 'Could not complete sign-in. Reopen the browser and try again.')
    }
    window.addEventListener('codic-session-failed', failed)
    return () => window.removeEventListener('codic-session-failed', failed)
  }, [])
  const begin = async (paste = false) => {
    setError('')
    if (!import.meta.env.VITE_SUPABASE_URL || !import.meta.env.VITE_SUPABASE_ANON_KEY) {
      setError('This build is missing the public Codeva sign-in configuration.')
      return
    }
    setBusy(true)
    try {
      if (paste) await window.codic.auth.pasteSignInLink()
      else await window.codic.auth.beginCodevaSignIn()
      setPending(true)
    } catch (error) {
      setError(paste ? 'Copy your sign-in link from the Codeva confirmation page first.' :
        error instanceof Error ? error.message : 'Could not open the browser.')
    } finally { setBusy(false) }
  }
  return <div>
    {pending && <p className="cx-muted" role="status">Finish signing in on the Codeva website. If the browser cannot open Codic, copy the sign-in link and paste it here.</p>}
    <div className="cx-actions">
      <button type="button" className="cx-button primary" disabled={busy} onClick={() => void begin()}>{pending ? 'Reopen browser' : label}</button>
      {pending && <button type="button" className="cx-button" disabled={busy} onClick={() => void begin(true)}>Paste sign-in link</button>}
    </div>
    {error && <p className="cx-error" role="alert">{error}</p>}
  </div>
}
