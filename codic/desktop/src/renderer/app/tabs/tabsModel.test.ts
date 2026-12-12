import { describe, expect, it } from 'vitest'
import { activateByIndex, browseBesideChat, closeOtherTabs, closeTab, closeTabsToRight, initialTabs, navigateActive, openTab, reopenClosedTab, splitRight, stepTab, unsplit } from './tabsModel'
const three = () => {
  let s = navigateActive(initialTabs(), '#/new', 'New chat')
  s = openTab(s, '#/local/a', 'A')
  s = openTab(s, '#/local/b', 'B')
  return s
}
describe('tabsModel', () => {
  it('opens a browser beside the exact originating thread and keeps both panes on focus changes', () => {
    const s = three()
    const pair = browseBesideChat(s)
    expect(pair.tabs.at(-1)?.hash).toBe('#/new-tab')
    expect(pair.split).toEqual([s.activeId, pair.activeId])
    expect(browseBesideChat(pair)).toBe(pair)
    expect(activateByIndex(pair,2).split).toEqual(pair.split)
    expect(navigateActive(pair, '#/local/b', 'B').activeId).toBe(s.activeId)
    expect(navigateActive(pair, '#/local/b', 'B').tabs.at(-1)?.hash).toBe('#/new-tab')
    expect(closeTab(pair, pair.activeId!).split).toBeNull()
  })
  it('leaves split view when navigating outside a pair without losing the browser tab', () => {
    const pair = browseBesideChat(three())
    const another = navigateActive(pair,'#/local/a','A')
    expect(another.split).toBeNull()
    expect(another.tabs).toEqual(pair.tabs)
    expect(stepTab(pair,1).split).toBeNull()
    expect(openTab(pair).split).toBeNull()
    expect(reopenClosedTab(pair)).toBe(pair)
    const s = three()
    expect(reopenClosedTab(browseBesideChat(closeTab(s,s.activeId!))).split).toBeNull()
  })
  it('creates the first tab on navigation and replaces the route afterwards', () => {
    let s = navigateActive(initialTabs(), '#/new', 'New chat')
    expect(s.tabs).toHaveLength(1)
    s = navigateActive(s, '#/local/a', 'A')
    expect(s.tabs).toHaveLength(1)
    expect(s.tabs[0].hash).toBe('#/local/a')
  })
  it('keeps the selected browser tab when two pages share a route', () => {
    const s = openTab(openTab(initialTabs()))
    expect(navigateActive(s, '#/new-tab', 'New tab').activeId).toBe(s.tabs[1].id)
  })
  it('jumps to an existing tab that already shows the route', () => {
    const s = three()
    const first = s.tabs[0]
    expect(navigateActive(s, '#/new', 'x').activeId).toBe(first.id)
  })
  it('activates by index and steps with wrap-around', () => {
    const s = three()
    expect(activateByIndex(s, 0).activeId).toBe(s.tabs[0].id)
    expect(activateByIndex(s, 9)).toBe(s)
    expect(stepTab(activateByIndex(s, 2), 1).activeId).toBe(s.tabs[0].id)
    expect(stepTab(activateByIndex(s, 0), -1).activeId).toBe(s.tabs[2].id)
  })
  it('closes the active tab, selects a neighbour and reopens it', () => {
    const s = three()
    const closed = closeTab(s, s.activeId!)
    expect(closed.tabs).toHaveLength(2)
    expect(closed.activeId).toBe(closed.tabs[1].id)
    const back = reopenClosedTab(closed)
    expect(back.tabs).toHaveLength(3)
    expect(back.activeId).toBe(s.activeId)
    expect(reopenClosedTab(back)).toBe(back)
  })
  it('closes other tabs and tabs to the right', () => {
    const s = three()
    const mid = s.tabs[1].id
    const others = closeOtherTabs(s, mid)
    expect(others.tabs.map((t) => t.id)).toEqual([mid])
    expect(others.activeId).toBe(mid)
    expect(others.closed).toHaveLength(2)
    const right = closeTabsToRight(s, mid)
    expect(right.tabs).toHaveLength(2)
    expect(right.activeId).toBe(mid)
  })
  it('splits with the neighbour or a new tab and drops the split when a member closes', () => {
    const s = activateByIndex(three(), 0)
    const split = splitRight(s)
    expect(split.split).toEqual([s.tabs[0].id, s.tabs[1].id])
    expect(closeTab(split, s.tabs[1].id).split).toBeNull()
    const last = splitRight(activateByIndex(s, 2))
    expect(last.tabs).toHaveLength(4)
    expect(last.split?.[0]).toBe(s.tabs[2].id)
    expect(unsplit(last).split).toBeNull()
  })
})
