import { it, expect } from 'vitest'
import { signInReturnHash } from './router'

it('restores only safe screen IDs after browser auth', () => {
  expect(signInReturnHash('#/skills')).toBe('#/skills')
  expect(signInReturnHash('#/settings/providers?tab=local')).toBe('#/settings/providers')
  for (const hash of ['https://example.test', '#/login', '#/local/private-thread', '#/first-run', '#/unknown']) {
    expect(signInReturnHash(hash)).toBe('#/new')
  }
})
