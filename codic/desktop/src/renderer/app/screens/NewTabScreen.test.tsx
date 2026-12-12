// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NewTabScreen } from './NewTabScreen'

let root: Root
let host: HTMLDivElement
let openBrowser: ReturnType<typeof vi.fn>
let browserAction: ReturnType<typeof vi.fn>
let selectSaved: ReturnType<typeof vi.fn>

const threads = [
  { id: 't1', name: 'Older chat', updatedAt: 1000 },
  { id: 't2', name: 'Newer chat', updatedAt: 2000 },
]
const projects = [{ name: 'Proj A', path: '/p/a' }, { name: 'Proj B', path: '/p/b' }]

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  openBrowser = vi.fn(async () => undefined)
  browserAction = vi.fn(async () => undefined)
  selectSaved = vi.fn(async () => undefined)
  ;(window as any).codic = {
    appServer: { request: vi.fn(async (method: string) => (method === 'thread/list' ? { data: threads } : null)) },
    workspace: { listProjects: vi.fn(async () => projects), selectSaved },
    account: { devices: vi.fn(async () => [{ device_id: 'local', display_name: 'My laptop', current: true, app_version: '0.2.0', platform: 'windows', last_seen_at: '2026-12-12' }]) },
    window: { openBrowser, browserAction },
  }
})
afterEach(async () => { await act(async () => root.unmount()); host.remove(); delete (window as any).codic; vi.restoreAllMocks() })

const render = async (el: React.ReactElement) => { await act(async () => { root.render(el) }); await act(async () => { await Promise.resolve() }) }
const button = (label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === label)!
const tile = (label: string) => [...host.querySelectorAll('.cx-tool-tile')].find((b) => b.querySelector('.cx-tool-label')!.textContent === label) as HTMLButtonElement
const flush = async () => { await act(async () => { await Promise.resolve() }) }

function setAddress(value: string) {
  const input = host.querySelector('.cx-omnibox-input') as HTMLInputElement
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  setter.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}
async function submitOmnibox(value: string) {
  setAddress(value)
  await act(async () => { host.querySelector('.cx-omnibox')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
  await flush()
}

describe('NewTabScreen', () => {
  const onNavigate = () => undefined
  const onOpenPanel = () => undefined

  it('renders the Tools grid and Suggested row, newest chat first', async () => {
    await render(<NewTabScreen onNavigate={onNavigate} onOpenPanel={onOpenPanel} />)
    expect([...host.querySelectorAll('.cx-tool-tile .cx-tool-label')].map((e) => e.textContent))
      .toEqual(['Files', 'New chat', 'Terminal', 'Changes', 'Pull requests', 'Device'])
    const chips = [...host.querySelectorAll('.cx-suggest-row .cx-chip')].map((e) => e.textContent)
    expect(chips).toEqual(['Newer chat', 'Older chat', 'Proj A', 'Proj B'])
  })

  it('routes the Tools tiles and loads the registered Device list', async () => {
    const nav = vi.fn(); const panel = vi.fn()
    await render(<NewTabScreen onNavigate={nav} onOpenPanel={panel} />)
    await act(async () => tile('Files').click())
    expect(panel).toHaveBeenCalledWith('files')
    await act(async () => tile('New chat').click())
    expect(nav).toHaveBeenCalledWith('#/new')
    await act(async () => tile('Device').click())
    expect(host.querySelector('[aria-label="Device"]')!.textContent).toContain('My laptop')
    expect(host.querySelector('.cx-tool-grid')).toBeNull()
    await act(async () => button('Back to new tab').click())
    expect(host.querySelector('.cx-tool-grid')).toBeTruthy()
  })

  it('hands the omnibox submit to the real browser and enables nav controls', async () => {
    await render(<NewTabScreen onNavigate={onNavigate} onOpenPanel={onOpenPanel} />)
    expect((host.querySelector('[aria-label="Back"]') as HTMLButtonElement).disabled).toBe(true)
    await submitOmnibox('example.com')
    expect(openBrowser).toHaveBeenCalledWith('https://example.com')
    expect((host.querySelector('[aria-label="Back"]') as HTMLButtonElement).disabled).toBe(false)
    await act(async () => (host.querySelector('[aria-label="Reload"]') as HTMLElement).click())
    expect(browserAction).toHaveBeenCalledWith('reload')
  })

  it('surfaces the HTTPS-only error when the browser rejects', async () => {
    openBrowser.mockRejectedValueOnce(new Error('Codic Browser only opens secure HTTPS pages.'))
    await render(<NewTabScreen onNavigate={onNavigate} onOpenPanel={onOpenPanel} />)
    await submitOmnibox('http://example.com')
    expect(openBrowser).toHaveBeenCalledWith('http://example.com')
    expect(host.querySelector('[role="alert"]')!.textContent).toContain('secure HTTPS pages')
    expect((host.querySelector('[aria-label="Back"]') as HTMLButtonElement).disabled).toBe(true)
  })

  it('opens the overflow menu with browser and navigation actions', async () => {
    const nav = vi.fn()
    await render(<NewTabScreen onNavigate={nav} onOpenPanel={onOpenPanel} />)
    await act(async () => (host.querySelector('[aria-label="More"]') as HTMLElement).click())
    const items = [...host.querySelectorAll('.cx-newtab-menu [role="menuitem"]')]
    expect(items.map((e) => e.textContent)).toEqual(['Open in default browser', 'Close browser', 'New chat', 'Browser settings'])
    await act(async () => (items.find((e) => e.textContent === 'Browser settings') as HTMLElement).click())
    expect(nav).toHaveBeenCalledWith('#/settings/integrations')
  })

  it('falls back to the projects screen when selecting a saved project rejects', async () => {
    selectSaved.mockRejectedValueOnce(new Error('gone'))
    const nav = vi.fn()
    await render(<NewTabScreen onNavigate={nav} onOpenPanel={onOpenPanel} />)
    await act(async () => button('Proj A').click())
    await flush()
    expect(selectSaved).toHaveBeenCalledWith('/p/a')
    expect(nav).toHaveBeenCalledWith('#/projects')
  })
})
