import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import SettingsPage from './SettingsPage'

const api = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn(), post: vi.fn(), delete: vi.fn() }))
vi.mock('../../lib/api.js', () => ({ default: api }))
vi.mock('../../stores/authStore.js', () => {
  const auth = { user: { id: 'test-account', email: 'test@example.test' } }
  return { useAuthStore: Object.assign(() => auth, { getState: () => auth }) }
})
vi.mock('./UsagePage', () => ({ UsagePanel: () => null }))
vi.mock('../public/ApiKeysPage', () => ({ default: () => null }))
vi.mock('../../components/invite/InviteFriendsModal.jsx', () => ({ default: () => null }))
vi.mock('framer-motion', () => ({
  AnimatePresence: ({ children }) => children,
  motion: {
    div: ({ initial, exit, animate, transition, ...props }) => <div {...props} />,
  },
}))

let host: HTMLDivElement, root: Root, client: QueryClient
let plan: string
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('scrollTo', vi.fn())
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  client = new QueryClient()
  plan = 'free'
  api.get.mockImplementation(async path => {
    if (path === '/settings') return { data: {
      appearance: 'light', save_history: true, language: 'en', display_name: '', nickname: '',
      voice: 'gemini_flash', voice_speed: 'normal', chat_font: 'inter', custom_instructions: '',
      image_generation_enabled: true, web_search_enabled: true, code_execution_enabled: true,
      notifications_responses: true, notifications_dispatch: false, memory_enabled: true,
      two_factor: false, share_usage: false, personalized_ads: false, council_mode_enabled: true,
      voice_input: true, avatar_url: '',
    } }
    if (path === '/auth/me/stats') return { data: { plan } }
    if (path === '/chat') return { data: { threads: [{ title: 'Notes' }] } }
    if (path === '/invite/list') return { data: [{ invite_code: 'example' }] }
    if (path === '/invite/stats') return { data: { totalSent: 3, totalAccepted: 1 } }
    throw new Error('Unexpected request')
  })
  api.patch.mockImplementation(async (_, patch) => ({ data: patch }))
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  client.clear()
  localStorage.clear()
  document.documentElement.className = ''
  document.documentElement.style.colorScheme = ''
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

async function render(path = '/settings') {
  await act(async () => root.render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}><SettingsPage /></MemoryRouter>
    </QueryClientProvider>
  ))
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 15)) })
}
function button(label: string) {
  const target = [...host.querySelectorAll('button')].find(node => (node.ariaLabel || node.textContent.trim()) === label)
  if (!target) throw new Error('Missing button ' + label)
  return target
}

it('selects the loaded theme and persists the next selection in lowercase', async () => {
  await render()
  expect(button('Light').getAttribute('aria-pressed')).toBe('true')
  await act(async () => button('Dark').click())
  expect(button('Dark').getAttribute('aria-pressed')).toBe('true')
  expect(api.patch).toHaveBeenCalledWith('/settings', { appearance: 'dark' })
  expect(api.get).not.toHaveBeenCalledWith('/auth/me/stats', expect.anything())
})

it('requires confirmation before showing that new web chats default to incognito', async () => {
  await render('/settings/security')
  const toggle = button('Save new web chats by default')
  api.patch.mockResolvedValueOnce({ data: { save_history: true } })
  await act(async () => toggle.click())
  expect(toggle.getAttribute('aria-checked')).toBe('true')
  expect(host.querySelector('[role=alert]')?.textContent).toContain('history preference')
  await act(async () => toggle.click())
  expect(api.patch).toHaveBeenCalledWith('/settings', { save_history: false })
  expect(toggle.getAttribute('aria-checked')).toBe('false')
  expect(host.querySelector('[role=alert]')).toBeNull()
  expect(host.textContent).toContain('Existing chats stay saved')
})

