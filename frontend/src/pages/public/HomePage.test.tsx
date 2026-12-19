import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import HomePage from './HomePage'

let root: Root
let host: HTMLDivElement

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root.render(<MemoryRouter><HomePage /></MemoryRouter>))
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

async function choose(name: string) {
  const option = [...host.querySelectorAll('button')].find(btn => btn.textContent.trim() === name)
  if (!option) throw new Error('Missing option ' + name)
  await act(async () => option.click())
  expect(option.getAttribute('aria-pressed')).toBe('true')
  expect(option.closest('[role=group]').querySelectorAll('[aria-pressed=true]')).toHaveLength(1)
}

it('changes the monitor drawing, heading and product links together', async () => {
  const stage = host.querySelector('[aria-label="Explore Codeva"]')
  const drawing = () => stage.querySelector('.desk-display').innerHTML
  const destinations = () => [...stage.querySelectorAll('a')].map(link => link.getAttribute('href'))
  const chat = drawing()
  expect(destinations()).toEqual(['/chat', '/models'])
  await choose('Code')
  expect(stage.querySelector('h1').textContent).toContain('real code')
  expect(destinations()).toEqual(['/codic', '/developers'])
  const code = drawing()
  expect(code).not.toBe(chat)
  await choose('Browse')
  expect(destinations()).toEqual(['/chrome-extension', '/docs'])
  expect([chat, code]).not.toContain(drawing())
  await choose('Chat')
  expect(drawing()).toBe(chat)
})

it('updates the Council question, responses and summary for each example', async () => {
  const answer = () => host.querySelector('.desk-answer').textContent
  expect(answer()).toContain('sign-ins')
  await choose('Design')
  expect(host.textContent).toContain('empty dashboard')
  expect(answer()).toContain('sample project')
  await choose('Writing')
  expect(host.textContent).toContain('release announcement')
  expect(answer()).toContain('migration guide')
  await choose('Planning')
  expect(answer()).toContain('sign-ins')
})

it('compares the original code with a proposed fix and explains the difference', async () => {
  await choose('Original')
  expect(host.querySelector('pre').textContent).toContain('return count - 1')
  expect(host.textContent).toContain('count of −1')
  await choose('Proposed fix')
  expect(host.querySelector('pre').textContent).toContain('Math.max(0, count - 1)')
  expect(host.textContent).toContain('stays at zero')
})

it('keeps workspace tools and developer destinations directly reachable', () => {
  expect(host.querySelectorAll('h1')).toHaveLength(1)
  for (const url of ['/council-mode', '/voice-chat', '/projects', '/workflows', '/codic', '/playground', '/docs',
    '/api-reference', '/pricing', '/features', '/models']) {
    expect(host.querySelector(`a[href="${url}"]`)).toBeTruthy()
  }
})
