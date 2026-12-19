// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ModelSelector } from './composer/ModelSelector'
import { Composer } from './composer/Composer'
import { ProjectsScreen } from './screens/Screens'
import { WorkspaceTabs } from './tabs/WorkspaceTabs'
import { initialTabs, navigateActive } from './tabs/tabsModel'
import { usePopup } from './usePopup'

let host: HTMLDivElement
let root: ReturnType<typeof createRoot>
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
const press = (key: string, options: KeyboardEventInit = {}) => act(async () => {
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options }))
})

function Fixture({ select }: {select(): void}) {
  const [open, setOpen] = useState(false)
  const popup = usePopup(open, () => setOpen(false), 'above')
  return <div {...popup}>
    <button aria-haspopup="listbox" onClick={() => setOpen(!open)}>Toggle</button>
    {open && <ul className="cx-popover" role="listbox">
      <li role="option" aria-disabled tabIndex={-1}>Unavailable</li>
      <li role="option" tabIndex={-1} onClick={select}>First</li>
      <li role="option" tabIndex={-1} aria-selected>Selected</li>
      <li role="option" tabIndex={-1}>Last</li>
    </ul>}
  </div>
}

it('honors the selected option, skips disabled entries and restores focus on Escape', async () => {
  const select = vi.fn()
  await act(async () => root.render(<Fixture select={select} />))
  const trigger = host.querySelector('button')!
  trigger.focus()
  await press('ArrowDown')
  expect(document.activeElement?.textContent).toBe('Selected')
  await press('Home')
  await press('Enter')
  expect(select).toHaveBeenCalledOnce()
  await press('ArrowUp')
  expect(document.activeElement?.textContent).toBe('Last')
  await press('ArrowDown')
  expect(document.activeElement?.textContent).toBe('First')
  await press('End')
  expect(document.activeElement?.textContent).toBe('Last')
  await press('Escape')
  expect(document.activeElement).toBe(trigger)
  expect(host.querySelector('ul')).toBeNull()
  await press('ArrowUp')
  expect(document.activeElement?.textContent).toBe('Last')
  await act(async () => { document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })) })
  expect(host.querySelector('ul')).toBeNull()
})

it('focuses model search, skips locked rows and keeps effort arrow keys local', async () => {
  const onSelectModel = vi.fn(), onSelectEffort = vi.fn()
  const model = { slug: 'first', displayName: 'First', supportedReasoningEfforts: ['low', 'high'] }
  function Picker() {
    const popup = usePopup(true, vi.fn(), 'above-end')
    return <div {...popup}>
      <button aria-haspopup="dialog">Model</button>
      <ModelSelector models={[{ slug: 'locked', displayName: 'A', locked: true }, model]} current={model}
        favorites={[]} effort="low" onToggleFavorite={vi.fn()} onSelectModel={onSelectModel} onSelectEffort={onSelectEffort} />
    </div>
  }
  await act(async () => root.render(<Picker />))
  expect(document.activeElement).toBe(host.querySelector('input'))
  await press('ArrowDown')
  expect(document.activeElement?.getAttribute('aria-selected')).toBe('true')
  await press('Enter')
  expect(onSelectModel).toHaveBeenCalledWith('first')
  await press('ArrowUp')
  expect(document.activeElement).toBe(host.querySelector('input'))
  host.querySelector<HTMLButtonElement>('[role=radio]')!.focus()
  await press('ArrowRight')
  expect(onSelectEffort).toHaveBeenCalledWith('high')
})

it('opens tab actions by keyboard or pointer, skips disabled entries and clamps the menu', async () => {
  const state = navigateActive(initialTabs(), '#/new', 'New chat')
  const actions = { activate: vi.fn(), close: vi.fn(), closeOthers: vi.fn(), closeRight: vi.fn(), open: vi.fn(), reopen: vi.fn(), split: vi.fn(), unsplit: vi.fn() }
  await act(async () => root.render(<WorkspaceTabs state={state} actions={actions} onBack={vi.fn()} onForward={vi.fn()} />))
  const label = host.querySelector<HTMLButtonElement>('.cx-tab-label')!
  label.focus()
  await press('F10', { shiftKey: true })
  expect(document.activeElement?.textContent).toBe('Split right')
  await press('End')
  expect(document.activeElement?.textContent).toBe('Close tabs to the right')
  await press('Escape')
  expect(document.activeElement).toBe(label)
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(235)
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(180)
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(178)
  await act(async () => {
    label.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: window.innerWidth - 2, clientY: window.innerHeight - 1 }))
  })
  const { style } = host.querySelector<HTMLElement>('[role=menu]')!
  expect(parseInt(style.left)).toBe(window.innerWidth - 235 - 8)
  expect(parseInt(style.top)).toBe(window.innerHeight - 180 - 7)
  await press('ArrowDown')
  await press('Enter')
  expect(actions.close).toHaveBeenCalledWith(state.activeId)
  expect(host.querySelector('[role=menu]')).toBeNull()
})

it('navigates project actions, returns focus, dismisses outside and starts renaming the selected project', async () => {
  vi.stubGlobal('codic', { workspace: { listProjects: async () => [{ name: 'Demo', path: '/demo' }] } })
  await act(async () => root.render(<ProjectsScreen />))
  const trigger = host.querySelector<HTMLButtonElement>('.cx-project-more')!
  trigger.focus()
  await press('ArrowDown')
  expect(document.activeElement?.textContent).toBe('Rename')
  await press('ArrowDown')
  expect(document.activeElement?.textContent).toBe('Pin')
  await press('Escape')
  expect(document.activeElement).toBe(trigger)
  await act(async () => { trigger.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })) })
  expect(host.querySelector('[role=menu]')).toBeTruthy()
  await act(async () => { document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })) })
  expect(host.querySelector('[role=menu]')).toBeNull()
  await act(async () => trigger.click())
  await press('Enter')
  expect(host.querySelector<HTMLInputElement>('[aria-label="Project name"]')?.value).toBe('Demo')
})

it.each(['/', '/skill:r'])('Escape closes suggestions for %s without changing the draft or interrupting work', async draft => {
  vi.stubGlobal('codic', {
    app: { getPlatform: () => 'win32' },
    appServer: { request: async (method: string) => ({
      config: {}, data: method === 'skills/list' ? [{ name: 'review', path: '/review', enabled: true }] : [],
    }) },
  })
  const stop = vi.fn(), submit = vi.fn()
  await act(async () => root.render(<Composer running onStop={stop} onSlash={vi.fn()} onSubmit={submit} />))
  const field = host.querySelector('textarea')!
  field.focus()
  const type = (text: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, text)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await type(draft)
  expect(host.querySelector('[role=listbox]')).toBeTruthy()
  await press('Escape', { isComposing: true })
  expect(host.querySelector('[role=listbox]')).toBeTruthy()
  await press('Escape')
  await press('Escape', { repeat: true })
  expect(host.querySelector('[role=listbox]')).toBeNull()
  expect(field.value).toBe(draft)
  expect(stop).not.toHaveBeenCalled()
  expect(submit).not.toHaveBeenCalled()
  await type(draft === '/' ? '/m' : '/skill:re')
  expect(host.querySelector('[role=listbox]')).toBeTruthy()
  await press('Escape')
  await press('Escape')
  expect(stop).toHaveBeenCalledOnce()
})
