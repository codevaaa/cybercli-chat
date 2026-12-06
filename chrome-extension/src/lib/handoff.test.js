import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createPkcePair, handoffUrl, isTrustedOrigin, isTicket, redeemTicket } from './handoff.js'

test('PKCE pair matches the backend rule: challenge = base64url(sha256(verifier)), 43 chars', async () => {
  const { verifier, challenge } = await createPkcePair()
  assert.match(verifier, /^[A-Za-z0-9_-]{43}$/)
  assert.match(challenge, /^[A-Za-z0-9_-]{43}$/)
  assert.equal(challenge, createHash('sha256').update(verifier).digest('base64url'))
})

test('handoff URL carries the challenge and extension id, never the verifier', () => {
  const url = new URL(handoffUrl('https://cybermindcli.info', 'c'.repeat(43), 'abcdefgh'))
  assert.equal(url.pathname, '/auth/login')
  assert.equal(url.searchParams.get('challenge'), 'c'.repeat(43))
  assert.equal(url.searchParams.get('extension_id'), 'abcdefgh')
  assert.equal(url.searchParams.get('from'), 'extension')
})

test('only the Codeva website origins may deliver a ticket', () => {
  assert.ok(isTrustedOrigin('https://www.cybermindcli.info'))
  assert.ok(!isTrustedOrigin('https://cybermindcli.info.evil.test'))
  assert.ok(!isTrustedOrigin('http://cybermindcli.info'))
  assert.ok(isTicket('a'.repeat(43)) && !isTicket('short'))
})

test('redeemTicket posts ticket and verifier and returns the session tokens', async () => {
  const seen = []
  const request = async (url, init) => { seen.push([url, JSON.parse(init.body)]); return Response.json({ session: { access_token: 'acc', refresh_token: 'ref' } }) }
  const ticket = 't'.repeat(43), verifier = 'v'.repeat(43)
  assert.deepEqual(await redeemTicket({ apiBase: 'https://api.test/api/v1', ticket, verifier, request }), { token: 'acc', refreshToken: 'ref' })
  assert.deepEqual(seen, [['https://api.test/api/v1/codic/auth-handoffs/redeem', { ticket, verifier }]])
  await assert.rejects(redeemTicket({ apiBase: 'x', ticket: 'bad', verifier, request }), /invalid/)
  const gone = async () => Response.json({ error: 'expired' }, { status: 410 })
  await assert.rejects(redeemTicket({ apiBase: 'x', ticket, verifier, request: gone }), /expired/)
})
