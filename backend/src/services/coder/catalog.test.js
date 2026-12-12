import { test, mock } from 'node:test'
import assert from 'node:assert/strict'

mock.module('../CodicRateLimitStore.js', {
  namedExports: { CodicRateLimitStore: class { constructor() {} init() {} async increment() { return { totalHits: 1 } } async decrement() {} async resetKey() {} async resetAll() {} shutdown() {} } },
})

const { buildModelCatalog, contextWindowFor, DEFAULT_CONTEXT_WINDOW } = await import('./catalog.js')

const FIELDS = ['slug', 'displayName', 'description', 'tier', 'locked', 'contextWindow', 'maxOutputTokens', 'supportsTools',
  'supportsParallelToolCalls', 'supportedReasoningEfforts', 'defaultReasoningEffort', 'supportsReasoningSummaries', 'inputModalities', 'visibility']

test('every catalog entry carries every ModelInfo field with the right types', () => {
  const { models } = buildModelCatalog('pro')
  assert.ok(models.length >= 11)
  for (const model of models) {
    for (const field of FIELDS) assert.ok(field in model, `${model.slug} is missing ${field}`)
    assert.equal(typeof model.locked, 'boolean')
    assert.ok(model.contextWindow > 0 && model.maxOutputTokens > 0 && model.maxOutputTokens <= model.contextWindow)
    assert.ok(Array.isArray(model.supportedReasoningEfforts) && model.supportedReasoningEfforts.length > 0)
    assert.ok(model.supportedReasoningEfforts.includes(model.defaultReasoningEffort))
    assert.ok(model.inputModalities.includes('text'))
    assert.ok(['list', 'hide'].includes(model.visibility))
  }
})

test('auto is the default model, unlocked, and tool-capable', () => {
  const catalog = buildModelCatalog('free')
  assert.equal(catalog.defaultModel, 'auto')
  const auto = catalog.models.find(model => model.slug === 'auto')
  assert.equal(auto.locked, false)
  assert.equal(auto.supportsTools, true)
})

test('locked flags follow the plan tiers', () => {
  const free = Object.fromEntries(buildModelCatalog('free').models.map(model => [model.slug, model.locked]))
  const pro = Object.fromEntries(buildModelCatalog('pro').models.map(model => [model.slug, model.locked]))
  assert.equal(free['codeva/madhav'], true)
  assert.equal(pro['codeva/madhav'], false)
  assert.equal(free['codeva/arjun'], false)
  assert.equal(pro['codeva/arjun'], false)
})

test('reasoning-tier models advertise reasoning efforts, fast models do not', () => {
  const byId = Object.fromEntries(buildModelCatalog('max').models.map(model => [model.slug, model]))
  assert.deepEqual(byId['codeva/madhav'].supportedReasoningEfforts, ['low', 'medium', 'high'])
  assert.equal(byId['codeva/madhav'].defaultReasoningEffort, 'medium')
  assert.deepEqual(byId['codeva/arjun'].supportedReasoningEfforts, ['none'])
})

test('CODER_DEFAULT_MODEL is honored only for an unlocked catalog model', () => {
  const previous = process.env.CODER_DEFAULT_MODEL
  try {
    process.env.CODER_DEFAULT_MODEL = 'codeva/arjun'
    assert.equal(buildModelCatalog('free').defaultModel, 'codeva/arjun')
    process.env.CODER_DEFAULT_MODEL = 'codeva/madhav'
    assert.equal(buildModelCatalog('free').defaultModel, 'auto')
    process.env.CODER_DEFAULT_MODEL = 'nope'
    assert.equal(buildModelCatalog('pro').defaultModel, 'auto')
  } finally {
    if (previous === undefined) delete process.env.CODER_DEFAULT_MODEL
    else process.env.CODER_DEFAULT_MODEL = previous
  }
})

test('contextWindowFor knows common families and defaults conservatively', () => {
  assert.equal(contextWindowFor('llama-3.3-70b-versatile'), 128_000)
  assert.equal(contextWindowFor('Qwen/Qwen2.5-72B-Instruct'), 32_000)
  assert.equal(contextWindowFor('codestral-latest'), 256_000)
  assert.equal(contextWindowFor('openai/gpt-4o-mini'), 128_000)
  assert.equal(contextWindowFor('something-new'), DEFAULT_CONTEXT_WINDOW)
  assert.equal(DEFAULT_CONTEXT_WINDOW, 32_000)
})
