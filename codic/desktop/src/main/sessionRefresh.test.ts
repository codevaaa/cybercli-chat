import {afterEach, expect, it, vi} from 'vitest'
import {createSessionRefresh} from './sessionRefresh.js'

const next = {access_token:'new', refresh_token:'rotated', expires_in:3600, user:{id:'a'}}
function setup() {
  let session: Record<string,unknown> | null = {...next, access_token:'old', refresh_token:'first', expires_at:1}
  const read = () => session
  const write = (s: Record<string,unknown> | null) => { session = s }
  const request = vi.fn(async()=>Response.json(next))
  vi.stubGlobal('fetch',request)
  const renew = createSessionRefresh({read, write, invalidate:()=>write(null), url:'https://example.test/', publicKey:'test'})
  return {renew, read, write, request}
}
afterEach(()=>vi.unstubAllGlobals())
it('shares one rotation across concurrent calls, then uses the stored token',async()=>{
  const {request,renew,read}=setup()
  expect(await Promise.all([renew(),renew()])).toEqual(['new','new'])
  expect(await renew()).toBe('new')
  expect(request).toHaveBeenCalledTimes(1)
  expect(request).toHaveBeenCalledWith('https://example.test/auth/v1/token?grant_type=refresh_token',
    expect.objectContaining({redirect:'error',body:JSON.stringify({refresh_token:'first'})}))
  expect(read()?.refresh_token).toBe('rotated')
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
