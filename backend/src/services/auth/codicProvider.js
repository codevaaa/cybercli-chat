import { createClient } from '@supabase/supabase-js'

const expiredSessions = new Set([
  'refresh_token_not_found', 'refresh_token_already_used', 'session_not_found', 'session_expired',
])

// Never attach a desktop session to the shared Supabase admin client.
export async function rotateCodicProviderSession(token) {
  const client = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  })
  const { data, error } = await client.auth.refreshSession({ refresh_token: token })
  if (error && [400, 401, 403].includes(error.status)) {
    if (expiredSessions.has(error.code)) return { expiredCode: error.code }
    if (['user_banned', 'user_not_found'].includes(error.code)) return null
  }
  if (error || !data?.session) throw new Error('Session renewal unavailable.')
  return data.session
}
