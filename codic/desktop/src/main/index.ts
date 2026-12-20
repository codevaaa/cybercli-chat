import { DraftRecovery } from './draftRecovery.js'
import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { installBrowserTabs } from './browserTabs'
import { McpRegistry } from './mcpRegistry'
import { ProviderStore } from './providerStore.js'
import { DEFAULT_HELPERS, explicitSwarmQuestion, MAX_HELPERS } from '../shared/swarm.js'
import { globalShortcut, powerMonitor } from 'electron'
import { registerComputerUse } from './computerUse.js'
import { defaultLibrary, validateLibrary } from '../shared/pets.js'
import { app, BrowserWindow, clipboard, contentTracing, dialog, ipcMain, safeStorage, screen, shell, type WebContents } from 'electron'
import electronUpdater from 'electron-updater'
import { createHash, randomUUID } from 'node:crypto'
import { createSessionRefresh } from './sessionRefresh.js'
import { listenForBrowser } from './browserReturn.js'
import { createSignIn, website } from './signIn.js'
import { execFile, spawn as spawnProcess } from 'node:child_process'
import * as pty from '@homebridge/node-pty-prebuilt-multiarch'
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import { CodicRuntimeBridge } from './runtime-bridge.js'
import { CodicLocalStore } from './local-store.js'
import { setupDesktopIntegration, type DesktopIntegration } from './desktopIntegration.js'
import { MIN_WINDOW } from '../shared/layout.js'
import { findCodicAuthCallback, parseCodicAuthCallback } from '../shared/authHandoff.js'
import { listThreadSummaries, loadThreadHistory } from './history.js'
import { toCodicApiPlatform } from './device-platform.js'
import { type CodicUpdateFeedReadiness, stillEligible, fetchCodicUpdateFeedReadiness, hasTrustedUpdatePublisher, isNewStableVersion, matchesUpdateManifest, mayRestartWhenIdle, startUpdateSchedule, updateFailureMessage, updateRecovery, acceptsDownload } from './updateFeed.js'
import { readWorkspaceDiff, runWorkspaceCommand, stopWorkspaceProcesses, countSpawnFailure, workspaceActivity, cancelQueuedCommands } from './workspace-tools.js'
import { cancelProjectScans, listProjectFiles, resolveInsideProject, scanForWindow, searchProject } from './projectFiles.js'
import { relatedFiles } from './relatedFiles.js'
import { EDITORS, FILE_MANAGER_ID, isShellSafePath, editorMenu, editorLauncher } from './editors.js'
import { formatContextFiles, MAX_CONTEXT_FILES, MAX_CONTEXT_TOTAL_BYTES, readSelectedContextFiles, readSelectedContextFolder } from './contextFiles.js'
import { SecretScanner } from '../../../../cybercoder/packages/codic-runtime/src/shared-bridge.js'
import { clampCompanionBounds, getInitialCompanionBounds, type CompanionBounds } from './companionWindow.js'
import { activityFromRuntimeEvent } from './companionActivity.js'
import { requireSavedProject as resolveSavedProject } from './project-access.js'
import { createWorktree, gitBranches, gitChanges, gitCheckout, gitCommit, gitCreateBranch, gitPush, gitStatus, listWorktrees, parseGitHubRemote, removeWorktree } from './gitOps.js'
import { deliverSignedWebhook } from './webhookTrigger.js'
import { GithubClient, GithubTokenStore, isPlausibleToken } from './githubClient.js'
import { LocalEngine } from './localEngine.js'
import { summarizeProviderStatus } from '../shared/providerStatus.js'
import { cancelTasksForOwner } from './task-ownership.js'
import type { CodicDiagnostics, CodicModelCatalog, CodicRuntimeEvent, CodicRuntimeEventEnvelope, CodicUpdateCheck, CompanionActivity, EditAction } from '../shared/contracts.js'

declare const __CODIC_LOCAL_PREVIEW_ENABLED__: boolean

const { autoUpdater } = electronUpdater

function registerContextFiles(owner: WebContents, files: Array<{ name: string; content: string; size: number }>) {
  const existing = pendingContextAttachments.get(owner) ?? new Map<string, PendingContextAttachment>()
  const existingBytes = [...existing.values()].reduce((total, attachment) => total + attachment.size, 0)
  const incomingBytes = files.reduce((total, file) => total + file.size, 0)
  if (existing.size + files.length > MAX_CONTEXT_FILES || existingBytes + incomingBytes > MAX_CONTEXT_TOTAL_BYTES) {
    throw new Error(`A prompt can include up to ${MAX_CONTEXT_FILES} text files and ${Math.round(MAX_CONTEXT_TOTAL_BYTES / 1024)} KB of context. Remove an attachment or choose fewer files.`)
  }
  const added = files.map((file) => {
    const attachment = { id: randomUUID(), ...file }
    existing.set(attachment.id, attachment)
    return { id: attachment.id, name: attachment.name, size: attachment.size }
  })
  if (existing.size) pendingContextAttachments.set(owner, existing)
  return added
}

function getPendingContextFiles(owner: WebContents, requestedIds: unknown): PendingContextAttachment[] {
  if (requestedIds === undefined) return []
  if (!Array.isArray(requestedIds) || requestedIds.length > MAX_CONTEXT_FILES || requestedIds.some((id) => typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id))) {
    throw new Error('The attached prompt context is invalid. Remove the files and attach them again.')
  }
  const uniqueIds = new Set(requestedIds as string[])
  if (uniqueIds.size !== requestedIds.length) throw new Error('The same context file cannot be attached more than once.')
  const available = pendingContextAttachments.get(owner)
  const files = [...uniqueIds].map((id) => available?.get(id))
  if (files.some((file) => !file)) throw new Error('An attached context file expired. Attach it again before sending.')
  const resolved = files as PendingContextAttachment[]
  const bytes = resolved.reduce((total, file) => total + file.size, 0)
  if (bytes > MAX_CONTEXT_TOTAL_BYTES) throw new Error('The attached prompt context is larger than allowed. Remove some files and retry.')
  return resolved
}

const isDevelopment = !app.isPackaged
const devRendererUrl = process.env.ELECTRON_RENDERER_URL || 'http://localhost:5173'
const apiRoot = (process.env.CODEVA_API_BASE_URL || 'https://cybercli-api.onrender.com').replace(/\/+$/, '')
const apiBase = apiRoot.endsWith('/api/v1') ? apiRoot : `${apiRoot}/api/v1`
const authStoragePath = () => path.join(app.getPath('userData'), 'auth-store.bin')
const handoffVerifierPath = () => path.join(app.getPath('userData'), 'auth-handoff.bin')
const companionPreferencesPath = () => path.join(app.getPath('userData'), 'companion-window.json')
const deviceIdPath = () => path.join(app.getPath('userData'), 'device-id')
const terminalSessions = new Map<string, { terminal: pty.IPty; owner: WebContents; projectPath: string }>()
type PendingContextAttachment = { id: string; name: string; content: string; size: number }
const pendingContextAttachments = new WeakMap<WebContents, Map<string, PendingContextAttachment>>()
let mainWindow: BrowserWindow | null = null
let desktopIntegration: DesktopIntegration | null = null
const taskWindowOwners = new Map<string, BrowserWindow>()
let pendingAuthCallback: string | null = null
let signInWindow: BrowserWindow | null = null
let runtimeBridge: CodicRuntimeBridge | null = null
let localStore: CodicLocalStore | null = null
let schedulePollTimer: NodeJS.Timeout | null = null
let browserWindow: BrowserWindow | null = null
let companionWindow: BrowserWindow | null = null
let companionEnabled = false
let petLibrary = defaultLibrary
let petShortcut: string | null = null
let companionBounds: CompanionBounds | null = null
let companionMoveTimer: NodeJS.Timeout | null = null
let companionActivity: CompanionActivity = 'idle'
let companionActivityTimer: NodeJS.Timeout | null = null
const companionTaskActivities = new Map<string, CompanionActivity>()
let appIsQuitting = false
let performanceTraceRunning = false
let localPreviewAccessGranted = false
const ephemeralTaskIds = new Set<string>()
const scheduledStartStates = new Map<string, { finished: boolean }>()
const UPDATE_RETRY_DELAYS_MS = [30_000, 60_000, 120_000]
let updateRetryAttempt = 0
let updateRetryTimer: NodeJS.Timeout | null = null
let updateRetryScheduledIn: number | null = null
let updateCheckInFlight = false
let stopUpdateSchedule: (() => void) | undefined
let idleInstallTimer: NodeJS.Timeout | undefined
let verifiedUpdate: CodicUpdateFeedReadiness | null = null
let installInProgress = false
const automaticChecks = () => desktopIntegration?.settings.get<boolean>('automaticUpdateChecks') === true

let codicUpdateState: CodicUpdateCheck = {
  currentVersion: app.getVersion(), latestVersion: null, available: false, downloadPath: '/downloads/codic',
  message: 'Update check has not run yet.', phase: 'idle', percent: null, transferredBytes: null, totalBytes: null, bytesPerSecond: null,
}

const emitUpdateState = (update: Partial<CodicUpdateCheck>) => {
  codicUpdateState = { ...codicUpdateState, ...update, currentVersion: app.getVersion() }
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('codic:update-state', codicUpdateState)
  }
  return codicUpdateState
}

const clearUpdateRetry = (resetAttempts = false) => {
  if (updateRetryTimer) clearTimeout(updateRetryTimer)
  updateRetryTimer = null
  updateRetryScheduledIn = null
  if (resetAttempts) updateRetryAttempt = 0
}

const isUnpublishedUpdateError = (error: unknown) => {
  if (!error || typeof error !== 'object') return false
  const candidate = error as { statusCode?: unknown; code?: unknown; message?: unknown }
  if (candidate.statusCode === 404) return true
  return /\b404\b/.test(`${String(candidate.message || '')} ${String(candidate.code || '')}`)
}

const isTransientUpdateError = (error: unknown) => {
  if (!error || typeof error !== 'object') return false
  const candidate = error as { statusCode?: unknown; code?: unknown; message?: unknown }
  if ([408, 425, 429, 500, 502, 503, 504].includes(Number(candidate.statusCode))) return true
  const details = `${String(candidate.code || '')} ${String(candidate.message || '')}`
  return /(?:ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ERR_NETWORK|ERR_INTERNET_DISCONNECTED|ERR_CONNECTION_TIMED_OUT|socket hang up|fetch failed|timed?\s*out|temporarily unavailable)/i.test(details)
}

const scheduleUpdateRetry = (error: unknown) => {
  if (!automaticChecks() || !isTransientUpdateError(error)) return null
  if (updateRetryTimer) return updateRetryScheduledIn
  const delay = UPDATE_RETRY_DELAYS_MS[updateRetryAttempt]
  if (delay === undefined) return null
  updateRetryAttempt += 1
  updateRetryScheduledIn = delay
  updateRetryTimer = setTimeout(() => {
    updateRetryTimer = null
    updateRetryScheduledIn = null
    if (automaticChecks()) void checkForCodicUpdates(true, true)
  }, delay)
  updateRetryTimer.unref()
  return delay
}

const handleUpdateError = (error: unknown) => {
  // electron-updater can both emit an error and reject the same operation.
  if (codicUpdateState.phase === 'error') return codicUpdateState
  verifiedUpdate = null
  const recovery = updateRecovery(error)
  if (!recovery && codicUpdateState.phase === 'checking' && isUnpublishedUpdateError(error)) {
    clearUpdateRetry(true)
    return emitUpdateState({
      phase: 'not-available', available: false, latestVersion: app.getVersion(), percent: null,
      transferredBytes: null, totalBytes: null, bytesPerSecond: null,
      message: 'No update has been published for this Codic build yet.',
    })
  }
  const retryIn = recovery ? null : scheduleUpdateRetry(error)
  return emitUpdateState({
    phase: 'error', available: false, percent: null, transferredBytes: null, totalBytes: null, bytesPerSecond: null,
    message: recovery ?? updateFailureMessage(codicUpdateState.phase, retryIn),
  })
}

const configureAutoUpdater = () => {
  // Never download until the signed release catalog agrees with latest.yml.
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.allowDowngrade = false
  autoUpdater.allowPrerelease = false
  if (process.platform === 'win32' && app.isPackaged && apiBase.startsWith('https://')) {
    try {
      codicUpdateState.canAutoUpdate = hasTrustedUpdatePublisher(readFileSync(path.join(process.resourcesPath, 'app-update.yml'), 'utf8'))
    } catch { codicUpdateState.canAutoUpdate = false }
  }
  // Keep electron-updater's built-in Authenticode verification enabled. A
  // packaged build without a configured publisher is blocked before download.
  autoUpdater.setFeedURL({ provider: 'generic', url: `${apiBase}/downloads/codic/updates/` })

  autoUpdater.on('checking-for-update', () => emitUpdateState({
    phase: 'checking', available: false, latestVersion: null, percent: null, transferredBytes: null, totalBytes: null,
    bytesPerSecond: null, message: 'Checking the Codeva release service…',
  }))
  autoUpdater.on('update-not-available', (info) => {
    clearUpdateRetry(true)
    emitUpdateState({
      phase: 'not-available', available: false, latestVersion: info.version, percent: null, transferredBytes: null, totalBytes: null,
      bytesPerSecond: null, message: `Codic ${app.getVersion()} is up to date.`,
    })
  })
  autoUpdater.on('download-progress', (progress) => {
    if (!verifiedUpdate || codicUpdateState.phase !== 'downloading') return
    emitUpdateState({
      phase: 'downloading', available: true, percent: Math.max(0, Math.min(100, progress.percent)),
      transferredBytes: progress.transferred, totalBytes: progress.total, bytesPerSecond: progress.bytesPerSecond,
      message: `Downloading Codic ${codicUpdateState.latestVersion || ''}… ${Math.round(progress.percent)}%`,
    })
  })
  autoUpdater.on('update-downloaded', (info) => {
    if (!acceptsDownload(codicUpdateState, !!verifiedUpdate, info.version)) {
      if (codicUpdateState.phase === 'downloading') handleUpdateError({ code:'ERR_CODIC_RELEASE_CHANGED' })
      return
    }
    emitUpdateState({
      phase: 'downloaded', available: true, latestVersion: info.version, percent: 100,
      transferredBytes: codicUpdateState.totalBytes, bytesPerSecond: 0,
      message: `Codic ${info.version} is downloaded and ready to install.`,
    })
  })
  autoUpdater.on('error', handleUpdateError)
}

const downloadCodicUpdate = async () => {
  if (!verifiedUpdate || !codicUpdateState.canAutoUpdate || codicUpdateState.phase !== 'available') {
    throw new Error('Check for a signed Windows update before downloading.')
  }
  emitUpdateState({ phase: 'downloading', message: 'Starting the verified update download…' })
  try {
    await autoUpdater.downloadUpdate()
  } catch (error) {
    handleUpdateError(error)
  }
}

