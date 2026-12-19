import { expect, it } from 'vitest'
import { desktopAuthStorage } from './desktopAuthStorage'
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
