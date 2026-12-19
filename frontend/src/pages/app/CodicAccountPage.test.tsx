import React, { act } from 'react'
import { createRoot, Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { avatarPreview, codicRequest } from '../../lib/codicAccount'
import ProtectedRoute from '../../components/auth/ProtectedRoute'
import CodicAccountPage from './CodicAccountPage'
import { CodicPublicProfile } from './CodicProfile'

const auth = vi.hoisted(() => ({ loading: false, accountReady: true, user: { id: 'member' }, session: { user: { id: 'member' }, access_token: 'session-fixture' }, signOut: vi.fn() }))
vi.mock('../../stores/authStore.js', () => ({ useAuthStore: () => auth }))
const profile = { name: 'Avery Cole', username: 'avery_c', avatar: '', revision: 2, isPublic: false }
const day = { date: '2026-10-08', requests: 3, inputTokens: 1200, outputTokens: 200 }
const report = {
  scope: 'account', days: 30, through: day.date, totals: day, daily: [day],
  byModel: [{ model: 'Test model', provider: 'Example', requests: 3, tokens: 1400 }],
  providerDays: [{ provider: 'Example', date: day.date, tokens: 1400, requests: 3 }],
}
const payload = (url: string) => {
  if (url.endsWith('/profile')) return Response.json({ profile })
  if (url.endsWith('/devices')) return Response.json({ devices: [{ device_id: 'one', display_name: 'Workspace PC', app_version: '0.2.0', last_seen_at: day.date }] })
  if (url.endsWith('/account')) return Response.json({ user: { plan: 'free' }, limits: { monthlyTokens: { used: 1400, limit: 10000, resetsAt: '2026-11-01' } } })
  if (url.endsWith('scope=codic')) return Response.json({ ...report, scope: 'codic', totals: { requests: 0, inputTokens: 0, outputTokens: 0 }, daily: [], byModel: [], providerDays: [] })
  return Response.json(report)
}

let root: Root, host: HTMLDivElement, client: QueryClient

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  client = new QueryClient()
  vi.stubGlobal('fetch', vi.fn(async url => payload(url)))
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})

afterEach(async () => {
  await act(async () => root.unmount())
  client.clear()
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
  host.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function Redirect() {
  return <p>{useLocation().search}</p>
}

async function render(path = '/codic/account') {
  await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/auth/login" element={<Redirect />} />
      <Route path="/codic/account" element={<ProtectedRoute returnTo="/codic/account"><CodicAccountPage /></ProtectedRoute>} />
      <Route path="/codic/u/:username" element={<CodicPublicProfile />} />
    </Routes>
  </MemoryRouter></QueryClientProvider>))
  await settle()
}

const settle = async () => act(async () => { await new Promise(resolve => setTimeout(resolve, 15)) })
async function click(name: string) {
  const button = [...host.querySelectorAll('button')].find(b => (b.ariaLabel || b.textContent.trim()) === name)
  if (!button) throw new Error('Button missing ' + name)
  await act(async () => button.click())
  await settle()
}

it('routes a guest through login and back to the exact account page without loading private data', async () => {
  const current = auth.user
  try {
    auth.user = null
    await render()
    expect(host.textContent).toContain('?next=%2Fcodic%2Faccount')
    expect(fetch).not.toHaveBeenCalled()
  } finally { auth.user = current }
})

it('uses the signed-in session, displays quota and devices, and switches grouping, dates and source', async () => {
  await render()
  expect(fetch).toHaveBeenCalledTimes(4)
  for (const [, options] of vi.mocked(fetch).mock.calls) {
    expect(options).toMatchObject({ cache: 'no-store', headers: { Authorization: 'Bearer session-fixture' } })
  }
  expect(host.textContent).toContain('1,400 of 10,000 tokens used')
  expect(host.textContent).toContain('Workspace PC')
  expect(host.textContent).toContain('Test model')
  expect(host.querySelectorAll('.cd-bars > div')).toHaveLength(30)
  await click('Provider')
  expect(host.querySelector('tbody').textContent).toContain('Example')
  await click('Day')
  expect(host.querySelector('tbody').textContent).toContain('Oct 8')
  await click('7 days')
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/coder/usage?days=7&scope=account'), expect.anything())
  await click('Codic')
  expect(fetch).toHaveBeenCalledWith(expect.stringContaining('/coder/usage?days=7&scope=codic'), expect.anything())
  expect(host.textContent).toContain('No requests recorded')
  expect(host.querySelector('table')).toBeNull()
  await click('Refresh usage')
  expect(fetch).toHaveBeenCalledTimes(8)
})

