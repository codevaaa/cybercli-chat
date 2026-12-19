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
const transfer = vi.hoisted(() => ({missingProof:false,clear:vi.fn(),takeRelayKey:vi.fn()}))
vi.mock('../../lib/desktopAuthStorage.js',()=>({transfer}))
vi.mock('../../lib/supabase.js', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { ...auth.session } } }) } } }))
let root: Root, host: HTMLDivElement
const challenge = 'b'.repeat(43)
const launch = vi.fn()

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  // jsdom's Location is non-configurable and cannot open an OS protocol.
  launch.mockReset()
  vi.stubGlobal('window', new Proxy(window, {
    get(target, key) {
      if (key !== 'location') return Reflect.get(target, key)
      return { ...target.location, assign: launch }
    },
  }))
  window.history.replaceState(null, '', '/auth/callback?redirect=codic&challenge=' + challenge)
  auth.session.access_token = 'test-fixture'
  auth.initialize.mockReset()
  transfer.missingProof=false
  transfer.takeRelayKey.mockReset()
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

const relayKey = '_'.repeat(43)
const ticket = 'z'.repeat(43)
const connect = async () => {
  const button = [...host.querySelectorAll('button')].find(b => b.textContent === 'Connect this computer')!
  await act(async () => button.click())
}
const tick = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms) }) }
async function blockedLoopback(expiresIn = 120) {
  vi.useFakeTimers()
  window.history.replaceState(null, '', window.location.href + '&port=45555')
  transfer.takeRelayKey.mockReturnValueOnce(relayKey)
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ ticket, expiresIn })).mockRejectedValueOnce(Error('blocked'))
  await mount()
}

it('requires a code match before sending and waits for desktop confirmation without copying', async () => {
  await blockedLoopback()
  expect(transfer.takeRelayKey).toHaveBeenCalledWith(challenge)
  expect(host.querySelector('code')?.textContent).toBe(challenge.slice(0, 8))
  expect(host.textContent).not.toContain(relayKey)
  expect(host.textContent).not.toContain('Open Codic')
  await tick(2500)
  expect(fetch).toHaveBeenCalledTimes(2)
  vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(Response.json({ saved: true }))
  await connect()
  const options = {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer',
  }
  expect(fetch).toHaveBeenLastCalledWith(expect.stringMatching(/\/codic\/auth-handoffs\/relay$/), expect.objectContaining({
    ...options, body: JSON.stringify({ challenge, ticket, relayKey }),
  }))
  expect(host.textContent).toContain('Waiting for Codic')
  expect(host.textContent).toContain('Open Codic')
  expect(host.textContent).not.toContain('Copy sign-in link')
  await tick(1999)
  expect(fetch).toHaveBeenCalledTimes(3)
  await tick(1)
  expect(fetch).toHaveBeenLastCalledWith(expect.stringMatching(/\/codic\/auth-handoffs\/status$/), expect.objectContaining({
    ...options, body: JSON.stringify({ ticket }),
  }))
  expect(host.textContent).not.toContain('Codic is connected')
  await tick(2000)
  expect(host.textContent).toContain('Codic is connected')
  expect(host.textContent).not.toContain('Open Codic')
  await tick(120_000)
  expect(fetch).toHaveBeenCalledTimes(5)
  expect(launch).not.toHaveBeenCalled()
  expect(host.textContent).toContain('Codic is connected')
})

it('retains the old return path when the server has no relay', async () => {
  await blockedLoopback()
  vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 404 }))
  await connect()
  expect(host.textContent).toContain('Open Codic')
  expect(host.textContent).toContain('Copy sign-in link')
  await tick(4000)
  expect(fetch).toHaveBeenCalledTimes(3)
  expect(launch).toHaveBeenCalledExactlyOnceWith('codic://auth/callback?ticket=' + ticket)
})

it('does not launch a consumed or cancelled ticket', async () => {
  await blockedLoopback()
  vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 410 }))
  await connect()
  expect(host.textContent).toContain('This Codic link expired')
  expect(launch).not.toHaveBeenCalled()
  expect(host.textContent).not.toContain('Open Codic')
  expect(host.textContent).not.toContain('Copy sign-in link')
})

it('uses the same confirmation without a loopback port and retries transient status failures', async () => {
  vi.useFakeTimers()
  transfer.takeRelayKey.mockReturnValueOnce(relayKey)
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ ticket }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(Response.json({ saved: 'true' }))
    .mockResolvedValueOnce(Response.json({ saved: true }))
  await mount()
  expect(fetch).toHaveBeenCalledTimes(1)
  await connect()
  await tick(4000)
  expect(host.textContent).toContain('Waiting for Codic')
  await tick(2000)
  expect(host.textContent).toContain('Codic is connected')
})

it('does not relay after the account changes', async () => {
  await blockedLoopback()
  auth.session.access_token = 'another-account'
  await connect()
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(host.textContent).toContain('your account changed')
})

it.each(['expiry', 'unmount'])('aborts pending status requests on %s', async reason => {
  await blockedLoopback(3)
  vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockImplementationOnce(async (_url, options) =>
      new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(new Error('Stopped')))))
  await connect()
  await tick(2000)
  const signal = vi.mocked(fetch).mock.calls[3][1].signal
  expect(signal.aborted).toBe(false)
  if (reason === 'unmount') await act(async () => root.render(null))
  else {
    await tick(1000)
    expect(host.textContent).toContain('This Codic link expired')
  }
  expect(signal.aborted).toBe(true)
  await tick(4000)
  expect(fetch).toHaveBeenCalledTimes(4)
})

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
  transfer.takeRelayKey.mockReturnValueOnce(relayKey)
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
