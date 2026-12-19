import { splitSentences, hashText } from './sentences.js'

export const MAX_SENTENCE = 2000
const CACHE_LIMIT = 800

// Turn a broker response into a diagnostic the UI can show verbatim.
export function classifyFailure(response) {
  if (!response || response.error) {
    const message = String(response?.error || '')
    if (/timeout|timed out|aborted/i.test(message)) return { kind: 'timeout', message: 'The check took too long. The service may be starting up.' }
    return { kind: 'offline', message: 'Codic could not be reached. Check your connection.' }
  }
  let requestId = ''
  let detail = ''
  try { const parsed = JSON.parse(response.body); requestId = String(parsed.requestId || ''); detail = String(parsed.error || '') } catch { /* non-JSON body */ }
  const base = { status: response.status, ...(requestId ? { requestId } : {}) }
  if (response.status === 401) return { ...base, kind: 'signed-out', message: 'Sign in to Codic to turn on AI proofreading.' }
  if (response.status === 429) return { ...base, kind: 'rate-limited', message: detail || 'Too many checks. Try again in a minute.' }
  return { ...base, kind: 'unavailable', message: detail || `AI proofreading is unavailable (HTTP ${response.status}).` }
}

export function describeFailure(failure) {
  const id = failure.requestId ? `, id ${failure.requestId}` : ''
  return failure.status ? `${failure.message} (HTTP ${failure.status}${id})` : failure.message
}

/**
 * Sentence-level incremental proofreading. Each sentence is hashed; only
 * sentences without a cached result are sent, with the neighbouring sentence on
 * each side as context. The backend range parameter limits the check to the
 * sentence itself.
 */
export function createChecker({ request, maxPerPass = 8, concurrency = 3 }) {
  const cache = new Map()
  let requests = 0, generation = 0

  const remember = (key, value) => {
    cache.set(key, value)
    if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value)
  }

  async function checkSentence(text, spans, index, options) {
    const span = spans[index], sentence = text.slice(span.start, span.end)
    const from = Math.max((spans[index - 1] || span).start, span.start - MAX_SENTENCE)
    const to = Math.min((spans[index + 1] || span).end, span.end + MAX_SENTENCE)
    const context = text.slice(from, to)
    const body = { text: context, range: { start: span.start - from, end: span.end - from }, goals: options.goals || {}, dictionary: options.dictionary || [] }
    requests++
    let response
    try { response = await request(body) } catch { return { failure: classifyFailure(null) } }
    if (!response || response.error || response.status !== 200) return { failure: classifyFailure(response) }
    let data
    try { data = JSON.parse(response.body) } catch { return { failure: { kind: 'unavailable', status: 200, message: 'The proofreading response was not valid.' } } }
    if (!Array.isArray(data?.issues)) return { failure: { kind: 'unavailable', status: 200, message: 'The proofreading response was not valid.' } }
    const offset = span.start - from
    let lastEnd = 0
    const issues = data.issues.flatMap(issue => {
      if (!issue || typeof issue.original !== 'string' || !issue.original || typeof issue.suggestion !== 'string' || issue.lowConfidence) return []
      const start = issue.start - offset
      if (!Number.isInteger(issue.start) || start < lastEnd || start + issue.original.length > sentence.length || sentence.slice(start, start + issue.original.length) !== issue.original) return []
      lastEnd = start + issue.original.length
      return [{ original: issue.original, suggestion: issue.suggestion, type: issue.type, reason: issue.reason, start, end: start + issue.original.length, source: 'ai' }]
    })
    return { issues, tone: data.tone, requestId: data.requestId }
  }

  async function check(text, options = {}) {
    const revision = generation
    const current = () => revision === generation && !options.signal?.aborted && (!options.valid || options.valid())
    const spans = splitSentences(text)
    const salt = hashText(JSON.stringify([options.goals || {}, options.dictionary || []]))
    const keys = spans.map(span => `${salt}:${hashText(text.slice(span.start, span.end))}:${span.end - span.start}`)
    const pending = []
    spans.forEach((span, index) => {
      const sentence = text.slice(span.start, span.end)
      if (cache.get(keys[index])?.sentence === sentence) return
      if (sentence.trim().length < 2) { remember(keys[index], { sentence, issues: [] }); return }
      if (sentence.length <= MAX_SENTENCE) pending.push(index)
    })
    let failure = null, tone = null, requestId = null
    const queue = pending.slice(0, options.maxPerPass ?? maxPerPass)
    const worker = async () => {
      while (queue.length && !failure && current()) {
        const index = queue.shift()
        const result = await checkSentence(text, spans, index, options)
        if (!current()) return
        if (result.failure) { failure = result.failure; return }
        tone = result.tone || tone; requestId = result.requestId || requestId
        remember(keys[index], { sentence: text.slice(spans[index].start, spans[index].end), issues: result.issues })
      }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker))
    const issues = [], unchecked = []
    spans.forEach((span, index) => {
      const hit = cache.get(keys[index])
      if (!hit || hit.sentence !== text.slice(span.start, span.end)) { unchecked.push(span); return }
      for (const issue of hit.issues) issues.push({ ...issue, start: issue.start + span.start, end: issue.end + span.start })
    })
    const skippedLong = spans.filter(span => span.end - span.start > MAX_SENTENCE)
    const complete = current() && !failure && !unchecked.length
    return { issues, unchecked, complete, failure, tone, requestId, more: current() && !failure && unchecked.length > skippedLong.length }
  }

  // Cached AI issues for the current text; never sends a request.
  function peek(text, options = {}) {
    const salt = hashText(JSON.stringify([options.goals || {}, options.dictionary || []]))
    return splitSentences(text).flatMap(span => {
      const sentence = text.slice(span.start, span.end)
      const hit = cache.get(`${salt}:${hashText(sentence)}:${sentence.length}`)
      return hit?.sentence === sentence ? hit.issues.map(issue => ({ ...issue, start: issue.start + span.start, end: issue.end + span.start })) : []
    })
  }

  return { check, peek, get requests() { return requests }, get size() { return cache.size }, clear() { generation++; cache.clear() } }
}

// AI issues win; a local issue stays only where it overlaps no AI issue.
export function mergeIssues(ai, local) {
  const merged = [...ai]
  for (const issue of local) {
    if (!ai.some(other => issue.start < other.end && issue.end > other.start)) merged.push(issue)
  }
  return merged.sort((a, b) => a.start - b.start)
}
