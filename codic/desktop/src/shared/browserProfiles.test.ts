import {expect,it} from 'vitest'
import {sessionPartition,profileNames,browserProfile} from './browserProfiles'
import {sanitizeSettings} from './desktopSettings'

const id='profile-12345678-aaaa-4abc-bbbb-123456789012'
it('keeps named tabs together only for the current generation',()=>{
  expect(sessionPartition(1,id,1)).toBe(sessionPartition(1,id,2))
  expect(sessionPartition(1,id,1)).not.toBe(sessionPartition(2,id,1))
  expect(sessionPartition(1,id,1)).not.toBe(sessionPartition(1,'default',1))
  expect(sessionPartition(1,'private',1)).not.toBe(sessionPartition(1,'private',2))
  expect(()=>sessionPartition(1,'persist:demo',1)).toThrow()
})
it('validates names and keeps valid profile settings across loads',()=>{
  const saved={'browser-profiles':{[id]:'Design'},'browser-profile':id}
  expect(sanitizeSettings(saved)).toMatchObject(saved)
  for(const v of [null,[],{bad:'x'},{[id]:' '},{[id]:'x'.repeat(33)},{[id]:'bad\nname'}]) expect(profileNames(v)).toBe(false)
  expect(browserProfile('private')).toBe(true)
  expect(browserProfile('default')).toBe(true)
  expect(browserProfile('other')).toBe(false)
})