const checkForCodicUpdates = async (isRetry = false, background = false) => {
  if (updateCheckInFlight || ['downloaded', 'downloading'].includes(codicUpdateState.phase)) return codicUpdateState
  if (!isRetry) clearUpdateRetry(true)
  if (process.platform !== 'win32' || !app.isPackaged) return emitUpdateState({
    phase: 'unsupported', available: false, latestVersion: null,
    message: 'Automatic updates require a signed Windows installation. See downloads for other builds.',
  })
  updateCheckInFlight = true
  verifiedUpdate = null
  emitUpdateState({
    phase: 'checking', available: false, latestVersion: null, checkedAt: Date.now(),
    message: 'Checking the Codeva release catalog…',
  })
  try {
    const catalog = await fetchCodicUpdateFeedReadiness(apiBase + '/downloads/codic')
    if (!isNewStableVersion(catalog.version, app.getVersion())) {
      clearUpdateRetry(true)
      return emitUpdateState({
        phase: 'not-available', available: false, latestVersion: catalog.version, percent: null,
        transferredBytes: null, totalBytes: null, bytesPerSecond: null,
        message: catalog.rolloutPercentage === 0 ? 'Windows updates are paused. Keep using your installed version.'
          : catalog.version ? 'No newer stable version is available.' : 'No Windows installer is currently published.',
      })
    }
    if (!catalog.ready || !codicUpdateState.canAutoUpdate) {
      clearUpdateRetry(true)
      return emitUpdateState({
        phase: 'manual', available: true, latestVersion: catalog.version, percent: null,
        transferredBytes: null, totalBytes: null, bytesPerSecond: null,
        message: 'Codic ' + catalog.version + ' is available. This release requires a manual installation.',
      })
    }
    const result = await autoUpdater.checkForUpdates()
    if (!result?.isUpdateAvailable) {
      return emitUpdateState({ phase: 'not-available', available: false, message:
        catalog.rolloutPercentage && catalog.rolloutPercentage < 100
          ? 'This version is rolling out gradually. Check again later.' : 'No applicable update is available.' })
    }
    if (!matchesUpdateManifest(catalog, result.updateInfo)) throw new Error('The release details changed. Check again before downloading.')
    clearUpdateRetry(true)
    verifiedUpdate = catalog
    emitUpdateState({
      phase: 'available', available: true, latestVersion: catalog.version, percent: 0,
      transferredBytes: 0, totalBytes: null, bytesPerSecond: 0, message: 'Codic ' + catalog.version + ' is available.',
    })
    if ((!background || automaticChecks()) && desktopIntegration?.settings.get<boolean>('automaticUpdateDownloads')) {
      await downloadCodicUpdate()
    }
    return codicUpdateState
  } catch (error) {
    return handleUpdateError(error)
  } finally {
    updateCheckInFlight = false
  }
}

const configureUpdateSchedule = () => {
  stopUpdateSchedule?.()
  stopUpdateSchedule = undefined
  clearUpdateRetry(true)
  if (automaticChecks()) stopUpdateSchedule = startUpdateSchedule(() => { void checkForCodicUpdates(false, true) })
}

const idleInstallAllowed = () => mayRestartWhenIdle({
  enabled: desktopIntegration?.settings.get<boolean>('autoInstallUpdatesWhenIdle') === true,
  idleSeconds: powerMonitor.getSystemIdleTime(),
  activeRuns: runtimeBridge?.activePrimaryRunCount() ?? 0,
  terminals: terminalSessions.size,
  windowsVisible: BrowserWindow.getAllWindows().some(window => window !== companionWindow && window.isVisible()),
})

const installCodicUpdate = async (idle = false) => {
  if (installInProgress || appIsQuitting) return
  const previous = verifiedUpdate
  if (!previous || !codicUpdateState.canAutoUpdate || codicUpdateState.phase !== 'downloaded') {
    throw new Error('Download a verified update before installing it.')
  }
  installInProgress = true
  try {
    const current = await fetchCodicUpdateFeedReadiness(apiBase + '/downloads/codic').catch(() => null)
    if (!current) throw new Error('Cannot confirm this update. Reconnect and try again.')
    if (appIsQuitting || previous !== verifiedUpdate || codicUpdateState.phase !== 'downloaded') return
    if (!stillEligible(previous, current)) {
      verifiedUpdate = null
      const message = current.rolloutPercentage === 0 ? 'Windows updates are paused. Keep using your installed version.'
        : 'The release changed. Check for updates again before installing.'
      emitUpdateState({ phase:'not-available', available:false, latestVersion:null, percent:null, message })
      throw new Error(message)
    }
    // Fetching the catalog can take several seconds. Recheck work and user activity after it returns.
    if (idle && !idleInstallAllowed()) return
    if (runtimeBridge?.activePrimaryRunCount() || desktopIntegration?.engine?.hasActiveRun() || terminalSessions.size) {
      throw new Error('Finish active tasks and close terminals before restarting Codic.')
    }
    autoUpdater.quitAndInstall(idle, true)
  } finally {
    installInProgress = false
  }
}

const checkIdleInstall = () => {
  if (codicUpdateState.phase !== 'downloaded' || appIsQuitting || !idleInstallAllowed()) return
  void installCodicUpdate(true).catch(error => {
    emitUpdateState({ message: error instanceof Error ? error.message : 'Open settings to restart Codic.' })
  })
}

const getExpectedRendererPath = () => path.resolve(app.getAppPath(), 'dist/renderer/index.html')

const requireSavedProject = (workspacePath: unknown) => resolveSavedProject(localStore, workspacePath)

const requireSafeProjectFile = (projectRoot: string, filePath: string) => {
  if (!filePath.trim() || filePath.includes('\0') || path.isAbsolute(filePath)) throw new Error('Choose a valid project-relative file path.')
  const absolute = path.resolve(projectRoot, filePath)
  const relativePath = path.relative(projectRoot, absolute)
  if (relativePath === '..' || relativePath.startsWith(`..${path.sep}`) || path.isAbsolute(relativePath)) throw new Error('Review comments must stay inside the selected project.')
  let existing = absolute
  while (!existsSync(existing)) {
    const parent = path.dirname(existing)
    if (parent === existing) throw new Error('The review file path could not be verified.')
    existing = parent
  }
  const canonicalExisting = realpathSync(existing)
  const inside = path.relative(projectRoot, canonicalExisting)
  if (inside === '..' || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside)) throw new Error('Review comments must stay inside the selected project.')
  return relativePath.replace(/\\/g, '/')
}

const isTrustedSender = (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => {
  const frame = event.senderFrame
  if (!frame || frame !== event.sender.mainFrame) return false
  try {
    const url = new URL(frame.url)
    if (isDevelopment) return url.origin === new URL(devRendererUrl).origin
    return url.protocol === 'file:' && path.resolve(fileURLToPath(url)) === getExpectedRendererPath()
  } catch {
    return false
  }
}

const assertTrustedSender = (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => {
  if (!isTrustedSender(event)) throw new Error('This Codic request did not come from the trusted app window.')
}

const readSession = (): Record<string, unknown> | null => {
  const file = authStoragePath()
  if (!existsSync(file)) return null
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure token storage is unavailable on this device.')
  try {
    const decoded = safeStorage.decryptString(readFileSync(file))
    const value: unknown = JSON.parse(decoded)
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
  } catch {
    return null
  }
}

const readAccessToken = () => {
  const session = readSession()
  return typeof session?.access_token === 'string' ? session.access_token : null
}

const storeAuthValue = (key: string, value: string | null) => {
  if (key !== 'codic-auth') throw new Error('Unsupported secure-storage key.')
  const file = authStoragePath()
  const directory = path.dirname(file)
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure token storage is unavailable on this device.')
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  if (value === null) {
    try { unlinkSync(file) } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('Could not erase the saved session. Please try signing out again.')
    }
    return
  }
  const temporaryPath = `${file}.${randomUUID()}.tmp`
  writeFileSync(temporaryPath, safeStorage.encryptString(value), { mode: 0o600 })
  renameSync(temporaryPath, file)
}

let clearSession = (_recoverDraft = false) => storeAuthValue('codic-auth', null)
const freshAccessToken = createSessionRefresh({
  read: readSession,
  write: session => storeAuthValue('codic-auth', JSON.stringify(session)),
  invalidate: recoverDraft => clearSession(recoverDraft),
  apiBase, device: () => deviceInfo(),
})

const requireFreshToken = async () => {
  const token = await freshAccessToken()
  if (!token) throw new Error('Sign in to your Codeva account to use Codic’s model service.')
  return token
}

const signIn = createSignIn({
  device: () => deviceInfo(),
  read() {
    const file = handoffVerifierPath()
    if (!existsSync(file)) return null
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure storage is unavailable on this device.')
    try {
      const raw = safeStorage.decryptString(readFileSync(file))
      const created = statSync(file).mtimeMs
      // Older clients stored a single opaque verifier.
      if (!raw.startsWith('{')) return {verifier: raw, created}
      const record = JSON.parse(raw)
      if (typeof record?.verifier !== 'string') return null
      return {verifier: record.verifier, intent: record.intent === 'signup' ? 'signup' : 'login', created}
    } catch { return null }
  },
  write(verifier, intent) {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure storage is unavailable on this device.')
    const file = handoffVerifierPath()
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
    const temporaryPath = file + '.' + randomUUID() + '.tmp'
    writeFileSync(temporaryPath, safeStorage.encryptString(JSON.stringify({verifier,intent})), { mode: 0o600 })
    renameSync(temporaryPath, file)
  },
  clear() {
    const file = handoffVerifierPath()
    if (existsSync(file)) unlinkSync(file)
  },
}, apiBase)

const requireAccessToken = () => {
  const token = readAccessToken()
  if (!token) throw new Error('Sign in to your Codeva account to use Codic’s model service.')
  return token
}

const assertSignedInSender = (event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent) => {
  assertTrustedSender(event)
  if (__CODIC_LOCAL_PREVIEW_ENABLED__ && localPreviewAccessGranted) return
  requireAccessToken()
}

const isTaskWindowOwner = (event: Electron.IpcMainInvokeEvent, taskId: string) => {
  const owner = taskWindowOwners.get(taskId)
  return Boolean(owner && !owner.isDestroyed() && owner.webContents === event.sender)
}

const requestJson = async <T>(pathName: string, method: 'GET' | 'POST' | 'DELETE' | 'PUT', body?: unknown): Promise<T> => {
  const token = await requireFreshToken()
  const response = await fetch(`${apiBase}/${pathName}`, {
    method, redirect: 'error',
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30_000),
  })
  const payload = await response.json().catch(() => ({})) as Record<string, unknown>
  if (!response.ok) {
    if (response.status === 401 && payload?.error_code === 'codic_device_revoked' && readAccessToken() === token) {
      clearSession()
    }
    const message = typeof payload.error === 'string' ? payload.error : `Codeva returned HTTP ${response.status}.`
    throw new Error(message)
  }
  return payload as T
}

const terminalEnvironment = (): NodeJS.ProcessEnv => {
  const names = process.platform === 'win32'
    ? ['PATH', 'PATHEXT', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'TEMP', 'TMP', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'APPDATA', 'LOCALAPPDATA', 'OS', 'PROCESSOR_ARCHITECTURE']
    : ['PATH', 'HOME', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'TMPDIR']
  const environment: NodeJS.ProcessEnv = {}
  for (const name of names) {
    const value = process.env[name]
    if (value) environment[name] = value
  }
  environment.TERM = 'xterm-256color'
  environment.COLORTERM = 'truecolor'
  return environment
}

const terminalShell = () => process.platform === 'win32'
  ? { file: 'powershell.exe', args: ['-NoLogo', '-NoProfile'] }
  : existsSync('/bin/zsh') ? { file: '/bin/zsh', args: ['-l'] }
    : existsSync('/bin/bash') ? { file: '/bin/bash', args: ['-l'] }
      : { file: '/bin/sh', args: ['-l'] }

const getOwnedTerminal = (event: Electron.IpcMainInvokeEvent, sessionId: unknown) => {
  if (typeof sessionId !== 'string' || !/^[0-9a-f-]{36}$/i.test(sessionId)) throw new Error('Choose a valid terminal session.')
  const session = terminalSessions.get(sessionId)
  if (!session || session.owner !== event.sender) throw new Error('That terminal is closed or belongs to another Codic window.')
  return session
}


const getDeviceId = () => {
  const file = deviceIdPath()
  try {
    const value = readFileSync(file, 'utf8').trim()
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) return value
  } catch {
    // Create a stable identifier for this installation when missing or invalid.
  }
  const id = randomUUID()
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  writeFileSync(file, id, { mode: 0o600 })
  return id
}

const deviceInfo = () => {
  const deviceId = getDeviceId()
  const platform = toCodicApiPlatform(process.platform)
  return {
    deviceId,
    platform,
    appVersion: app.getVersion(),
    displayName: `${app.getName()} on ${platform}`,
  }
}

const registerDevice = async () => {
  await requestJson('codic/devices', 'POST', deviceInfo())
}

