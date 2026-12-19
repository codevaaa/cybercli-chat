const secretFormat = /^[a-zA-Z0-9_-]{43}$/
const relayLifetime = 15 * 60_000

function expireRelay(key) {
  try {
    const entry = JSON.parse(window.sessionStorage.getItem(key))
    if (entry?.until <= Date.now()) window.sessionStorage.removeItem(key)
  } catch { /* Storage may have been disabled after launch. */ }
}

// This module runs before Supabase initializes. Keep the optional relay key
// out of the router, the OAuth return URL and the persistent PKCE storage.
function captureRelay(location, params) {
  const fragment = new URLSearchParams(location.hash?.slice(1))
  const values = fragment.getAll('codic_relay')
  if (!values.length && !params.has('codic_relay')) return
  fragment.delete('codic_relay')
  params.delete('codic_relay')
  const search = params.size ? '?' + params : ''
  const hash = fragment.size ? '#' + fragment : ''
  window.history.replaceState(window.history.state, '', location.pathname + search + hash)
  if (['/auth/login', '/auth/signup'].includes(location.pathname) &&
      values.length === 1 && secretFormat.test(values[0])) return values[0]
}

// A desktop sign-in owns a new session. Its PKCE verifier can survive
// opening a confirmation email in another tab. The relay key cannot.
export function desktopAuthStorage(location, persistent) {
  if (!location?.pathname.startsWith('/auth/')) return null
  const params = new URLSearchParams(location.search)
  const relayKey = captureRelay(location, params)
  const challenge = params.get('challenge')
  if (params.get('redirect') !== 'codic' || !secretFormat.test(challenge || '')) return null
  const storageKey = 'codic-transfer-' + challenge
  const verifier = storageKey + '-code-verifier'
  const relay = storageKey + '-relay'
  try {
    // Returning from OAuth replaces the document and its cleanup timer.
    const tab = window.sessionStorage
    if (relayKey) tab.setItem(relay, JSON.stringify({ value: relayKey, until: Date.now() + relayLifetime }))
    const remaining = JSON.parse(tab.getItem(relay))?.until - Date.now()
    if (remaining > 0) window.setTimeout(expireRelay, remaining, relay)
    else if (tab.getItem(relay)) tab.removeItem(relay)
  } catch { /* Browser storage may be disabled. Keep the original return paths. */ }
  const takeRelayKey = (requestChallenge) => {
    if (requestChallenge !== challenge) return null
    try {
      const raw = window.sessionStorage.getItem(relay)
      window.sessionStorage.removeItem(relay)
      const entry = JSON.parse(raw)
      if (entry?.until > Date.now() && typeof entry.value === 'string' && secretFormat.test(entry.value)) return entry.value
    } catch { /* Treat unavailable or corrupt storage like an older app. */ }
    return null
  }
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
  return { storageKey, storage, missingProof, takeRelayKey, clear: () => memory.clear() }
}

export const transfer = typeof window === 'undefined' ? null : desktopAuthStorage(window.location, window.localStorage)
