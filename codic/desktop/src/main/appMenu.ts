import { app, BrowserWindow, Menu, nativeImage, Tray, type MenuItemConstructorOptions } from 'electron'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { effectiveKeys, getCommand, isMenuSafeAccelerator, MENU_OWNED_COMMANDS, type KeybindingOverrides } from '../shared/commands.js'

export interface AppMenuDeps {
  /** Window that should receive a command (focused window, else main window). */
  targetWindow(): BrowserWindow | null
  showMainWindow(): void
  getKeybindingOverrides(): KeybindingOverrides
  isTrayEnabled(): boolean
  openWebsite(page: string): void
  checkForUpdates(): void
}

/** Sends a registry command id to the renderer. The renderer owns the behaviour (see app/commands). */
export function dispatchCommand(win: BrowserWindow | null, commandId: string): void {
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return
  win.webContents.send('codic:command', commandId)
}

const FIRST_ACCELERATOR = (id: string, overrides: KeybindingOverrides): string | undefined => {
  const cmd = getCommand(id)
  if (!cmd || !MENU_OWNED_COMMANDS.has(id)) return undefined
  return effectiveKeys(cmd, overrides).find(isMenuSafeAccelerator)
}

export function buildApplicationMenu(deps: AppMenuDeps): Menu {
  const overrides = deps.getKeybindingOverrides()
  const cmd = (id: string, label?: string): MenuItemConstructorOptions => {
    const def = getCommand(id)
    return {
      label: label ?? def?.menuTitle ?? def?.title ?? id,
      accelerator: FIRST_ACCELERATOR(id, overrides),
      // Accelerators that the renderer also handles must not fire twice: the menu is the single owner.
      click: () => dispatchCommand(deps.targetWindow(), id),
    }
  }
  const isMac = process.platform === 'darwin'

  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' } as MenuItemConstructorOptions] : []),
    {
      label: 'File',
      submenu: [
        cmd('newTask'), cmd('newProjectlessTask'), cmd('temporaryChat'), cmd('newProject'), cmd('openFolder'),
        { type: 'separator' },
        cmd('openThreadInNewWindow'), cmd('archiveThread'), cmd('toggleThreadPin'),
        { type: 'separator' },
        cmd('settings'),
        { type: 'separator' },
        cmd('logOut'),
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' }, { role: 'redo' }, { type: 'separator' },
        { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
        { type: 'separator' }, cmd('findInThread'),
      ],
    },
    {
      label: 'View',
      submenu: [
        cmd('toggleSidebar'), cmd('toggleSidePanel'), cmd('toggleFileTreePanel'), cmd('toggleTerminal'),
        { type: 'separator' },
        cmd('searchChats'), cmd('commandPalette'),
        { type: 'separator' },
        cmd('previousTab'), cmd('nextTab'), cmd('previousThread'), cmd('nextThread'),
        { type: 'separator' },
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
        { role: 'togglefullscreen' },
        { type: 'separator' },
        { role: 'reload' }, { role: 'toggleDevTools' },
      ],
    },
    {
      label: 'Go',
      submenu: [cmd('navigateBack'), cmd('navigateForward'), { type: 'separator' }, cmd('openSkills'), cmd('openPlugins'), cmd('manageTasks'), cmd('mcpSettings')],
    },
    { role: 'windowMenu' },
    {
      label: 'Help',
      submenu: [
        cmd('showKeyboardShortcuts'),
        { label: 'Check for Updates...', click: () => deps.checkForUpdates() },
        { type: 'separator' },
        { label: 'Codic Website', click: () => deps.openWebsite('home') },
        cmd('feedback'),
      ],
    },
  ]
  return Menu.buildFromTemplate(template)
}

let tray: Tray | null = null

export function applyApplicationMenu(deps: AppMenuDeps): void {
  // The window is frameless on every platform, so the menu is only reachable through accelerators and the tray.
  // Setting it keeps Alt-key menus and macOS menu bar working and registers the accelerators.
  Menu.setApplicationMenu(buildApplicationMenu(deps))
}

export function syncTray(deps: AppMenuDeps): void {
  if (!deps.isTrayEnabled()) {
    tray?.destroy()
    tray = null
    return
  }
  if (!tray) {
    const iconPath = app.isPackaged
      ? path.join(process.resourcesPath, 'icon.ico')
      : path.join(app.getAppPath(), 'assets', 'brand', process.platform === 'win32' ? 'codic-icon.ico' : 'codic-icon.png')
    if (!existsSync(iconPath)) return
    const image = nativeImage.createFromPath(iconPath)
    tray = new Tray(image.isEmpty() ? nativeImage.createEmpty() : image.resize({ width: 16, height: 16 }))
    tray.setToolTip('Codic')
    tray.on('click', () => deps.showMainWindow())
  }
  const run = (id: string) => () => { deps.showMainWindow(); dispatchCommand(deps.targetWindow(), id) }
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Codic', click: () => deps.showMainWindow() },
    { label: 'New Chat', click: run('newTask') },
    { label: 'Search Chats...', click: run('searchChats') },
    { label: 'Settings...', click: run('settings') },
    { type: 'separator' },
    { label: 'Quit Codic', click: () => app.quit() },
  ]))
}

export function destroyTray(): void {
  tray?.destroy()
  tray = null
}
