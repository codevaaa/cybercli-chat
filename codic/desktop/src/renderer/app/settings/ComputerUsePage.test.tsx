// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ComputerUsePage } from './ComputerUsePage'

let root: Root
let host: HTMLDivElement
let interrupt: () => void
const api = {
  onStopped: (fn: () => void) => { interrupt = fn; return () => {} },
  choose: vi.fn(async () => ({ app: 'Paint', id: 'window', expires: Date.now() + 60_000 })),
  apply: vi.fn(async () => 'verified'),
  stop: vi.fn(async () => {}),
}
const click = (label: string) => act(async () => {
  const button = [...host.querySelectorAll('button')].find(button => button.textContent === label)
  expect(button).toBeTruthy()
  button!.click()
})
const tick = () => act(async () => { await vi.advanceTimersByTimeAsync(1000) })

beforeEach(async () => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  Object.assign(window, { codic: { app: { getPlatform: () => 'win32' }, computerUse: api } })
  host = document.createElement('div')
  root = createRoot(host)
  await act(async () => root.render(<ComputerUsePage/>))
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.useRealTimers()
  Reflect.deleteProperty(window, 'codic')
})

it('waits for a selection and review and lets Stop prevent the confirmation request', async () => {
  expect(api.choose).not.toHaveBeenCalled()
  await click('Choose window')
  expect(host.textContent).toContain('Minimize · Paint')
  await click('Continue')
  await tick()
  await click('Stop')
  await tick(); await tick()
  expect(api.stop).toHaveBeenCalledOnce()
  expect(api.apply).not.toHaveBeenCalled()
})

it('passes only the reviewed action and selection ID after the countdown', async () => {
  await click('Choose window')
  await act(async () => {
    const select = host.querySelector('select')!
    select.value = 'maximize'
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(host.textContent).toContain('Maximize · Paint')
  await click('Continue')
  await tick(); await tick(); await tick()
  expect(api.apply).toHaveBeenCalledExactlyOnceWith('window', 'maximize')
  expect(host.textContent).toContain('confirmed by Windows')
})

it('revokes access when the settings page closes', async () => {
  await click('Choose window')
  await click('Continue')
  await act(async () => root.render(null))
  await tick(); await tick(); await tick()
  expect(api.stop).toHaveBeenCalledOnce()
  expect(api.apply).not.toHaveBeenCalled()
})

it('keeps a proposed command separate from choosing and applying a window action', async () => {
  const input = host.querySelector('input')!
  const type = (text: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,text)
    input.dispatchEvent(new Event('input',{bubbles:true}))
  })
  await type('maximize and minimize')
  await click('Choose window')
  expect(api.choose).not.toHaveBeenCalled()
  await type('window bada karo')
  expect(api.choose).not.toHaveBeenCalled()
  await click('Choose window')
  expect(host.textContent).toContain('Maximize · Paint')
  await tick(); await tick(); await tick()
  expect(api.apply).not.toHaveBeenCalled()
  await click('Stop')
  expect(host.querySelector('input')!.value).toBe('')
})

it('revokes pending access from the global shortcut and allows clearing activity', async () => {
  await click('Choose window')
  await click('Continue')
  await tick()
  await act(async () => interrupt())
  await tick(); await tick()
  expect(api.apply).not.toHaveBeenCalled()
  expect(host.textContent).toContain('Window access stopped')
  await click('Clear history')
  expect(host.querySelector('ol')).toBeNull()
})

it('accepts only one recognized action and never sends command text', async () => {
  await click('Choose window')
  const input = host.querySelector('input')!
  const type = (value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles:true }))
  })
  await type('maximize then restore')
  expect(host.querySelector('[role=alert]')).toBeTruthy()
  await click('Continue')
  await tick(); await tick(); await tick()
  expect(api.apply).not.toHaveBeenCalled()
  for (const value of ['window bada karo', 'विंडो बड़ा करो', 'MAXIMIZE the window.']) {
    await type(value)
    expect(host.textContent).toContain('Maximize · Paint')
    expect(host.querySelector('[role=alert]')).toBeNull()
  }
  await click('Continue')
  await tick(); await tick(); await tick()
  expect(api.apply).toHaveBeenCalledExactlyOnceWith('window', 'maximize')
  expect(host.querySelector('ol')?.textContent).toContain('Maximize · Paint · verified')
  expect(host.textContent).not.toContain('MAXIMIZE the window.')
})
