import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import request from 'supertest'
import { publicModels, publicMessage } from '../services/llm/publicModels.js'

const calls = []
function auth(req, res, next) {
  req.user = { id: 'tester', plan: req.headers.authorization || 'free' }
  next()
}
mock.module('../models/UserSettings.js', { defaultExport: { findOne: async () => null } })
mock.module('../middleware/auth.js', { exports: { requireAuth:auth, authenticateCLI:auth, optionalAuth:auth } })
mock.module('../services/llm/gateway.js', { exports:{llmGateway:{
  async completeNonStream(opts) {
    calls.push(opts)
    return { content:'ok', model:'internal-engine', provider:'internal-company', route:'internal-url' }
  },
  async *complete(opts) {
    calls.push(opts)
    yield {type:'info',content:'internal-company'}
    yield {type:'error',content:'internal-diagnostic'}
    yield {type:'done'}
  },
}}})
const app = express().use(express.json())
for (const endpoint of ['models','agent','completions','compare']) {
  app.use('/'+endpoint, (await import('./'+endpoint+'.routes.js')).default)
}
const messages = [{role:'user',content:'Hi'}]
test('every public assistant is gated before calling the upstream service', async()=>{
  const { body } = await request(app).get('/models').expect(200)
  assert.equal(body.models.length,6)
  assert.equal(body.models.filter(m=>m.free).length,2)
  const catalog = (await request(app).get('/agent/models')).body.models
  assert.equal(catalog.filter(m=>m.locked).length,4)
  for (const path of ['/agent/complete','/completions']) {
    for (const {id,free} of publicModels) {
      for (const plan of ['free','pro']) {
        const before = calls.length
        const allowed = free || plan==='pro'
        const response = await request(app).post(path).set('Authorization',plan)
          .send({model:id,stream:false,messages}).expect(allowed ? 200 : 403)
        assert.equal(calls.length, before + Number(allowed))
        if (allowed) assert.equal(response.body.model,id)
        assert.doesNotMatch(response.text,/internal-/)
      }
    }
    for (const model of ['madhav','codeva-ravan-v1','CODEVA/CHANAKYA']) {
      await request(app).post(path).send({model,messages}).expect(403)
    }
    for (const model of ['provider/default','codeva/nakul','__proto__']) {
      await request(app).post(path).send({model,messages}).expect(400)
    }
    const response = await request(app).post(path).send({model:'arjun',stream:true,messages}).expect(200)
    assert.doesNotMatch(response.text,/internal-/)
    assert.equal(response.text.split('[DONE]').length,2)
  }
})
test('comparison and multi-agent batches cannot bypass model locks', async()=>{
  const before=calls.length
  await request(app).post('/compare').send({models:['arjun','ravan'],messages}).expect(403)
  await request(app).post('/agent/sub-agents').send({tasks:[{prompt:'Hi',model:'ravan'}]}).expect(403)
  assert.equal(calls.length,before)
})
test('legacy messages hide private model identifiers while keeping the answer',()=>{
  const row = publicMessage({content:'answer',model:'internal-model',provider:'internal-company',
    councilResponses:[{label:'internal-label',modelId:'internal-id',content:'review'}]})
  assert.doesNotMatch(JSON.stringify(row),/internal-/)
  assert.equal(row.content,'answer')
  assert.equal(row.councilResponses[0].content,'review')
})
