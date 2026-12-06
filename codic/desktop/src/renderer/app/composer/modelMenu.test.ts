import { describe, expect, it } from 'vitest'
import { arrangeModels, followUpChoice, otherChoice, toggleFavorite } from './modelMenu'
const m = (slug: string, displayName = slug) => ({ slug, displayName })
describe('modelMenu', () => {
  it('toggles favorites', () => {
    expect(toggleFavorite([], 'a')).toEqual(['a'])
    expect(toggleFavorite(['a', 'b'], 'a')).toEqual(['b'])
  })
  it('puts favorites first and filters', () => {
    const list = [m('a'), m('b'), m('c', 'Fast C')]
    expect(arrangeModels(list, ['c', 'zzz'], '')).toEqual({ favorites: [m('c', 'Fast C')], others: [m('a'), m('b')] })
    expect(arrangeModels(list, ['c'], 'fast').others).toEqual([])
    expect(arrangeModels(list, [], 'b').others).toEqual([m('b')])
  })
  it('maps follow-up settings to a choice', () => {
    expect(followUpChoice('queue')).toBe('queue')
    expect(followUpChoice('interrupt')).toBe('steer')
    expect(otherChoice('queue')).toBe('steer')
  })
})