it('preserves the private default and saves the edited profile with its original revision', async () => {
  await render()
  await click('Edit profile')
  const toggle = host.querySelector<HTMLInputElement>('[role=switch]')
  expect(toggle.checked).toBe(false)
  await act(async () => toggle.click())
  const name = host.querySelector('input[aria-label="Name"]')
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(name, 'A. Cole')
    name.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const edited = { ...profile, isPublic: true, name: 'A. Cole' }
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ profile: { ...edited, revision: 3 } }))
  await click('Save changes')
  const [, options] = vi.mocked(fetch).mock.calls.at(-1)
  expect(options.method).toBe('PUT')
  expect(JSON.parse(String(options.body))).toEqual(edited)
  expect(host.querySelector('dialog')).toBeNull()
  expect(host.querySelector('a[href="/codic/u/avery_c"]')).toBeTruthy()
  expect(host.textContent).toContain('A. Cole')
})

it('keeps the editor open when another device saves first and offers an updated profile on reopen', async () => {
  await render()
  await click('Edit profile')
  vi.mocked(fetch)
    .mockResolvedValueOnce(Response.json({ error: 'Reopen the editor.' }, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ profile: { ...profile, name: 'New name', revision: 3 } }))
  await click('Save changes')
  expect(host.querySelector('[role=alert]').textContent).toContain('Reopen')
  await click('Close editor')
  await click('Edit profile')
  expect(host.querySelector<HTMLInputElement>('input[aria-label="Name"]').value).toBe('New name')
})

it('offers retry after errors and will not present unfiltered results as Codic usage', async () => {
  let offline = true
  vi.stubGlobal('fetch', vi.fn(async url => {
    if (!url.includes('usage?')) return payload(url)
    if (offline) return Response.json({ error: 'internal details' }, { status: 503 })
    return Response.json(report)
  }))
  await render()
  expect(host.textContent).toContain('Could not load usage')
  expect(host.textContent).not.toContain('internal details')
  offline = false
  await click('Retry')
  expect(host.textContent).toContain('Test model')
  await click('Codic')
  expect(host.textContent).toContain('does not support filtering')
  expect(host.textContent).not.toContain('Test model')
})

it('keeps requests for opted-in public profiles anonymous', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ profile }))
  await render('/codic/u/Avery_C')
  expect(fetch).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('/coder/profiles/avery_c'), expect.objectContaining({ headers: {}, credentials: 'omit' }))
  expect(host.textContent).toContain('Avery Cole')
  expect(host.textContent).not.toContain('Usage')
})

it('shows the same unavailable response for missing or private profiles', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({}, { status: 404 }))
  await render('/codic/u/unused')
  expect(host.textContent).toContain('Profile unavailable')
})

it('does not send a private request when signed out, and rejects unsupported photos', async () => {
  await expect(codicRequest('/coder/profile')).rejects.toThrow(/Sign in/)
  await expect(avatarPreview(new File(['photo'], 'x.svg', { type: 'image/svg+xml' }))).rejects.toThrow(/PNG/)
  expect(fetch).not.toHaveBeenCalled()
})

it('supports first-time setup, editing the username, changing and removing the photo', async () => {
  vi.stubGlobal('fetch', vi.fn(async url => url.endsWith('/profile') ?
    Response.json({ profile: { name: '', username: '', avatar: '', isPublic: false, revision: 0 } }) : payload(url)))
  await render()
  await click('Edit profile')
  expect(host.textContent).toContain('Set up your profile')
  const input = host.querySelector('input[aria-label="Username"]') as HTMLInputElement
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '@Some_Name')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect(input.value).toBe('some_name')
  const photo = host.querySelector('input[type=file]') as HTMLInputElement
  const pick = async type => {
    Object.defineProperty(photo, 'files', { configurable: true, value: [new File(['pixels'], 'profile', { type })] })
    await act(async () => photo.dispatchEvent(new Event('change', { bubbles: true })))
  }
  const show = vi.spyOn(photo, 'click').mockImplementation(() => {})
  await click('Choose photo')
  expect(show).toHaveBeenCalledOnce()
  await pick('application/pdf')
  expect(host.querySelector('[role=alert]').textContent).toContain('PNG')
  vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 96, height: 96, close: vi.fn() })))
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as any)
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,test')
  await pick('image/png')
  expect(host.querySelector('dialog img')).toBeTruthy()
  await click('Remove photo')
  expect(host.querySelector('dialog img')).toBeNull()
  await act(async () => host.querySelector('dialog').dispatchEvent(new Event('cancel', { cancelable: true })))
  expect(host.querySelector('dialog')).toBeNull()
})

