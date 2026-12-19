import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { automaticBrowserModels, browserProviders, providerDefinitions, publicBrowserModels } from './browserProviders.js'
import { resolveCoderModel } from './codevaRoutes.js'
import { automaticStatus, canaryReports, startProviderCanaries } from './providerCanary.js'

for (const { provider } of providerDefinitions()) process.env[provider.toUpperCase() + '_AUTOMATIC'] = 'false'
delete process.env.CODEVA_ABHIMANYU_ROUTE
Object.assign(process.env, {
  SEEK100_API_KEY: 'fixture-only', SEEK100_MODEL: 'route-a', SEEK100_TIER: 'free', SEEK100_AUTOMATIC: 'true',
  CROWLLM_API_KEY: 'fixture-only', CROWLLM_MODEL: 'route-b', CROWLLM_TIER: 'free', CROWLLM_AUTOMATIC: 'true',
  RADOX_API_KEY: 'fixture-only', RADOX_MODEL: 'paid', RADOX_TIER: 'premium', RADOX_AUTOMATIC: 'true',
  GROQ_API_KEY: 'fixture-only', GROQ_MODEL: 'manual', GROQ_TIER: 'free', GROQ_AUTOMATIC: 'false',
  LLM_AUTOMATIC_FAILOVER: 'true', LLM_PAID_FALLBACKS: 'false',
})
mock.module('./keyPool.js', { namedExports: {
  getKey: () => 'fixture-only', hasKeys: () => true, reportFailure() {}, reportSuccess() {},
} })
test('distinguishes missing setup from a configured automatic route', () => {
  assert.equal(automaticStatus(0), 'unconfigured')
  assert.equal(automaticStatus(1), 'configured')
})

const calls = []
let reply
mock.module('openai', { defaultExport: class {
  constructor() {
    this.chat = { completions: { create: async (body, options) => {
      calls.push({ body, options })
      if (body.stream || reply === undefined) throw new Error('sensitive upstream details')
      return { choices: [{ message: { content: reply } }] }
    } } }
  }
} })
const { llmGateway, getProviderClient, resolveModelForPlan } = await import('./gateway.js')

test('no opt-in, manual, unconfigured and paid routes spend nothing', () => {
  delete process.env.LLM_CANARY_ROUTES
  assert.equal(startProviderCanaries(browserProviders(), getProviderClient), undefined)
  process.env.LLM_CANARY_ROUTES = 'radox/default,groq/default,missing/default'
  assert.equal(startProviderCanaries(browserProviders(), getProviderClient), undefined)
  assert.deepEqual(calls, [])
  assert.deepEqual(canaryReports(), [])
})

test('only persistent failures withhold a route from auto and failover, and a good check restores it', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const period = 6 * 60 * 60 * 1000
  const advance = async () => {
    t.mock.timers.tick(period)
    await setImmediate()
  }
  process.env.LLM_CANARY_ROUTES = 'seek100/default, seek100/default, radox/default'
  const stop = startProviderCanaries(browserProviders(), getProviderClient)
  t.after(stop)
  await setImmediate()
  assert.deepEqual(calls, [{
    body: { model: 'route-a', messages: [{ role: 'user', content: 'Reply only with OK.' }], max_tokens: 8, stream: false },
    options: { maxRetries: 0, timeout: 10000 },
  }])
  assert.equal(canaryReports()[0].outcome, 'failed')
  assert.ok(!JSON.stringify(canaryReports()).includes('sensitive'))
  reply = ' '
  await advance()
  assert.equal(canaryReports()[0].outcome, 'empty')
  assert.equal(resolveModelForPlan('auto', 'free'), 'seek100/default')
  await advance()
  const [report] = canaryReports()
  assert.equal(report.id, 'seek100/default')
  assert.equal(report.failures, 3)
  assert.equal(report.withheld, true)
  assert.ok(report.latencyMs >= 0 && Number.isFinite(Date.parse(report.checkedAt)))
  assert.equal(calls.length, 3)
  assert.equal(resolveModelForPlan('auto', 'free'), 'crowllm/default')
  assert.equal(resolveCoderModel('abhimanyu'), 'crowllm/default')
  assert.equal(resolveModelForPlan('seek100/default', 'free'), 'seek100/default')
  assert.equal(publicBrowserModels().find(m => m.id === report.id).automatic, false)
  assert.ok(!automaticBrowserModels().includes(report.id))
  const result = await llmGateway.completeNonStream({ model: 'auto', messages: [{ role: 'user', content: 'Hello' }] })
  assert.ok(result.error)
  assert.deepEqual(calls.slice(3).map(call => call.body.model), ['route-b'])

  reply = 'OK'
  await advance()
  assert.equal(canaryReports()[0].failures, 0)
  assert.equal(resolveModelForPlan('auto', 'free'), 'seek100/default')
  assert.deepEqual(calls.map(call => call.body.model), ['route-a', 'route-a', 'route-a', 'route-b', 'route-a'])
})

test('if every automatic route is withheld, aliases cannot silently reselect it', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  process.env.LLM_CANARY_ROUTES = 'seek100/default,crowllm/default'
  const stop = startProviderCanaries(browserProviders(), () => null)
  t.after(stop)
  await setImmediate()
  for (let i = 0; i < 2; i++) {
    t.mock.timers.tick(6 * 60 * 60 * 1000)
    await setImmediate()
  }
  assert.equal(automaticStatus(automaticBrowserModels().length), 'unavailable')
  assert.deepEqual(canaryReports().map(r => r.outcome), ['unavailable', 'unavailable'])
  assert.equal(resolveModelForPlan('auto', 'free'), 'codeva/unavailable')
  assert.equal(resolveCoderModel('abhimanyu'), 'codeva/unavailable')
  assert.equal(resolveModelForPlan('seek100/default', 'free'), 'seek100/default')
})
