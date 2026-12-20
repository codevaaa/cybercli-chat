// Operator-initiated only. Use a dedicated test account with no other concurrent activity.
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'

const api = 'https://cybercli-api.onrender.com/api/v1'
export async function runCanary(env, send = fetch) {
  const { CODIC_CANARY_EMAIL: email, CODIC_CANARY_PASSWORD: password, CODIC_CANARY_USER_ID: userId,
    SUPABASE_ANON_KEY: apikey, SUPABASE_URL: project } = env
  if (!email || !password || !userId || !apikey || !/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(project ?? '')) {
    throw new Error('Missing dedicated Codic canary configuration.')
  }
  const identity = project.replace(/\/$/,'') + '/auth/v1'
  const device = {deviceId:randomUUID(),platform:'linux',appVersion:'0.0.0-canary',displayName:'Release check'}
  let step = 'login', access, registered = false
  const call = async (name, path, {method='GET',body,auth=access,status=200,provider=false}={}) => {
    step = name
    const response = await send((provider ? identity : api) + path, {
      method, redirect:'error', cache:'no-store', signal:AbortSignal.timeout(45000),
      headers:{'Content-Type':'application/json',...(provider?{apikey}:{}),...(auth?{Authorization:'Bearer '+auth}:{})},
      ...(body ? {body:JSON.stringify(body)} : {}),
    })
    if (response.status !== status) throw new Error('Unexpected status')
    return status === 204 ? null : response.json()
  }
  const check = value => { if (!value) throw new Error('Unexpected response') }
  const usage = async () => {
    const result = await call('usage', '/coder/usage?scope=codic&days=2')
    const {requests,inputTokens,outputTokens} = result.totals
    check(result.scope === 'codic' && [requests,inputTokens,outputTokens].every(v=>Number.isSafeInteger(v) && v>=0))
    return result.totals
  }
  const revoke = async () => {
    const result = await call('revoke', '/codic/devices/'+device.deviceId,{method:'DELETE'})
    check(result.revoked === true && result.deviceId === device.deviceId)
    registered = false
  }
  let failure, receipt
  try {
    const session = await call('login','/token?grant_type=password',{method:'POST',provider:true,body:{email,password}})
    access = session.access_token
    check(access && session.user.id === userId && session.refresh_token)
    const verifier = randomBytes(32).toString('base64url')
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    const {ticket} = await call('handoff','/codic/auth-handoffs',{method:'POST',status:201,body:{challenge,refreshToken:session.refresh_token}})
    check(ticket)
    const bridge = (action, body, status=204) => call(action, '/codic/auth-handoffs/'+action, {
      method:'POST', auth:null, body, status,
    })
    const relayKey = createHash('sha256').update('codic-relay-v1:'+verifier).digest('base64url')
    await bridge('pickup',{verifier})
    await bridge('relay',{challenge,ticket,relayKey})
    check((await bridge('pickup',{verifier},200)).ticket === ticket)
    const {session: desktop} = await call('redeem','/codic/auth-handoffs/redeem',{method:'POST',auth:null,body:{device,ticket,verifier}})
    registered = true
    check(desktop.access_token === access && desktop.refresh_token.startsWith('codic1.'))
    // Verify the receipt protocol. Encrypted disk persistence is checked in Electron.
    await bridge('pickup',{verifier})
    await bridge('status',{ticket})
    await bridge('ack',{ticket,verifier})
    check((await bridge('status',{ticket},200)).saved === true)
    const refresh = token => ({method:'POST',auth:null,body:{device,refresh_token:token}})
    const renewed = await call('refresh','/codic/session/refresh',refresh(desktop.refresh_token))
    check(renewed.user.id === userId && renewed.access_token && renewed.refresh_token.startsWith('codic1.'))
    access = renewed.access_token
    const before = await usage()
    const answer = await call('generation','/coder/text',{method:'POST',body:{kind:'title',model:'auto',content:'Organize a bookshelf by author.'}})
    check(answer.kind === 'title' && typeof answer.text === 'string' && answer.text.trim())
    const after = await usage()
    const input = after.inputTokens - before.inputTokens, output = after.outputTokens - before.outputTokens
    check(after.requests === before.requests + 1 && input > 0 && output > 0)
    await revoke()
    await bridge('status',{ticket})
    const denied = await call('revoked access','/coder/account',{status:401})
    check(denied.error_code === 'codic_device_revoked')
    const stale = await call('revoked refresh','/codic/session/refresh',{...refresh(renewed.refresh_token),status:401})
    check(stale.error_code === 'codic_device_revoked')
    receipt = {status:'passed',requests:1,inputTokens:input,outputTokens:output,checkedAt:new Date().toISOString()}
  } catch {
    failure = step
  } finally {
    // Never log provider exceptions, request bodies, tokens or user details.
    if (registered) {
      try { await revoke() } catch { failure = (failure || 'session') + ', device cleanup' }
    }
    if (access) {
      try { await call('logout','/logout?scope=local',{provider:true,method:'POST',status:204}) }
      catch { failure = (failure ? failure + ', ' : '') + 'logout' }
    }
  }
  if (failure) throw new Error('Codic release check failed at ' + failure + '. Hold promotion.')
  return receipt
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv[2] !== '--production') throw new Error('Pass --production only with a dedicated test account.')
    console.log(JSON.stringify(await runCanary(process.env)))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
