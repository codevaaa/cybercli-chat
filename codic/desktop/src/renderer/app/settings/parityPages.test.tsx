// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppearancePage } from './AppearancePage'
import { ConnectionsPage, IntegrationsPage, ProjectPage, SnapshotsPage } from './ParityPages'
import { SPECIAL } from './SettingsPage'
import { SETTINGS_PAGES } from './pages'

let root: Root
let host: HTMLDivElement
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks() })
const render = (el: React.ReactElement) => act(async () => { root.render(el) })

describe('Appearance page', () => {
  it('renders colour-scheme cards and theme swatches that carry real background colours', async () => {
    await render(<AppearancePage />)
    expect(host.querySelectorAll('[role="radio"]').length, 'system/light/dark cards').toBe(3)
    const swatches = [...host.querySelectorAll('.cx-theme-swatch')] as HTMLElement[]
    expect(swatches.length, 'one swatch strip per theme card').toBeGreaterThanOrEqual(8)
    expect(swatches.every((s) => (s.getAttribute('style') ?? '').includes('background')), 'every swatch sets a colour').toBe(true)
    expect(new Set(swatches.map((s) => s.getAttribute('style'))).size, 'swatches are not all one grey').toBeGreaterThan(4)
    expect(host.querySelector('.cx-type-preview'), 'typography live preview').toBeTruthy()
  })
})

describe('settings component wiring', () => {
  it('maps every special settings page to a component', () => {
    for (const page of SETTINGS_PAGES) {
      if (page.kind !== 'special') continue
      expect(typeof SPECIAL[page.id], `${page.slug} -> ${page.id}`).toBe('function')
    }
  })

  it('renders each new parity page with real content and no crash', async () => {
    for (const Page of [ProjectPage, SnapshotsPage, IntegrationsPage, ConnectionsPage]) {
      await render(<Page />)
      expect(host.textContent?.trim().length ?? 0, Page.name).toBeGreaterThan(10)
    }
  })
})
