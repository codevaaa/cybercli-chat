import { test } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import request from 'supertest'
import { z } from 'zod'
import { errorHandler } from './errorHandler.js'

test('error responses and logs do not expose raw payload, provider or parser details', async t => {
  const app = express()
  const logs = t.mock.method(console, 'error', () => {})
  app.use(express.json())
  app.get('/provider', () => { throw new Error('private detail') })
  app.get('/duplicate', () => { throw Object.assign(new Error('private detail'), { code: 11000 }) })
  app.get('/validation', () => z.object({ text: z.literal('private detail') }).parse({}))
  app.use(errorHandler)
  for (const [path, status] of [['provider', 500], ['duplicate', 409], ['validation', 400]]) {
    const response = await request(app).get('/' + path).expect(status)
    assert.doesNotMatch(response.text, /private detail|stack/)
  }
  const malformed = await request(app).post('/').type('json').send('{private detail').expect(400)
  assert.doesNotMatch(malformed.text, /private detail|stack/)
  assert.doesNotMatch(JSON.stringify(logs.mock.calls), /private detail/)
})

test('errors on active streams are delegated without a second set of headers', () => {
  const failure = new Error('stream closed')
  let forwarded
  errorHandler(failure, {}, { headersSent: true }, error => { forwarded = error })
  assert.equal(forwarded, failure)
})
