import { describe, expect, it } from 'vitest'
import { NEW_TAB_TOOLS, normalizeOmniboxInput } from './newTabLogic'

describe('new-tab tools grid', () => {
  it('lists the six tiles in parity order', () => {
    expect(NEW_TAB_TOOLS.map((t) => t.label)).toEqual(['Files', 'New chat', 'Terminal', 'Changes', 'Pull requests', 'Device'])
    expect(new Set(NEW_TAB_TOOLS.map((t) => t.id)).size).toBe(NEW_TAB_TOOLS.length)
  })
  it('wires each tile to a route, a panel or the account device list', () => {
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
  it('uses HTTPS for public hosts and HTTP for local development', () => {
    expect(normalizeOmniboxInput('example.com')).toEqual({ kind: 'url', url: 'https://example.com' })
    expect(normalizeOmniboxInput('localhost:5173/app')).toEqual({ kind: 'url', url: 'http://localhost:5173/app' })
  })
  it('treats free text as a search', () => {
    expect(normalizeOmniboxInput('how to write tests')).toEqual({ kind: 'search', url: 'https://duckduckgo.com/?q=how%20to%20write%20tests' })
    expect(normalizeOmniboxInput('react hooks', 'https://s.test/?q=')).toEqual({ kind: 'search', url: 'https://s.test/?q=react%20hooks' })
  })
})
