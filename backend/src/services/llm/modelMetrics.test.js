import test from 'node:test'
import assert from 'node:assert/strict'
import { beginGeneration, generationSnapshot } from './modelMetrics.js'

test('generation traffic counts finished attempts once, isolates providers and ages out data', t => {
  const start = 900000
  t.mock.timers.enable({ apis: ['Date'], now: start })
  let elapsed = 0
  t.mock.method(performance, 'now', () => elapsed)
  const catalog = ['a', 'b', 'a'].map(provider => ({ id: provider + '/default', provider, model: 'model', name: provider }))
  const finish = beginGeneration('a', 'model')
  elapsed += 500
  finish(true)
  finish(false)
  beginGeneration('b', 'model')(false)
  beginGeneration('b', 'model', AbortSignal.abort())(true)
  let current = generationSnapshot(catalog)
  assert.equal(current.models.length, 2)
  assert.deepEqual(current.totals, { rpm: 2, latencyMs: 500, completed: 1, failed: 1 })
  assert.equal(current.models[1].latencyMs, null)
  t.mock.timers.tick(60000)
  assert.equal(generationSnapshot(catalog).totals.rpm, 0)
  const second = beginGeneration('a', 'model')
  elapsed += 100
  second(true)
  current = generationSnapshot(catalog)
  assert.equal(current.models[0].latencyMs, 300)
  assert.deepEqual(current.models[0].activity, [0,0,0,1,1])
  t.mock.timers.tick(240000)
  assert.deepEqual(generationSnapshot(catalog).totals, { rpm: 0, completed: 1, failed: 0, latencyMs: 100 })
  beginGeneration('a', 'model')(false)
  assert.deepEqual(generationSnapshot(catalog).models[0].activity, [1,0,0,0,1])
  t.mock.timers.tick(300000)
  assert.deepEqual(generationSnapshot(catalog).totals, { rpm: 0, completed: 0, failed: 0, latencyMs: null })
})
