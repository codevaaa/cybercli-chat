import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import request from 'supertest'
import express from 'express'
let result, account = { status: 'active' }, outage = false
mock.module('../../models/CodicDevice.js', { exports: { default: {
  exists: async filter => filter.session_ids === '20ee0b9d-7e72-4dde-b7bf-40fb4dc67378',
} } })
mock.module('@supabase/supabase-js', { namedExports: { createClient: (url, key, options) => {
  assert.equal(options.auth.persistSession, false); assert.equal(options.auth.autoRefreshToken, false)
  return { auth: { refreshSession: async () => { if (outage) throw new Error('fixture outage'); return result } } }
} } })
mock.module('../../models/User.js', { defaultExport: { findOne: () => ({ select: () => ({ lean: async () => account }) }) } })
const { refreshEditorSession } = await import('./editorSession.js')
const app = express(); app.use(express.json()); app.post('/refresh', refreshEditorSession)
test('editor refresh validates input, handles expired tokens and refuses banned/unregistered accounts', async () => {
  process.env.SUPABASE_URL = 'http://127.0.0.1:9'; process.env.SUPABASE_SERVICE_KEY = 'fixture-no-real-secret'
  for (const value of [null, 'short', 'a'.repeat(2049), 'a'.repeat(20)+' ']) assert.equal((await request(app).post('/refresh').send({ refresh_token: value })).status, 400)
  result = { error: new Error('expired') }
  assert.equal((await request(app).post('/refresh').send({ refresh_token: 'fixture-refresh-token' })).status, 401)
  for (const error of [Object.assign(new Error('Temporary service failure'), { status: 503 }), Object.assign(new Error('Unavailable'), { name: 'AuthRetryableFetchError' }), new Error('fetch failed')]) {
    result = { error }
    assert.equal((await request(app).post('/refresh').send({ refresh_token: 'fixture-refresh-token' })).status, 503)
  }
  result = { data: { user: { id: 'fixture' }, session: { access_token: 'next-token', refresh_token: 'next-refresh', expires_at: 123 } } }
  for (const next of [null, { status: 'banned' }, { status: 'suspended' }]) {
    account = next; assert.equal((await request(app).post('/refresh').send({ refresh_token: 'fixture-refresh-token' })).status, 403)
  }
  account = { status: 'active' }; const response = await request(app).post('/refresh').send({ refresh_token: 'fixture-refresh-token' })
  assert.equal(response.status, 200); assert.equal(response.headers['cache-control'], 'no-store'); assert.equal(response.body.refresh_token, 'next-refresh')
  // Real GoTrue sessions use opaque 12-character refresh credentials.
  await request(app).post('/refresh').send({ refresh_token: 'aB12cd34EF56' }).expect(200)
  const claims = { sub: 'fixture', session_id: '20ee0b9d-7e72-4dde-b7bf-40fb4dc67378' }
  result.data.session.access_token = 'mock.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.fixture'
  const revoked = await request(app).post('/refresh').send({ refresh_token: 'previous-desktop-token' }).expect(401)
  assert.equal(revoked.body.error_code, 'codic_device_revoked')
  assert.equal(revoked.body.refresh_token, undefined)
  outage = true; assert.equal((await request(app).post('/refresh').send({ refresh_token: 'fixture-refresh-token' })).status, 503); outage = false
  delete process.env.SUPABASE_URL; assert.equal((await request(app).post('/refresh').send({ refresh_token: 'fixture-refresh-token' })).status, 503)
})
