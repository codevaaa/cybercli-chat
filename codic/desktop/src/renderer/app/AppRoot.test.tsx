// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import AppRoot from './AppRoot'
import { LEGAL_VERSION } from './welcome/welcomeLogic'
import { LoginScreen } from './screens/LoginScreen'

const settings = vi.hoisted(() => ({ 'welcome-completed': true, 'legal-accepted-version': '' }))
vi.mock('./settingsClient', () => ({
  settingsClient: { loaded: true, start: vi.fn() },
  useDesktopSettings: () => settings,
}))
vi.mock('./theme', () => ({ applyTheme: vi.fn() }))
vi.mock('./account/AccountChip', () => ({ useSignedIn: () => false }))
vi.mock('./Shell', () => ({
  Shell: ({ route }: { route: { name: string } }) => route.name === 'login' ? <LoginScreen /> : null,
}))
vi.mock('../App', () => ({ default: () => null }))
vi.mock('./CommandPalette', () => ({ CommandPalette: () => null }))
vi.mock('./settings/SettingsPage', () => ({ SettingsPage: () => null }))

let root: Root
let host: HTMLDivElement
const pendingSignInDetails = vi.fn<Window['codic']['auth']['pendingSignInDetails']>()
const request = () => ({ intent: 'signup' as const, code: 'Ab_01234', expiresAt: Date.now() + 60_000 })

beforeEach(() => {
  settings['welcome-completed'] = true
  settings['legal-accepted-version'] = LEGAL_VERSION
  pendingSignInDetails.mockReset().mockResolvedValue(request())
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('codic', {
    auth: { pendingSignInDetails, onSignedOut: vi.fn() },
    app: { getPlatform: () => 'win32' },
  })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  window.history.replaceState(null, '', '/')
  sessionStorage.clear()
  vi.unstubAllGlobals()
})

async function start(url = '/') {
  window.history.replaceState(null, '', url)
  await act(async () => root.render(<AppRoot />))
}

it('shows the original pending signup and its code on restart without a forced login route', async () => {
  await start()
  expect(location.hash).toBe('#/login')
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
  expect(host.textContent).toContain('Finish creating your account')
  expect(host.querySelector('code')?.textContent).toBe('Ab_01234')
  expect(host.textContent).toContain('Cancel sign-in')
  await act(async () => { window.dispatchEvent(new Event('codic-session-ready')) })
  expect(location.hash).toBe('#/new')
})

it.each([
  [false, LEGAL_VERSION],
  [true, 'expired-terms'],
] as const)('keeps setup and terms ahead of pending sign-in (%s, %s)', async (completed, version) => {
  settings['welcome-completed'] = completed
  settings['legal-accepted-version'] = version
  await start()
  expect(location.hash).toBe('#/first-run')
  expect(pendingSignInDetails).not.toHaveBeenCalled()
})

it.each(['missing', 'expired', 'unavailable'])('opens the workspace when the request is %s', async reason => {
  if (reason === 'unavailable') pendingSignInDetails.mockRejectedValue(new Error('unavailable'))
  else pendingSignInDetails.mockResolvedValue(reason === 'expired' ? { ...request(), expiresAt: Date.now() } : null)
  await start('/#/')
  expect(location.hash).toBe('#/new')
})

it.each([['/?new=1', '#/new'], ['/#/local/thread', '#/local/thread']])('respects explicit launch %s', async (url, hash) => {
  await start(url)
  expect(location.hash).toBe(hash)
  expect(pendingSignInDetails).not.toHaveBeenCalled()
})

it.each(['navigation', 'session ready'])('ignores a stale response after %s', async reason => {
  let resolve!: (result: ReturnType<typeof request>) => void
  pendingSignInDetails.mockReturnValueOnce(new Promise(done => { resolve = done }))
  await start()
  await act(async () => {
    if (reason === 'navigation') window.location.hash = '#/projects'
    else window.dispatchEvent(new Event('codic-session-ready'))
    resolve(request())
  })
  expect(location.hash).toBe(reason === 'navigation' ? '#/projects' : '#/new')
})
