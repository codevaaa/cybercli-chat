import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import express from 'express'
import mongoose from 'mongoose'
import request from 'supertest'
import Handoff from '../models/CodicAuthHandoff.js'
import Device from '../models/CodicDevice.js'

const opaque = () => randomBytes(32).toString('base64url')
const hash = input => createHash('sha256').update(input).digest('base64url')
const route = '/codic/auth-handoffs'

test('Codic relay, pickup and device receipts', {
  skip: !process.env.MONGOMS_SYSTEM_BINARY,
}, async t => {
  const { MongoMemoryServer } = await import('mongodb-memory-server')
  const server = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1' } })
  t.after(async () => {
    await mongoose.disconnect()
    await server.stop()
    delete process.env.CODEVA_CODIC_HANDOFF_KEY
  })
  process.env.CODEVA_CODIC_HANDOFF_KEY = randomBytes(32).toString('base64')
  await mongoose.connect(server.getUri())
  await Promise.all([Device.init(), Handoff.init()])
  const user = { id: 'fixture' }
  const token = 'fixture.' + Buffer.from(JSON.stringify({ sub: user.id, session_id: randomUUID() })).toString('base64url') + '.fixture'
  mock.module('../middleware/auth.js', { exports: {
    requireAuth(req, res, next) {
      if (req.headers.authorization !== 'Bearer ' + token) return res.sendStatus(401)
      req.user = user
      next()
    },
  } })
  mock.module('../services/llm/gateway.js', { exports: { llmGateway: {} } })
  const app = express()
  app.use(express.json())
  app.use('/codic', (await import('./codic.routes.js')).default)
  const api = request(app)
  const authorized = req => req.set('Authorization', 'Bearer ' + token)
  const post = (name, body) => api.post(route + '/' + name).send(body).expect('Cache-Control', 'no-store')
  const issue = async () => {
    const verifier = opaque()
    const challenge = hash(verifier)
    const relayKey = hash('codic-relay-v1:' + verifier)
    const result = await authorized(api.post(route)).send({ challenge, refreshToken: 'fixture-refresh' }).expect(201)
    const ticket = result.body.ticket
    return { verifier, ticket, relay: { challenge, ticket, relayKey } }
  }
  const device = { deviceId: randomUUID(), platform: 'windows', appVersion: '0.2.9' }

  await t.test('only the correct verifier can collect the ticket, and pending cancellation removes the relay', async () => {
    const { verifier, ticket, relay } = await issue()
    await post('pickup', { verifier }).expect(204)
    await post('relay', { ...relay, challenge: opaque() }).expect(410)
    await post('relay', { ...relay, ticket: opaque() }).expect(410)
    await post('relay', relay).expect(204)
    await post('relay', relay).expect(204)
    await post('relay', { ...relay, relayKey: opaque() }).expect(410)
    const row = await Handoff.findOne({ challenge: relay.challenge }).lean()
    assert.ok(row.encrypted_ticket)
    for (const value of [ticket, relay.relayKey, verifier]) assert.ok(!JSON.stringify(row).includes(value))
    await post('pickup', { verifier: opaque() }).expect(204)
    await post('pickup', { verifier }).expect(200, { ticket })
    await authorized(api.delete(route)).expect(200, { cancelled: 1 })
    await post('pickup', { verifier }).expect(204)
    await post('relay', relay).expect(410)
    await post('redeem', { verifier, ticket, device }).expect(410)
  })

  await t.test('an unrelated relay key cannot publish a collectable ticket, and legacy redemption cannot acknowledge', async () => {
    const { verifier, ticket, relay } = await issue()
    await post('relay', { ...relay, relayKey: opaque() }).expect(204)
    await post('pickup', { verifier }).expect(204)
    await post('redeem', { ticket, verifier }).expect(200)
    await post('ack', { ticket, verifier }).expect(410)
    await post('status', { ticket }).expect(204)
  })

  await t.test('expiry is checked before the database TTL sweep', async () => {
    const { verifier, ticket, relay } = await issue()
    await post('relay', relay).expect(204)
    await Handoff.updateOne({ challenge: relay.challenge }, { $set: { expires_at: new Date(0) } })
    await post('pickup', { verifier }).expect(204)
    await post('relay', relay).expect(410)
    await post('redeem', { verifier, ticket, device }).expect(410)
    await post('ack', { ticket, verifier }).expect(410)
    await post('status', { ticket }).expect(204)
  })

  await t.test('one simultaneous redemption wins and only the bound device can confirm persistence', async () => {
    const { verifier, ticket, relay } = await issue()
    await post('relay', relay).expect(204)
    await post('ack', { ticket, verifier }).expect(410)
    await post('status', { ticket }).expect(204)
    const redeem = () => post('redeem', { ticket, verifier, device })
    const responses = await Promise.all([redeem(), redeem()])
    assert.deepEqual(responses.map(r => r.status).sort(), [200, 410])
    assert.match(responses.find(r => r.status === 200).body.session.refresh_token, /^codic1\./)
    const consumed = await Handoff.findOne({ challenge: relay.challenge }).lean()
    for (const name of ['encrypted_session', 'encrypted_ticket', 'relay_key_hash']) assert.equal(consumed[name], undefined)
    await authorized(api.get(route)).expect(200, { pending: 0 })
    await authorized(api.delete(route)).expect(200, { cancelled: 0 })
    await post('relay', relay).expect(410)
    await post('pickup', { verifier }).expect(204)
    await post('status', { ticket }).expect(204)
    await post('ack', { ticket, verifier: opaque() }).expect(410)
    await post('ack', { ticket, verifier }).expect(204)
    await post('ack', { ticket, verifier }).expect(410)
    await post('status', { ticket }).expect(200, { saved: true })
    const direct = await issue()
    await post('redeem', { ticket: direct.ticket, verifier: direct.verifier, device }).expect(200)
    await Device.updateOne({ device_id: device.deviceId }, { $set: { revoked_at: new Date() } })
    await post('status', { ticket }).expect(204)
    await post('ack', { ticket: direct.ticket, verifier: direct.verifier }).expect(410)
    const blocked = await issue()
    await post('redeem', { ticket: blocked.ticket, verifier: blocked.verifier, device }).expect(401)
    await post('ack', { ticket: blocked.ticket, verifier: blocked.verifier }).expect(410)
  })

  await t.test('invalid bodies fail closed and polling budgets are separate from one another', async () => {
    for (const name of ['relay', 'pickup', 'ack', 'status']) {
      await post(name, { ticket: { $ne: null }, verifier: 'bad' }).expect(400)
    }
    const { default: Bucket } = await import('../models/CodicRateLimitBucket.js')
    await Bucket.updateMany({ _id: /^codic-handoff-pickup:/ }, { $set: { hit_count: 120 } })
    await post('pickup', { verifier: opaque() }).expect(429)
    await post('status', { ticket: opaque() }).expect(204)
    await post('redeem', { verifier: opaque(), ticket: opaque() }).expect(410)
  })
})
