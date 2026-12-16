type Stored = Record<string, unknown>
type SessionStore = {
  read(): Stored | null
  write(session: Stored): void
  invalidate(): void
  url: string
  publicKey: string
}

const unavailable = 'Cannot renew your Codeva session right now. Check your connection and retry.'
const expired = 'Your Codeva session expired. Sign in again.'

// The main process owns rotation for every window, scheduled task and app-server call.
// Never replay a user request, overwrite a newer login or clear storage on network errors.
export function createSessionRefresh(store: SessionStore) {
  let pending: { token: string; result: Promise<string> } | undefined

  async function rotate(session: Stored, token: string) {
    if (!store.url || !store.publicKey) throw new Error(unavailable)
    const response = await fetch(store.url.replace(/\/+$/, '') + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { apikey: store.publicKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: token }),
    }).catch(() => null)
    const body = await response?.json().catch(() => null)
    const current = store.read()
    if (current?.refresh_token !== token || current.access_token !== session.access_token) {
      throw new Error('Account changed. Retry from your active account.')
    }
    if (!response?.ok) {
      if (response && [400, 401, 403].includes(response.status) &&
        ['refresh_token_not_found', 'refresh_token_already_used', 'session_not_found', 'session_expired', 'user_banned', 'user_not_found'].includes(body?.error_code)) {
        store.invalidate()
        throw new Error(expired)
      }
      if (typeof session.expires_at === 'number' && session.expires_at > Date.now()/1000 + 5) return session.access_token as string
      throw new Error(unavailable)
    }
    const user = session.user as { id?: string } | undefined
    if (typeof body?.access_token !== 'string' || !body.access_token || typeof body.refresh_token !== 'string' ||
      !body.refresh_token || !Number.isSafeInteger(body.expires_in) || body.expires_in <= 0 ||
      !user?.id || body.user?.id !== user.id) throw new Error(unavailable)
    store.write({ ...session, ...body, expires_at: Math.floor(Date.now()/1000) + body.expires_in })
    return body.access_token as string
  }

  return async (): Promise<string | null> => {
    const session = store.read()
    if (!session || typeof session.access_token !== 'string') return null
    if (typeof session.expires_at === 'number' && session.expires_at > Date.now()/1000 + 90) return session.access_token
    const token = session.refresh_token
    if (typeof token !== 'string' || !token) throw new Error(expired)
    if (pending?.token === token) return pending.result
    const result = rotate(session, token).finally(() => {
      if (pending?.result === result) pending = undefined
    })
    pending = { token, result }
    return result
  }
}
