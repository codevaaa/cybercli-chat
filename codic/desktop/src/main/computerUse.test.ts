import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { registerComputerUse } from './computerUse'

const state = vi.hoisted(() => ({
  handlers: new Map<string, (...args: any[]) => any>(),
  shortcuts: new Map<string, () => void>(),
  win: vi.fn(), approve: vi.fn(), dispatch: vi.fn(),
}))
vi.mock('electron', () => ({
  BrowserWindow: { fromWebContents: state.win },
  dialog: { showMessageBox: state.approve },
  globalShortcut: {
    register(key: string, handler: () => void) {
      if (state.shortcuts.has(key)) return false
      state.shortcuts.set(key, handler)
      return true
    },
    unregister: (key: string) => state.shortcuts.delete(key),
  },
  ipcMain: { handle: (channel: string, fn: (...args: any[]) => any) => state.handlers.set(channel, fn) },
}))
vi.mock('./windowsAdapter.js', () => ({
  loadWindowPicker: async () => () => ({ app: 'Paint', valid: () => true, send: state.dispatch, matches: () => true }),
}))

const emergency = 'Control+Alt+Shift+X'
const select = 'Control+Alt+Shift+W'
const sender = Object.assign(new EventEmitter(), {
  id: 32, getURL: () => 'file:///app/#/settings/computer-use', send: vi.fn(), isDestroyed: () => false,
})
let stop: () => void
const choose = () => state.handlers.get('codic:window-choose')!({ sender })
beforeEach(() => {
  state.win.mockReturnValue(Object.assign(new EventEmitter(), { isFocused: () => true, isDestroyed: () => false, focus() {} }))
  stop = registerComputerUse(() => {})
})
afterEach(() => {
  stop()
  vi.clearAllMocks()
  state.handlers.clear()
  state.shortcuts.clear()
})

it('refuses access if the stop key is unavailable and preserves the existing registration', async () => {
  const existing = vi.fn()
  state.shortcuts.set(emergency, existing)
  await expect(choose()).rejects.toThrow('emergency stop')
  expect(state.shortcuts.get(emergency)).toBe(existing)
  expect(state.shortcuts.has(select)).toBe(false)
})

it('interrupts selection, unregisters both shortcuts and releases the sender', async () => {
  const selection = choose()
  await vi.waitFor(() => expect(state.shortcuts.has(select)).toBe(true))
  state.shortcuts.get(emergency)!()
  await expect(selection).rejects.toThrow('stopped')
  expect(sender.send).toHaveBeenCalledWith('codic:window-stopped')
  expect(sender.listenerCount('destroyed')).toBe(0)
  expect(state.shortcuts.size).toBe(0)
})

it.each(['suspend', 'shortcut'])('cancels a pending confirmation on %s even if approval arrives late', async reason => {
  const selection = choose()
  await vi.waitFor(() => expect(state.shortcuts.has(select)).toBe(true))
  state.shortcuts.get(select)!()
  const target = await selection
  expect(state.shortcuts.has(select)).toBe(false)
  let resolve!: (value: { response:number }) => void
  const choice = new Promise<{response:number}>(done => { resolve = done })
  state.approve.mockReturnValue(choice)
  const applying = state.handlers.get('codic:window-apply')!({sender}, target.id, 'restore')
  const signal = state.approve.mock.calls[0][1].signal
  expect(signal.aborted).toBe(false)
  if (reason === 'suspend') stop()
  else state.shortcuts.get(emergency)!()
  expect(signal.aborted).toBe(true)
  resolve({response:1})
  await expect(applying).resolves.toBe('cancelled')
  expect(state.dispatch).not.toHaveBeenCalled()
  expect(state.shortcuts.size).toBe(0)
})
