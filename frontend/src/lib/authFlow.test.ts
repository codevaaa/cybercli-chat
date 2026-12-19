import { test, expect, vi } from 'vitest'
import { authCallbackUrl, authDestination, authPagePath, authFlowQuery, safeAuthNext, resolveAuthSession, checkAuthAvailability, authErrorMessage, codicAuthCallbackUrl } from './authFlow.js'

test('login, signup and email links preserve the extension handoff through one callback', () => {
  const params = new URLSearchParams('from=extension')
  for (const action of ['login', 'signup']) {
    const callback = new URL(authCallbackUrl('https://www.cybermindcli.info', params, action))
    expect(callback.pathname).toBe('/auth/callback'); expect(callback.searchParams.get('from')).toBe('extension')
    expect(callback.searchParams.get('action')).toBe(action)
  }
  expect(authDestination(params)).toBe('/auth/extension')
  expect(authPagePath('signup', params)).toBe('/auth/signup?from=extension')
})
test('callback destinations reject external paths and invalid native ports; editor state survives', () => {
  for (const value of ['https://evil.test', '//evil.test', '/\\evil', '/auth/login', '/\nchat', null]) expect(safeAuthNext(value)).toBe('/chat')
  expect(safeAuthNext('/projects?open=one')).toBe('/projects?open=one')
  expect(() => authFlowQuery('redirect=cli&port=1')).toThrow(/port/)
  expect(authFlowQuery('redirect=cli&port=32123').get('port')).toBe('32123')
  expect(authFlowQuery('redirect=desktop').get('redirect')).toBe('desktop')
  const codicQuery = authFlowQuery(`redirect=codic&challenge=${'a'.repeat(43)}`)
  expect(codicQuery.get('redirect')).toBe('codic')
  expect(codicQuery.get('challenge')).toBe('a'.repeat(43))
  expect(() => authFlowQuery('redirect=codic&challenge=bad')).toThrow(/Codic/)
  for (const port of ['0','01024','1023','65536','12345@other.test','42/../x','']) {
    expect(() => authFlowQuery(codicQuery+'&port='+port)).toThrow(/port/)
  }
  expect(authPagePath('signup',codicQuery+'&port=45201')).toContain('port=45201')
  expect(authCallbackUrl('https://example.test',codicQuery+'&port=45201')).toContain('port=45201')
  expect(authFlowQuery(`redirect=ide&port=32123&state=${'a'.repeat(43)}`).get('state')).toBe('a'.repeat(43))
})
test('Codic website callback returns only a validated, opaque desktop ticket', () => {
  expect(codicAuthCallbackUrl('a'.repeat(43))).toBe(`codic://auth/callback?ticket=${'a'.repeat(43)}`)
  expect(() => codicAuthCallbackUrl('short')).toThrow(/Codic sign-in handoff/)
  const oauthCallback = new URL(authCallbackUrl('https://www.cybermindcli.info', `redirect=codic&challenge=${'b'.repeat(43)}`))
  expect(oauthCallback.origin).toBe('https://cybermindcli.info')
  expect(authCallbackUrl('http://localhost:5173', '', 'signup')).toBe('http://localhost:5173/auth/callback?action=signup')
  expect(oauthCallback.searchParams.get('redirect')).toBe('codic')
  expect(oauthCallback.searchParams.get('challenge')).toBe('b'.repeat(43))
})
test('editor signup, verification and callback keep the one-use redirect state end to end', () => {
  const start = new URLSearchParams({ redirect: 'ide', port: '32123', state: 'a'.repeat(43) })
  const signup = new URLSearchParams(authPagePath('signup', start).split('?')[1])
  const verification = new URLSearchParams(authPagePath('verify-email', signup).split('?')[1])
  expect(verification.get('redirect')).toBe('ide')
  expect(verification.get('port')).toBe('32123')
  expect(verification.get('state')).toBe('a'.repeat(43))
  const callback = new URL(authCallbackUrl('https://cybermindcli.info', verification, 'signup'))
  expect(callback.searchParams.get('action')).toBe('signup')
  expect(callback.searchParams.get('redirect')).toBe('ide')
  expect(callback.searchParams.get('port')).toBe('32123')
  expect(callback.searchParams.get('state')).toBe('a'.repeat(43))
})
test('SDK-consumed OAuth codes are not exchanged twice', async () => {
  const session = { access_token: 'fixture' }, exchange = vi.fn()
  const client = { auth: { getSession: async () => ({ data: { session } }), exchangeCodeForSession: exchange } }
  expect(await resolveAuthSession(client, 'https://www.cybermindcli.info/auth/callback?code=already-consumed')).toBe(session)
  expect(exchange).not.toHaveBeenCalled()
})

test('a completed OAuth exchange cannot restore a stale session after sign-out', async () => {
  const exchange = vi.fn()
    .mockResolvedValueOnce({ data: { session: { access_token: 'first' } } })
    .mockResolvedValueOnce({ error: new Error('Code already used.') })
  const client = { auth: { getSession: async () => ({ data: { session: null } }), exchangeCodeForSession: exchange } }
  const href = 'https://example.test/auth/callback?code=redeemed'
  await expect(resolveAuthSession(client, href)).resolves.toHaveProperty('access_token', 'first')
  await expect(resolveAuthSession(client, href)).rejects.toThrow(/expired/)
  expect(exchange).toHaveBeenCalledTimes(2)
})
test('concurrent callback renders share the one-time code exchange and propagate real errors', async () => {
  const session = { access_token: 'fixture' }, exchange = vi.fn(async () => ({ data: { session } }))
  const client = { auth: { getSession: async () => ({ data: { session: null } }), exchangeCodeForSession: exchange } }
  const href = 'https://www.cybermindcli.info/auth/callback?code=one-time-fixture'
  const result = await Promise.all([resolveAuthSession(client, href), resolveAuthSession(client, href)])
  expect(result[0]).toBe(session); expect(exchange).toHaveBeenCalledOnce()
  await expect(resolveAuthSession(client, 'https://www.cybermindcli.info/auth/callback#error_description=Access+denied')).rejects.toThrow(/Access denied/)
  await expect(resolveAuthSession(client, 'https://www.cybermindcli.info/auth/callback')).rejects.toThrow(/start sign-in/)
  expect(authErrorMessage('network failed')).toMatch(/restored/)
  expect(authErrorMessage('provider is not enabled')).toMatch(/not enabled/)
  expect(authErrorMessage('code verifier missing')).toMatch(/expired/)
})
test('auth outage preflight blocks dead-domain navigation and tolerates the older API revision', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ready: false, message: 'Restore authentication project' }), { status: 503 })))
  await expect(checkAuthAvailability('https://api.example.test')).rejects.toThrow(/Restore/)
  vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })))
  await expect(checkAuthAvailability('https://api.example.test')).resolves.toBeUndefined()
  vi.unstubAllGlobals()
})

test('Codic recovery preserves the challenge through the return to login and strips recovery tokens', () => {
  const challenge = 'k'.repeat(43)
  let params = new URLSearchParams('redirect=codic&challenge='+challenge+'&type=recovery&code=once&access_token=secret')
  for(const page of ['forgot-password','reset-password','login','signup','verify-email','callback']){
    const path = authPagePath(page,params)
    expect(path).toBe('/auth/'+page+'?redirect=codic&challenge='+challenge)
    params = new URL(path,'https://example.test').searchParams
  }
  expect(authPagePath('reset-password','next=/codic/account')).toBe('/auth/reset-password?next=%2Fcodic%2Faccount')
  expect(()=>authPagePath('reset-password','redirect=codic&challenge=invalid')).toThrow()
})
