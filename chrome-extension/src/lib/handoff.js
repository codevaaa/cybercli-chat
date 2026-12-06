// PKCE-style sign-in handoff shared with the Codic desktop flow
// (POST /codic/auth-handoffs issues a one-use ticket, /redeem exchanges it).
const TRUSTED_ORIGINS = ['https://cybermindcli.info', 'https://www.cybermindcli.info']
const base64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

export async function createPkcePair(random = crypto) {
  const verifier = base64url(random.getRandomValues(new Uint8Array(32)))
  const digest = new Uint8Array(await random.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))
  return { verifier, challenge: base64url(digest) }
}

export function handoffUrl(siteUrl, challenge, extensionId) {
  const url = new URL('/auth/login', siteUrl)
  url.searchParams.set('from', 'extension')
  url.searchParams.set('redirect', 'extension')
  url.searchParams.set('challenge', challenge)
  url.searchParams.set('extension_id', extensionId)
  return url.toString()
}

export function isTrustedOrigin(origin) { return TRUSTED_ORIGINS.includes(origin) }

export const isTicket = value => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value)

export async function redeemTicket({ apiBase, ticket, verifier, request = fetch }) {
  if (!isTicket(ticket)) throw new Error('The sign-in ticket is invalid. Start sign-in again.')
  const response = await request(`${apiBase}/codic/auth-handoffs/redeem`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ticket, verifier }), signal: AbortSignal.timeout(15000),
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(typeof body.error === 'string' ? body.error : 'Sign-in could not be completed. Start again.')
  const session = body.session
  if (typeof session?.access_token !== 'string' || typeof session?.refresh_token !== 'string') throw new Error('Sign-in could not be completed. Start again.')
  return { token: session.access_token, refreshToken: session.refresh_token }
}
