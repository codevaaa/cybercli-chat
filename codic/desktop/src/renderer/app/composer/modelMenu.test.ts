import { describe, expect, it } from 'vitest'
import { arrangeModels, costExplanation, creditsPerRequest, effortLevels, followUpChoice, otherChoice, selectorHeading, toggleFavorite } from './modelMenu'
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
  it('derives the selector effort levels, cost line and heading', () => {
    const model = { slug: 'swift', displayName: 'Swift', supportedReasoningEfforts: ['high', 'low', 'medium'] }
    expect(effortLevels(model).map((l) => l.id)).toEqual(['low', 'medium', 'high'])
    expect(effortLevels(null)).toEqual([])
    expect(creditsPerRequest('high')).toBe(6)
    expect(creditsPerRequest(null)).toBe(creditsPerRequest('medium'))
    expect(costExplanation('high')).toContain('6 Credits per request at High effort')
    expect(costExplanation('none')).toContain('1 Credit per request')
    expect(selectorHeading(model, 'high')).toBe('Swift \u00b7 High effort')
    expect(selectorHeading(null, null)).toBe('Model')
  })
})
