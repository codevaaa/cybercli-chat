import { useEffect, useState } from 'react'
import { Icon } from '../Icon'

type SignInRequest = { intent: 'login' | 'signup'; expiresAt: number; code?: string }

export function WebsiteSignIn({ label }: { label: string }) {
  const [pending, setPending] = useState<SignInRequest | null>(null)
  const deadline = pending?.expiresAt
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!deadline) return
    const timeout = window.setTimeout(() => {
      setPending(null)
      setError('This request expired. Start again and finish in the new browser tab.')
    }, Math.max(0,deadline-Date.now()))
    return () => window.clearTimeout(timeout)
  }, [deadline])
  useEffect(() => {
    let reading = true
    void window.codic.auth.pendingSignInDetails().then(value => {
      if (reading) setPending(value)
    }).catch(() => { if (reading) setError('Codic couldn’t resume your browser session. Start sign-in again.') }).finally(()=>{if(reading)setBusy(false)})
    const failed = () => {
      setBusy(false)
      setError('Codic couldn’t verify this sign-in. Check your connection and try again in a new browser tab.')
    }
    window.addEventListener('codic-session-failed', failed)
    return () => { reading = false; window.removeEventListener('codic-session-failed', failed) }
  }, [])
  const begin = async (action: 'login' | 'signup' | 'paste' | 'cancel') => {
    setError('')
    if (action !== 'cancel' && (!import.meta.env.VITE_SUPABASE_URL || !import.meta.env.VITE_SUPABASE_ANON_KEY)) {
      setError('This build can’t connect to Codeva. Install a Codic build configured for sign-in.')
      return
    }
    setBusy(true)
    try {
      if (action === 'cancel') {
        await window.codic.auth.cancelSignIn()
        setPending(null)
        return
      }
      if (action === 'paste') await window.codic.auth.pasteSignInLink()
      else await window.codic.auth.beginCodevaSignIn(action)
      setPending(await window.codic.auth.pendingSignInDetails())
    } catch {
      if (action === 'paste') setError('No valid link found. Finish in your browser or copy the sign-in link from the Codeva confirmation page and try again.')
      else if (action === 'cancel') setError('Codic couldn’t cancel this request. Try again or let it expire.')
      else setError('Codic couldn’t open Codeva. Check your default browser and try again.')
    } finally { setBusy(false) }
  }
  return <div className="cx-browser-signin" aria-busy={busy}>
    {pending ? <>
      <div className="cx-signin-progress" role="status" aria-atomic="true">
        <div className="cx-signin-status">
          <span>Waiting for your browser</span>
          <time dateTime={new Date(pending.expiresAt).toISOString()}>
            Expires {new Date(pending.expiresAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
          </time>
        </div>
        <ol aria-label="Sign-in steps">
          <li><span className="cx-step-mark"><Icon name="check" size={15}/></span>Request started</li>
          <li aria-current="step"><span className="cx-step-mark">2</span>
            <div>{pending.intent === 'signup' ? 'Finish creating your account' : 'Finish signing in'} on Codeva
              {pending.code && <p>If prompted, check that your browser shows the same code. <code>{pending.code}</code></p>}
            </div>
          </li>
          <li><span className="cx-step-mark">3</span>
            <div>Return to Codic automatically<p>If your browser asks, choose Open Codic.</p></div>
          </li>
        </ol>
      </div>
      <div className="cx-actions cx-signin-options">
        <button type="button" className="cx-button primary" disabled={busy} onClick={() => void begin(pending.intent)}><Icon name="globe"/>Reopen browser</button>
        <button type="button" className="cx-button cx-cancel-login" disabled={busy} onClick={() => void begin('cancel')}>Cancel sign-in</button>
      </div>
      <div className="cx-signin-fallback">
        <span>Browser didn’t bring you back?</span>
        <button type="button" className="cx-link" disabled={busy} onClick={() => void begin('paste')}>Paste sign-in link</button>
      </div>
    </> : <div className="cx-actions">
      <button type="button" className="cx-button primary" disabled={busy} onClick={() => void begin('login')}>{label}<Icon name="arrow"/></button>
      <button type="button" className="cx-button" disabled={busy} onClick={() => void begin('signup')}>Create account</button>
    </div>}
    {error && <p className="cx-signin-error" role="alert">{error}</p>}
  </div>
}
