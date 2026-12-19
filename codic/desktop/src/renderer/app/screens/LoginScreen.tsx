import { signInReturnHash } from '../router'
import { useEffect } from 'react'
import { WebsiteSignIn } from '../account/WebsiteSignIn'
import { BrandMark } from '../BrandMark'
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
  return <div className="cx-welcome">
    <section className="cx-welcome-card cx-login" aria-label="Account sign-in">
      <BrandMark size="large" />
      <h1 className="cx-page-title">{signedIn ? 'You’re signed in' : 'Sign in to Codic'}</h1>
      <p className="cx-muted" role="status">{signedIn ? 'Your Codeva account is connected.'
        : 'Use your Codeva account to start a chat and choose a model. The agent sends relevant project context with your requests.'}</p>
      {!signedIn && <WebsiteSignIn label="Continue with Codeva"/>}
      <a className="cx-link" href="#/new">Back to workspace</a>
    </section>
  </div>
}
