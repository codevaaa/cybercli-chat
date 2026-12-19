// A desktop sign-in owns a new session. Only its PKCE verifier needs to
// survive leaving this page for OAuth or opening a confirmation email.
export function desktopAuthStorage(location, persistent) {
  if (!location?.pathname.startsWith('/auth/')) return null
  const params = new URLSearchParams(location.search)
  const challenge = params.get('challenge')
  if (params.get('redirect') !== 'codic' || !/^[a-zA-Z0-9_-]{43}$/.test(challenge || '')) return null
  const storageKey = 'codic-transfer-' + challenge
  const verifier = storageKey + '-code-verifier'
  const memory = new Map()
  const storage = {
    getItem(key) {
      if (key !== verifier) return memory.get(key) ?? null
      try {
        const entry = JSON.parse(persistent.getItem(key))
        if (entry?.until > Date.now()) return entry.value
      } catch { /* Discard an unreadable verifier. */ }
      persistent.removeItem(key)
      return null
    },
    setItem(key, value) {
      if (key === verifier) persistent.setItem(key, JSON.stringify({ value, until: Date.now() + 3600000 }))
      else memory.set(key, value)
    },
    removeItem(key) {
      if (key === verifier) persistent.removeItem(key)
      else memory.delete(key)
    },
  }
  // Check before the identity SDK initializes and consumes the one-use proof.
  // A phone or another browser profile cannot complete the desktop exchange.
  const missingProof = location.pathname === '/auth/callback' && params.has('code') &&
    !storage.getItem(verifier)
  return { storageKey, storage, missingProof, clear: () => memory.clear() }
}

export const transfer = typeof window === 'undefined' ? null : desktopAuthStorage(window.location, window.localStorage)
