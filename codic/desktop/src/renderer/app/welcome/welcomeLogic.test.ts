import { describe, expect, it } from 'vitest'
import { gatewayState, LEGAL_VERSION, needsWelcome, nextStep, prevStep, toggleSelected } from './welcomeLogic'
describe('welcomeLogic', () => {
  it('walks the four steps and clamps at both ends', () => {
    expect(nextStep('legal')).toBe('agents')
    expect(nextStep('ready')).toBe('ready')
    expect(prevStep('legal')).toBe('legal')
    expect(prevStep('projects')).toBe('agents')
  })
  it('requires acceptance of the current legal version and completion', () => {
    expect(needsWelcome({})).toBe(true)
    expect(needsWelcome({ 'welcome-completed': true, 'legal-accepted-version': 'old' })).toBe(true)
    expect(needsWelcome({ 'welcome-completed': true, 'legal-accepted-version': LEGAL_VERSION })).toBe(false)
  })
  it('classifies the gateway check', () => {
    expect(gatewayState(null, null).state).toBe('checking')
    expect(gatewayState({ models: [1, 2] }, null)).toEqual({ state: 'ready', models: 2 })
    expect(gatewayState(null, 'Please sign in').state).toBe('signed-out')
    expect(gatewayState(null, 'HTTP 502')).toEqual({ state: 'unavailable', message: 'HTTP 502' })
  })
  it('toggles selected projects', () => {
    expect(toggleSelected(['a'], 'b')).toEqual(['a', 'b'])
    expect(toggleSelected(['a', 'b'], 'a')).toEqual(['b'])
  })
})
