// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConfirmDialog } from './dialogs/Dialog'
import { ErrorBoundary } from './ErrorBoundary'
import { ToastHost } from './toasts/ToastHost'
import { toasts } from './toasts/toastStore'
import { WorkspaceTabs } from './tabs/WorkspaceTabs'
import { initialTabs, navigateActive, openTab } from './tabs/tabsModel'
let root: Root
let host: HTMLDivElement
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => { await act(async () => root.unmount()); host.remove(); toasts.clear(); vi.restoreAllMocks() })
const render = (el: React.ReactElement) => act(async () => { root.render(el) })
describe('shell components', () => {
  it('Full access confirmation shows its warning and reports the choice', async () => {
    const onConfirm = vi.fn(), onCancel = vi.fn()
    await render(<ConfirmDialog id="fullAccess" onConfirm={onConfirm} onCancel={onCancel} />)
    const dialog = host.querySelector('[role="alertdialog"]')!
    expect(dialog.textContent).toContain('without asking first')
    await act(async () => { [...host.querySelectorAll('button')].find((b) => b.textContent === 'Confirm full access')!.click() })
    expect(onConfirm).toHaveBeenCalledOnce()
    await act(async () => { dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
    expect(onCancel).toHaveBeenCalledOnce()
  })
  it('tab bar lists tabs, closes and reopens', async () => {
    const actions = { activate: vi.fn(), close: vi.fn(), closeOthers: vi.fn(), closeRight: vi.fn(), open: vi.fn(), reopen: vi.fn(), split: vi.fn(), unsplit: vi.fn() }
    const state = openTab(navigateActive(initialTabs(), '#/new', 'New chat'), '#/local/a', 'Fix bug')
    await render(<WorkspaceTabs state={state} actions={actions} onBack={() => undefined} onForward={() => undefined} />)
    expect(host.querySelectorAll('[role="tab"]')).toHaveLength(2)
    await act(async () => { (host.querySelector('[aria-label="Close Fix bug"]') as HTMLElement).click() })
    expect(actions.close).toHaveBeenCalledWith(state.tabs[1].id)
    await act(async () => { host.querySelector('[role="tab"]')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })) })
    const reopen = [...host.querySelectorAll('[role="menuitem"]')].find((b) => b.textContent === 'Reopen closed')!
    expect(reopen.getAttribute('aria-disabled')).toBe('true')
  })
  it('tab right-click lists close actions and reopen closed', async () => {
    const actions = { activate: vi.fn(), close: vi.fn(), closeOthers: vi.fn(), closeRight: vi.fn(), open: vi.fn(), reopen: vi.fn(), split: vi.fn(), unsplit: vi.fn() }
    const state = openTab(navigateActive(initialTabs(), '#/new', 'One'), '#/local/a', 'Two')
    await render(<WorkspaceTabs state={state} actions={actions} onBack={() => undefined} onForward={() => undefined} />)
    await act(async () => { host.querySelector('[role="tab"]')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })) })
    const menu = host.querySelector('[role="menu"]')!
    expect([...menu.querySelectorAll('[role="menuitem"]')].map((li) => li.textContent)).toEqual(['Split right', 'Close tab', 'Close other tabs', 'Close tabs to the right', 'Reopen closed'])
  })
  it('scrolls tabs inside a dedicated strip and keeps window controls outside it', async () => {
    const actions = { activate: vi.fn(), close: vi.fn(), closeOthers: vi.fn(), closeRight: vi.fn(), open: vi.fn(), reopen: vi.fn(), split: vi.fn(), unsplit: vi.fn() }
    let state = navigateActive(initialTabs(), '#/new', 'One')
    state = openTab(state, '#/local/a', 'Two')
    state = openTab(state, '#/local/b', 'Three')
    await render(<WorkspaceTabs state={state} actions={actions} onBack={() => undefined} onForward={() => undefined} />)
    const strip = host.querySelector('.cx-tab-strip')!
    expect(strip).toBeTruthy()
    const tabs = [...host.querySelectorAll('[role="tab"]')]
    expect(tabs).toHaveLength(3)
    expect(tabs.every((t) => strip.contains(t))).toBe(true)
    // min/max/close render and live outside the horizontally scrolling strip.
    for (const label of ['Minimize window', 'Maximize window', 'Close window']) {
      const btn = host.querySelector(`[aria-label="${label}"]`)!
      expect(btn, label).toBeTruthy()
      expect(strip.contains(btn)).toBe(false)
    }
  })
  it('toast host renders notifications with an action', async () => {
    await render(<ToastHost />)
    await act(async () => { toasts.push({ kind: 'success', title: 'Fix bug finished', actionLabel: 'Open', actionHash: '#/local/a' }) })
    expect(host.textContent).toContain('Fix bug finished')
    await act(async () => { [...host.querySelectorAll('button')].find((b) => b.textContent === 'Open')!.click() })
    expect(window.location.hash).toBe('#/local/a')
    expect(host.textContent).not.toContain('Fix bug finished')
  })
  it('error boundary shows a recovery screen', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const Boom = () => { throw new Error('kaboom') }
    await render(<ErrorBoundary><Boom /></ErrorBoundary>)
    expect(host.textContent).toContain('could not load')
    expect(host.textContent).toContain('kaboom')
  })
})
