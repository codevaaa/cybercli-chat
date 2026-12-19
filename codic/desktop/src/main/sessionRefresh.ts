import type { CodicDeviceInfo } from './signIn.js'

type Stored = Record<string, unknown>
type SessionStore = {
  read(): Stored | null
  write(session: Stored): void
  invalidate(recoverDraft: boolean): void
  apiBase: string
  device(): CodicDeviceInfo
}

const unavailable = 'Cannot renew your Codeva session right now. Check your connection and retry.'
const expired = 'Your Codeva session expired. Sign in again.'

// The main process owns rotation for every window, scheduled task and app-server call.
// Never replay a user request, overwrite a newer login or clear storage on network errors.
export function createSessionRefresh(store: SessionStore) {
  let pending: { token: string; result: Promise<string> } | undefined

  async function rotate(session: Stored, token: string) {
    const response = await fetch(store.apiBase.replace(/\/+$/, '') + '/codic/session/refresh', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
      headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
      body: JSON.stringify({ device: store.device(), refresh_token: token }),
    }).catch(() => null)
    const body = await response?.json().catch(() => null)
    const current = store.read()
    if (current?.refresh_token !== token || current.access_token !== session.access_token) {
      throw new Error('Account changed. Retry from your active account.')
    }
    if (!response?.ok) {
      if (response && [400, 401, 403].includes(response.status) &&
        ['codic_device_revoked', 'refresh_token_not_found', 'refresh_token_already_used', 'session_not_found', 'session_expired', 'user_banned', 'user_not_found'].includes(body?.error_code)) {
        store.invalidate(['session_expired', 'session_not_found', 'refresh_token_not_found', 'refresh_token_already_used'].includes(body.error_code))
        throw new Error(expired)
      }
      if (typeof session.expires_at === 'number' && session.expires_at > Date.now()/1000 + 5) return session.access_token as string
      throw new Error(unavailable)
    }
    const user = session.user as { id?: string } | undefined
    if (typeof body?.access_token !== 'string' || !body.access_token || typeof body.refresh_token !== 'string' ||
      !body.refresh_token || !Number.isSafeInteger(body.expires_in) || body.expires_in <= 0 ||
      !user?.id || body.user?.id !== user.id) throw new Error(unavailable)
    store.write({ ...session, access_token: body.access_token, refresh_token: body.refresh_token,
      expires_in: body.expires_in, expires_at: Math.floor(Date.now()/1000) + body.expires_in })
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
