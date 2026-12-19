import { createHash, randomBytes } from 'node:crypto'

export const website = 'https://www.cybermindcli.info'
const verifierLifetime = 15 * 60_000
const opaque = /^[A-Za-z0-9_-]{43}$/

type Intent = 'login' | 'signup'
export type CodicDeviceInfo = { deviceId: string; platform: string; appVersion: string; displayName: string }
export interface SignInStore {
  read(): { verifier: string; created: number; intent?: Intent } | null
  write(verifier: string, intent: Intent): void
  clear(): void
  device?(): CodicDeviceInfo
}

/** Keep the verifier off the website and out of the renderer. A late callback
 * from an earlier browser tab must not destroy the active sign-in request. */
export function createSignIn(store: SignInStore, apiBase: string, request = fetch) {
  const current = () => {
    const saved = store.read()
    if (!saved) return null
    const age = Date.now() - saved.created
    if (opaque.test(saved.verifier) && age >= -5000 && age < verifierLifetime) return saved
    store.clear()
    return null
  }
  const login = (intent: 'login' | 'signup' = 'login') => {
    if (intent !== 'login' && intent !== 'signup') throw new Error('Invalid sign-in action.')
    const verifier = current()?.verifier ?? randomBytes(32).toString('base64url')
    store.write(verifier, intent)
    const url = new URL('/auth/' + intent, website)
    url.searchParams.set('redirect', 'codic')
    url.searchParams.set('challenge', createHash('sha256').update(verifier).digest('base64url'))
    url.hash = 'codic_relay=' + createHash('sha256').update('codic-relay-v1:' + verifier).digest('base64url')
    return url.href
  }
  const redeem = async (ticket: unknown) => {
    if (typeof ticket !== 'string' || !opaque.test(ticket)) throw new Error('Invalid sign-in link. Start sign-in from Codic.')
    const verifier = current()?.verifier
    if (!verifier) throw new Error('Your sign-in request expired. Start sign-in again from Codic.')
    const response = await request(apiBase + '/codic/auth-handoffs/redeem', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticket, verifier, device: store.device?.() }), signal: AbortSignal.timeout(30_000),
      cache: 'no-store', redirect: 'error',
    })
    if (response.status === 404) throw new Error('This server does not have Codic sign-in enabled yet.')
    if (response.status === 410) throw new Error('The sign-in link expired. Reopen your browser to get a new one.')
    if (!response.ok) throw new Error('The link could not be verified. Reopen your browser from Codic.')
    const { session } = await response.json() as { session?: { access_token?: string; refresh_token?: string } }
    if (typeof session?.access_token !== 'string' || !session.access_token.trim() ||
      typeof session.refresh_token !== 'string' || !session.refresh_token.trim()) throw new Error('Codeva returned an invalid session.')
    // Verify the account before Supabase persists credentials or notifies subscribers.
    const sync = await request(apiBase + '/auth/sync', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + session.access_token },
      body: JSON.stringify({ platform: 'codic' }), cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(20_000),
    })
    if (!sync.ok || (await sync.json() as { banned?: boolean }).banned !== false) {
      throw new Error('Codeva could not verify this account. Start sign-in again.')
    }
    if (current()?.verifier !== verifier) throw new Error('This sign-in request was canceled.')
    store.clear()
    return { access_token: session.access_token, refresh_token: session.refresh_token }
  }
  // Expose only display metadata through IPC, never the verifier.
  const details = () => {
    const record = current()
    return record ? {intent:record.intent ?? 'login', expiresAt:record.created + verifierLifetime,
      code:createHash('sha256').update(record.verifier).digest('base64url').slice(0,8)} : null
  }

  const post = (path: string, body: object, signal: AbortSignal) =>
    request(apiBase + '/codic/auth-handoffs/' + path, {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body),
      cache:'no-store', redirect:'error', signal,
    })

  // The verifier never reaches the renderer. Stop when the attempt changes,
  // when an older API doesn't offer pickup, or when the request has expired.
  function watch(receive: (ticket:string) => void) {
    const verifier = current()?.verifier
    const abort = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      if (!verifier || abort.signal.aborted) return
      let delay = 4000
      try {
        if (current()?.verifier !== verifier) return
        const response = await post('pickup',{verifier},AbortSignal.any([abort.signal,AbortSignal.timeout(8000)]))
        if ([404,405,410].includes(response.status)) return
        if (response.status === 200) {
          const {ticket} = await response.json() as {ticket?:string}
          if (typeof ticket === 'string' && opaque.test(ticket) && !abort.signal.aborted && current()?.verifier === verifier) {
            receive(ticket)
            return
          }
        } else if (response.status === 429) delay = 30000
        else if (!response.ok) delay = 10000
      } catch { delay = 10000 }
      if (!abort.signal.aborted) timer = setTimeout(poll, delay)
    }
    if (verifier) timer = setTimeout(poll, 3500)
    return () => { clearTimeout(timer); abort.abort() }
  }

  // Capture the verifier before one-use redemption. Only call this closure
  // after the matching account has been read back from encrypted storage.
  function receipt(ticket:unknown) {
    const verifier = current()?.verifier
    return async () => {
      if (!verifier || typeof ticket !== 'string' || !opaque.test(ticket)) return
      for (let i=0;i<3;i++) {
        try {
          const response = await post('ack',{verifier,ticket},AbortSignal.timeout(5000))
          if (response.status < 500) return
        } catch { /* The desktop session is already saved. */ }
        if (i<2) await new Promise(resolve=>setTimeout(resolve,1000*(i+1)))
      }
    }
  }
  return { login, redeem, details, watch, receipt, pending: () => current() !== null, cancel: () => store.clear() }
}
