import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import request from 'supertest'

let pipeline
let fail = false
mock.module('../middleware/auth.js', { exports: {
  requireAuth(req, res, next) {
    req.user = { id: 'avery' }
    next()
  },
} })
mock.module('../models/Message.js', { exports: {default: {
  async aggregate(stages) {
    pipeline = stages
    if (fail) throw new Error('database internals')
    return [{_id:{date:'2026-10-03',model:''},requests:3,measured:2,tokens_in:18,tokens_out:5}]
  },
} } })
const app = express()
app.use('/usage', (await import('./usage.routes.js')).default)

test('history keeps all-time clients and identifies partial token coverage', async () => {
  const { body } = await request(app).get('/usage/history').expect(200)
  assert.deepEqual(pipeline[0].$match,{user_id:'avery',role:'assistant'})
  assert.deepEqual(body.history,[{date:'2026-10-03',model:'Unknown',requests:3,measured:2,tokens_in:18,tokens_out:5}])
})
test('time ranges include the current UTC day', async () => {
  for (const days of [7,28,90]) {
    const expected = new Date()
    expected.setUTCHours(0,0,0,0)
    expected.setUTCDate(expected.getUTCDate()-days+1)
    await request(app).get('/usage/history?days='+days).expect(200)
    assert.deepEqual(pipeline[0].$match,{user_id:'avery',role:'assistant',createdAt:{$gte:expected}})
  }
})
test('unsupported intervals fail before querying', async () => {
  pipeline = null
  await request(app).get('/usage/history?days=0').expect(400)
  assert.equal(pipeline,null)
})
test('database failures return a generic message', async () => {
  fail = true
  await request(app).get('/usage/history').expect(500,{error:'Could not load usage.'})
})
