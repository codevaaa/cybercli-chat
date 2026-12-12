// @vitest-environment jsdom
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
// The terminal panel pulls in xterm, which needs a real DOM/canvas; stub it so the panel's close path is testable.
vi.mock('../TerminalPanel', () => ({ default: () => null }))
import { PageBody } from './settings/SettingsPage'
import { SETTINGS_PAGES, type SettingsPage } from './settings/pages'
import { WorkspacePanel } from './panels/WorkspacePanel'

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
const clickText = (text: string) => act(async () => { [...host.querySelectorAll('button')].find((b) => b.textContent === text)!.click() })

describe('FEAT-009 dialog wiring', () => {
  it('opens the restore-defaults confirm from a resettable settings page', async () => {
    const page = SETTINGS_PAGES.find((p): p is Extract<SettingsPage, { kind: 'fields' }> => p.kind === 'fields' && p.resettable === true)!
    await render(<PageBody page={page} />)
    expect(host.querySelector('[role="alertdialog"]')).toBeNull()
    await clickText('Restore defaults')
    expect(host.querySelector('[role="alertdialog"]')!.textContent).toContain('Restore default settings?')
  })

  it('confirms before closing a live terminal and only then closes', async () => {
    const onClose = vi.fn()
    await render(<WorkspacePanel tab="terminal" cwd="/tmp/project" threadId={null} onTab={() => undefined} onClose={onClose} />)
    await act(async () => { (host.querySelector('[aria-label="Close panel"]') as HTMLElement).click() })
    expect(host.querySelector('[role="alertdialog"]')!.textContent).toContain('Close this terminal?')
    expect(onClose).not.toHaveBeenCalled()
    await clickText('Keep open')
    expect(host.querySelector('[role="alertdialog"]')).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    await act(async () => { (host.querySelector('[aria-label="Close panel"]') as HTMLElement).click() })
    await clickText('Close terminal')
    expect(onClose).toHaveBeenCalledOnce()
  })
})
