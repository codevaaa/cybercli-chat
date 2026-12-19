import { test, mock } from 'node:test'
import assert from 'node:assert/strict'

let identity, apiKeyUser, databasePlan = 'free', banned = false
let sessionStatus = 'active'
mock.module('../models/CodicDevice.js', { exports: { default: {
  exists: async filter => {
    assert.equal(filter.user_id, 'desktop-user')
    assert.equal(filter.session_ids, '4b017988-2c07-4f9f-a745-ed3e87049c7f')
    if (sessionStatus === 'offline') throw new Error('Database unavailable')
    return sessionStatus === 'revoked'
  },
} } })
mock.module('../config/supabase.js', {
  defaultExport: { from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { plan: databasePlan } }) }) }) }) },
  namedExports: { verifyJWT: async () => ({ user: identity }) },
})
mock.module('../models/ApiKey.js', { defaultExport: {
  hashKey: value => value,
  findOne: async () => apiKeyUser ? { user_id: apiKeyUser } : null,
  updateOne: async () => {},
} })
mock.module('../models/CLISession.js', { defaultExport: { findOne: async () => ({ user_id: apiKeyUser, save: async () => {} }) } })
mock.module('../models/User.js', { defaultExport: { findOne: () => ({ select: () => ({ lean: async () => ({ status: banned ? 'banned' : 'active' }) }) }) } })
const { optionalAuth, authenticateCLI, requireAuth } = await import('./auth.js')

function response() {
  return { code: 200, set() { return this }, status(code) { this.code = code; return this }, json(body) { this.body = body; return this } }
}

test('both bearer paths reject removed sessions and distinguish database outages', async () => {
  identity = { id: 'desktop-user' }
  const claims = { sub: identity.id, session_id: '4b017988-2c07-4f9f-a745-ed3e87049c7f' }
  const authorization = 'Bearer test.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.token'
  for (const auth of [requireAuth, optionalAuth]) {
    for (const [status, code] of [['active', 200], ['offline', 503], ['revoked', 401]]) {
      sessionStatus = status
      const res = response()
      let continued = false
      await auth({ headers: { authorization } }, res, () => { continued = true })
      assert.equal(continued, code === 200)
      assert.equal(res.code, code)
      if (code === 401) assert.equal(res.body.error_code, 'codic_device_revoked')
    }
  }
})

test('optional JWT authentication uses the database plan, ignoring editable user metadata', async () => {
  identity = { id: 'jwt-plan-user', email: 'test@example.test', user_metadata: { plan_tier: 'max' } }
  banned = false
  const req = { headers: { authorization: 'Bearer test-jwt' } }
  let next = false
  await optionalAuth(req, response(), () => { next = true })
  assert.equal(req.user.plan, 'free')
  assert.equal(next, true)
})

test('CLI sessions inherit the account plan instead of receiving pro automatically', async () => {
  apiKeyUser = 'cli-plan-user'
  banned = false
  const req = { headers: { authorization: 'Bearer sk_cyber_test', 'x-cli-session': 'session' } }
  await authenticateCLI(req, response(), () => {})
  assert.equal(req.user.plan, 'free')
})

test('suspended accounts cannot bypass gates through optional API auth or CLI auth', async () => {
  banned = true
  for (const [auth, id] of [[optionalAuth, 'banned-api-user'], [authenticateCLI, 'banned-cli-user']]) {
    apiKeyUser = id
    const res = response()
    let advanced = false
    await auth({ headers: { authorization: 'Bearer sk_cyber_test', 'x-cli-session': 'session' } }, res, () => { advanced = true })
    assert.equal(res.code, 403)
    assert.equal(advanced, false)
  }
})

test('suspended JWT users are rejected on optional routes', async () => {
  identity = { id: 'banned-jwt-user', user_metadata: { plan_tier: 'max' } }
  banned = true
  const res = response()
  await optionalAuth({ headers: { authorization: 'Bearer test-jwt' } }, res, () => assert.fail('must not continue'))
  assert.equal(res.code, 403)
})

test('missing credentials terminate both authentication paths', async () => {
  for (const auth of [requireAuth, authenticateCLI]) {
    const res = response()
    await auth({ headers: {} }, res, () => assert.fail('must not continue'))
    assert.equal(res.code, 401)
  }
})
