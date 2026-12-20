import { recordHistory } from './modelHistory.js'

// One counter per second for each fixed gateway route that saw traffic.
// No request, user, credential, error text or individual timing history.
const WINDOW_SECONDS = 300
const routes = new Map()
const identity = (provider, model) => provider + '/' + model

export function beginGeneration(provider, model, signal) {
  const started = performance.now()
  let finished = false
  let usage
  const finish = (success, reported) => {
    if (finished || signal?.aborted) return
    finished = true
    const key = identity(provider, model)
    const second = Math.floor(Date.now() / 1000)
    const slot = second % WINDOW_SECONDS
    if (!routes.has(key)) routes.set(key, new Map())
    const buckets = routes.get(key)
    if (buckets.get(slot)?.second !== second) {
      buckets.set(slot, { second, success: 0, failed: 0, duration: 0 })
    }
    const bucket = buckets.get(slot)
    const elapsed = performance.now() - started
    void recordHistory(key, success, elapsed, reported ?? usage)
    if (success) {
      bucket.success++
      bucket.duration += elapsed
    } else bucket.failed++
  }
  finish.usage = value => { if (value) usage = value }
  return finish
}

// Project only the current public catalog. Aliases of the same upstream
// must share a row and contribute to the total just once.
export function generationSnapshot(catalog, now = Date.now()) {
  const second = Math.floor(now / 1000)
  const seen = new Set()
  const models = []
  let totalDuration = 0, completed = 0, failed = 0, rpm = 0
  for (const { id, provider, name, model, automatic } of catalog) {
    const key = identity(provider, model)
    if (seen.has(key)) continue
    seen.add(key)
    const activity = [0, 0, 0, 0, 0]
    let duration = 0, successes = 0, failures = 0
    for (const bucket of routes.get(key)?.values() || []) {
      const age = second - bucket.second
      if (age < 0 || age >= WINDOW_SECONDS) continue
      activity[4 - Math.floor(age / 60)] += bucket.success + bucket.failed
      duration += bucket.duration
      successes += bucket.success
      failures += bucket.failed
    }
    totalDuration += duration
    completed += successes
    failed += failures
    rpm += activity[4]
    models.push({
      id, provider: name, model, automatic: Boolean(automatic), activity,
      completed: successes, failed: failures, rpm: activity[4],
      latencyMs: successes ? Math.round(duration / successes) : null,
    })
  }
  return {
    timestamp: new Date(now).toISOString(), scope: 'api_process', windowSeconds: WINDOW_SECONDS,
    totals: { rpm, completed, failed, latencyMs: completed ? Math.round(totalDuration / completed) : null },
    models,
  }
}
