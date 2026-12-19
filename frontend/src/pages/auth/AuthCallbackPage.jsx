import { transfer } from '../../lib/desktopAuthStorage.js'
import { requireApiResponse } from '../../lib/apiResponse.js'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Loader2, ShieldCheck, AlertCircle, MonitorCheck } from 'lucide-react'
import { supabase } from '../../lib/supabase.js'
import { useAuthStore } from '../../stores/authStore.js'
import AuthScene from './AuthScene'
import { authDestination, authFlowQuery, authPagePath, authErrorMessage, resolveAuthSession, codicAuthCallbackUrl } from '../../lib/authFlow.js'
import { returnToEditor } from '../../lib/editorAuth.js'
import { authApiBase } from '../../lib/authSession.js'

async function postHandoff(path, payload, signal) {
  try {
    return await fetch(`${authApiBase()}/codic/auth-handoffs/${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
      body: JSON.stringify(payload), signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    })
  } catch { return null }
}

export default function AuthCallbackPage() {
  return <AuthScene><AuthCallbackContent /></AuthScene>
}

function AuthCallbackContent() {
  const navigate = useNavigate()
  const { initialize } = useAuthStore()
  const [status, setStatus] = useState('processing')
  const [errorMessage, setErrorMessage] = useState('')
  const [redirectTarget, setRedirectTarget] = useState(() => new URLSearchParams(window.location.search).get('redirect') || 'web')
  const [ticket, setTicket] = useState(null)
  const [delivery, setDelivery] = useState('')
  const [seconds, setSeconds] = useState(0)
  const ticketAvailable = () => {
    const current = useAuthStore.getState()
    return ticket && Date.now() < ticket.until && current.accountReady && current.session?.access_token === ticket.owner
  }
  const expireTicket = () => {
    setTicket(null)
    setStatus('error')
    setErrorMessage('This Codic link expired or your account changed. Start sign-in again from Codic.')
  }
  useEffect(() => {
    if (!ticket) return
    const check = () => {
      if (!ticketAvailable()) { expireTicket(); return }
      setSeconds(Math.ceil((ticket.until-Date.now())/1000))
    }
    const timer = setInterval(check, 1000)
    const deadline = setTimeout(check, Math.max(0, ticket.until - Date.now()))
    const unsubscribe = useAuthStore.subscribe?.(check)
    document.addEventListener('visibilitychange', check)
    check()
    return () => {
      unsubscribe?.()
      clearInterval(timer)
      clearTimeout(deadline)
      document.removeEventListener('visibilitychange', check)
    }
  }, [ticket])
  useEffect(() => {
    if (!ticket || !['sending', 'waiting'].includes(delivery)) return
    const controller = new AbortController()
    const { signal } = controller
    const active = () => {
      if (signal.aborted) return false
      if (ticketAvailable()) return true
      expireTicket()
      return false
    }
    let timer
    const poll = async () => {
      if (!active()) return
      const response = await postHandoff('status', { ticket: ticket.id }, signal)
      const result = response?.status === 200 ? await response.json().catch(() => null) : null
      if (!active()) return
      if (result?.saved === true) {
        setTicket(null)
        setDelivery('saved')
        return
      }
      // A transient outage must not open a second return path after acceptance.
      timer = setTimeout(poll, 2000)
    }
    const send = async () => {
      if (!active()) return
      const response = await postHandoff('relay', {
        challenge: ticket.challenge, ticket: ticket.id, relayKey: ticket.relayKey,
      }, signal)
      if (!active()) return
      if (response?.status === 204) {
        setDelivery('waiting')
        return
      }
      if (response?.status === 410 || response?.status === 409) {
        expireTicket()
        return
      }
      setDelivery('manual')
      try { window.location.assign(ticket.url) } catch { /* Manual copy remains available. */ }
    }
    if (delivery === 'sending') void send()
    else timer = setTimeout(poll, 2000)
    return () => { controller.abort(); clearTimeout(timer) }
  }, [ticket, delivery])
  const [copyMessage, setCopyMessage] = useState('')
  const returnToLogin = () => {
    try { navigate(authPagePath('login', window.location.search)) } catch { navigate('/auth/login') }
  }

  useEffect(() => {
    let cancelled = false, redirectTimer
    const handoff = new AbortController()
    const handleAuthCallback = async () => {
      try {
        const href = window.location.href, params = new URLSearchParams(window.location.search)
        const hash = new URLSearchParams(window.location.hash.slice(1))
        authFlowQuery(params) // Reject unsafe native callback destinations first.
        if (transfer?.missingProof) {
          window.history.replaceState(null, '', `/auth/callback?${authFlowQuery(params)}`)
          setRedirectTarget('codic')
          throw new Error('This browser does not have the original sign-in request. If you verified your email on a phone, return to Codic on the original computer and sign in there. Keep the link private.')
        }
        const session = await resolveAuthSession(supabase, href)
        await initialize()
        if (cancelled) return
        const state = useAuthStore.getState()
        if (!state.accountReady) throw new Error(state.error || 'Could not finish connecting your account. Please try again.')
        // Remove credentials and single-use codes from browser history.
        window.history.replaceState(null, '', `/auth/callback?${authFlowQuery(params)}`)
        if (hash.get('type') === 'recovery' || params.get('type') === 'recovery') {
          navigate(authPagePath('reset-password',params), {replace:true})
          return
        }
        const target = params.get('redirect')
        setRedirectTarget(target || 'web')
        if (target === 'ide') {
          if (!returnToEditor(session, params)) throw new Error('Start sign-in again from the MrCodevaa editor.')
        }
        else if (target === 'codic') {
          if (!session.access_token || session.access_token !== state.session?.access_token) {
            throw new Error('Your account changed. Start sign-in again from Codic.')
          }
          if (!session.refresh_token) throw new Error('Your sign-in session is missing its secure refresh token. Sign in to Codeva again.')
          const started = Date.now()
          const response = await fetch(`${authApiBase()}/codic/auth-handoffs`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
            body: JSON.stringify({ challenge: params.get('challenge'), refreshToken: session.refresh_token }),
            credentials: 'omit',
            cache: 'no-store',
            redirect: 'error',
            signal: AbortSignal.any([handoff.signal, AbortSignal.timeout(20_000)]),
          })
          requireApiResponse(response)
          const body = await response.json().catch(() => ({}))
          if (cancelled) return
          const current = useAuthStore.getState()
          if (!current.accountReady || current.session?.access_token !== session.access_token) {
            throw new Error('Your account changed. Start sign-in again from Codic.')
          }
          if (!response.ok || typeof body.ticket !== 'string') {
            const message = response.status === 404
              ? 'Your Codeva account is signed in, but this server does not have the Codic sign-in handoff enabled yet. Please try again after the Codeva service update.'
              : body.error || 'Could not prepare a secure Codic sign-in. Please try again.'
            throw new Error(message)
          }
          const callbackUrl = codicAuthCallbackUrl(body.ticket)
          const challenge = params.get('challenge')
          const relayKey = transfer?.takeRelayKey(challenge)
          // The desktop now owns refresh. Do not revoke the token by signing out.
          transfer?.clear()
          const ttl = Number.isInteger(body.expiresIn) ? Math.min(body.expiresIn,120) : 120
          const until = started + ttl*1000
          if (until <= Date.now()) throw new Error('This Codic link expired. Start sign-in again from Codic.')
          const port = params.get('port')
          if (port) {
            setDelivery('connecting')
            const receipt = await fetch(`http://127.0.0.1:${port}/codic/auth/${params.get('challenge')}`, {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
              body: JSON.stringify({ ticket: body.ticket }),
              signal: AbortSignal.any([handoff.signal, AbortSignal.timeout(15000)]),
            }).catch(() => null)
            if (cancelled) return
            if (receipt?.status === 204 || receipt?.status === 202) {
              setDelivery(receipt.status === 204 ? 'saved' : 'pending')
              setStatus('success')
              return
            }
            if ([409,410].includes(receipt?.status)) throw new Error('Codic could not complete this request. Start a new sign-in from the desktop app.')
            const latest = useAuthStore.getState()
            if (!latest.accountReady || latest.session?.access_token !== session.access_token || Date.now() >= until) {
              throw new Error('This request expired or your account changed. Start sign-in again from Codic.')
            }
          }
          setTicket({ url:callbackUrl, until, owner:session.access_token, id:body.ticket, challenge, relayKey })
          if (relayKey) setDelivery('confirm')
          else {
            setDelivery('manual')
            try { window.location.assign(callbackUrl) } catch { /* Manual copy remains available. */ }
          }
        }
        else if (target === 'cli') window.location.href = `http://127.0.0.1:${params.get('port')}/callback?token=${encodeURIComponent(session.access_token)}&refresh=${encodeURIComponent(session.refresh_token || '')}`
        else if (target === 'desktop') window.location.href = `codeva://auth?token=${encodeURIComponent(session.access_token)}&refresh=${encodeURIComponent(session.refresh_token || '')}`
        else {
          redirectTimer = setTimeout(() => navigate(authDestination(params), { replace: true }), 500)
        }
        setStatus('success')
      } catch (error) {
        if (!cancelled) { setStatus('error'); setErrorMessage(authErrorMessage(error)) }
      }
    }
    handleAuthCallback()
    return () => { cancelled = true; handoff.abort(); clearTimeout(redirectTimer) }
  }, [navigate, initialize])

  const relaying = delivery === 'sending' || delivery === 'waiting'
  const title = status === 'processing' ? 'Signing you in' : status === 'error' ? 'Sign-in interrupted'
    : delivery === 'confirm' ? 'Check your desktop code' : relaying ? 'Waiting for Codic'
    : delivery === 'saved' ? 'Codic is connected' : delivery ? 'Finish in Codic' : 'Signed in'
  return (
    <>
        <div className="auth-head">
          <h1 className="text-3xl font-semibold text-foreground-primary tracking-tight font-serif mt-6">
            {title}
          </h1>
        </div>

        {redirectTarget === 'codic' && status !== 'error' && (
          <ol className="auth-receipt" aria-label="Codic sign-in progress">
            {['Account','Desktop','Session saved'].map((label,index) => {
              const step = delivery==='saved' ? 3 : delivery==='pending' ? 2 : delivery ? 1 : 0
              return <li key={label} aria-current={step===index ? 'step' : undefined} data-complete={step>index}>
                <span aria-hidden="true">{step>index ? '✓' : index+1}</span>{label}
              </li>
            })}
          </ol>
        )}
        <div className="auth-form-body text-center" aria-live="polite">
          {status === 'processing' && (
            <div className="flex flex-col items-center">
              <Loader2 className="w-12 h-12 text-accent animate-spin mb-4" />
              <p className="text-foreground-primary font-medium">{delivery === 'connecting' ? 'Waiting for Codic to confirm sign-in…' : 'Verifying authorization code…'}</p>
              <p className="text-xs text-foreground-muted mt-2">{delivery === 'connecting' ? 'Your browser may ask to connect to the app on this device.' : 'Setting up your secure environment'}</p>
            </div>
          )}

          {status === 'success' && (
            <div className="flex flex-col items-center">
              {delivery === 'confirm' && ticket ? <>
                <MonitorCheck aria-hidden="true" className="w-9 h-9 text-accent mb-3" />
                <p className="text-foreground-primary font-medium">Only continue if you started sign-in from Codic on this computer and the code in the desktop app matches.</p>
                <code className="my-5 text-3xl tracking-widest font-semibold select-all" dir="ltr">{ticket.challenge.slice(0, 8)}</code>
                <button type="button" className="bg-accent px-6 text-sm font-semibold"
                  onClick={() => ticketAvailable() ? setDelivery('sending') : expireTicket()}>Connect this computer</button>
                <p className="text-xs text-foreground-muted mt-3">If the codes differ, close this tab and start again from Codic.</p>
              </> : relaying ? <>
                <Loader2 aria-hidden="true" className="w-10 h-10 text-accent animate-spin mb-4" />
                <p className="text-foreground-primary font-medium" role="status">{delivery === 'waiting' ? 'Waiting for the desktop app to save your session.' : 'Connecting to the desktop app…'}</p>
                <p className="text-xs text-foreground-muted mt-2">Keep Codic and this tab open until the connection is confirmed.</p>
              </> : <>
              <div className="w-16 h-16 rounded-full bg-green-500/10 border border-green-500/20 flex items-center justify-center mb-4">
                <ShieldCheck className="w-8 h-8 text-green-500" />
              </div>
              <p className="text-foreground-primary font-medium">{delivery === 'saved' ? 'Codic saved your session on this device.' : 'Your Codeva account is ready.'}</p>
              <p className="text-xs text-foreground-muted mt-2">
                {delivery === 'saved' ? 'Return to the desktop app. You can close this tab.' :
                 delivery === 'pending' ? 'Codic received the request. Check the desktop app for confirmation or start sign-in there again.' :
                 redirectTarget === 'ide' ? 'Returning to MrCodevaa. You can close this tab after the editor confirms sign-in.' : redirectTarget === 'codic' ? 'Returning to Codic securely. If Codic did not open, use the button below.' : redirectTarget === 'desktop' ? 'Opening Codeva Desktop...' : redirectTarget === 'cli' ? 'Returning to the CLI...' : 'Redirecting you to Codeva...'}
              </p>
              </>}
              {redirectTarget === 'codic' && ticket && (
                <>
                {(delivery === 'manual' || delivery === 'waiting') && (
                <button
                  type="button"
                  onClick={() => ticketAvailable() ? window.location.assign(ticket.url) : expireTicket()}
                  className="mt-5 inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-accent-dark focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Open Codic
                </button>
                )}
                {delivery === 'manual' && <>
                <button type="button" className="mt-4 text-sm underline" onClick={async () => {
                  try {
                    if (!ticketAvailable()) { expireTicket(); return }
                    await navigator.clipboard.writeText(ticket.url)
                    setCopyMessage('In Codic, choose Paste sign-in link. Keep this one-time link private.')
                  } catch { setCopyMessage('Clipboard access failed. Use Open Codic or allow clipboard access and try again.') }
                }}>Copy sign-in link</button>
                <p role="status" className="mt-2 text-xs text-foreground-muted">{copyMessage || 'If the app does not open, copy the link and paste it in Codic on this device.'}</p>
                </>}
                <small className="mt-3 tabular-nums" aria-live="off">Link expires in {Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</small>
                </>
              )}
            </div>
          )}

          {status === 'error' && (
            <div className="flex flex-col items-center w-full">
              <div className="w-16 h-16 rounded-full bg-red-500/10 border border-red-500/20 flex items-center justify-center mb-4">
                <AlertCircle className="w-8 h-8 text-red-500" />
              </div>
              <p className="text-foreground-primary font-medium">Verification Failed</p>
              <p className="text-xs text-red-400 mt-2 text-center break-words max-w-[320px]">
                {errorMessage}
              </p>
              {!transfer?.missingProof && <button
                onClick={returnToLogin}
                className="mt-6 px-6 py-2.5 rounded-xl text-sm font-semibold text-white bg-accent hover:bg-accent-dark transition-all shadow-sm"
              >
                {redirectTarget === 'codic' ? 'Return to sign-in' : 'Return to Login'}
              </button>}
            </div>
          )}
        </div>
    </>
  )
}
