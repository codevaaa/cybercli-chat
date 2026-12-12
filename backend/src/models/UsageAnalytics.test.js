import { test } from 'node:test'
import assert from 'node:assert/strict'
import UsageAnalytics from './UsageAnalytics.js'

test('Codic data stays distinct from other calls without double charging', async () => {
  for (const codicFirst of [true, false]) {
    const analytics = new UsageAnalytics({ user_id: 'user-1' })
    analytics.save = async () => analytics
    const call = async tagged => analytics.trackUsage('same-model', 'same-provider', tagged ? 7 : 3, 2, 0, 100, tagged ? { source: 'codic' } : {})
    for (const tagged of [codicFirst, !codicFirst, codicFirst, !codicFirst]) await call(tagged)
    const day = analytics.daily_usage[0]
    assert.equal(day.models_used.length, 2)
    const codic = day.models_used.find(row => row.source === 'codic')
    assert.deepEqual([codic.input, codic.output, codic.tokens, codic.count], [14, 4, 18, 2])
    assert.equal(day.requests_count, 4)
    assert.equal(day.tokens_input + day.tokens_output, 28)
    assert.equal(analytics.quota.tokens_used_this_month, 28)
    assert.equal(analytics.model_usage.length, 1)
    assert.equal(analytics.model_usage[0].total_tokens, 28)
  }
})

test('concurrent Codic turns preserve per-product and account totals in MongoDB', {
  skip: !process.env.MONGOMS_SYSTEM_BINARY,
}, async () => {
  const { MongoMemoryServer } = await import('mongodb-memory-server')
  const { default: mongoose } = await import('mongoose')
  const mongo = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1', dbName: 'codic_meter_test' } })
  try {
    await mongoose.connect(mongo.getUri())
    await UsageAnalytics.init()
    const user = 'usage-test'
    const initial = await UsageAnalytics.getOrCreate(user, 'free')
    await initial.trackUsage('model', 'provider', 11, 3, 0, 10)
    const agents = await Promise.all(Array.from({ length: 9 }, () => UsageAnalytics.getOrCreate(user)))
    await Promise.all(agents.map(a => a.trackUsage('model', 'provider', 10, 5, 0, 12, { source: 'codic' })))
    const summary = await UsageAnalytics.findOne({ user_id: user }).lean()
    assert.equal(summary.quota.tokens_used_this_month, 149)
    assert.equal(summary.total_requests, 10)
    const row = summary.daily_usage[0].models_used.find(item => item.source === 'codic')
    assert.deepEqual([row.input, row.output, row.count], [90, 45, 9])
  } finally {
    await mongoose.disconnect()
    await mongo.stop()
  }
})
