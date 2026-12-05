import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { randomUUID } from 'node:crypto'
import { grammarInput, grammarMessages, parseGrammar, MAX_WRITING_LENGTH } from '../services/writing/grammar.js'
import { requireAuth } from '../middleware/auth.js'
import { llmGateway } from '../services/llm/gateway.js'
import { getPlan } from '../config/plans.js'
// Sentence-level proofreading for the Codic desktop app and the browser
// extension. Submitted text is never logged.
const router = Router()
const SERVICE_VERSION = '1.0.0'
const checkLimiter = rateLimit({
  windowMs: 60_000,
  limit: 30,
  keyGenerator: req => String(req.user.id),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many writing checks. Please wait a minute.' },
})
router.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store')
  next()
})
router.get('/health', (req, res) => res.json({ ok: true, service: 'writing', version: SERVICE_VERSION }))
// Sentence spans over the original text; offsets are UTF-16 indexes.
export function splitSentences(text) {
  const spans = []
  const pattern = /[^.!?\n]+(?:[.!?]+["')\]]*|\n|$)\s*/gu
  for (const match of text.matchAll(pattern)) {
    if (!match[0].trim()) continue
    const start = match.index
    const end = start + match[0].trimEnd().length
    spans.push({ start, end })
  }
  return spans
}
function parseRange(range, length) {
  if (range === undefined) return { start: 0, end: length }
  const { start, end } = range || {}
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > length || start >= end) return null
  return { start, end }
}
router.post('/check', requireAuth, checkLimiter, async (req, res) => {
  const requestId = randomUUID()
  res.setHeader('X-Request-Id', requestId)
  let input
  try { input = grammarInput(req.body) } catch (error) { return res.status(400).json({ error: error.message, requestId }) }
  const range = parseRange(req.body.range, input.text.length)
  if (!range) return res.status(400).json({ error: 'range must be integer offsets inside the text with start before end.', requestId })
  const target = input.text.slice(range.start, range.end)
  if (target.trim().length < 2 || target.length > MAX_WRITING_LENGTH) {
    return res.status(400).json({ error: 'The selected range has no checkable text.', requestId })
  }
  try {
    const result = await llmGateway.completeNonStream({
      messages: grammarMessages({ ...input, text: target }),
      model: 'auto',
      task: 'writing',
      temperature: 0.1,
      plan: getPlan(req.user?.plan).id,
      signal: AbortSignal.timeout(90_000),
    })
    if (!result || result.error) throw new Error('unavailable')
    const parsed = parseGrammar(result.content, target)
    const dictionary = new Set((input.dictionary || []).map(word => word.normalize('NFKC').toLocaleLowerCase()))
    const issues = parsed.issues
      .filter(issue => issue.type !== 'spelling' || !dictionary.has(issue.original.normalize('NFKC').toLocaleLowerCase()))
      .map(issue => ({ ...issue, start: issue.start + range.start, end: issue.end + range.start }))
      .filter(issue => input.text.slice(issue.start, issue.end) === issue.original)
    const sentences = splitSentences(input.text)
      .filter(span => span.end > range.start && span.start < range.end)
      .map(span => ({ ...span, issues: issues.filter(issue => issue.start >= span.start && issue.start < span.end + 1) }))
    return res.json({ requestId, tone: parsed.tone, language: parsed.language, checkedLength: target.length, issues, sentences })
  } catch {
    return res.status(502).json({ error: 'AI proofreading is temporarily unavailable. Please try again.', requestId })
  }
})
export default router
