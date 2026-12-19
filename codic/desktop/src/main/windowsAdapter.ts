import path from 'node:path'
import { createRequire } from 'node:module'
import type { TargetWindow } from './windowControl.js'

// The only native operation is ShowWindowAsync with a fixed presentation state.
// No captions, documents, keyboard events, clipboard contents or screen pixels.
const commands = { minimize: 6, maximize: 3, restore: 9 }
export function presentation(user: import('koffi').LibraryHandle, handle: number | bigint): Pick<TargetWindow, 'send' | 'matches'> {
  const show = user.func('int ShowWindowAsync(uintptr_t, int)')
  const iconic = user.func('int IsIconic(uintptr_t)')
  const zoomed = user.func('int IsZoomed(uintptr_t)')
  return {
    send: action => Object.hasOwn(commands, action) && !!show(handle, commands[action]),
    matches: action => action === 'minimize' ? !!iconic(handle)
      : !iconic(handle) && (action === 'maximize' ? !!zoomed(handle) : !zoomed(handle)),
  }
}

const supported = new Map([
  ['notepad.exe', 'Notepad'], ['mspaint.exe', 'Paint'], ['code.exe', 'Visual Studio Code'],
  ['chrome.exe', 'Google Chrome'], ['msedge.exe', 'Microsoft Edge'], ['firefox.exe', 'Firefox'],
  ['brave.exe', 'Brave'], ['winword.exe', 'Microsoft Word'], ['excel.exe', 'Microsoft Excel'],
  ['powerpnt.exe', 'PowerPoint'], ['notepad++.exe', 'Notepad++'],
])

export async function loadWindowPicker(): Promise<() => TargetWindow> {
  if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Window control requires Windows x64.')
  // Resolve from the packaged app only on demand. Other platforms and builds
  // omitting optional native dependencies must still start normally.
  const koffi: typeof import('koffi') = createRequire(import.meta.url)('koffi')
  const user = koffi.load('user32.dll'), kernel = koffi.load('kernel32.dll')
  const foreground = user.func('uintptr_t GetForegroundWindow()')
  const owner = user.func('uintptr_t GetWindow(uintptr_t, uint32_t)')
  const visible = user.func('int IsWindowVisible(uintptr_t)')
  const enabled = user.func('int IsWindowEnabled(uintptr_t)')
  const thread = user.func('uint32_t GetWindowThreadProcessId(uintptr_t, uint32_t *)')
  const open = kernel.func('uintptr_t OpenProcess(uint32_t, int, uint32_t)')
  const image = kernel.func('int QueryFullProcessImageNameW(uintptr_t, uint32_t, uint16_t *, uint32_t *)')
  const close = kernel.func('int CloseHandle(uintptr_t)')
  return () => {
    const handle = foreground(), pid = new Uint32Array(1)
    const threadId = handle && thread(handle, pid)
    if (!threadId || !pid[0] || pid[0] === process.pid) throw new Error('Select another application’s main window.')
    const valid = () => {
      const actual = new Uint32Array(1)
      return !!visible(handle) && !!enabled(handle) && !owner(handle, 4) &&
        thread(handle, actual) === threadId && actual[0] === pid[0]
    }
    if (!valid()) throw new Error('Select a visible app window. Dialogs cannot be controlled.')
    const processHandle = open(0x1000, 0, pid[0]) // PROCESS_QUERY_LIMITED_INFORMATION
    if (!processHandle) throw new Error('Windows could not identify that application.')
    let app: string | undefined
    try {
      const buffer = Buffer.alloc(65536), length = new Uint32Array([buffer.length / 2])
      if (image(processHandle, 0, buffer, length)) {
        app = supported.get(path.win32.basename(buffer.toString('utf16le', 0, length[0] * 2)).toLowerCase())
      }
    } finally { close(processHandle) }
    if (!app || !valid() || foreground() !== handle) throw new Error('Choose a supported app and keep it active while selecting.')
    return { app, valid, ...presentation(user, handle) }
  }
}
