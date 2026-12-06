import { describe, expect, it } from 'vitest'
import {
  NEW_TAB_TOOLS,
  normalizeOmniboxInput,
  emptyBrowserNav, browserGo, browserBack, browserForward, browserCurrent, canGoBack, canGoForward,
} from './newTabLogic'

describe('new-tab tools grid', () => {
  it('lists the six tiles in parity order', () => {
    expect(NEW_TAB_TOOLS.map((t) => t.label)).toEqual(['Files', 'New chat', 'Terminal', 'Changes', 'Pull requests', 'Device'])
    expect(new Set(NEW_TAB_TOOLS.map((t) => t.id)).size).toBe(NEW_TAB_TOOLS.length)
  })
  it('wires each tile to a route, a panel or the seamed device stub', () => {
    const by = (id: string) => NEW_TAB_TOOLS.find((t) => t.id === id)!.target
    expect(by('files')).toEqual({ kind: 'panel', panel: 'files' })
    expect(by('new-chat')).toEqual({ kind: 'route', hash: '#/new' })
    expect(by('terminal')).toEqual({ kind: 'panel', panel: 'terminal' })
    expect(by('changes')).toEqual({ kind: 'panel', panel: 'review' })
    expect(by('pull-requests')).toEqual({ kind: 'route', hash: '#/pull-requests' })
    expect(by('device')).toEqual({ kind: 'device' })
  })
})

describe('omnibox input', () => {
  it('ignores blank input', () => {
    expect(normalizeOmniboxInput('')).toBeNull()
    expect(normalizeOmniboxInput('   ')).toBeNull()
  })
  it('keeps an explicit http(s) address', () => {
    expect(normalizeOmniboxInput('https://codic.dev/docs')).toEqual({ kind: 'url', url: 'https://codic.dev/docs' })
    expect(normalizeOmniboxInput('  http://example.com ')).toEqual({ kind: 'url', url: 'http://example.com' })
  })
  it('promotes bare hosts, localhost and ports to https', () => {
    expect(normalizeOmniboxInput('example.com')).toEqual({ kind: 'url', url: 'https://example.com' })
    expect(normalizeOmniboxInput('localhost:5173/app')).toEqual({ kind: 'url', url: 'https://localhost:5173/app' })
  })
  it('treats free text as a search', () => {
    expect(normalizeOmniboxInput('how to write tests')).toEqual({ kind: 'search', url: 'https://duckduckgo.com/?q=how%20to%20write%20tests' })
    expect(normalizeOmniboxInput('react hooks', 'https://s.test/?q=')).toEqual({ kind: 'search', url: 'https://s.test/?q=react%20hooks' })
  })
})

describe('browser nav history', () => {
  it('pushes entries and tracks the current url and edges', () => {
    let nav = emptyBrowserNav()
    expect(browserCurrent(nav)).toBeNull()
    expect(canGoBack(nav)).toBe(false)
    nav = browserGo(nav, 'https://a.test')
    nav = browserGo(nav, 'https://b.test')
    expect(browserCurrent(nav)).toBe('https://b.test')
    expect(canGoBack(nav)).toBe(true)
    expect(canGoForward(nav)).toBe(false)
  })
  it('does not duplicate a reload of the current url', () => {
    let nav = browserGo(emptyBrowserNav(), 'https://a.test')
    nav = browserGo(nav, 'https://a.test')
    expect(nav.entries).toEqual(['https://a.test'])
    expect(nav.index).toBe(0)
  })
  it('steps back and forward and truncates forward history on a new entry', () => {
    let nav = browserGo(browserGo(browserGo(emptyBrowserNav(), 'a'), 'b'), 'c')
    nav = browserBack(nav)
    expect(browserCurrent(nav)).toBe('b')
    nav = browserForward(nav)
    expect(browserCurrent(nav)).toBe('c')
    nav = browserGo(browserBack(nav), 'd')
    expect(nav.entries).toEqual(['a', 'b', 'd'])
    expect(canGoForward(nav)).toBe(false)
  })
})
