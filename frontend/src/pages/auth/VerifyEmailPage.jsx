import { authCallbackUrl, authFlowQuery, checkAuthAvailability, authErrorMessage } from '../../lib/authFlow.js'
import { authApiBase } from '../../lib/authSession.js'
import { useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase.js'
import { useAuthStore } from '../../stores/authStore.js'
import { Mail, RefreshCw, Check } from 'lucide-react'
import { motion } from 'framer-motion'
import AuthScene from './AuthScene'

export default function VerifyEmailPage() {
  return <AuthScene><VerifyEmailContent /></AuthScene>
}

function VerifyEmailContent() {
  const [params] = useSearchParams()
  const location = useLocation()
  const accountEmail = useAuthStore(state => state.user?.email)
  const email = location.state?.email || accountEmail
  const isEditorSignIn = params.get('redirect') === 'ide'
  const [resent, setResent] = useState(false)
  const [resending, setResending] = useState(false)
  const [error, setError] = useState('')
  let query = ''
  try { query = authFlowQuery(params).toString() } catch { /* Invalid targets never receive a session. */ }

  const isCodic = !!query && params.get('redirect') === 'codic'
  const handleResend = async () => {
    setResending(true)
    setError('')
    try {
      if (!email) throw new Error('Return to sign up to enter the email address you want to verify.')
      await checkAuthAvailability(authApiBase())
      const { error } = await supabase.auth.resend({ type: 'signup', email, options: { emailRedirectTo: authCallbackUrl(window.location.origin, query, 'signup') } })
      if (error) throw error
      setResent(true)
    } catch (err) { setError(authErrorMessage(err)) }
    finally { setResending(false) }
  }

  return (
    <>
        <div className="auth-head">
          <h1 className="text-3xl font-semibold text-foreground-primary tracking-tight font-serif mt-6">
            Verify your email
          </h1>
          <p className="text-sm text-foreground-muted mt-2 text-center">
            {email ? <>We sent a verification link to <span className="break-all">{email}</span>.</> : 'We sent a verification link to your email address.'}
          </p>
        </div>

        {/* Card */}
        <div className="auth-form-body">
          <div className="text-center space-y-6">
            {/* Animated mail icon */}
            <div className="relative w-20 h-20 mx-auto flex items-center justify-center rounded-full bg-accent/10 border border-accent/20">
              <Mail className="w-8 h-8 text-accent animate-pulse" />
            </div>

            <p className="text-sm text-foreground-secondary leading-relaxed">
              {isCodic
                ? 'Keep Codic open on the original computer. Open the verification email in the browser where you started signup.'
                : isEditorSignIn
                ? 'Verify your email on this device. Keep MrCodevaa open; after verification, the editor will finish signing you in.'
                : 'Click the link inside the verification email to activate your account and start using Codeva.'}
            </p>

            {/* Instructions list */}
            <div className="rounded-xl border border-border-subtle bg-background-tertiary p-5 text-left space-y-3.5">
              <p className="text-[10px] text-foreground-muted font-bold uppercase tracking-wider">Next steps:</p>
              <ul className="space-y-2.5">
                {[
                  'Open your email inbox',
                  'Find the email from Codeva',
                  'Click the "Verify my email" button',
                  ...(isCodic ? ['Opened it on your phone? Return to the original computer and sign in from Codic again. Never forward the desktop sign-in link.'] : []),
                ].map((step, i) => (
                  <li key={i} className="flex items-start gap-3">
                    <span className="flex items-center justify-center w-5 h-5 rounded-full bg-accent/10 border border-accent/20 text-accent text-xs font-bold flex-shrink-0 mt-0.5">
                      {i + 1}
                    </span>
                    <span className="text-xs text-foreground-secondary leading-relaxed">{step}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Resend actions */}
            <div className="space-y-3 pt-2">
              {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
              {resent ? (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="w-full py-3 rounded-xl bg-green-500/10 border border-green-500/20 text-green-500 text-xs font-semibold text-center flex items-center justify-center gap-2"
                >
                  <Check className="w-4 h-4" />
                  Verification email resent!
                </motion.div>
              ) : (
                <motion.button
                  onClick={handleResend}
                  disabled={resending}
                  whileHover={{ scale: 1.01 }}
                  whileTap={{ scale: 0.99 }}
                  className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-semibold text-white bg-accent hover:bg-accent-dark transition-all disabled:opacity-60"
                >
                  <RefreshCw className={`w-4 h-4 ${resending ? 'animate-spin' : ''}`} />
                  {resending ? 'Resending...' : 'Resend verification email'}
                </motion.button>
              )}

              <Link
                to={`/auth/login${query ? `?${query}` : ''}`}
                className="w-full flex items-center justify-center py-3 rounded-xl border border-border-subtle text-foreground-secondary text-sm hover:border-accent hover:text-accent font-semibold transition-all"
              >
                Already verified? Sign in
              </Link>
            </div>
          </div>
        </div>

        <p className="text-center text-xs text-foreground-muted mt-6">
          Can't find it? Check your spam or promotions folder.
        </p>
    </>
  )
}
