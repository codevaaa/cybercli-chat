import { describe, expect, it, vi } from 'vitest'
import { WindowControl } from './windowControl'
import { loadWindowPicker, presentation } from './windowsAdapter'

const fixture = () => {
  const controller = new WindowControl()
  const native = { app: 'Notepad', valid: vi.fn(() => true), send: vi.fn(() => true), matches: vi.fn(() => true) }
  const { id } = controller.select(7, native)
  const approve = vi.fn(async () => true)
  const current = vi.fn(() => true)
  return { controller, native, id, approve, current }
}

describe('one-shot window actions', () => {
  it('confirms the app and state before a single native dispatch, then verifies the result', async () => {
    const { controller, native, id, approve, current } = fixture()
    await expect(controller.apply(7, id, 'minimize', approve, current)).resolves.toBe('verified')
    expect(approve).toHaveBeenCalledWith('Notepad', 'Minimize')
    expect(native.send).toHaveBeenCalledExactlyOnceWith('minimize')
    expect(native.matches).toHaveBeenCalledWith('minimize')
    await expect(controller.apply(7, id, 'minimize', approve, current)).rejects.toThrow()
  })
  it('rejects other windows, invalid identifiers and unknown actions before confirmation', async () => {
    const { controller, native, id, approve, current } = fixture()
    for (const bad of ['type', 'close', 'constructor', {}, ['restore']]) {
      await expect(controller.apply(7, id, bad, approve, current)).rejects.toThrow()
    }
    await expect(controller.apply(9, id, 'restore', approve, current)).rejects.toThrow()
    await expect(controller.apply(7, 'other', 'restore', approve, current)).rejects.toThrow()
    expect(approve).not.toHaveBeenCalled()
    expect(native.send).not.toHaveBeenCalled()
  })
  it.each(['cancel', 'stop', 'replaced window', 'lost permission', 'expired'])('does nothing after %s', async reason => {
    const { controller, native, id, current } = fixture()
    const approval = async () => {
      if (reason === 'stop') controller.stop(7)
      if (reason === 'replaced window') native.valid.mockReturnValue(false)
      if (reason === 'lost permission') current.mockReturnValue(false)
      if (reason === 'expired') vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 61000)
      return reason !== 'cancel'
    }
    try {
      await expect(controller.apply(7, id, 'restore', approval, current)).resolves.toBe('cancelled')
      expect(native.send).not.toHaveBeenCalled()
    } finally { vi.restoreAllMocks() }
  })
  it('cannot double-dispatch or replace a window during review', async () => {
    const { controller, id, current, native, approve } = fixture()
    const pending = controller.apply(7, id, 'maximize', async () => {
      expect(() => controller.select(7, native)).toThrow()
      await expect(controller.apply(7, id, 'restore', approve, current)).rejects.toThrow()
      return true
    }, current)
    await expect(pending).resolves.toBe('verified')
    expect(native.send).toHaveBeenCalledExactlyOnceWith('maximize')
  })
  it('reports a rejected native request and consumes approval', async () => {
    const { controller, id, current, native, approve } = fixture()
    native.send.mockReturnValue(false)
    await expect(controller.apply(7, id, 'maximize', approve, current)).rejects.toThrow('rejected')
    await expect(controller.apply(7, id, 'maximize', approve, current)).rejects.toThrow('Choose')
  })
  it('reports an unverified request when the target disappears', async () => {
    const { controller, id, current, native, approve } = fixture()
    native.send.mockImplementation(() => { native.valid.mockReturnValue(false); return true })
    await expect(controller.apply(7, id, 'maximize', approve, current)).resolves.toBe('unconfirmed')
  })
  it('loads native signatures without reading a window on supported builds', async () => {
    if (process.platform === 'win32' && process.arch === 'x64') await expect(loadWindowPicker()).resolves.toBeTypeOf('function')
    else await expect(loadWindowPicker()).rejects.toThrow('Windows x64')
  })
  it.runIf(process.platform === 'win32' && process.arch === 'x64')('applies an approved minimize to an isolated native child and leaves its sibling alone', async () => {
    const { default: koffi } = await import('koffi')
    const user = koffi.load('user32.dll')
    const create = user.func('uintptr_t CreateWindowExW(uint32_t, str16, str16, uint32_t, int, int, int, int, uintptr_t, uintptr_t, uintptr_t, uintptr_t)')
    const destroy = user.func('int DestroyWindow(uintptr_t)')
    const visible = user.func('int IsWindowVisible(uintptr_t)')
    const peek = user.func('int PeekMessageW(void *, uintptr_t, uint32_t, uint32_t, uint32_t)')
    // A hidden parent keeps both test controls off the user's desktop.
    const parent = create(0, 'STATIC', '', 0, 0, 0, 300, 300, 0, 0, 0, 0)
    expect(parent).toBeTruthy()
    try {
      const child = () => create(0, 'STATIC', '', 0x40000000, 0, 0, 200, 100, parent, 0, 0, 0)
      const first = child(), second = child()
      expect(first && second).toBeTruthy()
      const target = presentation(user, first)
      const control = new WindowControl()
      const selected = control.select(1, { ...target, app: 'Test control', valid: () => !visible(first) })
      expect(target.matches('minimize')).toBe(false)
      const completed = control.apply(1, selected.id, 'minimize', async () => true, () => true)
      await Promise.resolve()
      peek(Buffer.alloc(128), first, 0, 0, 0)
      await expect(completed).resolves.toBe('verified')
      expect(presentation(user, second).matches('minimize')).toBe(false)
      expect(visible(parent)).toBe(0)
    } finally { destroy(parent) }
  })
})
