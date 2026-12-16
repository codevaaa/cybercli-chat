import { useQuery } from '@tanstack/react-query'
import { authApiBase } from './authSession.js'

// Bind each request to its owner. A pending save must never inherit a later account's token.
export async function codicRequest(path, { session, signal, body, method } = {}) {
  const headers = {}
  if (session?.access_token) headers.Authorization = 'Bearer ' + session.access_token
  else if (!path.startsWith('/coder/profiles/')) throw new Error('Sign in again to access your account.')
  if (body) headers['Content-Type'] = 'application/json'
  const timeout = AbortSignal.timeout(20_000)
  const response = await fetch(authApiBase() + path, {
    method: method==='DELETE' ? 'DELETE' : body ? 'PUT' : 'GET', headers, cache: 'no-store', credentials: 'omit', redirect: 'error',
    body: body ? JSON.stringify(body) : undefined,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data) {
    const message = [400, 409].includes(response.status) && typeof data?.error === 'string'
      ? data.error : 'Could not load the latest information.'
    throw Object.assign(new Error(message), { status: response.status })
  }
  return data
}

export const accountKey = (session, path) => ['codic', session?.user?.id || 'public', path]
export function useCodicData(session, path, { refresh = false } = {}) {
  return useQuery({
    queryKey: accountKey(session, path),
    queryFn: ({ signal }) => codicRequest(path, { session, signal }),
    retry: false, gcTime: 0, staleTime: 0, networkMode: 'always',
    refetchOnWindowFocus: true,
    refetchInterval: refresh ? 60_000 : false,
  })
}

export async function avatarPreview(file) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || !file.size || file.size > 5 * 1024 * 1024) {
    throw new Error('Choose a PNG, JPEG or WebP photo up to 5 MB.')
  }
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('This photo could not be opened.') })
  try {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 96
    const context = canvas.getContext('2d')
    const edge = Math.min(bitmap.width, bitmap.height)
    if (!context || !edge) throw new Error('Unable to resize this photo.')
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, (bitmap.width - edge) / 2, (bitmap.height - edge) / 2, edge, edge, 0, 0, 96, 96)
    return canvas.toDataURL('image/png')
  } finally { bitmap.close() }
}
