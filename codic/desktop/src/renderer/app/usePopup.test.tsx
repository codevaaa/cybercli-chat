// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ModelSelector } from './composer/ModelSelector'
import { usePopup } from './usePopup'

let host: HTMLDivElement
let root: ReturnType<typeof createRoot>
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => { await act(async () => root.unmount()); host.remove() })
const press = (key: string) => act(async () => {
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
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
