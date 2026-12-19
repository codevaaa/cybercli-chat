import React, { act } from 'react'
import { createRoot, Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import AuthCallbackPage from './AuthCallbackPage'

const auth = vi.hoisted(() => ({
  initialize: vi.fn(), accountReady: true,
  session: { access_token: 'test-fixture', refresh_token: 'test-refresh' },
}))
vi.mock('../../stores/authStore.js', () => ({ useAuthStore: Object.assign(() => auth, { getState: () => auth }) }))
const transfer = vi.hoisted(() => ({missingProof:false,clear:vi.fn()}))
vi.mock('../../lib/desktopAuthStorage.js',()=>({transfer}))
vi.mock('../../lib/supabase.js', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { ...auth.session } } }) } } }))
let root: Root, host: HTMLDivElement
const challenge = 'b'.repeat(43)

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  window.history.replaceState(null, '', '/auth/callback?redirect=codic&challenge=' + challenge)
  auth.session.access_token = 'test-fixture'
  auth.initialize.mockReset()
  transfer.missingProof=false
  vi.stubGlobal('fetch', vi.fn())
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  window.history.replaceState(null, '', '/')
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function mount() {
  await act(async () => root.render(<MemoryRouter><AuthCallbackPage /></MemoryRouter>))
}

it('explains phone verification without sending an unrelated desktop a ticket', async () => {
  transfer.missingProof=true
  window.history.replaceState(null,'',window.location.href+'&code=test')
  await mount()
  expect(host.textContent).toContain('original computer')
  expect(host.textContent).not.toContain('Return to sign-in')
  expect(window.location.search).not.toContain('code=')
  expect(fetch).not.toHaveBeenCalled()
})

it.each([
  [204, 'Codic saved your session'],
  [202, 'Check the desktop app'],
  [409, 'Start a new sign-in'],
] as const)('handles desktop receipt %s without replaying the handoff', async (status, message) => {
  const ticket = 'z'.repeat(43)
  window.history.replaceState(null, '', window.location.href+'&port=45555')
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ticket})).mockResolvedValueOnce(new Response(null,{status}))
  await mount()
  expect(host.textContent).toContain(message)
  expect(host.querySelectorAll('.auth-receipt [data-complete=true]')).toHaveLength(status===204 ? 3 : status===202 ? 2 : 0)
  expect(host.textContent).not.toContain('Copy sign-in link')
  expect(fetch).toHaveBeenLastCalledWith('http://127.0.0.1:45555/codic/auth/'+challenge,expect.objectContaining({
    headers:{'Content-Type':'application/json'}, body:JSON.stringify({ticket}),
    credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
  }))
})

it('offers the manual return when the browser blocks local connections', async () => {
  window.history.replaceState(null, '', window.location.href+'&port=45555')
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ticket:'z'.repeat(43)})).mockRejectedValueOnce(Error('blocked'))
  await mount()
  expect(host.textContent).toContain('Copy sign-in link')
  expect(host.textContent).not.toContain('Codic is connected')
})

it('does not create a desktop handoff after switching accounts', async () => {
  auth.initialize.mockImplementationOnce(async () => { auth.session.access_token = 'new-account' })
  await mount()
  expect(host.textContent).toContain('Your account changed')
  expect(fetch).not.toHaveBeenCalled()
})

it('does not open Codic if the account changed before a ticket arrived', async () => {
  vi.mocked(fetch).mockImplementationOnce(async () => {
    auth.session.access_token = 'new-account'
    return Response.json({ ticket: 'x'.repeat(43) })
  })
  await mount()
  expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/codic\/auth-handoffs$/), expect.objectContaining({
    method: 'POST', redirect: 'error', credentials: 'omit', cache: 'no-store',
    body: JSON.stringify({ challenge, refreshToken: 'test-refresh' }),
  }))
  expect(host.textContent).toContain('Your account changed')
  expect(host.textContent).not.toContain('Open Codic')
})

it('aborts the handoff when the callback page closes', async () => {
  vi.mocked(fetch).mockImplementationOnce(async (_url, options) =>
    new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(new Error('Stopped')))))
  await mount()
  const signal = vi.mocked(fetch).mock.calls[0][1].signal
  expect(signal.aborted).toBe(false)
  await act(async () => root.render(null))
  expect(signal.aborted).toBe(true)
})

it('expires the desktop handoff after the lifetime supplied by the server', async () => {
  vi.useFakeTimers()
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ticket:'x'.repeat(43),expiresIn:3}))
  await mount()
  expect(host.textContent).toContain('Link expires in 0:03')
  await act(async()=>{vi.advanceTimersByTime(3000)})
  expect(host.textContent).not.toContain('Open Codic')
  expect(host.textContent).toContain('This Codic link expired')
})

it('rejects a late copy after the account changes', async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ticket:'x'.repeat(43)}))
  await mount()
  const copy = [...host.querySelectorAll('button')].find(button=>button.textContent==='Copy sign-in link')
  expect(copy).toBeDefined()
  auth.session.access_token='other'
  await act(async()=>copy.click())
  expect(host.textContent).not.toContain('Copy sign-in link')
  expect(host.textContent).toContain('your account changed')
})
