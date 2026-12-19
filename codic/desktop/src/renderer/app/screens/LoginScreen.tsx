import { signInReturnHash } from '../router'
import { useEffect } from 'react'
import { WebsiteSignIn } from '../account/WebsiteSignIn'
import { CodicLanding } from '../welcome/CodicLanding'
import { useSignedIn } from '../account/AccountChip'

export function LoginScreen() {
  const signedIn = useSignedIn()
  useEffect(() => {
    const complete = () => {
      const target = signInReturnHash(sessionStorage.getItem('codic-login-return') || '')
      sessionStorage.removeItem('codic-login-return')
      window.location.hash = target
    }
    window.addEventListener('codic-session-ready', complete)
    return () => window.removeEventListener('codic-session-ready', complete)
  }, [])
  return <CodicLanding>
    <section className="cx-welcome-card cx-login" aria-label="Account sign-in">
      <h1 className="cx-page-title">{signedIn ? 'You’re signed in' : 'Sign in to Codic'}</h1>
      <p className="cx-muted" role="status">{signedIn ? 'Your Codeva account is connected.'
        : 'Sign in with your Codeva account in your browser to choose a model and start a chat.'}</p>
      {!signedIn && <WebsiteSignIn label="Continue with Codeva"/>}
      {!signedIn && <p className="cx-muted cx-login-context">Codic sends relevant project context with your requests.</p>}
      <a className="cx-link" href="#/new">Back to workspace</a>
    </section>
  </CodicLanding>
}
