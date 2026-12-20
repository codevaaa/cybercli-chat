import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import request from 'supertest'
import { getKey, reportFailure, getPoolStats } from './keyPool.js'
import { configuredAlias } from './codevaRoutes.js'
import { browserProviders, automaticBrowserModels } from './browserProviders.js'
import { generationSnapshot } from './modelMetrics.js'

Object.assign(process.env, {
  SEEK100_API_KEY1: 'fixture-main',
  CROWLLM_API_KEY1: 'fixture-a', CROWLLM_API_KEY2: 'fixture-b', CROWLLM_API_KEY3: 'fixture-a',
  CROWLLM_MODEL: 'laguna-xs-2.1:free', CROWLLM_TIER: 'free', CROWLLM_AUTOMATIC: 'true',
  CROWLLM_MODELS: 'particle-1:free|free,particle-1:free|premium,../invalid|free,bad|nonsense',
  CANTRUSTAI_API_KEY4: 'fixture-c', CANTRUSTAI_MODELS: 'openai/gpt-6-luna|balanced|tools,paid',
  BAZAARLINK_API_KEY1: 'fixture-d', BAZAARLINK_MODEL: 'deepseek-flash-free',
  CODEVA_ARJUN_ROUTE: 'cantrustai/configured/openai/gpt-6-luna',
  CODEVA_CHANAKYA_ROUTE: 'https://invalid.example',
})
const calls = []
mock.module('openai', { defaultExport: class {
  constructor(options) {
    this.chat = { completions: { create: async function* (body) {
      calls.push({ host: options.baseURL, redirect: options.fetchOptions.redirect, model: body.model, tools: body.tools })
      yield { choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }] }
    } } }
  }
} })
const { llmGateway, resolveModelForPlan } = await import('./gateway.js')
const { default: router } = await import('../../routes/models.routes.js')
const app = express().use('/models', router)
test('catalog supports multiple explicit models without a default and rejects invalid routes', async () => {
  const {body} = await request(app).get('/models').expect(200)
  assert.equal(body.routing.defaultModel, 'auto')
  assert.deepEqual(body.routing.automatic, ['auto'])
  assert.equal(body.models.length,6)
  assert.equal(body.models.filter(m=>m.free).length,2)
  assert.ok(body.models.every(m=>m.provider==='Codeva' && m.id.startsWith('codeva/')))
  assert.doesNotMatch(JSON.stringify(body), /fixture-|invalid|cantrustai|gpt-|crowllm/i)
  await request(app).get('/models/'+encodeURIComponent(process.env.CODEVA_ARJUN_ROUTE)).expect(404)
  const {body: entry} = await request(app).get('/models/codeva%2Farjun').expect(200)
  assert.equal(entry.free,true)
  assert.equal(browserProviders().find(m=>m.id===process.env.CODEVA_ARJUN_ROUTE).supportsTools,true)
  assert.equal(configuredAlias('codeva/chanakya'), 'codeva/unavailable')
  assert.deepEqual(automaticBrowserModels(), ['seek100/default','crowllm/default'])
  assert.equal(resolveModelForPlan('cantrustai/configured/paid','free'), 'seek100/default')
  assert.equal(resolveModelForPlan('cantrustai/configured/paid','max'), 'cantrustai/configured/paid')
  assert.equal(resolveModelForPlan('codeva/abhimanyu','free'), 'seek100/default')
  assert.equal(resolveModelForPlan('codeva-arjun-v1','free'), process.env.CODEVA_ARJUN_ROUTE)
})

test('both alias and direct requests use the configured fixed endpoint and exact model', async () => {
  for (const [model, host, upstream] of [
    ['codeva/arjun','api.cantrustai.xyz','openai/gpt-6-luna'],
    ['crowllm/configured/particle-1:free','crowllm.com','particle-1:free'],
    ['bazaarlink/default','api.bazaarlink.ai','deepseek-flash-free'],
  ]) {
    const tools = model === 'codeva/arjun' ? [{type:'function', function:{name:'lookup'}}] : undefined
    const result = await llmGateway.completeNonStream({ model, tools, plan:'max', messages:[{role:'user',content:'Hello'}] })
    assert.equal(result.content,'ok')
    const reading = generationSnapshot(browserProviders().filter(item => item.configured)).models.find(item => item.model === upstream)
    assert.equal(reading.completed, 1)
    assert.equal(reading.rpm, 1)
    assert.deepEqual(calls.at(-1), { host: 'https://' + host + '/v1', redirect: 'error', model:upstream, tools })
  }
})

test('Auto requires a tool-capable free model when tools are requested', async t => {
  const overrides = { SEEK100_AUTOMATIC: 'false', CROWLLM_SUPPORTS_TOOLS: 'false', BAZAARLINK_TIER: 'free', BAZAARLINK_AUTOMATIC: 'true', BAZAARLINK_SUPPORTS_TOOLS: 'true' }
  for (const [name, value] of Object.entries(overrides)) {
    const previous = process.env[name]
    t.after(() => {
      if (previous === undefined) delete process.env[name]
      else process.env[name] = previous
    })
    process.env[name] = value
  }
  assert.equal(resolveModelForPlan('auto', 'free'), 'crowllm/default')
  const request = { model: 'auto', plan: 'free', messages: [{ role: 'user', content: 'Hello' }], tools: [{type:'function', function:{name:'lookup'}}] }
  const result = await llmGateway.completeNonStream(request)
  assert.equal(result.provider, 'bazaarlink')
  assert.deepEqual(calls.at(-1).tools, request.tools)
  process.env.BAZAARLINK_SUPPORTS_TOOLS = 'false'
  const before = calls.length
  assert.ok((await llmGateway.completeNonStream(request)).error)
  assert.equal(calls.length, before)
})

test('round robin de-duplicates keys and respects cooldown on every credential', () => {
  const a = getKey('crowllm'), b = getKey('crowllm')
  assert.notEqual(a,b)
  reportFailure('crowllm',a,429)
  assert.equal(getKey('crowllm'),b)
  reportFailure('crowllm',b,401)
  assert.equal(getKey('crowllm'),null)
  assert.equal(getPoolStats().crowllm.inCooldown,2)
  assert.ok(!JSON.stringify(getPoolStats()).includes('fixture-'))
  process.env.CROWLLM_MODELS = Array.from({length:40}, (_,i) => 'model-'+i).join(',')
  assert.equal(browserProviders().filter(m => m.provider === 'crowllm').length,31)
})