const revokeDevice = async () => {
  const deviceId = getDeviceId()
  const token = await requireFreshToken()
  const response = await fetch(`${apiBase}/codic/devices/${encodeURIComponent(deviceId)}`, {
    method: 'DELETE', redirect: 'error', signal: AbortSignal.timeout(15_000),
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!response.ok && !(response.status === 401 && (await response.json().catch(() => null))?.error_code === 'codic_device_revoked')) {
    throw new Error('Could not remove this device. Please try again.')
  }
  if (readAccessToken() === token) clearSession()
}

const emitRuntimeEvent = (event: CodicRuntimeEvent, taskId: string) => {
  const owner = taskWindowOwners.get(taskId)
  if (owner && !owner.isDestroyed()) owner.webContents.send('codic:runtime-event', { event, taskId } satisfies CodicRuntimeEventEnvelope)
  if (event.type === 'run_finished') taskWindowOwners.delete(taskId)
}

const redactHistoryValue = (value: unknown, depth = 0): unknown => {
  if (depth > 8) return '[omitted]'
  if (typeof value === 'string') {
    return SecretScanner.redact(value)
      .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [redacted]')
      .replace(/\b(?:ghp_|github_pat_|sk-|gsk_|sb_secret_)[A-Za-z0-9_-]{12,}/g, '[redacted credential]')
      .replace(/\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, '[redacted token]')
      .replace(/((?:api[_-]?key|access[_-]?token|refresh[_-]?token|password|secret)\s*[:=]\s*)(["']?)[^\s,"'}]+/gi, '$1$2[redacted]')
  }
  if (Array.isArray(value)) return value.slice(0, 200).map((item) => redactHistoryValue(item, depth + 1))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).slice(0, 200).map(([key, item]) => [key, redactHistoryValue(item, depth + 1)]))
  }
  return value
}

let browserReturn: Awaited<ReturnType<typeof listenForBrowser>> | undefined
let browserAttempt = 0
let localTicket: string | undefined
const signInDigest = (value: string) => createHash('sha256').update(value).digest('hex')
let stopPickup: (()=>void) | undefined
let awaitingSave: { sender: number; digest: string; ack: ()=>Promise<void> } | undefined
const stopBrowserReturn = (status = 410) => {
  browserAttempt++
  localTicket = undefined
  stopPickup?.()
  stopPickup = undefined
  browserReturn?.close(status)
  browserReturn = undefined
  awaitingSave = undefined
}
app.on('before-quit', () => stopBrowserReturn())

const handleDeepLink = (value: string) => {
  const callback = parseCodicAuthCallback(value)
  if (!callback) return
  const target = signInWindow && !signInWindow.isDestroyed() ? signInWindow : mainWindow
  if (target && !target.isDestroyed() && !target.webContents.isDestroyed() && !target.webContents.isLoadingMainFrame()) {
    if (target.isMinimized()) target.restore()
    target.show()
    target.focus()
    target.webContents.send('codic:auth-callback', callback)
  } else pendingAuthCallback = callback
}

const protocolLock = app.requestSingleInstanceLock()
app.setName('Codic')
if (process.platform === 'win32') app.setAppUserModelId('com.codeva.codic')
if (!protocolLock) {
  app.quit()
} else {
  app.on('second-instance', (_event, commandLine) => {
    const url = findCodicAuthCallback(commandLine)
    if (url) { handleDeepLink(url); return }
    const target = mainWindow && !mainWindow.isDestroyed()
      ? mainWindow
      : BrowserWindow.getAllWindows().find((window) => !window.isDestroyed())
    if (target?.isMinimized()) target.restore()
    target?.focus()
  })

  if (process.platform === 'darwin') {
    app.on('open-url', (event, url) => {
      event.preventDefault()
      handleDeepLink(url)
    })
  }

  const startupCallback = findCodicAuthCallback(process.argv)
  if (startupCallback) handleDeepLink(startupCallback)

  function watchForSignIn() {
    stopPickup?.()
    stopPickup = signIn.watch(ticket => handleDeepLink('codic://auth/callback?ticket=' + ticket))
  }

  const createWindow = async (initialThread?: { workspacePath: string; threadId: string }, options: { makeMain?: boolean; empty?: boolean; chat?:string } = {}) => {
    const iconPath = app.isPackaged
      ? path.join(process.resourcesPath, 'icon.ico')
      : path.join(app.getAppPath(), 'assets', 'brand', 'codic-icon.ico')
    const window = new BrowserWindow({
      width: 1480,
      height: 940,
      minWidth: MIN_WINDOW.width,
      minHeight: MIN_WINDOW.height,
      show: false,
      frame: false,
      backgroundColor: '#10110f',
      title: 'Codic',
      icon: process.platform === 'win32' && existsSync(iconPath) ? iconPath : undefined,
      webPreferences: {
        preload: path.join(app.getAppPath(), 'dist/preload/index.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
      },
    })

    if (!initialThread && options.makeMain !== false) mainWindow = window
    window.webContents.setWindowOpenHandler(({ url }) => {
      try {
        const parsed = new URL(url)
        const local = parsed.protocol === 'http:' && ['127.0.0.1','[::1]','localhost'].includes(parsed.hostname)
        if (!parsed.username && !parsed.password && (local || parsed.protocol === 'https:')) void shell.openExternal(parsed.toString()).catch(() => {})
      } catch {
        // Reject malformed links.
      }
      return { action: 'deny' }
    })
    window.webContents.on('will-navigate', (event, navigationUrl) => {
      try {
        const nextUrl = new URL(navigationUrl)
        const allowed = isDevelopment
          ? nextUrl.origin === new URL(devRendererUrl).origin
          : nextUrl.protocol === 'file:' && path.resolve(fileURLToPath(nextUrl)) === getExpectedRendererPath()
        if (!allowed) event.preventDefault()
      } catch {
        event.preventDefault()
      }
    })
    window.webContents.on('will-attach-webview', (event) => event.preventDefault())
    window.once('ready-to-show', () => { if (!window.isDestroyed()) window.show() })
    const sendWindowState = () => {
      if (!window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('codic:window-state', { maximized: window.isMaximized() })
    }
    window.on('close', (event) => {
      // Keep running in the tray when the user chose that and the app is not quitting.
      if (mainWindow === window && !appIsQuitting && desktopIntegration?.shouldHideInsteadOfClose()) {
        event.preventDefault()
        window.hide()
      }
    })
    window.on('maximize', sendWindowState)
    window.on('unmaximize', sendWindowState)
    window.webContents.on('did-finish-load', () => {
      sendWindowState()
      if (!pendingAuthCallback && !stopPickup && window === mainWindow) {
        try { watchForSignIn() } catch { /* The sign-in screen reports secure storage failures. */ }
      }
      if (pendingAuthCallback && window === (signInWindow ?? mainWindow) && !window.isDestroyed() && !window.webContents.isDestroyed()) {
        window.webContents.send('codic:auth-callback', pendingAuthCallback)
        pendingAuthCallback = null
      }
    })
    // Electron emits `closed` after the BrowserWindow's native handle is gone.
    // Keep the WebContents reference now; reading window.webContents inside the
    // `closed` callback can throw “Object has been destroyed” on Windows.
    const ownerContents = window.webContents
    const ownerId = ownerContents.id
    window.on('closed', () => {
      if (signInWindow === window) signInWindow = null
      if (mainWindow === window) {
        mainWindow = null
        if (companionWindow && !companionWindow.isDestroyed()) companionWindow.close()
        companionWindow = null
        if (!appIsQuitting && companionEnabled) {
          companionEnabled = false
          saveCompanionPreferences()
        }
      }
      cancelProjectScans(ownerId)
      stopWorkspaceProcesses(ownerId)
      cancelTasksForOwner(taskWindowOwners, window, (taskId) => runtimeBridge?.cancelTask(taskId))
      for (const [sessionId, session] of terminalSessions) {
        if (session.owner !== ownerContents) continue
        terminalSessions.delete(sessionId)
        session.terminal.kill()
      }
    })

    if (isDevelopment) {
      const rendererUrl = new URL(devRendererUrl)
      if (initialThread) {
        rendererUrl.hash = '/classic'
        rendererUrl.searchParams.set('project', initialThread.workspacePath)
        rendererUrl.searchParams.set('thread', initialThread.threadId)
      }
      if (options.empty) rendererUrl.searchParams.set('new', '1')
      if (options.chat) rendererUrl.hash = '/local/'+encodeURIComponent(options.chat)
      await window.loadURL(rendererUrl.toString())
    } else {
      await window.loadFile(getExpectedRendererPath(), initialThread
        ? { hash: '/classic', query: { project: initialThread.workspacePath, thread: initialThread.threadId } }
        : options.chat ? {hash:'/local/'+encodeURIComponent(options.chat)} : options.empty ? { query: { new: '1' } } : undefined)
    }
    return window
  }

  const companionState = () => ({enabled:companionEnabled, activity:companionActivity, library:petLibrary, shortcut:petShortcut})
  const publishCompanionState = () => {
    const state = companionState()
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
      mainWindow.webContents.send('codic:companion-state', state)
    }
    if (companionWindow && !companionWindow.isDestroyed() && !companionWindow.webContents.isDestroyed()) {
      companionWindow.webContents.send('codic:companion-activity', companionActivity)
      companionWindow.webContents.send('codic:companion-state', state)
    }
    return state
  }

  const setCompanionActivity = (activity: CompanionActivity, taskId: string, event: CodicRuntimeEvent) => {
    if (companionActivityTimer) clearTimeout(companionActivityTimer)
    companionActivityTimer = null
    if (event.type === 'run_finished') companionTaskActivities.delete(taskId)
    else companionTaskActivities.set(taskId, activity)

    const activeStatuses = [...companionTaskActivities.values()]
    const activeActivity = (['approval', 'error', 'working', 'thinking'] as const).find((status) => activeStatuses.includes(status))
    if (activeActivity) {
      companionActivity = activeActivity
      publishCompanionState()
      return
    }

    companionActivity = event.type === 'run_finished' ? activity : 'idle'
    publishCompanionState()
    if (event.type === 'run_finished' && (activity === 'completed' || activity === 'error' || activity === 'cancelled')) {
      companionActivityTimer = setTimeout(() => {
        companionActivityTimer = null
        companionActivity = 'idle'
        publishCompanionState()
      }, 5_000)
      companionActivityTimer.unref()
    }
  }

  const saveCompanionPreferences = () => {
    const file = companionPreferencesPath()
    const temporary = `${file}.tmp`
    try {
      mkdirSync(path.dirname(file), { recursive: true })
      writeFileSync(temporary, JSON.stringify({ enabled: companionEnabled, bounds: companionBounds, library:petLibrary }), { encoding: 'utf8', mode: 0o600 })
      renameSync(temporary, file)
      return true
    } catch {
      try { unlinkSync(temporary) } catch { /* A failed optional position save should not interrupt Codic. */ }
      return false
    }
  }

  const readCompanionPreferences = () => {
    try {
      const value: unknown = JSON.parse(readFileSync(companionPreferencesPath(), 'utf8'))
      if (!value || typeof value !== 'object' || Array.isArray(value)) return
      const candidate = value as Record<string, unknown>
      companionEnabled = candidate.enabled === true
      try { petLibrary=validateLibrary(candidate.library) } catch { petLibrary=defaultLibrary }
      const bounds = candidate.bounds
      if (bounds && typeof bounds === 'object' && !Array.isArray(bounds)) {
        const saved = bounds as Record<string, unknown>
        if (['x', 'y', 'width', 'height'].every((key) => typeof saved[key] === 'number' && Number.isSafeInteger(saved[key]))) {
          const x = Number(saved.x)
          const y = Number(saved.y)
          const width = Number(saved.width)
          const height = Number(saved.height)
          if (Math.abs(x) <= 10_000_000 && Math.abs(y) <= 10_000_000 && width > 0 && width <= 10_000 && height > 0 && height <= 10_000) {
            companionBounds = { x, y, width, height }
          }
        }
      }
    } catch {
      companionEnabled = false
      companionBounds = null
    }
  }

  const createCompanionWindow = async () => {
    if (companionWindow && !companionWindow.isDestroyed()) {
      companionWindow.setIgnoreMouseEvents(false)
      companionWindow.showInactive()
      return companionWindow
    }
    const cursorDisplay = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    const savedCenter = companionBounds
      ? { x: companionBounds.x + Math.round(companionBounds.width / 2), y: companionBounds.y + Math.round(companionBounds.height / 2) }
      : null
    const savedDisplay = savedCenter ? screen.getDisplayNearestPoint(savedCenter) : cursorDisplay
    const area = savedDisplay.workArea
    const bounds = companionBounds
      ? clampCompanionBounds(companionBounds, area)
      : getInitialCompanionBounds(area)
    companionBounds = bounds
    const window = new BrowserWindow({
      ...bounds,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: true,
      movable: true,
      minWidth: 240,
      minHeight: 350,
      maxWidth: 420,
      maxHeight: 600,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      title: 'Codic companion',
      webPreferences: {
        preload: path.join(app.getAppPath(), 'dist/preload/index.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
      },
    })
    companionWindow = window
    window.setAlwaysOnTop(true, 'floating')
    window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false })
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    window.webContents.on('will-navigate', (event, navigationUrl) => {
      try {
        const nextUrl = new URL(navigationUrl)
        const allowed = isDevelopment
          ? nextUrl.origin === new URL(devRendererUrl).origin
          : nextUrl.protocol === 'file:' && path.resolve(fileURLToPath(nextUrl)) === getExpectedRendererPath()
        if (!allowed) event.preventDefault()
      } catch {
        event.preventDefault()
      }
    })
    window.webContents.on('will-attach-webview', (event) => event.preventDefault())
    window.once('ready-to-show', () => {
      if (!window.isDestroyed() && companionEnabled) window.showInactive()
    })
    const persistBounds = () => {
      if (window.isDestroyed()) return
      const current = window.getBounds()
      const workArea = screen.getDisplayMatching(current).workArea
      const clamped = clampCompanionBounds(current, workArea)
      if (current.x !== clamped.x || current.y !== clamped.y || current.width !== clamped.width || current.height !== clamped.height) {
        window.setBounds(clamped)
      }
      companionBounds = clamped
      if (companionMoveTimer) clearTimeout(companionMoveTimer)
      companionMoveTimer = setTimeout(() => { companionMoveTimer = null; saveCompanionPreferences() }, 140)
      companionMoveTimer.unref()
    }
    window.on('move', persistBounds)
    window.on('resize', persistBounds)
    window.on('closed', () => {
      if (companionWindow === window) {
        companionWindow = null
        if (!appIsQuitting && companionEnabled) {
          companionEnabled = false
          saveCompanionPreferences()
          publishCompanionState()
        }
      }
    })
    if (isDevelopment) {
      const rendererUrl = new URL(devRendererUrl)
      rendererUrl.searchParams.set('companion', '1')
      await window.loadURL(rendererUrl.toString())
    } else {
      await window.loadFile(getExpectedRendererPath(), { query: { companion: '1' } })
    }
    return window
  }

  const disableCompanion = () => {
    companionEnabled = false
    if (companionMoveTimer) clearTimeout(companionMoveTimer)
    companionMoveTimer = null
    saveCompanionPreferences()
    if (companionWindow && !companionWindow.isDestroyed()) companionWindow.hide()
    publishCompanionState()
  }

  const showPet = async (focus=false) => {
    companionEnabled = true
    try {
      const window = await createCompanionWindow()
      if (companionEnabled && focus && !window.isDestroyed()) {window.show(); window.focus()}
    } catch (error) {
      companionEnabled = false
      throw error
    } finally {
      saveCompanionPreferences()
      publishCompanionState()
    }
  }

  app.whenReady().then(async () => {
    // Disposable test copies and development builds must not replace the installed protocol handler.
    if (app.isPackaged && !app.commandLine.hasSwitch('user-data-dir')) {
      app.setAsDefaultProtocolClient('codic')
    }
    readCompanionPreferences()
    configureAutoUpdater()
    localStore = CodicLocalStore.open(path.join(app.getPath('userData'), 'codic.sqlite'))
    const providers=new ProviderStore(path.join(app.getPath('userData'),'providers'),safeStorage,()=>{
      const user=readSession()?.user as {id?:unknown}|undefined
      return typeof user?.id==='string' ? user.id : null
    },data=>requestJson('codic/direct-usage','POST',data))
    runtimeBridge = new CodicRuntimeBridge({
      providers,
      apiBaseUrl: apiBase,
      getAccessToken: freshAccessToken,
      onEvent: (event, taskId) => {
        const scheduledStartState = scheduledStartStates.get(taskId)
        if (event.type === 'run_finished' && scheduledStartState) scheduledStartState.finished = true
        const activity = activityFromRuntimeEvent(event)
        if (activity) setCompanionActivity(activity, taskId, event)
        if (!ephemeralTaskIds.has(taskId)) {
          try {
            localStore?.appendTaskEvent({ id: randomUUID(), taskId, type: event.type, payload: redactHistoryValue(event) })
            if (event.type === 'run_finished') {
              const state = event.reason === 'cancelled' ? 'cancelled' : event.reason === 'end_turn' ? 'completed' : 'failed'
              const error = event.error || (event.reason === 'max_iterations' ? 'The run reached its step limit before completing.' : undefined)
              localStore?.finishTask(taskId, state, error ? String(redactHistoryValue(error)) : undefined)
            }
          } catch {
            // A local history write failure must not interrupt the user's agent run.
          }
        }
        desktopIntegration?.engine?.handleRuntimeEvent(event, taskId)
        emitRuntimeEvent(event, taskId)
        if (event.type === 'run_finished') ephemeralTaskIds.delete(taskId)
      },
    })

    const stopComputerUse = registerComputerUse(assertSignedInSender)
    powerMonitor.on('lock-screen', stopComputerUse)
    powerMonitor.on('suspend', stopComputerUse)
    app.once('before-quit', () => {
      stopComputerUse()
      powerMonitor.removeListener('lock-screen', stopComputerUse)
      powerMonitor.removeListener('suspend', stopComputerUse)
    })
    ipcMain.handle('codic:app-info', (event) => {
      assertTrustedSender(event)
      return { version: app.getVersion(), platform: process.platform }
    })
    ipcMain.handle('codic:app-quit', (event) => {
      assertTrustedSender(event)
      app.quit()
    })
    ipcMain.handle('codic:open-website', async (event, page: unknown) => {
      assertTrustedSender(event)
      const allowedPages = new Set(['/help', '/status', '/contact', '/codic', '/codic/account', '/community', '/downloads/codic', '/pricing', '/privacy-policy', '/terms-of-service'])
      if (typeof page !== 'string' || !allowedPages.has(page)) throw new Error('Choose a Codeva help page.')
      await shell.openExternal(new URL(page, website).href)
    })
    ipcMain.handle('codic:check-updates', async (event): Promise<CodicUpdateCheck> => {
      assertTrustedSender(event)
      return checkForCodicUpdates()
    })
    ipcMain.handle('codic:get-update-state', (event) => {
      assertTrustedSender(event)
      return codicUpdateState
    })
    ipcMain.handle('codic:download-update', async (event) => {
      assertTrustedSender(event)
      await downloadCodicUpdate()
    })
    ipcMain.handle('codic:install-update', (event) => {
      assertTrustedSender(event)
      return installCodicUpdate()
    })
    let gpuExits = 0
    app.on('child-process-gone', (_, details) => {
      if (details.type === 'GPU' && details.reason !== 'clean-exit') gpuExits++
    })
    const sampleResources = () => {
      if (!localStore?.recordingEnabled()) return
      const metrics = app.getAppMetrics()
      const { children, failures, queued } = workspaceActivity()
      const privateMb = metrics.length && metrics.every(m => typeof m.memory.privateBytes === 'number')
        ? Math.round(metrics.reduce((kb, m) => kb + m.memory.privateBytes!, 0) / 1024) : null
      const gpu = metrics.filter(m => m.type === 'GPU')
      const cpu = (rows: typeof metrics) => rows.length && rows.every(m => Number.isFinite(m.cpu.percentCPUUsage))
        ? Number(rows.reduce((total, m) => total + m.cpu.percentCPUUsage, 0).toFixed(2)) : null
      localStore.recordResources({ time: Date.now(), processes: metrics.length, privateMb,
        cpuPercent: cpu(metrics), gpuCpuPercent: cpu(gpu), gpuExits,
        gpuWorkingMb: gpu.length ? Math.round(gpu.reduce((kb, m) => kb + m.memory.workingSetSize, 0) / 1024) : null,
        children, queued, terminals: terminalSessions.size, failures })
    }
    const capture = () => {
      try { sampleResources() } catch { /* Don't block startup or crash the main process on a storage error. */ }
    }
    capture()
    const sampler = setInterval(capture, 60_000)
    sampler.unref()
    app.once('before-quit', () => clearInterval(sampler))
    ipcMain.handle('codic:diagnostics-config', (event, action: unknown) => {
      assertSignedInSender(event)
      if (action === 'cancel-queued') return cancelQueuedCommands(event.sender.id)
      if (action !== 'start' && action !== 'erase') throw new Error('Unknown diagnostic action.')
      localStore?.setRecording(action === 'start')
      if (action === 'start') sampleResources()
    })
    ipcMain.handle('codic:task-manager-data', (event): CodicDiagnostics => {
      assertSignedInSender(event)
      const metrics = app.getAppMetrics()
      const processes = metrics.map((metric) => ({
        name: metric.name || metric.type,
        type: metric.type,
        pid: metric.pid,
        cpuPercent: Math.max(0, metric.cpu.percentCPUUsage),
        memoryMb: Math.max(0, metric.memory.workingSetSize / 1024),
      }))
      return {
        workspace: workspaceActivity(event.sender.id), terminals: terminalSessions.size,
        recording: !!localStore?.recordingEnabled(), samples: localStore?.resourceHistory() ?? [],
        version: app.getVersion(), platform: process.platform, processCount: processes.length,
        memoryMb: processes.reduce((total, item) => total + item.memoryMb, 0), processes,
      }
    })
    ipcMain.handle('codic:trace-start', async (event) => {
      assertSignedInSender(event)
      if (performanceTraceRunning) return
      await contentTracing.startRecording({ included_categories: ['electron', 'devtools.timeline', 'blink.user_timing', 'v8.execute'] })
      performanceTraceRunning = true
    })
    ipcMain.handle('codic:trace-stop', async (event) => {
      assertSignedInSender(event)
      if (!performanceTraceRunning) return null
      const owner = BrowserWindow.fromWebContents(event.sender)
      const filename = `Codic-performance-${new Date().toISOString().replace(/[:.]/g, '-')}.pftrace`
      const saveOptions = {
        title: 'Save Codic performance trace', defaultPath: path.join(app.getPath('documents'), filename),
        filters: [{ name: 'Performance trace', extensions: ['pftrace'] }],
      }
      const result = owner || mainWindow
        ? await dialog.showSaveDialog(owner || mainWindow!, saveOptions)
        : await dialog.showSaveDialog(saveOptions)
      if (result.canceled || !result.filePath) return null
      const savedPath = await contentTracing.stopRecording(result.filePath)
      performanceTraceRunning = false
      return savedPath
    })
    const snapshotDir = path.join(app.getPath('userData'), 'snapshots')
    const snapshotName = /^Codic-[0-9T.Z-]+-[a-f0-9]{8}\.(png|jpg|md)$/
    ipcMain.handle('codic:snapshot-save', async (event, rect: Electron.Rectangle, markdown: unknown) => {
      assertSignedInSender(event)
      const scale = event.sender.getZoomFactor()
      const values = [rect.x,rect.y,rect.width,rect.height].map(n => Math.round(n * scale))
      const [x,y,width,height] = values
      if (!values.every(Number.isFinite) || x<0 || y<0 || width<1 || height<1 || width*height>32000000) throw new Error('No visible chat to capture.')
      const format = desktopIntegration?.settings.get<string>('snapshotFormat')
      const ext = format === 'markdown' ? 'md' : format === 'jpeg' ? 'jpg' : 'png'
      const name = 'Codic-' + new Date().toISOString().replaceAll(':','-') + '-' + randomUUID().slice(0,8) + '.' + ext
      let data: Buffer | string
      if (ext === 'md') {
        if (typeof markdown !== 'string' || !markdown.trim() || markdown.length > 4000000) throw new Error('The conversation is empty or too long for a Markdown snapshot.')
        data = markdown
      } else {
        const image = await event.sender.capturePage({x,y,width,height})
        if (image.isEmpty()) throw new Error('Failed to capture the visible chat.')
        data = ext === 'jpg' ? image.toJPEG(90) : image.toPNG()
      }
      await mkdir(snapshotDir,{recursive:true})
      await writeFile(path.join(snapshotDir,name),data,{flag:'wx'})
      return name
    })
    ipcMain.handle('codic:snapshot-list', async event=>{
      assertSignedInSender(event)
      if (!existsSync(snapshotDir)) return []
      return (await readdir(snapshotDir)).filter(n=>snapshotName.test(n)).sort().reverse().slice(0,20)
    })
    ipcMain.handle('codic:snapshot-show', async (event,name:unknown)=>{
      assertSignedInSender(event)
      await mkdir(snapshotDir,{recursive:true})
      if (typeof name==='string' && snapshotName.test(name)) shell.showItemInFolder(path.join(snapshotDir,name))
      else {
        const error = await shell.openPath(snapshotDir)
        if (error) throw new Error(error)
      }
    })
    const mcp = new McpRegistry(path.join(app.getPath('userData'),'mcp'),safeStorage,()=>{
      const user=readSession()?.user as {id?:unknown}|undefined
      return typeof user?.id==='string' ? user.id : null
    })
    ipcMain.handle('codic:mcp',async (event,command)=>{
      assertSignedInSender(event)
      const owner=BrowserWindow.fromWebContents(event.sender)
      if (!owner) throw new Error('Open Codic to manage MCP servers.')
      return mcp.dispatch(command,async detail=>{
        const {response}=await dialog.showMessageBox(owner,{
          type:'warning',buttons:['Cancel','Allow once'],defaultId:0,cancelId:0,
          title:'Codic · MCP',message:'Allow this request to an external server?',detail
        })
        assertSignedInSender(event)
        return response===1
      })
    })
    const closeBrowserTabs = installBrowserTabs(assertSignedInSender, { apiBaseUrl:apiBase, getAccessToken:requireFreshToken }, providers)
    ipcMain.handle('codic:browser-open', async (event, requestedUrl: unknown) => {
      assertSignedInSender(event)
      const target = typeof requestedUrl === 'string' && requestedUrl ? requestedUrl : 'https://cybermindcli.info/help'
      let parsed: URL
      try { parsed = new URL(target) } catch { throw new Error('Enter a valid HTTPS address.') }
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw new Error('Codic Browser only opens secure HTTPS pages.')
      if (browserWindow && !browserWindow.isDestroyed()) {
        const currentBrowserWindow = browserWindow
        if (!currentBrowserWindow.webContents.isDestroyed()) {
          currentBrowserWindow.show()
          currentBrowserWindow.focus()
          if (currentBrowserWindow.webContents.getURL() !== parsed.href) {
            try { await currentBrowserWindow.loadURL(parsed.href) }
            catch (error) { if (!currentBrowserWindow.isDestroyed()) throw error }
          }
          return
        }
        browserWindow = null
      }
      const owner = BrowserWindow.fromWebContents(event.sender)
      browserWindow = new BrowserWindow({
        width: 1180, height: 780, minWidth: 360, minHeight: 480, show: false, title: 'Codic Browser',
        ...(owner ? { parent: owner } : {}),
        webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, partition: 'persist:codic-browser' },
      })
      const currentBrowserWindow = browserWindow
      currentBrowserWindow.webContents.setWindowOpenHandler(({ url }) => {
        try { const child = new URL(url); if (child.protocol === 'https:') void shell.openExternal(child.href) } catch { /* Reject malformed links. */ }
        return { action: 'deny' }
      })
      currentBrowserWindow.webContents.on('will-navigate', (navigationEvent, navigationUrl) => {
        try { if (new URL(navigationUrl).protocol !== 'https:') navigationEvent.preventDefault() }
        catch { navigationEvent.preventDefault() }
      })
      currentBrowserWindow.once('ready-to-show', () => { if (!currentBrowserWindow.isDestroyed()) currentBrowserWindow.show() })
      currentBrowserWindow.on('closed', () => { if (browserWindow === currentBrowserWindow) browserWindow = null })
      try { await currentBrowserWindow.loadURL(parsed.href) }
      catch (error) { if (!currentBrowserWindow.isDestroyed()) throw error }
    })
    ipcMain.handle('codic:browser-action', async (event, action: unknown) => {
      assertSignedInSender(event)
      const browser = browserWindow
      if (!browser || browser.isDestroyed() || browser.webContents.isDestroyed()) return
      if (action === 'back' && browser.webContents.canGoBack()) browser.webContents.goBack()
      else if (action === 'forward' && browser.webContents.canGoForward()) browser.webContents.goForward()
      else if (action === 'reload') browser.webContents.reload()
      else if (action === 'external') {
        const current = new URL(browser.webContents.getURL())
        if (current.protocol === 'https:') await shell.openExternal(current.href)
      } else if (action === 'close') browser.close()
    })
    ipcMain.handle('codic:choose-workspace', async (event) => {
      assertSignedInSender(event)
      const result = await dialog.showOpenDialog({ properties: ['openDirectory'], title: 'Open a project folder' })
      if (result.canceled || !result.filePaths[0]) return null
      const chosenPath = realpathSync(path.resolve(result.filePaths[0]))
      const name = path.basename(chosenPath) || chosenPath
      if (localStore) {
        const existing = localStore.findProjectByPath(chosenPath)
        localStore.addProject({ id: existing?.id || randomUUID(), path: chosenPath, name })
      }
      return { path: chosenPath, name }
    })
    ipcMain.handle('codic:choose-new-project', async (event) => {
      assertSignedInSender(event)
      const result = await dialog.showOpenDialog({
        properties: ['openDirectory', 'createDirectory'],
        title: 'Create or choose a project folder',
        buttonLabel: 'Open project',
      })
      if (result.canceled || !result.filePaths[0]) return null
      const chosenPath = realpathSync(path.resolve(result.filePaths[0]))
      const name = path.basename(chosenPath) || chosenPath
      if (localStore) {
        const existing = localStore.findProjectByPath(chosenPath)
        localStore.addProject({ id: existing?.id || randomUUID(), path: chosenPath, name })
      }
      return { path: chosenPath, name }
    })
    // "Start without a project": a scratch working directory under the Codic data folder, registered like any
    // other saved project. Seamed so a future build can point scratch work somewhere else.
    ipcMain.handle('codic:create-scratch-workspace', (event) => {
      assertSignedInSender(event)
      const scratchRoot = path.join(app.getPath('userData'), 'scratchpad')
      mkdirSync(scratchRoot, { recursive: true })
      const chosenPath = realpathSync(path.resolve(scratchRoot))
      const name = 'Scratchpad'
      if (localStore) {
        const existing = localStore.findProjectByPath(chosenPath)
        localStore.addProject({ id: existing?.id || randomUUID(), path: chosenPath, name })
      }
      return { path: chosenPath, name }
    })
    ipcMain.handle('codic:choose-context-files', async (event) => {
      assertSignedInSender(event)
      const result = await dialog.showOpenDialog({
        title: 'Add files to prompt context',
        buttonLabel: 'Attach files',
        properties: ['openFile', 'multiSelections'],
      })
      if (result.canceled || result.filePaths.length === 0) return { attachments: [], skippedFiles: 0 }
      const selection = readSelectedContextFiles(result.filePaths)
      if (selection.files.length === 0) throw new Error('No supported text files were selected. Credentials, binary files, and files over 64 KB are excluded.')
      return { attachments: registerContextFiles(event.sender, selection.files), skippedFiles: selection.skipped }
    })
    ipcMain.handle('codic:choose-context-folder', async (event) => {
      assertSignedInSender(event)
      const result = await dialog.showOpenDialog({
        title: 'Add a project folder to prompt context',
        buttonLabel: 'Attach folder',
        properties: ['openDirectory'],
      })
      if (result.canceled || !result.filePaths[0]) return { attachments: [], skippedFiles: 0 }
      const selection = readSelectedContextFolder(result.filePaths[0])
      if (selection.files.length === 0) throw new Error('No supported text files were found in that folder. Generated folders, credentials, binary files, and files over 64 KB are excluded.')
      return { attachments: registerContextFiles(event.sender, selection.files), skippedFiles: selection.skipped }
    })
    ipcMain.handle('codic:remove-context-attachment', (event, attachmentId: unknown) => {
      assertSignedInSender(event)
      if (typeof attachmentId !== 'string') return false
      const attachments = pendingContextAttachments.get(event.sender)
      if (!attachments?.delete(attachmentId)) return false
      if (attachments.size === 0) pendingContextAttachments.delete(event.sender)
      return true
    })
    ipcMain.handle('codic:list-projects', (event) => {
      assertSignedInSender(event)
      return (localStore?.listProjects() ?? [])
        .filter((project) => {
          try { return statSync(project.path).isDirectory() } catch { return false }
        })
        .map(({ path: projectPath, name }) => ({ path: projectPath, name }))
    })
    ipcMain.handle('codic:select-saved-project', (event, workspacePath: unknown) => {
      assertSignedInSender(event)
      const project = requireSavedProject(workspacePath)
      if (!statSync(project.path).isDirectory()) throw new Error('That saved project folder is no longer available.')
      return { path: project.path, name: project.name }
    })
    ipcMain.handle('codic:list-threads', (event, workspacePath: unknown) => {
      assertSignedInSender(event)
      if (!localStore) return []
      const project = requireSavedProject(workspacePath)
      return listThreadSummaries(localStore, project.id)
    })
    ipcMain.handle('codic:list-archived-threads', (event, workspacePath: unknown) => {
      assertSignedInSender(event)
      if (!localStore) return []
      const project = requireSavedProject(workspacePath)
      return listThreadSummaries(localStore, project.id, 100, true).filter((thread) => thread.archived)
    })
    ipcMain.handle('codic:load-thread', (event, request: unknown) => {
      assertSignedInSender(event)
      if (!localStore || !request || typeof request !== 'object') throw new Error('Task history is not available yet.')
      const value = request as Record<string, unknown>
      if (typeof value.workspacePath !== 'string' || typeof value.threadId !== 'string' || !/^[0-9a-f-]{36}$/i.test(value.threadId)) {
        throw new Error('Choose a valid task from this project.')
      }
      const project = requireSavedProject(value.workspacePath)
      return loadThreadHistory(localStore, project.id, value.threadId)
    })
    ipcMain.handle('codic:rename-thread', (event, request: unknown) => {
      assertSignedInSender(event)
      if (!localStore || !request || typeof request !== 'object') throw new Error('Task history is not available yet.')
      const value = request as Record<string, unknown>
      if (typeof value.workspacePath !== 'string' || typeof value.threadId !== 'string' || !/^[0-9a-f-]{36}$/i.test(value.threadId) || typeof value.title !== 'string') {
        throw new Error('Choose a valid task and title.')
      }
      const project = requireSavedProject(value.workspacePath)
      const thread = localStore.renameThread(project.id, value.threadId, value.title)
      return listThreadSummaries(localStore, project.id, 100, true).find((item) => item.id === thread.id)!
    })
    ipcMain.handle('codic:set-thread-pinned', (event, request: unknown) => {
      assertSignedInSender(event)
      if (!localStore || !request || typeof request !== 'object') throw new Error('Task history is not available yet.')
      const value = request as Record<string, unknown>
      if (typeof value.workspacePath !== 'string' || typeof value.threadId !== 'string' || !/^[0-9a-f-]{36}$/i.test(value.threadId) || typeof value.pinned !== 'boolean') {
        throw new Error('Choose a valid task and pin setting.')
      }
      const project = requireSavedProject(value.workspacePath)
      const thread = localStore.setThreadPinned(project.id, value.threadId, value.pinned)
      return listThreadSummaries(localStore, project.id, 100, true).find((item) => item.id === thread.id)!
    })
    ipcMain.handle('codic:set-thread-archived', (event, request: unknown) => {
      assertSignedInSender(event)
      if (!localStore || !request || typeof request !== 'object') throw new Error('Task history is not available yet.')
      const value = request as Record<string, unknown>
      if (typeof value.workspacePath !== 'string' || typeof value.threadId !== 'string' || !/^[0-9a-f-]{36}$/i.test(value.threadId) || typeof value.archived !== 'boolean') {
        throw new Error('Choose a valid task and archive setting.')
      }
      const project = requireSavedProject(value.workspacePath)
      const thread = localStore.setThreadArchived(project.id, value.threadId, value.archived)
      return listThreadSummaries(localStore, project.id, 100, true).find((item) => item.id === thread.id)!
    })
    ipcMain.handle('codic:fork-thread', (event, request: unknown) => {
      assertSignedInSender(event)
      if (!localStore || !request || typeof request !== 'object') throw new Error('Task history is not available yet.')
      const value = request as Record<string, unknown>
      if (typeof value.workspacePath !== 'string' || typeof value.threadId !== 'string' || !/^[0-9a-f-]{36}$/i.test(value.threadId) ||
          (value.mode !== 'fork' && value.mode !== 'side-chat')) throw new Error('Choose a valid task branch.')
      const project = requireSavedProject(value.workspacePath)
      const parent = localStore.getThread(project.id, value.threadId)
      if (!parent) throw new Error('This task does not belong to the selected project.')
      const prefix = value.mode === 'side-chat' ? 'Side chat: ' : 'Fork: '
      const thread = localStore.createThread({
        id: randomUUID(),
        projectId: project.id,
        title: `${prefix}${parent.title}`.slice(0, 160),
        parentThreadId: parent.id,
      })
      return listThreadSummaries(localStore, project.id, 100, true).find((item) => item.id === thread.id)!
    })
    ipcMain.handle('codic:list-scheduled-tasks', (event, workspacePath: unknown) => {
      assertSignedInSender(event)
      if (!localStore) return []
      const project = requireSavedProject(workspacePath)
      return localStore.listScheduledTasks(project.id)
    })
    ipcMain.handle('codic:create-scheduled-task', (event, request: unknown) => {
      assertSignedInSender(event)
      if (!localStore || !request || typeof request !== 'object') throw new Error('Scheduled tasks are not available yet.')
      const value = request as Record<string, unknown>
      if (typeof value.workspacePath !== 'string' || typeof value.title !== 'string' || typeof value.prompt !== 'string' ||
          typeof value.model !== 'string' || typeof value.nextRunAt !== 'string' ||
          (value.sourceThreadId !== null && (typeof value.sourceThreadId !== 'string' || !/^[0-9a-f-]{36}$/i.test(value.sourceThreadId))) ||
          (value.reasoningEffort !== 'low' && value.reasoningEffort !== 'medium' && value.reasoningEffort !== 'high') ||
          (value.recurrence !== 'once' && value.recurrence !== 'daily' && value.recurrence !== 'weekly' && value.recurrence !== 'interval')) {
        throw new Error('Enter a valid scheduled task.')
      }
      const intervalMinutes = value.recurrence === 'interval' ? Number(value.intervalMinutes) : null
      if (value.recurrence === 'interval' && (!Number.isInteger(intervalMinutes) || (intervalMinutes as number) < 1 || (intervalMinutes as number) > 10_080)) {
        throw new Error('Choose an interval between 1 and 10080 minutes.')
      }
      const project = requireSavedProject(value.workspacePath)
      const existing = localStore.listScheduledTasks(project.id)
      if (existing.filter((task) => task.enabled).length >= 100) throw new Error('This project already has 100 active schedules.')
      const nextRun = new Date(value.nextRunAt)
      const now = Date.now()
      if (!Number.isFinite(nextRun.getTime()) || nextRun.getTime() < now + 60_000 || nextRun.getTime() > now + 366 * 24 * 60 * 60_000) {
        throw new Error('Choose a run time between one minute and one year from now.')
      }
      if (value.title.length > 160 || !value.title.trim() || !value.prompt.trim() || value.prompt.length > 20_000 || !value.model.trim()) {
        throw new Error('The title, prompt, or model is invalid.')
      }
      return localStore.createScheduledTask({
        id: randomUUID(),
        projectId: project.id,
        sourceThreadId: value.sourceThreadId as string | null,
        title: String(redactHistoryValue(value.title)),
        prompt: String(redactHistoryValue(value.prompt)),
        model: value.model,
        reasoningEffort: value.reasoningEffort,
        recurrence: value.recurrence,
        intervalMinutes,
        nextRunAt: nextRun.toISOString(),
      })
    })
    ipcMain.handle('codic:set-scheduled-task-enabled', (event, request: unknown) => {
      assertSignedInSender(event)
      if (!localStore || !request || typeof request !== 'object') throw new Error('Scheduled tasks are not available yet.')
      const value = request as Record<string, unknown>
      if (typeof value.workspacePath !== 'string' || typeof value.scheduleId !== 'string' || !/^[0-9a-f-]{36}$/i.test(value.scheduleId) || typeof value.enabled !== 'boolean') {
        throw new Error('Choose a valid schedule setting.')
      }
      const project = requireSavedProject(value.workspacePath)
      return localStore.setScheduledTaskEnabled(project.id, value.scheduleId, value.enabled)
    })
    ipcMain.handle('codic:delete-scheduled-task', (event, request: unknown) => {
      assertSignedInSender(event)
      if (!localStore || !request || typeof request !== 'object') throw new Error('Scheduled tasks are not available yet.')
      const value = request as Record<string, unknown>
      if (typeof value.workspacePath !== 'string' || typeof value.scheduleId !== 'string' || !/^[0-9a-f-]{36}$/i.test(value.scheduleId)) {
        throw new Error('Choose a valid schedule.')
      }
      const project = requireSavedProject(value.workspacePath)
      localStore.deleteScheduledTask(project.id, value.scheduleId)
    })
    ipcMain.handle('codic:profile-stats', (event) => {
      assertSignedInSender(event)
      return localStore?.getProfileStats() ?? { taskCount: 0, completedRuns: 0, totalTokens: 0, tokensEstimated: false, longestTaskSeconds: 0, activity: [] }
    })
    ipcMain.handle('codic:export-thread-markdown', async (event, request: unknown) => {
      assertSignedInSender(event)
      if (!localStore || !request || typeof request !== 'object') throw new Error('Task history is not available yet.')
      const value = request as Record<string, unknown>
      if (typeof value.workspacePath !== 'string' || typeof value.threadId !== 'string' || !/^[0-9a-f-]{36}$/i.test(value.threadId)) {
        throw new Error('Choose a valid task to export.')
      }
      const project = requireSavedProject(value.workspacePath)
      const history = loadThreadHistory(localStore, project.id, value.threadId)
      const markdown = [`# ${history.thread.title}`, '', `Project: ${project.name}`, '', ...history.messages.flatMap((message) => [`## ${message.role === 'user' ? 'You' : 'Codic'}`, '', message.content, ''])].join('\n')
      const options = {
        title: 'Export Codic task',
        defaultPath: `${history.thread.title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').slice(0, 100) || 'Codic task'}.md`,
        filters: [{ name: 'Markdown', extensions: ['md'] }],
      }
      const parentWindow = BrowserWindow.fromWebContents(event.sender)
      const result = parentWindow
        ? await dialog.showSaveDialog(parentWindow, options)
        : await dialog.showSaveDialog(options)
      if (result.canceled || !result.filePath) return null
      writeFileSync(result.filePath, markdown, { encoding: 'utf8' })
      return result.filePath
    })
    ipcMain.handle('codic:copy-text', (event, value: unknown) => {
      assertTrustedSender(event)
      if (typeof value !== 'string' || value.length > 1_000_000) throw new Error('The selected text is too large to copy.')
      clipboard.writeText(value)
    })
    ipcMain.handle('codic:auth-status', (event) => {
      assertTrustedSender(event)
      return !!readAccessToken()
    })
    ipcMain.handle('codic:auth-storage-get', (event, key: string) => {
      assertTrustedSender(event)
      if (key !== 'codic-auth') throw new Error('Unsupported secure-storage key.')
      const session = readSession()
      return session ? JSON.stringify(session) : null
    })
    ipcMain.handle('codic:auth-finish-handoff', (event, ticket: string, value: string) => {
      assertTrustedSender(event)
      const pending = awaitingSave
      if (!pending || pending.sender !== event.sender.id) return false
      if (typeof value !== 'string' || typeof ticket !== 'string') throw new Error('Invalid sign-in response.')
      const { access_token, refresh_token } = JSON.parse(value)
      // Cancellation or replacement during network validation invalidates the write.
      if (signInDigest(JSON.stringify([ticket, access_token, refresh_token])) !== pending.digest) return false
      storeAuthValue('codic-auth', value)
      if (readAccessToken() !== access_token) throw new Error('Could not read the saved account on this computer.')
      void pending.ack()
      if (localTicket === ticket) browserReturn?.saved()
      stopBrowserReturn()
      return true
    })
    const recovery = new DraftRecovery(safeStorage)
    const accountId = () => (readSession()?.user as { id?: string } | undefined)?.id
    setInterval(() => recovery.sweep(), 60000).unref()
    ipcMain.on('codic:draft-capture', (event, ticket, text) => {
      if (isTrustedSender(event) && !readAccessToken()) recovery.save(event.sender.id, ticket, text)
    })
    ipcMain.handle('codic:draft-recovery', async (event, action: unknown) => {
      assertTrustedSender(event)
      const id = event.sender.id
      const owner = accountId()
      if (!owner || !recovery.available(id, owner)) return null
      if (action === 'available') return true
      if (action === 'discard') return recovery.take(id, owner, true)
      if (action !== 'restore') return null
      const token = await requireFreshToken()
      const account = await requestJson<{ user: { id: string } }>('coder/account', 'GET')
      if (readAccessToken() !== token || accountId() !== owner || account.user.id !== owner) return null
      return recovery.take(id, owner, false)
    })
    clearSession = (recoverDraft = false) => {
      const owner = recoverDraft && safeStorage.isEncryptionAvailable() &&
        (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text') ? accountId() : null
      recovery.sweep(true)
      storeAuthValue('codic-auth', null)
      stopBrowserReturn()
      signIn.cancel()
      signInWindow = null
      pendingAuthCallback = null
      closeBrowserTabs()
      cancelProjectScans()
      stopWorkspaceProcesses()
      localPreviewAccessGranted = false
      stopComputerUse()
      desktopIntegration?.clearNotificationPreviews()
      desktopIntegration?.engine?.stopAll()
      runtimeBridge?.cancelAll()
      companionTaskActivities.clear()
      if (companionActivityTimer) clearTimeout(companionActivityTimer)
      companionActivityTimer = null
      companionActivity = 'idle'
      publishCompanionState()
      for (const session of terminalSessions.values()) session.terminal.kill()
      terminalSessions.clear()
      for (const window of BrowserWindow.getAllWindows()) {
        if (!window.isDestroyed() && !window.webContents.isDestroyed()) window.webContents.send('codic:auth-signed-out', recovery.begin(window.webContents.id, owner))
      }
    }
    ipcMain.handle('codic:auth-storage-remove', (event, key: string) => {
      assertTrustedSender(event)
      if (key !== 'codic-auth') throw new Error('Unsupported secure-storage key.')
      clearSession()
    })
    ipcMain.handle('codic:local-preview-status', (event) => {
      assertTrustedSender(event)
      return { available: __CODIC_LOCAL_PREVIEW_ENABLED__, enabled: __CODIC_LOCAL_PREVIEW_ENABLED__ && localPreviewAccessGranted }
    })
    ipcMain.handle('codic:local-preview-enable', (event) => {
      assertTrustedSender(event)
      if (!__CODIC_LOCAL_PREVIEW_ENABLED__) throw new Error('Local preview is disabled in this Codic build.')
      localPreviewAccessGranted = true
    })
    ipcMain.handle('codic:auth-pending-details', (event) => {
      assertTrustedSender(event)
      return signIn.details()
    })
    ipcMain.handle('codic:auth-pending', (event) => {
      assertTrustedSender(event)
      return signIn.pending()
    })
    ipcMain.handle('codic:auth-cancel', (event) => {
      assertTrustedSender(event)
      stopBrowserReturn()
      signIn.cancel()
      signInWindow = null
      pendingAuthCallback = null
    })
    ipcMain.handle('codic:auth-begin-codeva-sign-in', async (event, intent: unknown = 'login') => {
      assertTrustedSender(event)
      if (intent !== 'login' && intent !== 'signup') throw new Error('Invalid sign-in action.')
      signInWindow = BrowserWindow.fromWebContents(event.sender)
      stopBrowserReturn()
      const attempt = browserAttempt
      const url = new URL(signIn.login(intent))
      const result = await listenForBrowser(url.searchParams.get('challenge')!, ticket => {
        if (attempt === browserAttempt && signIn.pending()) {
          localTicket = ticket
          handleDeepLink('codic://auth/callback?ticket=' + ticket)
        }
      }).catch(() => undefined)
      if (attempt !== browserAttempt) { result?.close(); return }
      browserReturn = result
      if (result) url.searchParams.set('port', String(result.port))
      watchForSignIn()
      await shell.openExternal(url.href)
    })
    ipcMain.handle('codic:auth-paste-link', async (event) => {
      assertTrustedSender(event)
      const callback = parseCodicAuthCallback((await clipboard.readText()).trim())
      if (!callback) throw new Error('Copy the sign-in link from the Codeva confirmation page first.')
      signInWindow = BrowserWindow.fromWebContents(event.sender)
      handleDeepLink(callback)
    })
    ipcMain.handle('codic:auth-redeem-handoff', async (event, ticket: unknown) => {
      assertTrustedSender(event)
      const attempt = browserAttempt
      try {
        const ack = signIn.receipt(ticket)
        const session = await signIn.redeem(ticket)
        if (attempt !== browserAttempt) throw new Error('This sign-in was replaced. Start again.')
        awaitingSave = { sender: event.sender.id, digest: signInDigest(JSON.stringify([ticket, session.access_token, session.refresh_token])), ack }
        signInWindow = null
        return session
      } catch (error) {
        if (attempt === browserAttempt && ticket === localTicket) stopBrowserReturn(409)
        throw error
      }
    })
    ipcMain.handle('codic:transcribe', async (event, audio: unknown) => {
      assertSignedInSender(event)
      if (!(audio instanceof Uint8Array) || audio.length <= 44 || audio.length > 1_920_044) throw new Error('Invalid voice recording.')
      const wav = Buffer.from(audio)
      if (wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') throw new Error('Expected WAV audio.')
      const result = await requestJson<{ text: string }>('tts/stt', 'POST', { audio_base64: wav.toString('base64'), mime_type: 'audio/wav' })
      if (typeof result.text !== 'string' || !result.text.trim()) throw new Error('No speech detected. Try recording again.')
      return result.text.trim()
    })
    ipcMain.handle('codic:models', async (event) => {
      assertSignedInSender(event)
      return requestJson<CodicModelCatalog>('codic/models', 'GET')
    })
    ipcMain.handle('codic:sync-account', async (event) => {
      assertSignedInSender(event)
      return requestJson<{ banned?: boolean; plan?: string; status?: string }>('auth/sync', 'POST', { platform: 'codic' })
    })
    ipcMain.handle('codic:register-device', async (event) => {
      assertSignedInSender(event)
      await registerDevice()
    })
    ipcMain.handle('codic:revoke-device', async (event) => {
      assertSignedInSender(event)
      await revokeDevice()
    })
    ipcMain.handle('codic:start-task', (event, request: unknown) => {
      assertSignedInSender(event)
      if (!request || typeof request !== 'object') throw new Error('Invalid task request.')
      const value = request as Record<string, unknown>
      if (typeof value.workspacePath !== 'string' || typeof value.prompt !== 'string' || typeof value.model !== 'string') {
        throw new Error('Choose a project, model, and prompt before starting a task.')
      }
      const reasoningEffort = value.reasoningEffort === 'medium' || value.reasoningEffort === 'high' ? value.reasoningEffort : 'low'
      const approvalPolicy = value.approvalPolicy === 'full-access' ? 'full-access' : value.approvalPolicy === 'safe-reads' ? 'safe-reads' : 'ask'
      const subagentsEnabled = value.subagentsEnabled !== false
      const swarmQuestion = explicitSwarmQuestion(value.prompt, subagentsEnabled)
      const maxParallelSubagents = Number.isInteger(value.maxParallelSubagents)
        ? Math.max(1, Math.min(MAX_HELPERS, Number(value.maxParallelSubagents)))
        : DEFAULT_HELPERS
      let messages: Array<{ role: 'user' | 'assistant'; content: string }> | undefined
      if (value.messages !== undefined) {
        if (!Array.isArray(value.messages) || value.messages.length > 80) throw new Error('This conversation is too long to send in one task.')
        let totalCharacters = 0
        messages = value.messages.map((message) => {
          if (!message || typeof message !== 'object') throw new Error('Invalid conversation message.')
          const item = message as Record<string, unknown>
          if ((item.role !== 'user' && item.role !== 'assistant') || typeof item.content !== 'string') throw new Error('Invalid conversation message.')
          totalCharacters += item.content.length
          if (totalCharacters > 220_000) throw new Error('This conversation is too long to send in one task. Start a new task or shorten the conversation.')
          return { role: item.role, content: item.content }
        })
      }
      const attachmentIds = value.contextAttachmentIds
      const attachedFiles = getPendingContextFiles(event.sender, attachmentIds)
      const contextSuffix = formatContextFiles(attachedFiles)
      const effectivePrompt = `${value.prompt}${contextSuffix}`
      if (messages && contextSuffix) {
        const lastUserMessage = [...messages].reverse().find((message) => message.role === 'user')
        if (!lastUserMessage) throw new Error('Add a user message before attaching context.')
        lastUserMessage.content += contextSuffix
        const totalCharacters = messages.reduce((total, message) => total + message.content.length, 0)
        if (totalCharacters > 220_000) throw new Error('This conversation and its attachments are too large to send. Remove some files or start a new task.')
      }
      if (effectivePrompt.length > 220_000) throw new Error('The prompt and attached context are too large to send. Remove some files or shorten the prompt.')
      if (!runtimeBridge) throw new Error('The local runtime is not ready yet.')
      if (!localStore) throw new Error('Local task history is not available yet.')
      const project = requireSavedProject(value.workspacePath)
      const workspacePath = project.path
      if (!existsSync(workspacePath) || !statSync(workspacePath).isDirectory()) throw new Error('That project folder is no longer available.')
      const requestedThreadId = typeof value.conversationId === 'string' && /^[0-9a-f-]{36}$/i.test(value.conversationId)
        ? value.conversationId
        : randomUUID()
      const isTemporary = value.temporary === true
      let threadId = requestedThreadId
      if (!isTemporary) {
        threadId = localStore.listThreads(project.id).some((thread) => thread.id === requestedThreadId) ? requestedThreadId : ''
        if (!threadId) {
          threadId = requestedThreadId
          try {
            localStore.createThread({ id: threadId, projectId: project.id, title: value.prompt.trim().slice(0, 120) || 'New task' })
          } catch {
            threadId = randomUUID()
            localStore.createThread({ id: threadId, projectId: project.id, title: value.prompt.trim().slice(0, 120) || 'New task' })
          }
        }
      }
      const taskId = randomUUID()
      if (isTemporary) ephemeralTaskIds.add(taskId)
      else localStore.createTask({ id: taskId, threadId, model: value.model, prompt: String(redactHistoryValue(value.prompt)) })
      const taskWindow = BrowserWindow.fromWebContents(event.sender)
      if (taskWindow) taskWindowOwners.set(taskId, taskWindow)
      try {
        const started = runtimeBridge.startTask({
          workspacePath: value.workspacePath,
          prompt: effectivePrompt,
          model: value.model,
          reasoningEffort,
          approvalPolicy,
          subagentsEnabled,
          maxParallelSubagents,
          swarmQuestion,
          conversationId: threadId,
          ...(messages ? { messages } : {}),
          taskId,
        })
        const ownedAttachments = pendingContextAttachments.get(event.sender)
        for (const attachment of attachedFiles) ownedAttachments?.delete(attachment.id)
        if (ownedAttachments?.size === 0) pendingContextAttachments.delete(event.sender)
        return started
      } catch (error) {
        taskWindowOwners.delete(taskId)
        ephemeralTaskIds.delete(taskId)
        if (!isTemporary) localStore.finishTask(taskId, 'failed', error instanceof Error ? String(redactHistoryValue(error.message)) : 'The task could not be started.')
        throw error
      }
    })
    ipcMain.handle('codic:cancel-task', (event, taskId: unknown) => {
      assertSignedInSender(event)
      if (typeof taskId !== 'string' || !isTaskWindowOwner(event, taskId)) return false
      runtimeBridge?.cancelTask(taskId)
      return true
    })
    ipcMain.handle('codic:cancel-subagent', (event, request: unknown) => {
      assertSignedInSender(event)
      if (!request || typeof request !== 'object') return false
      const value = request as Record<string, unknown>
      if (typeof value.taskId !== 'string' || typeof value.agentId !== 'string') return false
      if (!isTaskWindowOwner(event, value.taskId)) return false
      return runtimeBridge?.cancelSubagent(value.taskId, value.agentId) ?? false
    })
    ipcMain.handle('codic:resolve-approval', (event, request: unknown) => {
      assertSignedInSender(event)
      if (!request || typeof request !== 'object') return false
      const value = request as Record<string, unknown>
      if (typeof value.taskId !== 'string' || typeof value.approvalId !== 'string' || (value.decision !== 'allow' && value.decision !== 'deny')) return false
      if (!isTaskWindowOwner(event, value.taskId)) return false
      return runtimeBridge?.resolveApproval({ taskId: value.taskId, approvalId: value.approvalId, decision: value.decision }) ?? false
    })
    ipcMain.handle('codic:workspace-diff', async (event, workspacePath: unknown) => {
      assertSignedInSender(event)
      const project = requireSavedProject(workspacePath)
      return readWorkspaceDiff(project.path)
    })
    ipcMain.handle('codic:project-cancel-scan', (event) => {
      assertTrustedSender(event)
      cancelProjectScans(event.sender.id)
    })
    ipcMain.handle('codic:project-list-files', (event, workspacePath: unknown) => {
      assertSignedInSender(event)
      const root = requireSavedProject(workspacePath).path
      return scanForWindow(event.sender.id, signal => listProjectFiles(root, undefined, signal))
    })
    ipcMain.handle('codic:project-related-files', (event, workspacePath: unknown, files: unknown) => {
      assertSignedInSender(event)
      const root = requireSavedProject(workspacePath).path
      return scanForWindow(event.sender.id, signal => relatedFiles(root, files, signal))
    })
    ipcMain.handle('codic:project-search', (event, workspacePath: unknown, query: unknown) => {
      assertSignedInSender(event)
      if (typeof query !== 'string' || query.length > 200) throw new Error('Enter a shorter search.')
      const root = requireSavedProject(workspacePath).path
      return scanForWindow(event.sender.id, signal => searchProject(root, query, undefined, signal))
    })
    ipcMain.handle('codic:project-probe-editors', (event) => {
      assertSignedInSender(event)
      return editorMenu(process.env, process.platform, async file => (await app.getFileIcon(file, { size: 'normal' })).toDataURL())
    })
    ipcMain.handle('codic:project-open-in-editor', async (event, request: unknown) => {
      assertSignedInSender(event)
      if (!request || typeof request !== 'object') throw new Error('Choose an editor.')
      const value = request as Record<string, unknown>
      const project = requireSavedProject(value.workspacePath)
      let target = project.path
      if (typeof value.file === 'string' && value.file) {
        const file = resolveInsideProject(project.path, value.file)
        if (!file) throw new Error('That file is outside the project.')
        target = file
      }
      if (value.editorId === FILE_MANAGER_ID) {
        if (target === project.path) { const error = await shell.openPath(target); if (error) throw new Error(error) }
        else shell.showItemInFolder(target)
        return
      }
      const spec = EDITORS.find((editor) => editor.id === value.editorId)
      const launcher = spec ? editorLauncher(spec, process.env, process.platform) : null
      if (!spec || !launcher) throw new Error('That editor is not installed.')
      const viaShell = process.platform === 'win32' && /\.(cmd|bat)$/i.test(launcher)
      if (viaShell && !(isShellSafePath(target) && isShellSafePath(launcher))) throw new Error('This path cannot be opened from a command launcher. Use File Explorer instead.')
      const child = spawnProcess(viaShell ? `"${launcher}"` : launcher, [viaShell ? `"${target}"` : target], { detached: true, stdio: 'ignore', shell: viaShell, windowsHide: true })
      await new Promise<void>((resolve,reject)=>{
        child.once('error',()=>reject(new Error('Could not start '+spec.label+'. Check its installation.')))
        child.once('spawn',()=>{child.unref();resolve()})
      })
    })
    ipcMain.handle('codic:project-init-git', async (event, workspacePath: unknown) => {
      assertSignedInSender(event)
      const project = requireSavedProject(workspacePath)
      const diff = await readWorkspaceDiff(project.path)
      if (diff.isGitRepository) return { initialized: false }
      await new Promise<void>((resolve, reject) => {
        execFile('git', ['init'], { cwd: project.path, windowsHide: true, timeout: 20_000 }, (error) => (error ? reject(new Error('Git could not initialize this folder. Check that Git is installed.')) : resolve()))
      })
      return { initialized: true }
    })
    ipcMain.handle('codic:devices', async (event) => {
      assertSignedInSender(event)
      const { devices } = await requestJson<{ devices: import('../shared/contracts.js').RegisteredDevice[] }>('codic/devices', 'GET')
      const current = getDeviceId()
      return devices.map(device => ({ ...device, current: device.device_id === current }))
    })
    ipcMain.handle('codic:remove-device', async (event, id: unknown) => {
      assertSignedInSender(event)
      if (typeof id !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id) || id === getDeviceId()) throw new Error('Select a different registered device.')
      await requestJson('codic/devices/' + id, 'DELETE')
    })
    ipcMain.handle('codic:privacy', async (event, patch: unknown) => {
      assertSignedInSender(event)
      if (patch !== undefined && (!patch || typeof patch !== 'object' || Array.isArray(patch) ||
        !Object.keys(patch).length || Object.entries(patch).some(([key, value]) => !['shareUsage', 'saveHistory', 'improveModels'].includes(key) || typeof value !== 'boolean'))) {
        throw new Error('Invalid privacy setting.')
      }
      const result = await requestJson<{ privacy: import('../shared/contracts.js').AccountPrivacy }>('coder/privacy', patch ? 'PUT' : 'GET', patch)
      return result.privacy
    })
    ipcMain.handle('codic:account-summary', async (event) => {
      assertSignedInSender(event)
      const summary = await requestJson<{user?: {id?: string; plan?: string}; limits?: object}>('coder/account', 'GET')
      if (!summary?.user?.id || typeof summary.user.plan !== 'string' || !summary.limits || typeof summary.limits !== 'object') {
        throw new Error('Account details are incomplete. Retry in a moment.')
      }
      return summary
    })
    ipcMain.handle('codic:account-profile', async (event, update: unknown) => {
      assertSignedInSender(event)
      const result = await requestJson<{profile?: import('../shared/contracts.js').CodicProfile}>(
        'coder/profile', update === undefined ? 'GET' : 'PUT', update,
      )
      if (!result.profile) throw new Error('Profile service unavailable.')
      return result.profile
    })
    ipcMain.handle('codic:downloads-list', async (event) => {
      assertSignedInSender(event)
      return requestJson('coder/downloads', 'GET')
    })
    ipcMain.handle('codic:account-usage', async (event, days: unknown) => {
      assertSignedInSender(event)
      const range = Number.isInteger(days) && (days as number) >= 1 && (days as number) <= 90 ? (days as number) : 30
      return requestJson(`coder/usage?days=${range}`, 'GET')
    })
    ipcMain.handle('codic:provider-status', async (event) => {
      assertTrustedSender(event)
      try {
        const response = await fetch(`${apiBase}/status`, { signal: AbortSignal.timeout(8_000) })
        if (!response.ok) return summarizeProviderStatus(null)
        return summarizeProviderStatus(await response.json())
      } catch {
        return summarizeProviderStatus(null)
      }
    })

    // ---- git and worktrees: every call is scoped to a saved project ------------------------------------------
    const gitProject = (event: Electron.IpcMainInvokeEvent, workspacePath: unknown) => {
      assertSignedInSender(event)
      return requireSavedProject(workspacePath).path
    }
    const gitRequest = (request: unknown): Record<string, unknown> => {
      if (!request || typeof request !== 'object') throw new Error('Invalid git request.')
      return request as Record<string, unknown>
    }
    ipcMain.handle('codic:git-status', (event, workspacePath: unknown) => gitStatus(gitProject(event, workspacePath)))
    ipcMain.handle('codic:git-changes', (event, workspacePath: unknown) => gitChanges(gitProject(event, workspacePath)))
    ipcMain.handle('codic:git-branches', (event, workspacePath: unknown) => gitBranches(gitProject(event, workspacePath)))
    ipcMain.handle('codic:git-create-branch', (event, request: unknown) => { const r = gitRequest(request); return gitCreateBranch(gitProject(event, r.workspacePath), String(r.name)) })
    ipcMain.handle('codic:git-checkout', (event, request: unknown) => { const r = gitRequest(request); return gitCheckout(gitProject(event, r.workspacePath), String(r.name)) })
    ipcMain.handle('codic:git-commit', (event, request: unknown) => {
      const r = gitRequest(request)
      const paths = Array.isArray(r.paths) ? r.paths.filter((p): p is string => typeof p === 'string') : []
      return gitCommit(gitProject(event, r.workspacePath), String(r.message ?? ''), paths)
    })
    ipcMain.handle('codic:git-push', (event, request: unknown) => {
      const r = gitRequest(request)
      return gitPush(gitProject(event, r.workspacePath), { forceWithLease: r.forceWithLease === true })
    })
    ipcMain.handle('codic:git-worktrees', (event, workspacePath: unknown) => listWorktrees(gitProject(event, workspacePath)))
    ipcMain.handle('codic:git-worktree-create', (event, request: unknown) => {
      const r = gitRequest(request)
      const root = desktopIntegration?.settings.get<string>('git-worktree-root') ?? ''
      return createWorktree(gitProject(event, r.workspacePath), { branch: String(r.branch), baseRef: typeof r.baseRef === 'string' ? r.baseRef : undefined, root })
    })
    ipcMain.handle('codic:git-worktree-remove', (event, request: unknown) => { const r = gitRequest(request); return removeWorktree(gitProject(event, r.workspacePath), String(r.worktreePath)) })

    // ---- GitHub pull requests: the token stays in main, encrypted with the OS keychain ------------------------
    const githubTokens = new GithubTokenStore(path.join(app.getPath('userData'), 'github-token.bin'), {
      available: () => safeStorage.isEncryptionAvailable(),
      encrypt: (text) => safeStorage.encryptString(text),
      decrypt: (data) => safeStorage.decryptString(data),
    })
    const github = new GithubClient(() => githubTokens.get())
    ipcMain.handle('codic:github-connection', async (event) => {
      assertTrustedSender(event)
      try { return await github.connection() } catch { return { connected: githubTokens.get() !== null, login: null } }
    })
    ipcMain.handle('codic:github-connect', async (event, token: unknown) => {
      assertTrustedSender(event)
      if (!isPlausibleToken(token)) throw new Error('That does not look like a GitHub token.')
      const previous = githubTokens.get()
      githubTokens.set(token.trim())
      try { return await github.connection() } catch (error) {
        if (previous) githubTokens.set(previous); else githubTokens.clear()
        throw error
      }
    })
    ipcMain.handle('codic:github-disconnect', (event) => { assertTrustedSender(event); githubTokens.clear() })
    const githubRepoFor = async (event: Electron.IpcMainInvokeEvent, workspacePath: unknown) => {
      const status = await gitStatus(gitProject(event, workspacePath))
      return parseGitHubRemote(status.remoteUrl)
    }
    ipcMain.handle('codic:github-pulls', async (event, request: unknown) => {
      const r = gitRequest(request)
      const repo = await githubRepoFor(event, r.workspacePath)
      if (!repo) return { repo: null, pulls: [] }
      const state = r.state === 'closed' || r.state === 'all' ? r.state : 'open'
      return { repo, pulls: await github.listPulls(repo.owner, repo.repo, state) }
    })
    ipcMain.handle('codic:github-pull', async (event, request: unknown) => {
      const r = gitRequest(request)
      const repo = await githubRepoFor(event, r.workspacePath)
      if (!repo) throw new Error('This project has no GitHub remote.')
      return github.getPull(repo.owner, repo.repo, Number(r.number))
    })
    ipcMain.handle('codic:terminal-run', async (event, request: unknown) => {
      assertSignedInSender(event)
      if (!request || typeof request !== 'object') throw new Error('Enter a valid terminal command.')
      const value = request as Record<string, unknown>
      const project = requireSavedProject(value.workspacePath)
      if (typeof value.command !== 'string') throw new Error('Enter a terminal command.')
      return runWorkspaceCommand(project.path, value.command, event.sender.id)
    })
    ipcMain.handle('codic:terminal-open', (event, workspacePath: unknown) => {
      assertSignedInSender(event)
      const project = requireSavedProject(workspacePath)
      const active = [...terminalSessions.values()].filter(session => session.owner === event.sender).length
      if (terminalSessions.size >= 8) throw new Error('Eight terminals are open across Codic. Close one before starting another.')
      if (active >= 5) throw new Error('Close a terminal tab before opening another. Codic allows up to five live shells per window.')
      const shellSpec = terminalShell()
      const openShell = () => pty.spawn(shellSpec.file, shellSpec.args, {
        cwd: project.path,
        cols: 96,
        rows: 26,
        name: 'xterm-256color',
        env: terminalEnvironment(),
      })
      let terminal: pty.IPty
      try { terminal = openShell() } catch (error) { countSpawnFailure(); throw error }
      const sessionId = randomUUID()
      terminalSessions.set(sessionId, { terminal, owner: event.sender, projectPath: project.path })
      terminal.onData(data => {
        if (!event.sender.isDestroyed()) event.sender.send('codic:terminal-event', { type: 'data', sessionId, data })
      })
      terminal.onExit(({ exitCode, signal }) => {
        terminalSessions.delete(sessionId)
        if (!event.sender.isDestroyed()) event.sender.send('codic:terminal-event', { type: 'exit', sessionId, exitCode, signal })
      })
      return { sessionId, shell: shellSpec.file }
    })
    ipcMain.handle('codic:terminal-write', (event, request: unknown) => {
      assertSignedInSender(event)
      if (!request || typeof request !== 'object') throw new Error('Enter terminal input.')
      const value = request as Record<string, unknown>
      if (typeof value.data !== 'string' || value.data.length > 65_536) throw new Error('Terminal input is too large.')
      getOwnedTerminal(event, value.sessionId).terminal.write(value.data)
    })
    ipcMain.handle('codic:terminal-resize', (event, request: unknown) => {
      assertSignedInSender(event)
      if (!request || typeof request !== 'object') throw new Error('Choose valid terminal dimensions.')
      const value = request as Record<string, unknown>
      if (!Number.isInteger(value.cols) || Number(value.cols) < 20 || Number(value.cols) > 500 || !Number.isInteger(value.rows) || Number(value.rows) < 5 || Number(value.rows) > 200) {
        throw new Error('Choose valid terminal dimensions.')
      }
      getOwnedTerminal(event, value.sessionId).terminal.resize(Number(value.cols), Number(value.rows))
    })
    ipcMain.handle('codic:terminal-close', (event, sessionId: unknown) => {
      assertSignedInSender(event)
      const session = getOwnedTerminal(event, sessionId)
      terminalSessions.delete(String(sessionId))
      session.terminal.kill()
    })
    ipcMain.handle('codic:list-review-comments', (event, workspacePath: unknown) => {
      assertSignedInSender(event)
      if (!localStore) return []
      const project = requireSavedProject(workspacePath)
      return localStore.listReviewComments(project.id)
    })
    ipcMain.handle('codic:add-review-comment', (event, request: unknown) => {
      assertSignedInSender(event)
      if (!request || typeof request !== 'object' || !localStore) throw new Error('Review comments are not available yet.')
      const value = request as Record<string, unknown>
      if (typeof value.workspacePath !== 'string' || typeof value.filePath !== 'string' || typeof value.body !== 'string' ||
          !Number.isInteger(value.lineNumber) || Number(value.lineNumber) < 1 || (value.side !== 'old' && value.side !== 'new')) {
        throw new Error('Choose a valid line and write a comment.')
      }
      if (!value.body.trim() || value.body.length > 5_000) throw new Error('Comments must be between 1 and 5,000 characters.')
      const project = requireSavedProject(value.workspacePath)
      const safePath = requireSafeProjectFile(project.path, value.filePath)
      return localStore.addReviewComment({
        id: randomUUID(),
        projectId: project.id,
        filePath: safePath,
        lineNumber: Number(value.lineNumber),
        side: value.side,
        body: value.body,
      })
    })
    const findTaskWorkspace = (taskId: string) => {
      if (!localStore) return null
      for (const project of localStore.listProjects()) {
        for (const thread of localStore.listThreads(project.id)) {
          if (localStore.listTasks(thread.id).some((task) => task.id === taskId)) return project.path
        }
      }
      return null
    }
    ipcMain.handle('codic:get-checkpoints', (event, taskId: unknown) => {
      assertSignedInSender(event)
      if (typeof taskId !== 'string' || !runtimeBridge) return []
      const workspacePath = findTaskWorkspace(taskId)
      if (!workspacePath) return []
      return runtimeBridge.listCheckpoints(taskId, workspacePath)
    })
    ipcMain.handle('codic:restore-checkpoint', (event, request: unknown) => {
      assertSignedInSender(event)
      if (!request || typeof request !== 'object' || !runtimeBridge) throw new Error('This checkpoint is no longer available.')
      const value = request as Record<string, unknown>
      if (typeof value.taskId !== 'string' || !Number.isInteger(value.seq)) throw new Error('Choose a valid checkpoint.')
      const workspacePath = findTaskWorkspace(value.taskId)
      if (!workspacePath) throw new Error('This checkpoint does not belong to a saved Codic task.')
      return runtimeBridge.restoreCheckpoint(value.taskId, workspacePath, Number(value.seq))
    })
    ipcMain.handle('codic:window-action', (event, action: 'minimize' | 'maximize' | 'close' | 'fullscreen') => {
      assertTrustedSender(event)
      const window = BrowserWindow.fromWebContents(event.sender)
      if (!window) return
      if (action === 'minimize') window.minimize()
      if (action === 'maximize') window.isMaximized() ? window.unmaximize() : window.maximize()
      if (action === 'close') window.close()
      if (action === 'fullscreen') window.setFullScreen(!window.isFullScreen())
    })
    ipcMain.handle('codic:window-state', (event) => {
      assertTrustedSender(event)
      const window = BrowserWindow.fromWebContents(event.sender)
      return { maximized: Boolean(window?.isMaximized()) }
    })
    ipcMain.handle('codic:companion-get-state', (event) => {
      assertTrustedSender(event)
      if (event.sender !== mainWindow?.webContents && event.sender !== companionWindow?.webContents) throw new Error('Open the main window to see pets.')
      return companionState()
    })
    ipcMain.on('codic:companion-passthrough', (event,ignore) => {
      if (event.sender!==companionWindow?.webContents || !isTrustedSender(event) || typeof ignore!=='boolean' || process.platform==='linux') return
      companionWindow.setIgnoreMouseEvents(ignore, {forward:true})
    })
    ipcMain.handle('codic:companion-configure', (event, input:unknown) => {
      assertTrustedSender(event)
      if (event.sender!==mainWindow?.webContents) throw new Error('Use the main window to edit pets.')
      const previous = petLibrary
      petLibrary = validateLibrary(input)
      if (!saveCompanionPreferences()) {
        petLibrary = previous
        throw new Error('Unable to save the pet library.')
      }
      return publishCompanionState()
    })
    ipcMain.handle('codic:companion-get-activity', (event) => {
      assertTrustedSender(event)
      if (event.sender !== companionWindow?.webContents) throw new Error('Only the Codic companion can read its activity state.')
      return companionActivity
    })
    ipcMain.handle('codic:companion-toggle', async (event) => {
      assertTrustedSender(event)
      if (event.sender !== mainWindow?.webContents) throw new Error('Only the Codic main window can manage the companion.')
      if (companionEnabled) {
        disableCompanion()
      } else {
        await showPet()
      }
      return { enabled: companionEnabled }
    })
    ipcMain.handle('codic:companion-focus', async (event) => {
      assertTrustedSender(event)
      if (event.sender !== companionWindow?.webContents) throw new Error('Only the Codic companion can focus the main app.')
      const target = mainWindow && !mainWindow.isDestroyed() ? mainWindow : await createWindow()
      if (target.isMinimized()) target.restore()
      target.show()
      target.focus()
    })
    ipcMain.handle('codic:companion-hide', (event) => {
      assertTrustedSender(event)
      if (event.sender !== companionWindow?.webContents) throw new Error('Only the Codic companion can hide itself.')
      disableCompanion()
    })
    ipcMain.handle('codic:companion-prompt', async (event, prompt: unknown) => {
      assertTrustedSender(event)
      if (event.sender !== companionWindow?.webContents) throw new Error('Only the Codic companion can draft a prompt.')
      if (typeof prompt !== 'string' || prompt.length > 4000 || prompt.includes('\u0000') || !prompt.trim()) {
        throw new Error('Enter a prompt of up to 4,000 characters.')
      }
      const target = mainWindow && !mainWindow.isDestroyed() ? mainWindow : await createWindow()
      if (target.isMinimized()) target.restore()
      target.show()
      target.focus()
      target.webContents.send('codic:companion-prompt', prompt.trim())
    })
    ipcMain.handle('codic:open-blank-window', async (event) => {
      assertTrustedSender(event)
      await createWindow(undefined, { makeMain: false, empty: true })
    })
    ipcMain.handle('codic:edit-action', (event, action: unknown) => {
      assertTrustedSender(event)
      const window = BrowserWindow.fromWebContents(event.sender)
      const actions: EditAction[] = ['undo', 'redo', 'cut', 'copy', 'paste', 'delete', 'select-all']
      if (!window || typeof action !== 'string' || !actions.includes(action as EditAction)) return
      const contents = window.webContents
      switch (action as EditAction) {
        case 'undo': contents.undo(); break
        case 'redo': contents.redo(); break
        case 'cut': contents.cut(); break
        case 'copy': contents.copy(); break
        case 'paste': contents.paste(); break
        case 'delete': contents.delete(); break
        case 'select-all': contents.selectAll(); break
      }
    })
    ipcMain.handle('codic:window-zoom', (event, value: unknown) => {
      assertTrustedSender(event)
      const window = BrowserWindow.fromWebContents(event.sender)
      if (!window || typeof value !== 'number' || !Number.isFinite(value)) return
      window.webContents.setZoomFactor(Math.min(1.5, Math.max(0.75, value)))
    })
    ipcMain.handle('codic:chat-action',async(event,id:unknown,action:unknown)=>{
      assertSignedInSender(event)
      if(typeof id!=='string' || !/^[0-9a-f-]{36}$/i.test(id) || !desktopIntegration?.engine) throw new Error('Choose a Codic chat.')
      const {thread} = await desktopIntegration.engine.request('thread/read',{threadId:id}) as {thread:{turns:Array<{items:Array<{type:string;text?:string;content?:Array<{type:string;text?:string}>}>}>}}
      if(action==='open') {
        await createWindow(undefined,{makeMain:false,chat:id})
        return true
      }
      if(action!=='save') throw new Error('Unknown chat action.')
      // Include conversation text only. Tool transcripts, paths and attachments stay out of the shared file.
      const content = thread.turns.flatMap(turn=>turn.items.flatMap(item=>{
        if(item.type==='userMessage') return ['## You',item.content?.filter(c=>c.type==='text').map(c=>c.text).join(' ') ?? '']
        if(item.type==='agentMessage') return ['## Codic',item.text ?? '']
        return []
      })).join('\n\n')
      if(!content) throw new Error('There are no messages to share yet.')
      const owner = BrowserWindow.fromWebContents(event.sender)
      if(!owner) throw new Error('Open the chat to export it.')
      const file = await dialog.showSaveDialog(owner,{title:'Save chat to share',defaultPath:'Codic chat.md',filters:[{name:'Markdown',extensions:['md']}]})
      if(file.canceled || !file.filePath) return false
      if(path.extname(file.filePath).toLowerCase()!=='.md') throw new Error('Save the conversation as a Markdown file.')
      await writeFile(file.filePath,content,{encoding:'utf8',mode:0o600})
      return true
    })
    ipcMain.handle('codic:open-thread-window', async (event, request: unknown) => {
      assertSignedInSender(event)
      if (!localStore || !request || typeof request !== 'object') throw new Error('Task history is not available yet.')
      const value = request as Record<string, unknown>
      if (typeof value.workspacePath !== 'string' || typeof value.threadId !== 'string' || !/^[0-9a-f-]{36}$/i.test(value.threadId)) {
        throw new Error('Choose a valid task to open in another window.')
      }
      const project = requireSavedProject(value.workspacePath)
      if (!localStore.getThread(project.id, value.threadId)) throw new Error('This task does not belong to the selected project.')
      await createWindow({ workspacePath: project.path, threadId: value.threadId })
    })

    let schedulePollInProgress = false
    const pollScheduledTasks = async () => {
      if (schedulePollInProgress || !localStore || !runtimeBridge || !readAccessToken()) return
      schedulePollInProgress = true
      try {
        for (const due of localStore.listDueScheduledTasks()) {
          if (runtimeBridge.hasActiveTask(due.workspacePath)) continue
          let projectPath: string
          try {
            projectPath = realpathSync(path.resolve(due.workspacePath))
            if (!statSync(projectPath).isDirectory()) throw new Error('missing')
          } catch {
            localStore.setScheduledTaskEnabled(due.projectId, due.id, false)
            continue
          }
          const reservationId = runtimeBridge.reservePrimaryRun()
          if (!reservationId) break
          let claimed: ReturnType<CodicLocalStore['claimScheduledTask']> = null
          let taskId: string | null = null
          let scheduledStartState: { finished: boolean } | null = null
          try {
            const project = localStore.getProject(due.projectId)
            if (!project) throw new Error('The scheduled project is no longer available.')
            const threadId = randomUUID()
            taskId = randomUUID()
            claimed = localStore.claimScheduledTask(due.projectId, due.id, {
              threadId,
              taskId,
              prompt: String(redactHistoryValue(due.prompt)),
            })
            if (!claimed) continue
            const thread = localStore.getThread(project.id, threadId)
            if (!thread) throw new Error('The scheduled task history could not be loaded.')
            const owner = await createWindow({ workspacePath: projectPath, threadId: thread.id })
            taskWindowOwners.set(taskId, owner)
            scheduledStartState = { finished: false }
            scheduledStartStates.set(taskId, scheduledStartState)
            runtimeBridge.startTask({
              workspacePath: projectPath,
              prompt: claimed.prompt,
              model: claimed.model,
              reasoningEffort: claimed.reasoningEffort,
              approvalPolicy: 'ask',
              conversationId: thread.id,
              messages: [{ role: 'user', content: claimed.prompt }],
              taskId,
            }, reservationId)
            // Only newly opted-in hooks send requests. Old simulation-only configurations stay inactive.
            try {
              const hooks = desktopIntegration?.settings.get<Record<string, string>>('scheduled-task-webhooks') ?? {}
              const raw = hooks[projectPath] ?? hooks[due.workspacePath]
              if (raw) {
                const cfg = JSON.parse(raw) as { url?: string; secretEnv?: string; delivery?:boolean }
                const key = hooks[projectPath] ? projectPath : due.workspacePath
                if (cfg?.delivery === true && cfg.url && cfg.secretEnv) void deliverSignedWebhook({ url: cfg.url, secretEnv: cfg.secretEnv }, { taskId, scheduleId: claimed.id, title: claimed.title, firedAt: new Date().toISOString() })
                  .then(result => {
                    const current = desktopIntegration?.settings.get<Record<string,string>>('scheduled-task-webhooks')
                    if (current?.[key] !== raw) return
                    const last = (result.delivered ? 'Delivered' : 'Failed') + ' · ' + result.reason + ' · ' + new Date().toISOString()
                    desktopIntegration?.settings.set('scheduled-task-webhooks',{...current,[key]:JSON.stringify({...cfg,last})})
                  }).catch(()=>{})
              }
            } catch { /* A malformed webhook config never blocks the scheduled run. */ }
          } catch (error) {
            if (!claimed) continue
            const message = error instanceof Error ? String(redactHistoryValue(error.message)) : 'The scheduled task could not be started.'
            if (taskId) {
              localStore.finishTask(taskId, 'failed', message)
              if (!scheduledStartState?.finished) {
                emitRuntimeEvent({ type: 'run_finished', runId: `schedule-${claimed.id}`, reason: 'error', error: message }, taskId)
              }
            }
          } finally {
            if (taskId) scheduledStartStates.delete(taskId)
            runtimeBridge.releasePrimaryRunReservation(reservationId)
          }
        }
      } finally {
        schedulePollInProgress = false
      }
    }
    schedulePollTimer = setInterval(() => { void pollScheduledTasks() }, 15_000)
    void pollScheduledTasks()

    desktopIntegration = setupDesktopIntegration({
      assertTrustedSender: (event) => assertTrustedSender(event),
      getMainWindow: () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow : null),
      showMainWindow: () => {
        const target = mainWindow && !mainWindow.isDestroyed() ? mainWindow : BrowserWindow.getAllWindows().find((w) => !w.isDestroyed())
        if (!target) { void createWindow(); return }
        if (target.isMinimized()) target.restore()
        target.show()
        target.focus()
      },
      readAccessToken, freshAccessToken,
      apiBase,
      checkForUpdates: () => { void checkForCodicUpdates() },
      createEngine: (emit) => new LocalEngine({
        providers,
        emit,
        readGoal: id => desktopIntegration?.settings.get<Record<string, string>>('thread-goals')?.[id],
        skillsRoot: path.join(process.env.CYBERCODER_HOME || path.join(app.getPath('home'), '.cybercoder'), 'skills'),
        stateFile: path.join(app.getPath('userData'), 'codic-engine.json'),
        runtime: {
          startTask: (request) => {
            if (!runtimeBridge) throw new Error('The local runtime is not ready yet.')
            return runtimeBridge.startTask(request)
          },
          cancelTask: (taskId) => runtimeBridge?.cancelTask(taskId),
          cancelSubagent: (taskId, agentId) => runtimeBridge?.cancelSubagent(taskId, agentId) ?? false,
          resolveApproval: (request) => runtimeBridge?.resolveApproval(request) ?? false,
          listCheckpoints: (taskId, workspacePath) => runtimeBridge?.listCheckpoints(taskId, workspacePath) ?? [],
          restoreCheckpoint: (taskId, workspacePath, seq) => {
            if (!runtimeBridge) throw new Error('The local runtime is not ready yet.')
            return runtimeBridge.restoreCheckpoint(taskId, workspacePath, seq)
          },
        },
        loadModels: () => requestJson<CodicModelCatalog>('codic/models', 'GET'),
        loadAccount: () => requestJson<Record<string, any>>('coder/account', 'GET'),
        isAllowedPath: (target) => {
          const resolved = path.resolve(target)
          return (localStore?.listProjects() ?? []).some((project) => {
            const relative = path.relative(path.resolve(project.path), resolved)
            return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
          })
        },
      }),
    })
    await createWindow()
    for (const shortcut of ['Alt+Super+P', 'Alt+Super+Shift+P', 'Control+Alt+Shift+P']) {
      try {
        if (globalShortcut.register(shortcut, ()=>{ void showPet(true).catch(()=>undefined) })) {
          petShortcut = shortcut
          break
        }
      } catch { /* Try another combination if the OS reserves this one. */ }
    }
    if (companionEnabled) await createCompanionWindow()
    publishCompanionState()
    if (process.platform === 'win32' && app.isPackaged) {
      configureUpdateSchedule()
      desktopIntegration.settings.subscribe(changed => {
        if ('automaticUpdateChecks' in changed) configureUpdateSchedule()
      })
      if (codicUpdateState.canAutoUpdate) {
        idleInstallTimer = setInterval(checkIdleInstall, 60_000)
        idleInstallTimer.unref()
      }
    }
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('before-quit', () => {
    appIsQuitting = true
    cancelProjectScans()
    stopWorkspaceProcesses()
    if (petShortcut) globalShortcut.unregister(petShortcut)
    stopUpdateSchedule?.()
    if (idleInstallTimer) clearInterval(idleInstallTimer)
    clearUpdateRetry()
    if (companionMoveTimer) clearTimeout(companionMoveTimer)
    companionMoveTimer = null
    if (companionActivityTimer) clearTimeout(companionActivityTimer)
    companionActivityTimer = null
    if (schedulePollTimer) clearInterval(schedulePollTimer)
    schedulePollTimer = null
    runtimeBridge?.cancelAll()
    desktopIntegration?.dispose()
    desktopIntegration = null
    for (const session of terminalSessions.values()) session.terminal.kill()
    terminalSessions.clear()
    if (browserWindow && !browserWindow.isDestroyed()) browserWindow.close()
    if (performanceTraceRunning) void contentTracing.stopRecording().catch(() => undefined)
    performanceTraceRunning = false
    runtimeBridge = null
    localStore?.close()
    localStore = null
  })
}
