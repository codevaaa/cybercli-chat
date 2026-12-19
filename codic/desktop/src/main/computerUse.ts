import { BrowserWindow, dialog, globalShortcut, ipcMain, type IpcMainInvokeEvent } from 'electron'
import { WindowControl } from './windowControl.js'
import { loadWindowPicker } from './windowsAdapter.js'

const emergency = 'Control+Alt+Shift+X'
const shortcut = 'Control+Alt+Shift+W'

export function registerComputerUse(authorize: (event: IpcMainInvokeEvent) => void) {
  const control = new WindowControl()
  let session: { owner: number; stop(): void; interrupt(): void; signal: AbortSignal } | undefined

  function settingsWindow(event: IpcMainInvokeEvent) {
    authorize(event)
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win || win.isDestroyed() || new URL(event.sender.getURL()).hash !== '#/settings/computer-use') {
      throw new Error('Open Computer use in Settings.')
    }
    return win
  }

  ipcMain.handle('codic:window-stop', event => {
    if (session?.owner === event.sender.id && event.senderFrame === event.sender.mainFrame) session.stop()
  })

  ipcMain.handle('codic:window-choose', async event => {
    const win = settingsWindow(event)
    if (!win.isFocused() || session) throw new Error('Finish the active selection and try again.')
    const sender = event.sender, owner = sender.id
    let timer: ReturnType<typeof setTimeout>
    const approval = new AbortController()
    let emergencyRegistered = false
    let cancelPick: (() => void) | undefined
    const stop = () => {
      if (session?.stop !== stop) return
      session = undefined
      clearTimeout(timer)
      if (emergencyRegistered) globalShortcut.unregister(emergency)
      cancelPick?.()
      control.stop(owner)
      approval.abort()
      sender.removeListener('destroyed', stop)
      sender.removeListener('render-process-gone', stop)
      sender.removeListener('did-start-navigation', stop)
      win.removeListener('hide', stop)
    }
    const interrupt = () => {
      if (session?.stop !== stop) return
      stop()
      if (!sender.isDestroyed()) sender.send('codic:window-stopped')
    }
    session = { owner, stop, interrupt, signal: approval.signal }
    sender.once('destroyed', stop)
    sender.once('render-process-gone', stop)
    sender.once('did-start-navigation', stop)
    win.once('hide', stop)
    timer = setTimeout(stop, 30_000)
    try {
      emergencyRegistered = globalShortcut.register(emergency, interrupt)
      if (!emergencyRegistered) throw new Error('The emergency stop shortcut is already in use. Free Ctrl + Alt + Shift + X and try again.')
      const pick = await loadWindowPicker().catch(() => {
        throw new Error('Windows x64 window control is unavailable in this installation.')
      })
      if (session?.stop !== stop) throw new Error('Window selection stopped.')
      const target = await new Promise<ReturnType<typeof pick>>((resolve, reject) => {
        const registered = globalShortcut.register(shortcut, () => {
          try { resolve(pick()) } catch (error) { reject(error) }
        })
        if (!registered) { reject(new Error('The selection shortcut is in use. Close the other shortcut handler and retry.')); return }
        cancelPick = () => {
          globalShortcut.unregister(shortcut)
          reject(new Error('Selection stopped or timed out. Try again when ready.'))
        }
      })
      if (session?.stop !== stop) throw new Error('Window selection stopped.')
      globalShortcut.unregister(shortcut)
      cancelPick = undefined
      clearTimeout(timer)
      timer = setTimeout(stop, 60_000)
      settingsWindow(event).focus()
      return control.select(owner, target)
    } catch (error) {
      stop()
      throw error
    }
  })

  ipcMain.handle('codic:window-apply', async (event, id: unknown, action: unknown) => {
    const win = settingsWindow(event)
    const current = session
    if (!current || current.owner !== event.sender.id) throw new Error('Select the window again.')
    try {
      return await control.apply(current.owner, id, action, async (app, operation) => {
        const choice = await dialog.showMessageBox(win, {
          signal: current.signal, type: 'question', title: 'Codic · Computer use',
          message: `${operation} · ${app}`,
          detail: 'This applies once to the window you selected. Cancel to leave it unchanged.',
          buttons: ['Cancel', 'Approve once'], defaultId: 0, cancelId: 0, noLink: true,
        })
        return choice.response === 1
      }, () => session === current && settingsWindow(event).isFocused())
    } finally { current.stop() }
  })
  return () => session?.interrupt()
}