it('recovers profile and device errors without losing account usage', async () => {
  let offline = true
  vi.stubGlobal('fetch', vi.fn(async url => offline && !url.includes('usage?') ?
    Response.json({}, { status: 503 }) : payload(url)))
  await render()
  expect(host.querySelectorAll('[role=alert]')).toHaveLength(3)
  expect(host.textContent).toContain('Test model')
  offline = false
  for (let i = 0; i < 3; i++) await click('Retry')
  expect(host.textContent).toContain('Workspace PC')
  expect(host.querySelector('[role=alert]')).toBeNull()
  const bar = host.querySelector('.cd-bars > div')
  await act(async () => bar.dispatchEvent(new Event('pointerdown', { bubbles: true })))
  expect(host.querySelector('figcaption').textContent).toContain('0 requests')
})

it('shows a sign-in recovery path instead of stale results when the session expires', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({}, { status: 401 })))
  await render()
  expect(host.textContent).toContain('session expired')
  expect(host.querySelector('aside')).toBeNull()
  await click('Sign out')
  expect(auth.signOut).toHaveBeenCalledOnce()
})

it('crops the photo into the desktop-compatible square and releases decoded pixels', async () => {
  const bitmap = { width: 240, height: 180, close: vi.fn() }
  vi.stubGlobal('createImageBitmap', vi.fn(async () => bitmap))
  const drawImage = vi.fn()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as any)
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,test')
  await expect(avatarPreview(new File(['photo'], 'x.png', { type: 'image/png' }))).resolves.toMatch(/^data:image\/png/)
  expect(drawImage).toHaveBeenCalledWith(bitmap, 30, 0, 180, 180, 0, 0, 96, 96)
  expect(bitmap.close).toHaveBeenCalledOnce()
})

it('renames and removes a registration, and cancels pending desktop links',async()=>{
  let name='Studio'
  let pending=1
  vi.stubGlobal('fetch', vi.fn(async (url,options) => {
    if(url.endsWith('/devices')) return Response.json({devices:name?[{device_id:'device-1',display_name:name}]:[]})
    if(url.endsWith('/devices/device-1')){
      name=options.method==='PUT'?JSON.parse(options.body).displayName:''
      return Response.json({displayName:name})
    }
    if(url.endsWith('/auth-handoffs')){
      if(options.method==='DELETE'){pending=0;return Response.json({cancelled:1})}
      return Response.json({pending})
    }
    return payload(url)
  }))
  await render()
  await click('Rename Studio')
  const input=host.querySelector<HTMLInputElement>('[aria-label="Device name"]')!
  await act(async()=>{
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'Desk')
    input.dispatchEvent(new Event('input',{bubbles:true}))
  })
  await click('Save name')
  expect(name).toBe('Desk')
  await click('Remove Desk')
  await click('Cancel')
  expect(name).toBe('Desk')
  await click('Remove Desk')
  await click('Confirm removal')
  expect(name).toBe('')
  await click('Review sign-in links')
  await click('Cancel pending links (1)')
  expect(host.textContent).toContain('No pending links')
  expect(host.textContent).toContain('Pending links cancelled')
})

it('keeps a failed rename editable and retries the desktop link check separately',async()=>{
  let fail=true
  vi.stubGlobal('fetch',vi.fn(async (url,options)=>{
    if(url.endsWith('/auth-handoffs')){
      if(fail || options.method==='DELETE') return Response.json({},{status:503})
      return Response.json({pending:2})
    }
    if(url.endsWith('/devices/one')) return Response.json({error:'Invalid display name.'},{status:400})
    return payload(url)
  }))
  await render()
  await click('Rename Workspace PC')
  await click('Save name')
  expect(host.textContent).toContain('Invalid display name.')
  await click('Cancel')
  await click('Review sign-in links')
  fail=false
  await click('Retry sign-in check')
  await click('Cancel pending links (2)')
  expect(host.textContent).toContain('Could not cancel sign-in links.')
  await click('Hide sign-in links')
  expect(host.textContent).not.toContain('Could not cancel sign-in links.')
  expect(host.textContent).toContain('Test model')
})

it('shows local device history and requires confirmation before signing out desktops', async () => {
  await render()
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({activity:[{device:'Test laptop',kind:'removed',at:'2026-01-01T00:00:00Z'}]}))
  await click('Review device activity')
  expect(host.textContent).toContain('Test laptop')
  await click('Sign out all desktops')
  await click('Cancel')
  expect(vi.mocked(fetch).mock.calls.some(([,opts])=>opts?.method==='DELETE')).toBe(false)
  await click('Sign out all desktops')
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({removed:1}))
  await click('Confirm desktop sign-out')
  expect(host.textContent).toContain('Signed out one desktop.')
  expect(vi.mocked(fetch).mock.calls.filter(([,opts])=>opts?.method==='DELETE')).toHaveLength(1)
})
