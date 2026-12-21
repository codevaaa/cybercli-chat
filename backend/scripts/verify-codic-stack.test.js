// Opt-in integration test. The database runs on loopback with an empty
// temporary directory, and no Supabase or model credentials are required.
import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import request from 'supertest'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { createHash, randomBytes, randomUUID } from 'node:crypto'

const verified = new Set(['demo-session'])
function deviceToken(session_id = randomUUID()) {
  const token = 'fixture.' + Buffer.from(JSON.stringify({ sub: 'demo-user', session_id, nonce: randomUUID() })).toString('base64url') + '.fixture'
  verified.add(token)
  return token
}
let rotate
mock.module('@supabase/supabase-js', { exports: {
  createClient: () => ({ auth: {
    async refreshSession({ refresh_token }) {
      const result = await rotate(refresh_token)
      return result.error ? result : { data: { session: result } }
    },
  } }),
} })

mock.module('../src/config/supabase.js', { exports: {
  default: { from: () => ({ select: () => ({ eq: (_, id) => ({ single: async () => ({ data: { plan: id==='free-fixture'?'free':'pro' } }) }) }) }) },
  verifyJWT: async token => token==='fixture-free' ? {user:{id:'free-fixture'}} : verified.has(token) ? { user: { id: 'demo-user', email:'demo@example.test' } } : { user: null },
} })
mock.module('../src/services/llm/gateway.js', { exports: {
  TOOL_CAPABLE_PROVIDERS: new Set(),
  llmGateway: {
    async completeNonStream({ task }) {
      const body = task === 'writing' ? { issues: [] }
        : { requirements: 'Test behavior', design: 'Test contract', tasks: ['Verify the feature'] }
      return { content: JSON.stringify(body), tokens_in: 12, tokens_out: 8 }
    },
    async *complete({plan}) {
      yield { type: 'token', content: 'Hello' }
      yield { type: 'usage', usage: plan==='free' ? {prompt_tokens:0,completion_tokens:0} : { prompt_tokens: 3, completion_tokens: 2 } }
      yield { type: 'done' }
    },
  },
} })