it('does not show another account’s local preferences on a failed request and allows retry', async () => {
  localStorage.setItem('setting_full_name', 'Previous name')
  api.get.mockRejectedValueOnce(new Error('Offline'))
  await render()
  expect(host.querySelector('[role=alert]')).toBeTruthy()
  expect(host.querySelector('input[aria-label="Full name"]')).toBeNull()
  await act(async () => button('Try again').click())
  expect(host.querySelector<HTMLInputElement>('input[aria-label="Full name"]').value).toBe('')
})

it('downloads the unarchived chat list as an array with the current settings', async () => {
  let url = ''
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    url = this.href
  })
  await render('/settings/privacy')
  expect(host.textContent).toContain('Messages are excluded')
  await act(async () => button('Download JSON').click())
  const payload = JSON.parse(decodeURIComponent(url.slice(url.indexOf(',') + 1)))
  expect(payload.threads).toEqual([{ title: 'Notes' }])
  expect(payload.settings.theme).toBe('light')
})

it('routes free users to the price comparison before checkout', async () => {
  await render('/settings/billing')
  expect(host.querySelector('a[href="/upgrade?plan=pro"]')).toBeTruthy()
  expect(api.post).not.toHaveBeenCalled()
})

it('shows a paid account the billing portal without offering another subscription', async () => {
  plan = 'pro'
  await render('/settings/billing')
  expect(host.textContent).toContain('Pro Plan')
  expect(host.querySelector('a[href^="/upgrade"]')).toBeNull()
  expect(button('Manage billing & invoices')).toBeTruthy()
})

it('avoids a second purchase while the checkout confirmation is pending', async () => {
  await render('/settings/billing?success=true')
  expect(host.querySelector('a[href^="/upgrade"]')).toBeNull()
  expect(button('Refresh plan')).toBeTruthy()
})

it('links to live provider information and key management', async () => {
  await render('/settings/connectors')
  expect(host.querySelector('a[href="/status#providers"]')).toBeTruthy()
  expect(host.querySelector('a[href="/settings/api-keys"]')).toBeTruthy()
})

async function changeField(label: string, value: string) {
  const field = host.querySelector(`[aria-label="${label}"]`)
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set
  await act(async () => {
    setter.call(field, value)
    field.dispatchEvent(new Event(field instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  })
}

it('maps profile, speech and display choices to individual account updates', async () => {
  await render()
  await changeField('Full name', 'Alex')
  await changeField('What should Codeva call you?', 'Al')
  await changeField('Custom instructions', 'Be concise')
  await changeField('Language', 'FR')
  await changeField('Chat font', 'Instrument Serif')
  await changeField('Voice', 'Vayu (Mistral Large)')
  await act(async () => button('Fast').click())
  await act(async () => button('Response completions').click())
  await act(async () => button('Dispatch messages').click())
  expect(api.patch.mock.calls.map(([, patch]) => patch)).toEqual([
    { display_name: 'Alex' }, { nickname: 'Al' }, { custom_instructions: 'Be concise' },
    { language: 'fr' }, { chat_font: 'serif' }, { voice: 'mistral_large' },
    { voice_speed: 'fast' }, { notifications_responses: false }, { notifications_dispatch: true },
  ])
})

it('routes among settings panels and saves the selected capabilities independently', async () => {
  await render()
  await act(async () => button('Capabilities').click())
  for (const label of ['Web search', 'Code execution', 'Image generation', 'Voice input', 'Memory', 'Council Mode']) {
    await act(async () => button(label).click())
  }
  expect(api.patch.mock.calls.map(([, patch]) => patch)).toEqual([
    { web_search_enabled: false }, { code_execution_enabled: false }, { image_generation_enabled: false },
    { voice_input: false }, { memory_enabled: false }, { council_mode_enabled: false },
  ])
  await changeField('Settings section', 'extensions')
  expect(host.querySelector('a[href="/downloads"]')).toBeTruthy()
  await changeField('Find settings', 'history')
  expect(host.querySelectorAll('nav button')).toHaveLength(1)
  await act(async () => button('Privacy').click())
  await act(async () => button('Personalized ads').click())
  await act(async () => button('Share usage data').click())
  expect(api.patch).toHaveBeenCalledWith('/settings', { personalized_ads: true })
  expect(api.patch).toHaveBeenCalledWith('/settings', { share_usage: true })
  await act(async () => button('General').click())
  expect(button('Light').getAttribute('aria-pressed')).toBe('true')
})

it('shows a retry when billing information is missing and surfaces portal failures', async () => {
  plan = ''
  vi.stubGlobal('alert', vi.fn())
  await render('/settings/billing')
  expect(host.querySelector('a[href^="/upgrade"]')).toBeNull()
  plan = 'pro'
  await act(async () => button('Try again').click())
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 15)) })
  api.post.mockRejectedValueOnce(new Error('Offline'))
  await act(async () => button('Manage billing & invoices').click())
  expect(api.post).toHaveBeenCalledWith('/stripe/portal', {})
  expect(alert).toHaveBeenCalledWith('Could not open billing portal.')
})

