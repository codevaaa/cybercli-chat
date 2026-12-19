import { app, BrowserWindow, ipcMain, Notification, powerSaveBlocker, shell, type IpcMainInvokeEvent } from 'electron'
import { existsSync, mkdirSync, statSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { AppServerHost } from './appServerHost.js'
import type { LocalEngine } from './localEngine.js'
import { isAllowedAppServerMethod } from '../shared/appServerAllowlist.js'
import type { AppServerMessage } from '../shared/contracts.js'
import { applyApplicationMenu, destroyTray, dispatchCommand, syncTray, type AppMenuDeps } from './appMenu.js'
import { DesktopSettingsStore } from './desktopSettingsStore.js'
import { sanitizeOverrides } from '../shared/commands.js'
import { chatNotificationKind, nativeChatNotification } from '../shared/chatNotifications.js'
import { NotificationPreviews } from './notificationPreviews.js'

export interface DesktopIntegrationContext {
  assertTrustedSender(event: IpcMainInvokeEvent): void
  getMainWindow(): BrowserWindow | null
  showMainWindow(): void
  readAccessToken(): string | null
  freshAccessToken(): Promise<string | null>
  apiBase: string
  checkForUpdates(): void
  /** Builds the in-process engine used when the bundled app-server entry is missing. */
  createEngine(emit: (message: AppServerMessage) => void): LocalEngine
}

export interface DesktopIntegration {
  settings: DesktopSettingsStore
  appServer: AppServerHost
  /** Present when turns run in-process instead of through the bundled app-server. */
  engine: LocalEngine | null
  clearNotificationPreviews(): void
  /** True when the user asked to keep running in the tray and the app is not quitting. */
  shouldHideInsteadOfClose(): boolean
  /** True when the close-confirmation setting asks for a prompt. */
  confirmCloseMode(): 'never' | 'keyboardOnly' | 'always'
  dispose(): void
}

const cybercoderHome = () => process.env.CYBERCODER_HOME || path.join(os.homedir(), '.cybercoder')

/** Wires settings, the app-server host, menu, tray, power and login-item behaviour. Called once from app.whenReady. */
export function setupDesktopIntegration(ctx: DesktopIntegrationContext): DesktopIntegration {
  const settings = new DesktopSettingsStore(path.join(app.getPath('userData'), 'codic-settings.json'))
  let previews: NotificationPreviews | undefined
  let sleepBlockerId: number | null = null
  let quitting = false
  app.on('before-quit', () => { quitting = true })

  const focusedOrMain = (): BrowserWindow | null => {
    const focused = BrowserWindow.getFocusedWindow()
    return focused && !focused.isDestroyed() ? focused : ctx.getMainWindow()
  }

  const menuDeps: AppMenuDeps = {
    targetWindow: focusedOrMain,
    showMainWindow: ctx.showMainWindow,
    getKeybindingOverrides: () => sanitizeOverrides(settings.get('keybindingOverrides')),
    isTrayEnabled: () => settings.get<boolean>('tray-enabled'),
    openWebsite: () => { void shell.openExternal('https://cybermindcli.info/codic') },
    checkForUpdates: ctx.checkForUpdates,
  }
  applyApplicationMenu(menuDeps)
  syncTray(menuDeps)

  // Side effects that depend on a setting are applied at startup and again whenever the setting changes.
  const applySideEffects = (changedKeys?: string[]) => {
    const touched = (k: string) => !changedKeys || changedKeys.includes(k)
    if (touched('notifications-previews-enabled')) {
      previews = settings.get('notifications-previews-enabled') === true ? new NotificationPreviews() : undefined
    }
    if (touched('keybindingOverrides')) applyApplicationMenu(menuDeps)
    if (touched('tray-enabled')) syncTray(menuDeps)
    if (touched('launchAtLogin') && app.isPackaged) app.setLoginItemSettings({ openAtLogin: settings.get<boolean>('launchAtLogin') })
    if (touched('preventSleepWhileRunning') && !settings.get<boolean>('preventSleepWhileRunning') && sleepBlockerId !== null) {
      if (powerSaveBlocker.isStarted(sleepBlockerId)) powerSaveBlocker.stop(sleepBlockerId)
      sleepBlockerId = null
    }
  }
  applySideEffects()

  const broadcast = (channel: string, payload: unknown) => {
    for (const w of BrowserWindow.getAllWindows()) {
      if (!w.isDestroyed() && !w.webContents.isDestroyed()) w.webContents.send(channel, payload)
    }
  }

  settings.subscribe((changed, all) => {
    applySideEffects(Object.keys(changed))
    broadcast('codic:settings-changed', { changed, all })
  })

  // ---- app-server -------------------------------------------------------------------------------------------
  const serverEntry = path.join(app.getAppPath(), 'dist', 'main', 'app-server.js')
  const bundled = existsSync(serverEntry)
  // Without the bundled app-server, turns run in-process so the new shell still works.
  let connection: 'unavailable' | 'connecting' | 'connected' | 'disconnected' | 'failed' = bundled ? 'disconnected' : 'connected'
  const home = cybercoderHome()
  const forward = (message: AppServerMessage) => {
    broadcast('codic:appserver-message', message)
    const preview = previews?.observe(message)
    const kind = chatNotificationKind(message)
    if (!kind || !Notification.isSupported()) return
    const options = nativeChatNotification(kind, settings.getAll(), !!BrowserWindow.getFocusedWindow(), preview)
    if (!options) return
    const notification = new Notification(options)
    notification.once('click', ctx.showMainWindow)
    notification.show()
  }
  const engine = bundled ? null : ctx.createEngine(forward)
  const appServer = new AppServerHost({
    command: process.execPath,
    args: [serverEntry],
    env: { ELECTRON_RUN_AS_NODE: '1', CYBERCODER_HOME: home, CODEVA_API_BASE_URL: ctx.apiBase },
    cwd: home,
    clientInfo: { name: 'codic-desktop', version: app.getVersion() },
    getAccessToken: ctx.freshAccessToken,
    onMessage: forward,
    onConnectionChange: (state) => {
      if (state === 'disconnected') previews?.clear()
      connection = state
      broadcast('codic:appserver-connection', { state })
    },
  })

  // Start lazily: the first request starts the server. A missing bundle is reported, never faked.
  const requireServer = () => {
    if (connection === 'unavailable') throw new Error('The agent service is not available in this build.')
  }

  // ---- IPC --------------------------------------------------------------------------------------------------
  const handle = (channel: string, fn: (event: IpcMainInvokeEvent, ...args: any[]) => unknown) => {
    ipcMain.handle(channel, (event, ...args) => { ctx.assertTrustedSender(event); return fn(event, ...args) })
  }

  handle('codic:settings-get-all', () => settings.getAll())
  handle('codic:settings-set', (_e, patch: unknown) => {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('Settings patch must be an object.')
    settings.setMany(patch as Record<string, unknown>)
    return settings.getAll()
  })
  handle('codic:settings-reset', (_e, keys?: unknown) => {
    settings.reset(Array.isArray(keys) ? keys.filter((k): k is string => typeof k === 'string') : undefined)
    return settings.getAll()
  })

  handle('codic:appserver-request', async (_e, method: unknown, params: unknown) => {
    requireServer()
    const localSkillMethod = engine && ['skills/list','skills/import','skills/config/write'].includes(String(method))
    if (!localSkillMethod && !ctx.readAccessToken() && !['config/read', 'config/value/write', 'config/batchWrite', 'permissionProfile/list', 'collaborationMode/list', 'experimentalFeature/list'].includes(String(method))) {
      throw new Error('Sign in to access your workspace.')
    }
    if (engine) {
      if (!isAllowedAppServerMethod(method)) throw new Error(`Method not allowed: ${String(method)}`)
      return engine.request(method, params)
    }
    return appServer.request(method, params)
  })
  handle('codic:appserver-respond', (_e, id: unknown, method: unknown, result: unknown) => (engine ? engine.respond(id, method, result) : appServer.respond(id, method, result)))
  handle('codic:appserver-status', () => ({ state: connection, home }))
  handle('codic:appserver-restart', async () => { requireServer(); if (engine) engine.stopAll(); else await appServer.restart() })

  handle('codic:shell-open', async (_e, target: unknown) => {
    // Only well-known locations, never an arbitrary renderer-supplied path.
    const allowed: Record<string, string> = {
      'config-toml': path.join(home, 'config.toml'),
      'agents-md': path.join(home, 'AGENTS.md'),
      'cybercoder-home': home,
      'skills': path.join(home, 'skills'),
      'logs': path.join(home, 'log'),
      'user-data': app.getPath('userData'),
    }
    if (typeof target !== 'string' || !Object.hasOwn(allowed,target)) throw new Error('Unknown location.')
    const p = allowed[target]
    if (!existsSync(p)) {
      if (path.extname(p)) { mkdirSync(path.dirname(p), { recursive: true }) } else mkdirSync(p, { recursive: true })
    }
    if (existsSync(p) && statSync(p).isFile()) { const r = await shell.openPath(p); return r || null }
    if (!existsSync(p)) { shell.showItemInFolder(path.dirname(p)); return null }
    const r = await shell.openPath(p)
    return r || null
  })

  handle('codic:keep-awake', (_e, running: unknown) => {
    if (running === true && settings.get<boolean>('preventSleepWhileRunning')) {
      if (sleepBlockerId === null || !powerSaveBlocker.isStarted(sleepBlockerId)) sleepBlockerId = powerSaveBlocker.start('prevent-app-suspension')
    } else if (sleepBlockerId !== null) {
      if (powerSaveBlocker.isStarted(sleepBlockerId)) powerSaveBlocker.stop(sleepBlockerId)
      sleepBlockerId = null
    }
  })

  handle('codic:command-send', (_e, id: unknown) => { if (typeof id === 'string') dispatchCommand(focusedOrMain(), id) })

  if (bundled) void appServer.start().catch(() => { connection = 'failed' })

  return {
    settings,
    appServer,
    engine,
    clearNotificationPreviews: () => previews?.clear(),
    shouldHideInsteadOfClose: () => !quitting && settings.get<boolean>('tray-enabled') && settings.get<boolean>('close-to-tray'),
    confirmCloseMode: () => settings.get<'never' | 'keyboardOnly' | 'always'>('confirm-before-close'),
    dispose: () => {
      settings.flush()
      destroyTray()
      engine?.stopAll()
      void appServer.stop()
      if (sleepBlockerId !== null && powerSaveBlocker.isStarted(sleepBlockerId)) powerSaveBlocker.stop(sleepBlockerId)
    },
  }
}