test('Codic desktop, extension and editor share one protected account and accurate usage', async t => {
  const mongo = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1', dbName: 'local_codic_integration' } })
  t.after(async () => {
    await mongoose.disconnect()
    await mongo.stop()
  })
  await import('../src/config/database.js')
  await mongoose.connect(mongo.getUri())
  const { default: Analytics } = await import('../src/models/UsageAnalytics.js')
  const { default: Organization } = await import('../src/models/Organization.js')
  const { default: ApiKey } = await import('../src/models/ApiKey.js')
  const { default: CLISession } = await import('../src/models/CLISession.js')
  const { creditLedger } = await import('../src/services/billing/credits.js')
  const { CodicRateLimitStore } = await import('../src/services/CodicRateLimitStore.js')
  const { optionalAuth } = await import('../src/middleware/auth.js')
  const app = express()
  app.use(express.json())
  app.use(optionalAuth)
  for (const name of ['coder', 'codic', 'writing', 'completions', 'cli', 'orgs']) {
    const router = await import(`../src/routes/${name === 'orgs' ? 'org' : name}.routes.js`)
    app.use(`/api/v1/${name}`, router.default)
  }
  await Analytics.init()

  const org = await Organization.create({ owner_id: new mongoose.Types.ObjectId(), name: 'Review Team' })
  assert.equal(org.slug, 'review-team')
  const store = new CodicRateLimitStore({ prefix: 'integration' })
  await store.increment('device')
  await store.increment('device')
  await store.decrement('device')
  assert.equal((await store.get('device')).totalHits, 1)

  const userId = randomUUID()
  const snapshots = await Promise.all(Array.from({ length: 8 }, () => Analytics.getOrCreate(userId)))
  assert.equal(await Analytics.countDocuments({ user_id: userId }), 1)
  await Promise.all(snapshots.map(doc => doc.trackUsage('auto', 'fixture', 9, 1, 0, 12)))
  const recorded = await Analytics.getOrCreate(userId)
  assert.equal(recorded.total_requests, 8)
  assert.equal(recorded.quota.tokens_used_this_month, 80)
  assert.equal(recorded.daily_usage[0].models_used[0].tokens, 80)
  recorded.quota.resets_at = new Date(0)
  recorded.quota.monthly_token_limit = 1000
  await recorded.save()
  const fresh = await Analytics.getOrCreate(userId)
  assert.equal(fresh.quota.tokens_used_this_month, 0)
  const finalCredit = await Promise.all([creditLedger.charge(userId, 1), creditLedger.charge(userId, 1)])
  assert.deepEqual(finalCredit.sort(), [false, true])
  const upgraded = await Analytics.getOrCreate(userId, 'pro')
  assert.equal(upgraded.quota.monthly_token_limit, 10_000_000)
  assert.equal(upgraded.quota.tokens_used_this_month, 1000)

  const api = request(app)
  const auth = req => req.set('Authorization', 'Bearer demo-session')
  await t.test('a free Arjun turn with missing counters reduces both Codic and website balances',async()=>{
    const asFree=req=>req.set('Authorization','Bearer fixture-free')
    const balance=async path=>(await asFree(api.get('/api/v1/'+path)).expect(200)).body.limits.monthlyTokens
    const before=await balance('codic/models')
    const turn=()=>asFree(api.post('/api/v1/codic/turns')).send({model:'codeva/arjun',messages:[{role:'user',content:'Hello'}]})
    const result=await turn().expect(200)
    assert.match(result.text,/"estimated":true/)
    const after=await balance('codic/models')
    assert.ok(after.remaining < before.remaining)
    assert.equal(after.remaining,(await balance('coder/account')).remaining)
    await Analytics.updateOne({user_id:'free-fixture'},{$set:{'quota.tokens_used_this_month':after.limit}})
    await turn().expect(429)
  })
  await t.test('direct reports stay separate, private and idempotent',async()=>{
    const route='/api/v1/codic/direct-usage'
    const usage={eventId:randomUUID(),provider:'workbench',model:'local',inputTokens:12,outputTokens:7}
    await api.get(route).expect(401)
    await auth(api.post(route)).send({...usage,prompt:'excluded'}).expect(400)
    await auth(api.get(route+'?days=365')).expect(400)
    const responses=await Promise.all([1,2].map(()=>auth(api.post(route)).send(usage).expect(200)))
    assert.equal(responses.filter(r=>r.body.accepted).length,1)
    const {default:Direct}=await import('../src/models/CodicDirectUsage.js')
    await Direct.create({_id:'other',user_id:'other',provider:'other',model:'test',inputTokens:3,outputTokens:4})
    const report=(await auth(api.get(route+'?days=7')).expect(200)).body
    assert.deepEqual(report.totals,{requests:1,inputTokens:12,outputTokens:7})
    assert.equal(report.byModel[0].tokens,19)
    assert.equal(report.providerDays[0].provider,'workbench')
    await auth(api.delete(route)).expect(200)
    assert.equal(await Direct.countDocuments({}),1)
  })
  await t.test('production rejects development checkout and preserves organization data', async t => {
    const before = process.env.NODE_ENV
    t.after(() => {
      if (before === undefined) delete process.env.NODE_ENV
      else process.env.NODE_ENV = before
    })
    process.env.NODE_ENV = 'production'
    await auth(api.post('/api/v1/orgs/dev-bypass')).send({ plan: 'enterprise' }).expect(404)
    process.env.NODE_ENV = 'development'
    await auth(api.post('/api/v1/orgs/dev-bypass')).set('X-Forwarded-For', '192.0.2.1').send({ plan: 'team' }).expect(404)
    assert.equal(await Organization.countDocuments(), 1)
  })
  await t.test('active devices are private, scoped by account, newest first and bounded', async () => {
    const { default: Device } = await import('../src/models/CodicDevice.js')
    const path = '/api/v1/codic/devices'
    const list = () => auth(api.get(path)).expect('Cache-Control', 'private, no-store').expect(200)
    await api.get(path).expect(401)
    const first = { deviceId: randomUUID(), platform: 'linux', appVersion: '0.1.0', displayName: 'Laptop' }
    const token = deviceToken()
    const register = () => api.post(path).set('Authorization', 'Bearer ' + token).send(first)
    await register().expect(200)
    const { devices } = (await list()).body
    assert.deepEqual(devices, [{
      device_id: first.deviceId, platform: 'linux', display_name: 'Laptop',
      app_version: '0.1.0', last_seen_at: new Date(devices[0].last_seen_at).toISOString(),
    }])
    const rename = (id, displayName) => auth(api.put(path + '/' + id)).send({displayName})
    await rename(first.deviceId, '   ').expect(400)
    await rename(first.deviceId, 'Desk').expect(200)
    await register().expect(200)
    assert.equal((await list()).body.devices[0].display_name, 'Desk')
    const foreign = await Device.create({ user_id:'other-user',device_id:randomUUID(),platform:'macos',app_version:'0.1.0' })
    await rename(foreign.device_id, 'Other').expect(404)
    await auth(api.delete(path + '/' + first.deviceId)).expect(200)
    await register().expect(401)
    await rename(first.deviceId, 'Old').expect(404)
    assert.deepEqual((await list()).body, { devices: [] })
    const rows = Array.from({ length: 52 }, (_, index) => ({
      user_id: 'demo-user', device_id: randomUUID(), platform: 'windows',
      app_version: '0.2.0', last_seen_at: new Date(index * 1000),
    }))
    await Device.insertMany(rows)
    assert.deepEqual((await list()).body.devices.map(row => row.device_id),
      rows.slice(-50).reverse().map(row => row.device_id))
  })
  await api.post('/api/v1/coder/spec').send({}).expect(401)
  const spec = await auth(api.post('/api/v1/coder/spec')).send({ kind: 'feature', prompt: 'Build a test' }).expect(200)
  assert.deepEqual(spec.body.tasks, ['Verify the feature'])
  const proof = await auth(api.post('/api/v1/writing/check')).send({ text: 'Test text.' }).expect(200)
  assert.equal(proof.body.checkedLength, 10)
  const turn = await auth(api.post('/api/v1/codic/turns')).send({ messages: [{ role: 'user', content: 'Hello' }] }).expect(200)
  assert.match(turn.text, /"type":"done"/)
  const account = await auth(api.get('/api/v1/coder/account')).expect(200)
  assert.equal(account.body.limits.monthlyTokens.used, 1025)
  const usage = await auth(api.get('/api/v1/coder/usage?days=1')).expect(200)
  assert.equal(usage.body.totals.requests, 3)
  assert.equal(usage.body.byModel.reduce((sum, model) => sum + model.tokens, 0), 1025)
  await auth(api.put('/api/v1/coder/privacy')).send({ saveHistory: false }).expect(200)
  const privacy = await auth(api.get('/api/v1/coder/privacy')).expect(200)
  assert.equal(privacy.body.privacy.saveHistory, false)

  const createKey = async (expires_at = null) => {
    const { rawKey, ...data } = ApiKey.generate()
    await ApiKey.create({ ...data, name: 'Fixture', user_id: 'demo-user', expires_at })
    return rawKey
  }
  const expired = await createKey(new Date(0))
  await api.get('/api/v1/coder/account').set('Authorization', 'Bearer ' + expired).expect(401)
  const key = await createKey()
  const login = await api.post('/api/v1/cli/auth').send({ api_key: key, machine_id: 'local' }).expect(200)
  const cli = (raw = key) => api.post('/api/v1/cli/complete').set('Authorization', 'Bearer ' + raw)
    .set('X-CLI-Session', login.body.session_id)
  const response = await cli().send({ prompt: 'private request' }).expect(200)
  assert.equal(response.body.content, 'Hello')
  const stream = await cli().send({ messages: [{ role: 'user', content: 'another request' }], stream: true }).expect(200)
  assert.match(stream.text, /"type":"token"/)
  assert.equal(stream.text.split('data: [DONE]').length, 2)
  const session = await CLISession.findOne({ session_id: login.body.session_id })
  assert.equal(session.ai_interactions.length, 2)
  assert.ok(session.ai_interactions.every(item => !item.prompt))
  await cli(await createKey()).send({ prompt: 'Wrong key' }).expect(401)
  session.expires_at = new Date(0)
  await session.save()
  await cli().send({ prompt: 'Expired session' }).expect(401)
  await t.test('website callback connects the desktop and registers its platform once', async t=>{
    const {createSignIn}=await import('../../codic/desktop/src/main/signIn.ts')
    const {parseCodicAuthCallback}=await import('../../codic/desktop/src/shared/authHandoff.ts')
    const {authCallbackUrl,codicAuthCallbackUrl}=await import('../../frontend/src/lib/authFlow.js')
    const {default:User}=await import('../src/models/User.js')
    app.use('/api/v1/auth',(await import('../src/routes/auth.routes.js')).default)
    const previous=process.env.CODEVA_CODIC_HANDOFF_KEY
    process.env.CODEVA_CODIC_HANDOFF_KEY=randomBytes(32).toString('base64')
    t.after(()=>{
      if(previous===undefined) delete process.env.CODEVA_CODIC_HANDOFF_KEY
      else process.env.CODEVA_CODIC_HANDOFF_KEY=previous
    })
    let pending=null
    const flow=createSignIn({
      read:()=>pending,write:verifier=>{pending={verifier,created:Date.now()}},clear:()=>{pending=null}
    },'/api/v1',async (path,init)=>{
      const result=await api.post(path).set(init.headers).send(JSON.parse(init.body))
      return Response.json(result.body,{status:result.status})
    })
    const login=new URL(flow.login())
    const callback=new URL(authCallbackUrl(login.origin,login.searchParams))
    assert.equal(callback.searchParams.get('redirect'),'codic')
    const challenge=callback.searchParams.get('challenge')
    const route='/api/v1/codic/auth-handoffs'
    const {default:Handoff}=await import('../src/models/CodicAuthHandoff.js')
    await api.get(route).expect(401)
    await api.delete(route).expect(401)
    await Handoff.create({user_id:'other',ticket_hash:'fixture',challenge,encrypted_session:'opaque',expires_at:new Date(Date.now()+60000)})
    const stale=await auth(api.post(route)).send({challenge,refreshToken:'unused'}).expect(201)
    await auth(api.get(route)).expect(200,{pending:1})
    await auth(api.delete(route)).expect(200,{cancelled:1})
    await auth(api.get(route)).expect(200,{pending:0})
    assert.equal(await Handoff.countDocuments({user_id:'other'}),1)
    await api.post(route+'/redeem').send({ticket:stale.body.ticket,verifier:pending.verifier}).expect(410)
    const issued=await auth(api.post('/api/v1/codic/auth-handoffs')).send({challenge,refreshToken:'fixture-refresh'}).expect(201)
    const link=parseCodicAuthCallback(codicAuthCallbackUrl(issued.body.ticket))
    const ticket=new URL(link).searchParams.get('ticket')
    await api.post(route + '/redeem').send({ticket,verifier:randomBytes(32).toString('base64url')}).expect(400)
    assert.deepEqual(await flow.redeem(ticket),{access_token:'demo-session',refresh_token:'fixture-refresh'})
    assert.equal(pending,null)
    assert.ok((await User.findOne({supabase_id:'demo-user'})).platforms.includes('codic'))

    await t.test('removed sessions stay blocked across refresh, replacement login and device ID changes', async () => {
      const { default: Device } = await import('../src/models/CodicDevice.js')
      await Device.init()
      const base = '/api/v1/codic'
      const device = { deviceId: randomUUID(), platform: 'windows', appVersion: '0.2.9' }
      const other = { ...device, deviceId: randomUUID() }
      const sessionId = randomUUID()
      const old = deviceToken(sessionId)
      const refreshed = deviceToken(sessionId)
      const otherToken = deviceToken()
      const authorized = (req, token) => req.set('Authorization', 'Bearer ' + token)
      const register = (token, info = device) => authorized(api.post(base + '/devices'), token).send(info)
      const models = token => authorized(api.get(base + '/models'), token)
      const remove = () => authorized(api.delete(base + '/devices/' + device.deviceId), otherToken).expect(200)
      const renew = (refresh_token, info = device) => api.post(base + '/session/refresh').send({ refresh_token, device: info })
      const login = async token => {
        const verifier = randomBytes(32).toString('base64url')
        const challenge = createHash('sha256').update(verifier).digest('base64url')
        const { body: { ticket } } = await authorized(api.post(route), token).send({ challenge, refreshToken: 'provider-secret' }).expect(201)
        return () => api.post(route + '/redeem').send({ ticket, verifier, device })
      }
      await register(otherToken, other).expect(200)
      const initial = await (await login(old))().expect(200)
      const grant = initial.body.session.refresh_token
      assert.match(grant, /^codic1\./)
      assert.equal(JSON.stringify(initial.body).includes('provider-secret'), false)
      await register(old).expect(200)
      await register(old, { ...device, deviceId: randomUUID() }).expect(401)
      const pending = await login(old)
      const failed = (code, status = 400) => ({ error: { status, code, message: 'private provider details' } })
      for (const code of ['refresh_token_not_found', 'refresh_token_already_used', 'session_expired', 'session_not_found']) {
        rotate = async () => failed(code)
        const expired = await renew(grant).expect('Cache-Control', 'no-store').expect(401)
        assert.deepEqual(expired.body, { error: 'Your Codic session expired. Sign in again.', error_code: code })
      }
      const deniedRenewal = token => renew(token).expect(401).expect(res => {
        assert.equal(res.body.error_code, 'codic_device_revoked')
      })
      await deniedRenewal('legacy-expired')
      for (const status of ['banned', 'suspended']) {
        await User.updateOne({ supabase_id: 'demo-user' }, { $set: { status } })
        await deniedRenewal(grant)
      }
      await User.updateOne({ supabase_id: 'demo-user' }, { $set: { status: 'active' } })
      for (const code of ['user_banned', 'user_not_found']) {
        rotate = async () => failed(code, 403)
        await deniedRenewal(grant)
      }
      rotate = async () => failed('session_expired', 503)
      await renew(grant).expect(503)
      let calls = 0
      const rotated = { access_token: refreshed, refresh_token: 'provider-next', expires_in: 3600, user: { id: 'demo-user' } }
      rotate = async () => { calls++; return rotated }
      await renew(grant, other).expect(401)
      await renew('codic1.invalid').expect(401)
      assert.equal(calls, 0)
      const renewed = await renew(grant).expect('Cache-Control', 'no-store').expect(200)
      assert.equal(renewed.body.access_token, refreshed)
      assert.match(renewed.body.refresh_token, /^codic1\./)
      assert.equal(JSON.stringify(renewed.body).includes('provider-next'), false)
      await models(refreshed).expect(200)
      // Delete while the provider call is in flight. The second guarded write must lose.
      rotate = async () => { calls++; await remove(); return rotated }
      const denied = await renew(renewed.body.refresh_token).expect(401)
      assert.equal(denied.body.error_code, 'codic_device_revoked')
      await renew(grant).expect(401)
      assert.equal(calls, 2)
      await pending().expect(401)
      await register(old).expect(401)
      await models(refreshed).expect(401)
      await authorized(api.post('/api/v1/auth/sync'), refreshed).send({ platform: 'codic' }).expect(401)
      await models(otherToken).expect(200)
      const replacement = deviceToken()
      await register(replacement).expect(401)
      await (await login(replacement))().expect(200)
      await register(replacement).expect(200)
      await models(old).expect(401)
      await renew(grant).expect(401)
      await models(replacement).expect(200)
      const migrated = { ...device, deviceId: randomUUID() }
      const legacy = deviceToken()
      await Device.create({ user_id: 'demo-user', device_id: migrated.deviceId, platform: 'windows', app_version: '0.2.1' })
      rotate = async () => ({ ...rotated, access_token: legacy })
      const migratedSession = await renew('legacy-provider-token', migrated).expect(200)
      assert.match(migratedSession.body.refresh_token, /^codic1\./)
      await register(legacy, migrated).expect(200)
      await renew(migratedSession.body.refresh_token, migrated).expect(200)
      rotate = async () => { throw new Error('provider down') }
      await renew(migratedSession.body.refresh_token, migrated).expect(503)
      await models(legacy).expect(200)
      rotate = async () => {
        await authorized(api.delete(base + '/devices/' + migrated.deviceId), replacement).expect(200)
        return failed('session_expired')
      }
      const revoked = await renew(migratedSession.body.refresh_token, migrated).expect(401)
      assert.equal(revoked.body.error_code, 'codic_device_revoked')
      await authorized(api.delete(base + '/devices'), replacement).expect('Cache-Control', 'private, no-store').expect(200)
      await models(replacement).expect(200)
      await models(legacy).expect(401)
      await models(otherToken).expect(401)
      await models(deviceToken()).expect(200)
      await renew(migratedSession.body.refresh_token, migrated).expect(401)
      await authorized(api.delete(base + '/devices'), replacement).expect(200, { removed: 0 })
      const log = await authorized(api.get(base + '/device-activity'), replacement).expect('Cache-Control', 'private, no-store').expect(200)
      assert.ok(log.body.activity.some(entry => entry.kind === 'removed'))
      assert.ok(log.body.activity.length <= 20)
      for (const entry of log.body.activity) assert.deepEqual(Object.keys(entry).sort(), ['at','device','kind'])
    })
    await t.test('release check relays, acknowledges, renews, records one answer and rejects removed credentials',async()=>{
      const {runCanary}=await import('./codic-canary.mjs')
      const config = {SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_ANON_KEY:'fixture',CODIC_CANARY_EMAIL:'demo@example.test',CODIC_CANARY_USER_ID:'demo-user',CODIC_CANARY_PASSWORD:'private-fixture'}
      let login, refreshed, logouts=0, failGeneration=false, revokes=0
      const driver = async (url,init) => {
        assert.equal(init.redirect,'error')
        const {pathname,search,origin}=new URL(url)
        if(origin===config.SUPABASE_URL){
          if(pathname==='/auth/v1/token'){
            const id=randomUUID()
            login = deviceToken(id)
            refreshed = deviceToken(id)
            rotate = async () => ({access_token:refreshed, refresh_token:'next',expires_in:3600,user:{id:'demo-user'}})
            return Response.json({access_token:login,refresh_token:'fixture',user:{id:'demo-user'}})
          }
          assert.equal(pathname+search,'/auth/v1/logout?scope=local')
          logouts++
          return new Response(null,{status:204})
        }
        if(pathname.endsWith('/coder/text') && failGeneration)throw Error('private-fixture')
        if (pathname.includes('/auth-handoffs/')) assert.equal(init.headers.Authorization,undefined)
        const req=api[init.method.toLowerCase()](pathname+search).set(init.headers)
        const result=await (init.body ? req.send(JSON.parse(init.body)) : req)
        if(init.method==='DELETE' && result.status===200)revokes++
        if(result.status===204)return new Response(null,{status:204})
        return Response.json(result.body,{status:result.status})
      }
      await assert.rejects(runCanary({},driver),/Missing dedicated/)
      const receipt=await runCanary(config,driver)
      assert.equal(receipt.requests,1)
      assert.equal(receipt.inputTokens,12)
      assert.equal(receipt.outputTokens,8)
      assert.equal(logouts,1)
      failGeneration=true
      await assert.rejects(runCanary(config,driver),{message:'Codic release check failed at generation. Hold promotion.'})
      assert.equal(revokes,2)
      assert.equal(logouts,2)
      await assert.rejects(runCanary({...config,CODIC_CANARY_USER_ID:'other'},driver),/failed at login/)
      assert.equal(revokes,2)
      assert.equal(logouts,3)
    })
  })
})
