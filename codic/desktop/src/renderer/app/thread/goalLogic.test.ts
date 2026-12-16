import { describe, expect, it } from 'vitest'
import { formatBudget, isValidBudget, parseGoal, serializeGoal } from '../../../shared/goalLogic'

describe('goalLogic', () => {
  it('round-trips a goal with a budget', () => {
    const raw = serializeGoal('Ship the login flow', 500)
    expect(parseGoal(raw)).toEqual({ goal: 'Ship the login flow', budgetCredits: 500 })
  })
  it('drops an empty goal and an invalid budget', () => {
    expect(parseGoal(serializeGoal('   ', 100))).toBeNull()
    expect(parseGoal(serializeGoal('Do it', -5))).toEqual({ goal: 'Do it', budgetCredits: null })
    expect(parseGoal('not json')).toBeNull()
    expect(parseGoal(undefined)).toBeNull()
  })
  it('validates the budget bounds', () => {
    expect(isValidBudget(0)).toBe(true)
    expect(isValidBudget(1.5)).toBe(false)
    expect(isValidBudget(-1)).toBe(false)
  })
  it('formats the budget for the banner', () => {
    expect(formatBudget(null)).toBe('no budget cap')
    expect(formatBudget(1)).toBe('1 credit cap')
    expect(formatBudget(250)).toBe('250 credits cap')
  })
})
