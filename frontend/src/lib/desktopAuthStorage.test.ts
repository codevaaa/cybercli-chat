import { expect, it } from 'vitest'
import { desktopAuthStorage } from './desktopAuthStorage'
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
