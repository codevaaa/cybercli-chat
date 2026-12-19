// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LoginScreen } from '../screens/LoginScreen'
import { WelcomeFlow } from './WelcomeFlow'

vi.mock('../account/AccountChip', () => ({ useSignedIn: () => false }))
vi.mock('../screens/Screens', () => ({ useProjects: () => ({ projects: [], reload: vi.fn() }) }))
vi.mock('../settingsClient', () => ({ settingsClient: { set: vi.fn(async () => true) } }))

let root: Root
let host: HTMLDivElement
const pendingSignInDetails = vi.fn(async (): Promise<unknown> => null)
const button = (label: string) => [...host.querySelectorAll('button')].find(b => b.textContent === label)!

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('codic', { auth: { pendingSignInDetails }, api: { getModels: async () => { throw new Error('Sign in required') } } })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Codic landing', () => {
  it('keeps consent required and setup accessible while exploring examples', async () => {
    await act(async () => root.render(<WelcomeFlow />))
    const agree = button('Agree and continue')
    expect(agree.disabled).toBe(true)
    await act(async () => host.querySelector('input')!.click())
    await act(async () => button('Review').click())
    expect(button('Review').getAttribute('aria-pressed')).toBe('true')
    expect(host.querySelector('[aria-live]')?.textContent).toContain('missing tests')
    expect(agree.disabled).toBe(false)
    await act(async () => agree.click())
    expect(host.querySelector('h1')?.textContent).toBe('Connect your agent')
    expect(button('Sign in').disabled).toBe(false)
    expect(button('Continue').disabled).toBe(false)
  })

  it('offers sign-in immediately and pauses the introduction while hidden', async () => {
    await act(async () => root.render(<LoginScreen />))
    expect(host.querySelector('h1')?.textContent).toBe('Sign in to Codic')
    expect(host.querySelector('button')).toBe(button('Continue with Codeva'))
    expect(button('Create account').disabled).toBe(false)
    expect(host.querySelector('a')?.hash).toBe('#/new')
    const hidden = vi.spyOn(document, 'hidden', 'get')
    for (const value of [true, false]) {
      hidden.mockReturnValue(value)
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
      expect(host.querySelector('aside')?.dataset.paused).toBe(String(value))
    }
  })

  it('keeps the pending browser session intact when changing examples', async () => {
    pendingSignInDetails.mockResolvedValueOnce({ intent: 'signup', expiresAt: Date.now() + 60_000 })
    await act(async () => root.render(<LoginScreen />))
    await act(async () => button('Edit').click())
    expect(host.textContent).toContain('Finish creating your account')
    for (const label of ['Reopen browser', 'Paste sign-in link', 'Cancel sign-in']) {
      expect(button(label).disabled).toBe(false)
    }
  })
})
