// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { CodicUpdateCheck } from '../../../shared/contracts'
import { ToastHost } from './ToastHost'
import { toasts } from './toastStore'

let root: Root
let host: HTMLDivElement
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  toasts.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('times each toast independently and leaves sticky items visible', () => {
  vi.useFakeTimers()
  act(() => root.render(<ToastHost />))
  act(() => { toasts.push({ kind: 'info', title: 'First' }) })
  act(() => { vi.advanceTimersByTime(6000) })
  act(() => {
    toasts.push({ kind: 'attention', sticky: true, title: 'Waiting' })
    toasts.push({ kind: 'info', title: 'Later' })
  })
  act(() => { vi.advanceTimersByTime(2000) })
  expect(host.textContent).not.toContain('First')
  expect(host.textContent).toContain('Later')
  act(() => { vi.advanceTimersByTime(6000) })
  expect(toasts.getSnapshot().map(t => t.title)).toEqual(['Waiting'])
})

it('keeps a download failure visible over a stale initial state and opens update settings', async () => {
  let publish!: (state: CodicUpdateCheck) => void
  let initial!: (state: CodicUpdateCheck) => void
  const app = {
    onUpdateState: (callback: typeof publish) => { publish = callback; return vi.fn() },
    getUpdateState: () => new Promise<CodicUpdateCheck>(resolve => { initial = resolve }),
  }
  vi.stubGlobal('codic', { app })
  const state: CodicUpdateCheck = {
    phase: 'error', currentVersion: '1.0.0', latestVersion: '1.1.0', checkedAt: 1, message: 'The update download failed.',
    available: false, downloadPath: null, percent: null, transferredBytes: null, totalBytes: null, bytesPerSecond: null,
  }
  act(() => root.render(<ToastHost />))
  await act(async () => { publish(state); initial({ ...state, phase: 'downloading' }) })
  expect(host.querySelector('[role=alert]')?.textContent).toContain(state.message)
  act(() => host.querySelector<HTMLButtonElement>('[aria-label="Dismiss update notice"]')!.click())
  expect(host.querySelector('[role=alert]')).toBeNull()
  act(() => publish({ ...state, checkedAt: 2 }))
  act(() => host.querySelector<HTMLButtonElement>('button.cx-button')!.click())
  expect(window.location.hash).toBe('#/settings/about')
  expect(host.querySelector('[role=alert]')).toBeNull()
})
