import { expect, it } from 'vitest'
import { explicitSwarmQuestion, helperLimit, HELPER_LIMITS } from './swarm'

it('preserves the configured helper limit across the settings and runtime boundary',()=>{
  expect(helperLimit(undefined)).toBe(3)
  for (const n of [0,...HELPER_LIMITS]) {
    expect(helperLimit(String(n))).toBe(n)
    expect(helperLimit(n)).toBe(n)
  }
  for (const n of ['','02','1.2',false,{},-1,9,Infinity]) expect(()=>helperLimit(n)).toThrow()
})
it('runs a bounded swarm only on a direct user command',()=>{
  for (const text of ['in file: /swarm draft','/swarming test','test\n/swarm draft']) expect(explicitSwarmQuestion(text,true)).toBeUndefined()
  for (const text of ['/swarm','/swarm   ','/swarm '+'a'.repeat(4001)]) expect(()=>explicitSwarmQuestion(text,true)).toThrow()
  expect(()=>explicitSwarmQuestion('/swarm test',false)).toThrow(/Enable/)
  expect(explicitSwarmQuestion('  /SWARM test\nthis  ',true)).toBe('test\nthis')
})
