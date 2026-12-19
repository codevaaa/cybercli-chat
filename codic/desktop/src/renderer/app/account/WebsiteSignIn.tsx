import { useEffect, useState } from 'react'

export function WebsiteSignIn({ label }: { label: string }) {
  const [deadline, setDeadline] = useState(0)
  const pending = deadline > 0
  useEffect(() => {
    if (!deadline) return
    const timeout = window.setTimeout(() => {
      setDeadline(0)
      setIntent('login')
      setError('This browser request expired. Start again to get a fresh sign-in link.')
    }, Math.max(0,deadline-Date.now()))
    return () => window.clearTimeout(timeout)
  }, [deadline])
  const [intent, setIntent] = useState<'login' | 'signup'>('login')
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    let reading = true
    void window.codic.auth.pendingSignInDetails().then(value => {
      if (reading && value) { setDeadline(value.expiresAt); setIntent(value.intent) }
    }).catch(() => { if (reading) setError('Could not read the pending sign-in request.') }).finally(()=>{if(reading)setBusy(false)})
    const failed = (event: Event) => {
      setBusy(false)
      setError((event as CustomEvent<string>).detail || 'Could not complete sign-in. Reopen the browser and try again.')
    }
    window.addEventListener('codic-session-failed', failed)
    return () => { reading = false; window.removeEventListener('codic-session-failed', failed) }
  }, [])
  const begin = async (action: 'login' | 'signup' | 'paste' | 'cancel') => {
    setError('')
    if (!import.meta.env.VITE_SUPABASE_URL || !import.meta.env.VITE_SUPABASE_ANON_KEY) {
      setError('This build is missing the public Codeva sign-in configuration.')
      return
    }
    setBusy(true)
    try {
      if (action === 'cancel') {
        await window.codic.auth.cancelSignIn()
        setIntent('login')
        setDeadline(0)
        return
      }
      if (action === 'paste') await window.codic.auth.pasteSignInLink()
      else {
        await window.codic.auth.beginCodevaSignIn(action)
        setIntent(action)
      }
      const state = await window.codic.auth.pendingSignInDetails()
      setDeadline(state?.expiresAt ?? 0)
    } catch (error) {
      setError(action === 'paste' ? 'Copy your sign-in link from the Codeva confirmation page first.' :
        error instanceof Error ? error.message : 'Could not open the browser.')
    } finally { setBusy(false) }
  }
  return <div className="cx-browser-signin">
    {pending && <p className="cx-muted" role="status"><strong>Waiting for your browser</strong>Finish {intent==='signup'?'creating your account':'signing in'} by {new Date(deadline).toLocaleTimeString()}. If Codic doesn’t reopen, copy the sign-in link from the confirmation page.</p>}
    <div className="cx-actions">
      <button type="button" className="cx-button primary" disabled={busy} onClick={() => void begin(intent)}>{pending ? 'Reopen browser' : label}</button>
      {!pending && <button type="button" className="cx-button" disabled={busy} onClick={() => void begin('signup')}>Create account</button>}
      {pending && <button type="button" className="cx-button" disabled={busy} onClick={() => void begin('paste')}>Paste sign-in link</button>}
      {pending && <button type="button" className="cx-button cx-cancel-login" disabled={busy} onClick={() => void begin('cancel')}>Cancel sign-in</button>}
    </div>
    {error && <p className="cx-error" role="alert">{error}</p>}
  </div>
}
