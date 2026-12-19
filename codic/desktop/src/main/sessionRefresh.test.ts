import {afterEach, expect, it, vi} from 'vitest'
import {createSessionRefresh} from './sessionRefresh.js'

const next = {access_token:'new', refresh_token:'rotated', expires_in:3600, user:{id:'a'}}
const device = { deviceId: 'fixture', platform: 'windows', displayName: 'PC', appVersion: '1.0.0' }
function setup() {
  let session: Record<string,unknown> | null = {...next, user:{id:'a',email:'test@example.test'}, access_token:'old', refresh_token:'first', expires_at:1}
  const read = () => session
  const write = (s: Record<string,unknown> | null) => { session = s }
  const request = vi.fn(async()=>Response.json(next))
  vi.stubGlobal('fetch',request)
  const renew = createSessionRefresh({read, write, invalidate:()=>write(null), apiBase:'https://example.test/api/v1/', device:()=>device})
  return {renew, read, write, request}
}
afterEach(()=>vi.unstubAllGlobals())
it('shares one rotation across concurrent calls, then uses the stored token',async()=>{
  const {request,renew,read}=setup()
  expect(await Promise.all([renew(),renew(),renew()])).toEqual(['new','new','new'])
  expect(await renew()).toBe('new')
  expect(request).toHaveBeenCalledTimes(1)
  expect(request).toHaveBeenCalledWith('https://example.test/api/v1/codic/session/refresh',
    expect.objectContaining({redirect:'error',cache:'no-store',body:JSON.stringify({device,refresh_token:'first'})}))
  expect(read()?.refresh_token).toBe('rotated')
  expect(read()?.user).toEqual({id:'a',email:'test@example.test'})
})
it('keeps credentials after network, HTML and invalid response failures',async()=>{
  const {request,renew,read}=setup()
  request.mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce(new Response('blocked',{status:403}))
    .mockResolvedValueOnce(Response.json({...next,user:{id:'other'}}))
  for (let i=0;i<3;i++) {
    await expect(renew()).rejects.toThrow('retry')
    expect(read()?.refresh_token).toBe('first')
  }
  expect(await renew()).toBe('new')
})
it('clears only a confirmed revoked session',async()=>{
  const {request,renew,read}=setup()
  request.mockResolvedValueOnce(Response.json({error_code:'refresh_token_not_found'},{status:400}))
  await expect(renew()).rejects.toThrow('expired')
  expect(read()).toBeNull()
  expect(await renew()).toBeNull()
})
it('does not resurrect a signed-out account during a refresh',async()=>{
  const {renew,write,read}=setup()
  const pending=renew()
  write(null)
  await expect(pending).rejects.toThrow('changed')
  expect(read()).toBeNull()
})
it('rejects a revoked device even before expiry and keeps an unrelated replacement login', async () => {
  const {request,renew,read,write}=setup()
  const old = {...read(),expires_at:Date.now()/1000+50}
  const revoked=()=>Response.json({error_code:'codic_device_revoked'},{status:401})
  request.mockResolvedValueOnce(revoked()).mockResolvedValueOnce(revoked())
  write(old)
  await expect(renew()).rejects.toThrow('expired')
  expect(read()).toBeNull()
  write(old)
  const pending=renew()
  write(next)
  await expect(pending).rejects.toThrow('changed')
  expect(read()).toEqual(next)
})

it('resumes after sleep offline without destroying a session or repeating a failed request', async () => {
  const { request, renew, read, write } = setup()
  write({ ...read(), expires_at: Date.now() / 1000 + 40 })
  request.mockRejectedValueOnce(Error('offline')).mockRejectedValueOnce(Error('offline'))
  expect(await renew()).toBe('old')
  write({ ...read(), expires_at: Date.now() / 1000 - 1 })
  const wake = await Promise.allSettled([renew(), renew(), renew()])
  expect(wake.map(outcome => outcome.status)).toEqual(['rejected', 'rejected', 'rejected'])
  expect(request).toHaveBeenCalledTimes(2)
  expect(read()?.refresh_token).toBe('first')
  expect(await renew()).toBe('new')
  expect(read()?.refresh_token).toBe('rotated')
  expect(request).toHaveBeenCalledTimes(3)
})
