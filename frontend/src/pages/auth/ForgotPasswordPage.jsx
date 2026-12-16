import {authPagePath} from '../../lib/authFlow.js'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Mail, ArrowRight, Loader2, Check } from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'
import { useAuthStore } from '../../stores/authStore.js'
import AuthScene from './AuthScene'

export default function ForgotPasswordPage() {
  return <AuthScene><ForgotPasswordContent /></AuthScene>
}

function ForgotPasswordContent() {
  const [params]=useSearchParams()
  const { resetPassword, loading, error, clearError } = useAuthStore()
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [focusedField, setFocusedField] = useState(null)

  const handleSubmit = async (e) => {
    e.preventDefault()
    clearError()
    const result = await resetPassword(email,params)
    if (result.success) setSent(true)
  }

  return (
    <>
        <div className="auth-head">
          <h1 className="text-3xl font-semibold text-foreground-primary tracking-tight font-serif mt-6">
            Reset password
          </h1>
          <p className="text-sm text-foreground-muted mt-2 text-center">
            {sent ? "Check your email for the reset link" : "Enter your email and we'll send you a reset link"}
          </p>
        </div>

        {/* Card */}
        <div className="auth-form-body">
          <AnimatePresence mode="wait">
            {sent ? (
              <motion.div
                key="success"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                className="text-center space-y-6"
              >
                <div className="relative w-20 h-20 mx-auto flex items-center justify-center rounded-full bg-green-500/10 border border-green-500/20">
                  <Check className="w-8 h-8 text-green-500" />
                </div>
                <div className="space-y-2">
                  <p className="text-sm text-foreground-secondary">
                    We sent a password reset link to
                  </p>
                  <p className="text-sm font-semibold text-accent">{email}</p>
                </div>
                <p className="text-xs text-foreground-muted leading-relaxed">
                  Didn't receive it? Check your spam folder.<br />
                  The link expires in 1 hour.
                </p>
                <Link
                  to={authPagePath('login',params)}
                  className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-semibold text-white bg-accent hover:bg-accent-dark transition-all shadow-sm"
                >
                  Back to sign in
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </motion.div>
            ) : (
              <motion.div
                key="form"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              >
                <AnimatePresence>
                  {error && (
                    <motion.div
                      initial={{ opacity: 0, y: -8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      className="mb-5 p-3.5 rounded-xl bg-red-500/10 border border-red-500/20 text-xs text-red-500 font-medium"
                    >
                      {error}
                    </motion.div>
                  )}
                </AnimatePresence>

                <form onSubmit={handleSubmit} className="space-y-5">
                  {/* Email Field */}
                  <div>
                    <label htmlFor="forgot-email" className="block text-xs font-semibold text-foreground-secondary uppercase tracking-wider mb-2">
                      Email Address
                    </label>
                    <div className="relative">
                      <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-foreground-muted">
                        <Mail className="w-4 h-4" />
                      </span>
                      <input
                        id="forgot-email"
                        type="email" autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        onFocus={() => setFocusedField('email')}
                        onBlur={() => setFocusedField(null)}
                        placeholder="you@example.com"
                        required
                        className="w-full pl-11 pr-4 py-3 rounded-xl bg-background-tertiary border border-border-subtle text-foreground-primary text-sm focus:outline-none transition-all placeholder:text-foreground-muted"
                        style={{
                          borderColor: focusedField === 'email' ? 'var(--accent)' : 'transparent',
                          boxShadow: focusedField === 'email' ? '0 0 0 2px rgba(217,119,87,0.1)' : 'none',
                        }}
                      />
                    </div>
                  </div>

                  {/* Submit Button */}
                  <motion.button
                    type="submit"
                    disabled={loading}
                    whileHover={{ scale: loading ? 1 : 1.01 }}
                    whileTap={{ scale: loading ? 1 : 0.99 }}
                    className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-semibold text-white transition-all disabled:opacity-60 disabled:cursor-not-allowed bg-accent hover:bg-accent-dark shadow-sm"
                  >
                    {loading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <>
                        Send reset link
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </motion.button>
                </form>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Bottom Switch Link */}
        <div className="text-center mt-6">
          <p className="text-sm text-foreground-secondary">
            Remember your password?{' '}
            <Link to={authPagePath('login',params)} className="text-accent hover:text-accent-dark font-semibold transition-colors">
              Sign in
            </Link>
          </p>
        </div>
    </>
  )
}