it('rejects incomplete exports without initiating a download', async () => {
  vi.stubGlobal('alert', vi.fn())
  const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  await render('/settings/security')
  api.get.mockResolvedValueOnce({ data: {} })
  await act(async () => button('Download JSON').click())
  expect(download).not.toHaveBeenCalled()
  expect(alert).toHaveBeenCalledWith(expect.stringContaining('Could not load the chat list'))
})

it('restores a disabled history preference and saves a deliberate opt-in', async () => {
  api.get.mockResolvedValueOnce({ data: { save_history: false, display_name: 'Alex' } })
  await render('/settings/privacy')
  const toggle = button('Save new web chats by default')
  expect(toggle.getAttribute('aria-checked')).toBe('false')
  await act(async () => toggle.click())
  expect(api.patch).toHaveBeenCalledWith('/settings', { save_history: true })
  expect(toggle.getAttribute('aria-checked')).toBe('true')
})

it('keeps the account active on canceled or unconfirmed deletion', async () => {
  vi.stubGlobal('confirm', vi.fn().mockReturnValueOnce(false).mockReturnValue(true))
  vi.stubGlobal('prompt', vi.fn().mockReturnValueOnce('cancel').mockReturnValue('DELETE'))
  api.delete.mockResolvedValueOnce({ data: { success: false } })
  await render('/settings/account')
  await act(async () => button('Delete account').click())
  await act(async () => button('Delete account').click())
  expect(api.delete).not.toHaveBeenCalled()
  await act(async () => button('Delete account').click())
  expect(api.delete).toHaveBeenCalledWith('/auth/delete-account')
  expect(host.textContent).toContain('Could not confirm deletion')
  await act(async () => button('Dismiss error').click())
  expect(host.textContent).not.toContain('Could not confirm deletion')
})

it('uses keyboard search to open the invite panel and show the referral URL', async () => {
  await render('/settings/unknown')
  const search = host.querySelector('[aria-label="Find settings"]')
  const press = key => act(async () => {
    search.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key }))
  })
  await changeField('Find settings', 'unsupported')
  expect(host.textContent).toContain('No matching sections')
  await press('Escape')
  await changeField('Find settings', 'invite')
  await press('Enter')
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 15)) })
  expect(host.textContent).toContain('/auth/signup?invite=example')
})

it('restores system appearance and reports a failed sync for non-privacy edits', async () => {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })))
  api.get.mockResolvedValueOnce({ data: { appearance: 'system', chat_font: 'mono' } })
  api.patch.mockRejectedValueOnce(new Error('Offline'))
  await render()
  expect(button('System').getAttribute('aria-pressed')).toBe('true')
  await changeField('Chat font', 'Inter')
  expect(host.textContent).toContain('Account sync failed')
  await changeField('Chat font', 'JetBrains Mono')
  expect(api.patch).toHaveBeenCalledWith('/settings', { chat_font: 'mono' })
  expect(host.textContent).not.toContain('Account sync failed')
})
