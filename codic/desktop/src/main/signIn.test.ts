import { createHash } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { createSignIn } from './signIn.js'

const ticket='a'.repeat(43)
function harness() {
  let saved:null|{verifier:string;created:number;intent?:'login'|'signup'}=null
  const store={
    read:()=>saved,
    write:(verifier:string,intent:'login'|'signup')=>{saved={verifier,created:Date.now(),intent}},
    clear:()=>{saved=null}
  }
  const request=vi.fn<typeof fetch>()
  return {store,request,...createSignIn(store,'https://api.example.test/api/v1',request)}
}
const session={access_token:'test-a',refresh_token:'test-b'}

it('polls only with the desktop verifier, retries offline and acknowledges after save',async()=>{
  vi.useFakeTimers()
  try {
    const flow=harness()
    const link=new URL(flow.login())
    const verifier=flow.store.read()!.verifier
    expect(link.hash).toBe('#codic_relay='+createHash('sha256').update('codic-relay-v1:'+verifier).digest('base64url'))
    expect(link.search).not.toContain('relay')
    const receive=vi.fn()
    flow.request.mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce(new Response(null,{status:204}))
      .mockResolvedValueOnce(Response.json({ticket})).mockResolvedValueOnce(Response.json({session}))
      .mockResolvedValueOnce(Response.json({banned:false})).mockResolvedValueOnce(new Response(null,{status:204}))
    const stop=flow.watch(receive)
    await vi.advanceTimersByTimeAsync(18000)
    expect(receive).toHaveBeenCalledWith(ticket)
    expect(JSON.parse(String(flow.request.mock.calls[0][1]?.body))).toEqual({verifier})
    const ack=flow.receipt(ticket)
    await flow.redeem(ticket)
    expect(flow.request).toHaveBeenCalledTimes(5)
    await ack()
    expect(flow.request.mock.calls[5][0]).toMatch(/\/ack$/)
    expect(JSON.parse(String(flow.request.mock.calls[5][1]?.body))).toEqual({verifier,ticket})
    stop()
  } finally {vi.useRealTimers()}
})

it('ignores pickup responses after cancellation and stops polling unsupported APIs',async()=>{
  vi.useFakeTimers()
  try {
    const flow=harness(),receive=vi.fn()
    flow.login()
    flow.request.mockImplementationOnce(async()=>{flow.cancel();return Response.json({ticket})})
    flow.watch(receive)
    await vi.advanceTimersByTimeAsync(11000)
    flow.login()
    flow.request.mockResolvedValueOnce(new Response(null,{status:404}))
    flow.watch(receive)
    await vi.advanceTimersByTimeAsync(30000)
    expect(receive).not.toHaveBeenCalled()
    expect(flow.request).toHaveBeenCalledTimes(2)
  } finally {vi.useRealTimers()}
})

it('binds the desktop to the redemption request without disclosing the device in browser URLs', async () => {
  const flow = harness()
  const device = { deviceId: 'installation', platform: 'linux', appVersion: '1.0.0', displayName: 'Laptop' }
  const signIn = createSignIn({ ...flow.store, device: () => device }, 'https://api.example.test', flow.request)
  expect(signIn.login()).not.toContain(device.deviceId)
  flow.request.mockResolvedValueOnce(Response.json({ session })).mockResolvedValueOnce(Response.json({ banned: false }))
  await signIn.redeem(ticket)
  expect(JSON.parse(String(flow.request.mock.calls[0][1]?.body))).toMatchObject({ ticket, device })
})

it('uses a challenge in the browser, verifies the account and consumes the handoff once',async()=>{
  const flow=harness()
  const url=new URL(flow.login())
  expect(url.pathname).toBe('/auth/login')
  expect(url.searchParams.get('redirect')).toBe('codic')
  const verifier=flow.store.read()!.verifier
  expect(url.href).not.toContain(verifier)
  expect(url.searchParams.get('challenge')).toBe(createHash('sha256').update(verifier).digest('base64url'))
  expect(flow.login()).toBe(url.href)
  flow.request.mockResolvedValueOnce(Response.json({session})).mockResolvedValueOnce(Response.json({banned:false}))
  await expect(flow.redeem(ticket)).resolves.toEqual(session)
  expect(JSON.parse(String(flow.request.mock.calls[0][1]?.body))).toEqual({ticket,verifier})
  expect(flow.request.mock.calls[1][0]).toMatch(/\/auth\/sync$/)
  await expect(flow.redeem(ticket)).rejects.toThrow('expired')
  expect(flow.request).toHaveBeenCalledTimes(2)
})

it('handles invalid, expired and canceled redirects without accepting a session',async()=>{
  const flow=harness()
  flow.login()
  await expect(flow.redeem('invalid')).rejects.toThrow('Invalid')
  flow.store.read()!.created-=900001
  await expect(flow.redeem(ticket)).rejects.toThrow('expired')
  expect(flow.request).not.toHaveBeenCalled()
  flow.login()
  flow.request.mockResolvedValueOnce(Response.json({session})).mockResolvedValueOnce(Response.json({banned:true}))
  await expect(flow.redeem(ticket)).rejects.toThrow('verify')
  flow.request.mockResolvedValueOnce(Response.json({session})).mockResolvedValueOnce(Response.json({banned:false}))
  const pending=flow.redeem(ticket)
  flow.cancel()
  await expect(pending).rejects.toThrow('canceled')
})
it.each([404,410,503])('keeps the pending request on a failed exchange %s',async status=>{
  const flow=harness()
  flow.login()
  flow.request.mockResolvedValueOnce(new Response(null,{status}))
  await expect(flow.redeem(ticket)).rejects.toThrow()
  expect(flow.store.read()).toBeTruthy()
})
it('never registers a partial session',async()=>{
  const flow=harness()
  flow.login()
  flow.request.mockResolvedValueOnce(Response.json({session:{access_token:'fixture'}}))
  await expect(flow.redeem(ticket)).rejects.toThrow('invalid session')
  expect(flow.request).toHaveBeenCalledTimes(1)
})

it('opens signup on the website, resumes with the same challenge and invalidates it on cancel', () => {
  const flow = harness()
  expect(flow.pending()).toBe(false)
  const signup = new URL(flow.login('signup'))
  expect(signup.pathname).toBe('/auth/signup')
  expect(signup.searchParams.get('redirect')).toBe('codic')
  const resumed = createSignIn(flow.store, 'https://api.example.test', flow.request)
  expect(resumed.pending()).toBe(true)
  expect(new URL(resumed.login()).search).toBe(signup.search)
  resumed.cancel()
  expect(flow.pending()).toBe(false)
  expect(new URL(flow.login()).search).not.toBe(signup.search)
  expect(() => flow.login('other' as 'login')).toThrow('Invalid')
})

it('restores signup intent after restart and limits renderer data to intent and expiry',()=>{
  const flow=harness()
  flow.login('signup')
  const resumed=createSignIn(flow.store,'https://api.example.test',flow.request)
  expect(resumed.details()).toEqual({intent:'signup',expiresAt:flow.store.read()!.created+900000,code:expect.stringMatching(/^[a-zA-Z0-9_-]{8}$/)})
  flow.store.read()!.created-=900001
  expect(resumed.details()).toBeNull()
  expect(flow.store.read()).toBeNull()
})
