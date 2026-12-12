import { describe, expect, it } from 'vitest'
import { swapModelRows,visibilityChange } from './modelMenu'
import { assertValidSetting } from '../../../shared/desktopSettings'
import { arrangeModels, costExplanation, effortLevels, followUpChoice, otherChoice, selectorHeading, toggleFavorite } from './modelMenu'
const m = (slug: string, displayName = slug) => ({ slug, displayName })
describe('modelMenu', () => {
  it('swaps matching rows without disturbing filtered or other provider slots',()=>{
    expect(swapModelRows(['x','a','b'],['a','b','c'],'a','c')).toEqual(['x','c','b','a'])
    expect(swapModelRows(['a'],[],'a','missing')).toEqual(['a'])
  })
  it('changes visibility only for matching models',()=>{
    expect(visibilityChange(['x','a'],['a','b'])).toEqual({enable:false,next:['x','a','b']})
    expect(visibilityChange(['x','a','b'],['a','b'])).toEqual({enable:true,next:['x']})
  })
  it('keeps existing favorites for a large collection of providers',()=>{
    const list=Array.from({length:8000},(_,i)=>'endpoint:demo:'+i)
    const next=toggleFavorite(list,'extra')
    expect(next).toHaveLength(8001)
    for(const key of ['hidden-models','model-order','favorite-models']) {
      expect(()=>assertValidSetting(key,next)).not.toThrow()
      expect(()=>assertValidSetting(key,[...next,...list])).toThrow()
    }
    expect(()=>assertValidSetting('pinned-thread-ids',next)).toThrow()
  })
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
    expect(costExplanation('high')).toContain('High effort')
    expect(costExplanation('none')).toContain('1,000 tokens')
    expect(selectorHeading(model, 'high')).toBe('Swift \u00b7 High effort')
    expect(selectorHeading(null, null)).toBe('Model')
  })
})
