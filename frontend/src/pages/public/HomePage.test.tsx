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

it('switches the instructions and example chats together in each project', async () => {
  const brief = () => host.querySelector('.desk-sheet').textContent
  expect(brief()).toContain('launch email')
  await choose('Engineering')
  expect(brief()).toContain('tradeoffs')
  expect(brief()).toContain('Plan a migration')
  await choose('Research')
  expect(brief()).toContain('conclusions')
  expect(brief()).toContain('Compare the studies')
  await choose('Launch')
  expect(brief()).toContain('launch email')
})

it('keeps the selected browser text intact across rewrites and explanations', async () => {
  const selection = host.querySelector('mark').textContent
  const preview = () => host.querySelector('.desk-window .desk-story').textContent
  await choose('Make warmer')
  expect(preview()).toContain('Thanks')
  await choose('Explain')
  expect(preview()).toContain('writer')
  await choose('Shorten')
  expect(preview()).toBe('Please send the agenda by Friday.')
  expect(host.querySelector('mark').textContent).toBe(selection)
})

it('copies only the chosen template and offers manual copying when blocked', async () => {
  const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('Denied'))
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  const templates = [...host.querySelectorAll('.desk-workflows li')]
  const copy = async (index: number) => act(async () => templates[index].querySelector('button').click())
  await copy(1)
  expect(writeText).toHaveBeenCalledWith(templates[1].querySelector('p').textContent)
  expect(templates[1].querySelector('[role=status]').textContent).toBe('Copied')
  expect(templates[0].querySelector('[role=status]').textContent).toBe('')
  await copy(0)
  expect(templates[0].querySelector('[role=status]').textContent).toContain('manually')
})

it('provides setup links and expandable answers without a sign-in', async () => {
  expect(host.querySelector('.desk-voice a[href="/docs/setting-up-voice-chat"]')).toBeTruthy()
  expect(host.querySelector('.desk-browser a[href="/chrome-extension"]')).toBeTruthy()
  expect(host.querySelector('.desk-faq a[href="/help"]')).toBeTruthy()
  const details = host.querySelectorAll('.desk-faq details')
  expect(details).toHaveLength(4)
  for (const item of details) {
    await act(async () => item.querySelector('summary').click())
    expect(item.hasAttribute('open')).toBe(true)
    expect(item.querySelector('a').getAttribute('href')).toMatch(/^\/(docs\/|privacy-policy)/)
  }
})

it('points the public release notice to the Codic preview and preserves the main heading', () => {
  const release = host.querySelector('.desk-release a')
  expect(release.getAttribute('href')).toBe('/codic#codic-preview')
  expect(release.textContent).toContain('First public preview is live')
  expect(release.textContent).toContain('An agentic coding workspace from India')
  expect(host.querySelectorAll('h1')).toHaveLength(1)
})

it('switches model suggestions and updates their destinations', async () => {
  for (const [task, name, path] of [
    ['Analyze', 'Madhav', '/madhav'], ['Debug', 'Ravan', '/ravan'],
    ['Quick answer', 'Arjun', '/models'], ['Draft', 'Abhimanyu', '/models'],
  ]) {
    await choose(task)
    expect(host.querySelector('.desk-radio h3').textContent).toBe(name)
    expect(host.querySelector('.desk-radio a').getAttribute('href')).toBe(path)
  }
})

it('previews document formats, helper findings and provider paths', async () => {
  await choose('PPTX')
  expect(host.querySelector('.desk-print').textContent).toContain('Opening slides')
  await choose('DOCX')
  expect(host.querySelector('.desk-print').textContent).toContain('editable agenda')
  await choose('Tests')
  expect(host.querySelector('.desk-reports p').textContent).toContain('Escape')
  await choose('Hosted API')
  expect(host.querySelector('.desk-route').textContent).toContain('Your provider')
  await choose('Local server')
  expect(host.querySelector('.desk-route').textContent).toContain('Your computer')
})

it('totals the seven sample days and keeps each privacy topic linked to its policy', async () => {
  for (const name of ['Input tokens', 'Output tokens', 'Replies']) {
    await choose(name)
    const bars = [...host.querySelectorAll('.desk-bars li')]
    expect(bars).toHaveLength(7)
    const total = bars.reduce((sum, item) => sum + Number(item.lastChild.textContent), 0)
    expect(host.querySelector('.desk-activity h3').textContent).toContain('Sample week · ' + total.toLocaleString('en-US'))
  }
  for (const [name, path] of [['Cookies', '/cookie-policy'], ['Reporting', '/responsible-disclosure-policy'], ['Data use', '/privacy-policy']]) {
    await choose(name)
    expect(host.querySelector('.desk-data a').getAttribute('href')).toBe(path)
  }
})
