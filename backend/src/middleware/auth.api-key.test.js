import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import ApiKey from '../models/ApiKey.js'

let jwtVerifications = 0
mock.module('../config/supabase.js', {
  defaultExport: {
    from: () => ({
      select: () => ({
        eq: () => ({ single: async () => ({ data: { plan: 'free' } }) }),
      }),
    }),
  },
  namedExports: {
    verifyJWT: async () => {
      jwtVerifications++
      return { user: null, error: new Error('Not a JWT') }
    },
  },
})
mock.module('../models/CLISession.js', {
  defaultExport: {
    findOne: async () => ({ user_id: 'fixture-user', save: async () => {} }),
  },
})
mock.module('../models/User.js', {
  defaultExport: {
    findOne: () => ({ select: () => ({ lean: async () => ({ status: 'active' }) }) }),
  },
})

const lookups = []
const acceptedHashes = new Set()
const originalFindOne = ApiKey.findOne
const originalUpdateOne = ApiKey.updateOne
ApiKey.findOne = async query => {
  lookups.push(query)
  return acceptedHashes.has(query.key_hash)
    ? { _id: 'fixture-key-id', user_id: 'fixture-user' }
    : null
}
ApiKey.updateOne = async () => ({ acknowledged: true })

const { requireAuth, optionalAuth, authenticateCLI } = await import('./auth.js')

function response() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this },
    json(body) { this.body = body; return this },
  }
}

test.after(() => {
  ApiKey.findOne = originalFindOne
  ApiKey.updateOne = originalUpdateOne
})

test('generated API keys use the API-key lookup path for auth, optional auth, and CLI auth; legacy prefix remains supported', async () => {
  const generated = ApiKey.generate()
  const legacyKey = 'sk_cyber_legacy-fixture'
  acceptedHashes.add(generated.key_hash)
  acceptedHashes.add(ApiKey.hashKey(legacyKey))
  const initialLookupCount = lookups.length
  const initialJwtCount = jwtVerifications

  const generatedAuthReq = { headers: { authorization: `Bearer ${generated.rawKey}` } }
  let requiredAuthAdvanced = false
  const requiredAuthRes = response()
  await requireAuth(generatedAuthReq, requiredAuthRes, () => { requiredAuthAdvanced = true })
  assert.equal(requiredAuthAdvanced, true)
  assert.equal(generatedAuthReq.user.id, 'fixture-user')
  assert.equal(generatedAuthReq.user.viaApiKey, true)
  assert.equal(requiredAuthRes.statusCode, 200)

  const legacyAuthReq = { headers: { authorization: `Bearer ${legacyKey}` } }
  let legacyAuthAdvanced = false
  await requireAuth(legacyAuthReq, response(), () => { legacyAuthAdvanced = true })
  assert.equal(legacyAuthAdvanced, true)
  assert.equal(legacyAuthReq.user.id, 'fixture-user')

  const legacyOptionalReq = { headers: { authorization: `Bearer ${legacyKey}` } }
  let optionalAuthAdvanced = false
  await optionalAuth(legacyOptionalReq, response(), () => { optionalAuthAdvanced = true })
  assert.equal(optionalAuthAdvanced, true)
  assert.equal(legacyOptionalReq.user.id, 'fixture-user')

  const generatedCliReq = {
    headers: { authorization: `Bearer ${generated.rawKey}`, 'x-cli-session': 'fixture-session' },
  }
  let cliAdvanced = false
  const cliRes = response()
  await authenticateCLI(generatedCliReq, cliRes, () => { cliAdvanced = true })
  assert.equal(cliAdvanced, true)
  assert.equal(generatedCliReq.user.id, 'fixture-user')
  assert.equal(generatedCliReq.session.user_id, 'fixture-user')
  assert.equal(cliRes.statusCode, 200)

  const credentialLookups = lookups.slice(initialLookupCount)
  assert.equal(credentialLookups.length, 4)
  assert.ok(credentialLookups.some(query => query.key_hash === generated.key_hash && query.is_active === true))
  assert.ok(credentialLookups.some(query => query.key_hash === ApiKey.hashKey(legacyKey) && query.is_active === true))
  assert.equal(jwtVerifications, initialJwtCount)
})

test('a protected API request authenticates once and never trusts an injected identity', async () => {
  const generated = ApiKey.generate()
  acceptedHashes.add(generated.key_hash)
  const req = { headers: { authorization: `Bearer ${generated.rawKey}` } }
  const before = lookups.length
  let advanced = 0
  for (const middleware of [optionalAuth, optionalAuth, requireAuth]) {
    await middleware(req, response(), () => { advanced++ })
  }
  assert.equal(advanced, 3)
  assert.equal(lookups.length, before + 1)
  req.headers.authorization = 'Bearer sk-codeva-invalid'
  const res = response()
  await requireAuth(req, res, () => assert.fail('Cannot reuse identity after a header change'))
  assert.equal(res.statusCode, 401)
  await requireAuth({ user: req.user, headers: {} }, res, () => assert.fail('Cannot trust a user on another request'))
  assert.equal(res.statusCode, 401)
})
