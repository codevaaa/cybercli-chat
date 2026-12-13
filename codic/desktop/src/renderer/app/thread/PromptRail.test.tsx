// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ThreadItem } from '../protocol'
import { PromptRail } from './PromptRail'

let host: HTMLDivElement
let root: Root
let transcript: HTMLDivElement
let buttons: NodeListOf<HTMLButtonElement>
const items: ThreadItem[] = [
  { type: 'userMessage', id: 'a', content: [{ type: 'text', text: 'First' }] },
  { type: 'agentMessage', id: 'b', text: 'Answer' },
  { type: 'userMessage', id: 'c', content: [{ type: 'image', url: 'private' }] },
  { type: 'userMessage', id: 'd', content: [{ type: 'text', text: 'Last' }] },
]
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  transcript = document.createElement('div')
  Object.defineProperties(transcript, { clientHeight: { value: 300 }, scrollHeight: { value: 800 } })
  for (const top of [16, 360, 650]) {
    const target = document.createElement('div')
    target.dataset.userPrompt = 'true'
    target.getBoundingClientRect = () => new DOMRect(0, top - transcript.scrollTop, 200, 30)
    target.scrollIntoView = vi.fn()
    transcript.append(target)
  }
  act(() => root.render(<PromptRail items={items} transcript={{ current: transcript }} />))
  buttons = host.querySelectorAll('button')
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

it('previews user messages only and jumps to the exact prompt', () => {
  expect(buttons).toHaveLength(3)
  act(() => { buttons[1].dispatchEvent(new MouseEvent('mouseover', { bubbles: true })) })
  expect(host.querySelector('[role=tooltip]')?.textContent).toBe('Image')
  expect(host.innerHTML).not.toContain('private')
  act(() => buttons[1].click())
  expect(transcript.children[1].scrollIntoView).toHaveBeenCalledWith({ block: 'start', behavior: 'instant' })
  expect(buttons[1].getAttribute('aria-current')).toBe('location')
  expect(host.querySelector('[role=tooltip]')).toBeNull()
})

it('moves keyboard focus, shows previews and allows dismissal', () => {
  const key = (key: string) => act(() => { document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })) })
  act(() => buttons[0].focus())
  key('ArrowDown')
  expect(document.activeElement).toBe(buttons[1])
  key('ArrowUp')
  expect(document.activeElement).toBe(buttons[0])
  key('End')
  expect(host.querySelector('[role=tooltip]')?.textContent).toBe('Last')
  key('Home')
  expect(host.querySelector('[role=tooltip]')?.textContent).toBe('First')
  key('Escape')
  expect(host.querySelector('[role=tooltip]')).toBeNull()
})

it('tracks the current prompt including the last short message and clears an empty rail', () => {
  for (const [top, index] of [[0, 0], [344, 1], [500, 2], [120, 0]]) {
    transcript.scrollTop = top
    act(() => { transcript.dispatchEvent(new Event('scroll')) })
    expect(host.querySelector('[aria-current]')).toBe(buttons[index])
  }
  act(() => root.render(<PromptRail items={[]} transcript={{ current: transcript }} />))
  expect(host.querySelector('nav')).toBeNull()
})
