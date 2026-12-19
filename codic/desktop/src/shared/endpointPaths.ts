export function normalizedBase(value: string) {
  let url: URL
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value.trim())) throw new Error('Enter a complete API base URL, including HTTPS or HTTP for localhost.')
  try { url = new URL(value) } catch { throw new Error('Enter a complete API base URL.') }
  const local = ['localhost','127.0.0.1','[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) throw new Error('Use HTTPS or a local loopback URL.')
  if (url.username || url.password || url.href.includes('?') || url.href.includes('#') || url.href.length > 1000 || /[\\\r\n]/.test(value)) {
    throw new Error('Remove credentials, query parameters and fragments from the URL.')
  }
  // Only collapse duplicate version segments at the end. Keep tenant and proxy prefixes.
  const base = url.href.replace(/\/+$/, '')
  if (/\/(?:chat\/completions|models)$/.test(url.pathname.replace(/\/+$/, ''))) {
    throw new Error('Enter the API base URL only. Codic adds the models and chat paths.')
  }
  return base.replace(/(?:\/v1){2,}$/, '/v1')
}

export function discoveryPath(base: string) {
  return base === 'https://api.cantrustai.xyz/v1' ? 'agent/models' : 'models'
}

export const chatPath = 'chat/completions'

export function endpointPreview(value: string) {
  try {
    const base = normalizedBase(value)
    const path = discoveryPath(base)
    return { base, models: base + '/' + path, chat: base + '/' + chatPath, publicCatalog: path === 'agent/models' }
  } catch { return null }
}
