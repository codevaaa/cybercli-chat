import mongoose from 'mongoose'

const HOUR = 3600000
let pending = 0
let indexed
let currentDb, collectionHandle
function storage() {
  const { connection } = mongoose
  if (connection?.readyState !== 1 || !connection.db?.collection) return null
  if (currentDb !== connection.db) {
    collectionHandle = connection.db.collection('model_history')
    currentDb = connection.db
  }
  return collectionHandle
}

export function charge(route, usage) {
  const input = usage?.prompt_tokens ?? usage?.promptTokenCount
  const output = usage?.completion_tokens ?? usage?.candidatesTokenCount
  if (![input, output].every(n => Number.isSafeInteger(n) && n >= 0)) return {}
  const totals = { input, output, metered: 1 }
  try {
    const rates = JSON.parse(process.env.LLM_PRICING_USD_PER_MILLION || '{}')?.[route]
    if (Array.isArray(rates) && rates.length === 2 && rates.every(n => Number.isFinite(n) && n >= 0 && n <= 1e6)) {
      totals.usd = (rates[0] * input + rates[1] * output) / 1e6
      totals.priced = 1
    }
  } catch { /* Invalid pricing leaves the estimate unknown. */ }
  return totals
}

// One aggregate per upstream per UTC hour. Never block generation on telemetry.
export async function recordHistory(route, success, elapsed, usage, now = Date.now(), collection) {
  if (pending >= 64) return false
  pending++
  try {
    const db = collection ?? storage()
    if (!db) return false
    if (indexed !== db) {
      indexed = db
      await db.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
      await db.createIndex({ hour: 1, route: 1 })
    }
    const hour = Math.floor(now / HOUR) * HOUR
    const delta = success ? { completed: 1, elapsed } : { failed: 1 }
    await db.updateOne({ _id: hour + '/' + route }, {
      $setOnInsert: { route, hour, expiresAt: new Date(hour + 30 * 24 * HOUR) },
      $inc: { ...delta, ...charge(route, usage) },
    }, { upsert: true, maxTimeMS: 2000 })
    return true
  } catch {
    indexed = undefined
    return false
  } finally { pending-- }
}

export async function readHistory(catalog, range, admin = false, now = Date.now(), db = storage()) {
  if (!db) return null
  const hours = range === '7d' ? 168 : 24
  const from = Math.floor(now / HOUR) * HOUR - (hours - 1) * HOUR
  const visible = new Map(catalog.map(row => [row.provider + '/' + row.model, row]))
  const filter = { hour: { $gte: from, $lte: now } }
  if (!admin) filter.route = { $in: [...visible.keys()] }
  const rows = await db.find(filter, { maxTimeMS: 2500 }).toArray()
  const activity = Array.from({ length: hours }, (_, i) => ({ hour: from + i * HOUR, completed: 0, failed: 0 }))
  const models = new Map()
  for (const row of rows) {
    const item = visible.get(row.route)
    const bucket = activity[(row.hour - from) / HOUR]
    if ((!admin && !item) || !bucket) continue
    if (!models.has(row.route)) models.set(row.route, {
      id: item?.id ?? row.route, model: item?.model ?? row.route, provider: item?.name ?? row.route.split('/')[0],
      completed: 0, failed: 0, elapsed: 0,
      ...(admin && { input: 0, output: 0, metered: 0, priced: 0, usd: 0 }),
    })
    const total = models.get(row.route)
    for (const key of ['completed', 'failed']) bucket[key] += row[key] || 0
    for (const key of Object.keys(total)) if (typeof total[key] === 'number') total[key] += row[key] || 0
  }
  return {
    timestamp: new Date(now).toISOString(), hours, activity,
    models: Array.from(models.values(), ({ elapsed, ...row }) => ({
      ...row, latencyMs: row.completed ? Math.round(elapsed / row.completed) : null,
      ...(admin && { usd: row.priced ? row.usd : null, unpriced: row.completed + row.failed - row.priced }),
    })),
  }
}
