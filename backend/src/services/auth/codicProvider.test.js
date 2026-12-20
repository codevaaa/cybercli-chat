import { test, mock } from 'node:test'
import assert from 'node:assert/strict'

let result
mock.module('@supabase/supabase-js', { exports: {
  createClient: (_url, _key, options) => {
    assert.deepEqual(options.auth, { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false })
    return { auth: { refreshSession: async input => {
      assert.deepEqual(input, { refresh_token: 'test-refresh' })
      return result
    } } }
  },
} })
const { rotateCodicProviderSession } = await import('./codicProvider.js')

test('Codic refresh only invalidates a session on explicit provider rejection', async () => {
  const rotate = () => rotateCodicProviderSession('test-refresh')
  result = { data: { session: { user: { id: 'fixture' } } } }
  assert.equal(await rotate(), result.data.session)
  for (const code of ['refresh_token_not_found', 'refresh_token_already_used', 'session_expired', 'session_not_found']) {
    result = { error: { status: 400, code, message: 'private provider details' } }
    assert.deepEqual(await rotate(), { expiredCode: code })
  }
  for (const code of ['user_banned', 'user_not_found']) {
    result = { error: { status: 400, code } }
    assert.equal(await rotate(), null)
  }
  for (result of [{}, { error: { status: 401 } }, { error: { status: 503, code: 'session_expired' } }]) {
    await assert.rejects(rotate(), /unavailable/)
  }
})
