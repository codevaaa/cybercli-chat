import { afterEach, expect, it, vi } from 'vitest'
import { desktopAuthStorage } from './desktopAuthStorage'
import { authCallbackUrl, authPagePath } from './authFlow.js'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
  sessionStorage.clear()
})

const challenge = 'Q'.repeat(43)
const relayKey = '_'.repeat(43)
const search = '?redirect=codic&challenge=' + challenge
it.each(['login', 'signup'])('isolates the relay fragment before %s and only consumes it for the original challenge', page => {
  window.history.replaceState({ test: true }, '', '/auth/' + page + search + '#codic_relay=' + relayKey)
  desktopAuthStorage(window.location, localStorage)
  expect(window.location.hash).toBe('')
  expect(window.history.state).toEqual({ test: true })
  expect(authCallbackUrl(window.location.origin, window.location.search)).not.toContain(relayKey)
  expect(authPagePath('signup', window.location.search)).not.toContain(relayKey)
  expect(JSON.stringify(localStorage)).not.toContain(relayKey)
  expect(JSON.stringify(sessionStorage)).toContain(relayKey)
  const returned = desktopAuthStorage({ pathname: '/auth/callback', search }, localStorage)!
  expect(returned.takeRelayKey('B'.repeat(43))).toBeNull()
  expect(returned.takeRelayKey(challenge)).toBe(relayKey)
  expect(returned.takeRelayKey(challenge)).toBeNull()
  expect(JSON.stringify(sessionStorage)).not.toContain(relayKey)
})

it.each(['&codic_relay=' + relayKey, '#codic_relay=bad', '#codic_relay=' + relayKey + '&codic_relay=' + relayKey])(
  'scrubs and rejects malformed or query-string relay values', suffix => {
    window.history.replaceState(null, '', '/auth/login' + search + suffix)
    const flow = desktopAuthStorage(window.location, localStorage)!
    expect(window.location.href).not.toContain('codic_relay')
    expect(flow.takeRelayKey(challenge)).toBeNull()
  })

it('expires the relay after 15 minutes across navigation', () => {
  vi.useFakeTimers()
  window.history.replaceState(null, '', '/auth/login' + search + '#codic_relay=' + relayKey)
  desktopAuthStorage(window.location, localStorage)
  vi.advanceTimersByTime(900_000)
  expect(JSON.stringify(sessionStorage)).not.toContain(relayKey)
  const returned = desktopAuthStorage({ pathname: '/auth/callback', search }, localStorage)!
  expect(returned.takeRelayKey(challenge)).toBeNull()
  expect(JSON.stringify(sessionStorage)).not.toContain(relayKey)
})

it('still strips the secret when the browser refuses tab storage', () => {
  window.history.replaceState(null, '', '/auth/login' + search + '#codic_relay=' + relayKey)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('disabled') })
  const flow = desktopAuthStorage(window.location, localStorage)!
  expect(window.location.href).not.toContain(relayKey)
  expect(flow.takeRelayKey(challenge)).toBeNull()
})
it('recognizes a callback opened in another browser before the SDK consumes the proof', () => {
  const search = '?redirect=codic&challenge='+'x'.repeat(43)+'&code=test'
  const location = {pathname:'/auth/callback', search}
  const first = desktopAuthStorage(location,localStorage)!
  expect(first.missingProof).toBe(true)
  const key=first.storageKey+'-code-verifier'
  first.storage.setItem(key,'local-proof')
  const original = desktopAuthStorage(location,localStorage)!
  expect(desktopAuthStorage(location,sessionStorage)!.missingProof).toBe(true)
  original.storage.removeItem(key)
  expect(original.missingProof).toBe(false)
  expect(desktopAuthStorage(location,localStorage)!.missingProof).toBe(true)
  expect(desktopAuthStorage({...location,search:search.split('&code')[0]},localStorage)!.missingProof).toBe(false)
})
it('keeps the web account independent of desktop refresh and PKCE', () => {
  const create = (letter = 'a') => desktopAuthStorage({pathname:'/auth/login',search:'?redirect=codic&challenge='+letter.repeat(43)},localStorage)!
  expect(desktopAuthStorage({pathname:'/chat',search:''},localStorage)).toBeNull()
  expect(desktopAuthStorage({pathname:'/auth/login',search:'?redirect=codic'},localStorage)).toBeNull()
  const flow = create()
  const verifier = flow.storageKey + '-code-verifier'
  localStorage.setItem('auth-storage','original')
  flow.storage.setItem('auth-storage','desktop')
  flow.storage.setItem(verifier,'challenge-secret')
  expect(create().storage.getItem(verifier)).toBe('challenge-secret')
  expect(create('b').storage.getItem(verifier)).toBeNull()
  expect(create().storage.getItem('auth-storage')).toBeNull()
  expect(flow.storage.getItem('auth-storage')).toBe('desktop')
  flow.storage.removeItem(verifier)
  expect(create().storage.getItem(verifier)).toBeNull()
  flow.clear()
  expect(flow.storage.getItem('auth-storage')).toBeNull()
  expect(localStorage.getItem('auth-storage')).toBe('original')
  localStorage.removeItem('auth-storage')
})
