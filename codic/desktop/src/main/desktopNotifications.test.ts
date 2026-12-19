import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, it, vi } from 'vitest'
import type { AppServerMessage } from '../shared/contracts.js'
import type { LocalEngine } from './localEngine.js'
import { setupDesktopIntegration } from './desktopIntegration.js'

const desktop = vi.hoisted(() => ({ directory: '', show: vi.fn() }))
vi.mock('./appMenu.js', () => ({ applyApplicationMenu: vi.fn(), syncTray: vi.fn(), destroyTray: vi.fn() }))
vi.mock('electron', () => ({
  app: { getPath: () => desktop.directory, getAppPath: () => desktop.directory, getVersion: () => 'test', on: vi.fn() },
  BrowserWindow: { getAllWindows: () => [], getFocusedWindow: () => null },
  ipcMain: { handle: vi.fn() },
  Notification: class {
    static isSupported() { return true }
    constructor(private options: unknown) {}
    once() {}
    show() { desktop.show(this.options) }
  },
}))

it('sends only opted-in excerpts to Electron and forgets pending previews on opt-out', () => {
  desktop.directory = mkdtempSync(path.join(os.tmpdir(), 'codic-alerts-'))
  let emit!: (message: AppServerMessage) => void
  const integration = setupDesktopIntegration({
    apiBase: '', assertTrustedSender: vi.fn(), getMainWindow: () => null, showMainWindow: vi.fn(),
    readAccessToken: () => null, freshAccessToken: async () => null, checkForUpdates: vi.fn(),
    createEngine(forward) { emit = forward; return { stopAll: vi.fn() } as unknown as LocalEngine },
  })
  try {
    const prompt = () => emit({ kind: 'notification', method: 'item/completed', params: {
      threadId: 'a', turnId: '1', item: { type: 'userMessage', content: [{ type: 'text', text: 'Private task' }] },
    } })
    const request = () => emit({ kind: 'request', method: 'item/fileChange/requestApproval', params: {
      threadId: 'a', turnId: '1', changes: [{ path: 'secret.txt' }], preview: 'file contents',
    } })
    const generic = { title: 'Codic', body: 'A chat is waiting for your approval.', silent: false }
    prompt()
    request()
    expect(desktop.show).toHaveBeenLastCalledWith(generic)
    integration.settings.set('notifications-previews-enabled', true)
    request()
    expect(desktop.show).toHaveBeenLastCalledWith(generic)
    prompt()
    request()
    expect(desktop.show).toHaveBeenLastCalledWith({ ...generic, body: generic.body + ' Private task' })
    integration.clearNotificationPreviews()
    request()
    expect(desktop.show).toHaveBeenLastCalledWith(generic)
    prompt()
    integration.settings.set('notifications-previews-enabled', false)
    integration.settings.set('notifications-previews-enabled', true)
    request()
    expect(desktop.show).toHaveBeenLastCalledWith(generic)
    expect(desktop.show).toHaveBeenCalledTimes(5)
  } finally {
    integration.dispose()
    rmSync(desktop.directory, { recursive: true, force: true })
  }
})
