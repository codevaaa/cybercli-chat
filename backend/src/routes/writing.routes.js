import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { randomUUID } from 'node:crypto'
import { grammarInput, grammarMessages, parseGrammar, MAX_WRITING_LENGTH } from '../services/writing/grammar.js'
import { requireAuth } from '../middleware/auth.js'
import { llmGateway } from '../services/llm/gateway.js'
import { getPlan } from '../config/plans.js'
import { creditLedger, estimateWritingCredits } from '../services/billing/credits.js'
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

// Seconds until the quota window resets; a safe default when no reset is known.
function retryAfterSeconds(resetsAt) {
  const resetMs = resetsAt ? new Date(resetsAt).getTime() : NaN
  if (Number.isFinite(resetMs) && resetMs > Date.now()) return Math.max(1, Math.ceil((resetMs - Date.now()) / 1000))
  return 3600
}

// Free plan proofreads spelling + grammar only; paid plans add tone and the
// clarity/punctuation (rewrite-style) suggestions.
const PAID_ISSUE_TYPES = new Set(['spelling', 'grammar', 'punctuation', 'clarity'])
const FREE_ISSUE_TYPES = new Set(['spelling', 'grammar'])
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
  const plan = getPlan(req.user?.plan)
  const paid = plan.id !== 'free'
  const allowedTypes = paid ? PAID_ISSUE_TYPES : FREE_ISSUE_TYPES
  const cost = estimateWritingCredits(target)
  // Meter proofreading against the user's credit allowance before spending a
  // provider call; an exhausted allowance is a 429 with a Retry-After hint.
  try {
    const balance = await creditLedger.balance(req.user.id)
    if (balance.remaining !== null && balance.remaining < cost) {
      res.setHeader('Retry-After', String(retryAfterSeconds(balance.resetsAt)))
      return res.status(429).json({ error: 'You have used all of your writing credits for this billing period.', requestId })
    }
  } catch {
    return res.status(502).json({ error: 'AI proofreading is temporarily unavailable. Please try again.', requestId })
  }
  try {
    const result = await llmGateway.completeNonStream({
      messages: grammarMessages({ ...input, text: target }),
      model: 'auto',
      task: 'writing',
      temperature: 0.1,
      plan: plan.id,
      signal: AbortSignal.timeout(90_000),
    })
    if (!result || result.error) throw new Error('unavailable')
    const parsed = parseGrammar(result.content, target)
    const dictionary = new Set((input.dictionary || []).map(word => word.normalize('NFKC').toLocaleLowerCase()))
    const issues = parsed.issues
      .filter(issue => allowedTypes.has(issue.type))
      .filter(issue => issue.type !== 'spelling' || !dictionary.has(issue.original.normalize('NFKC').toLocaleLowerCase()))
      .map(issue => ({ ...issue, start: issue.start + range.start, end: issue.end + range.start }))
      .filter(issue => input.text.slice(issue.start, issue.end) === issue.original)
    const sentences = splitSentences(input.text)
      .filter(span => span.end > range.start && span.start < range.end)
      .map(span => ({ ...span, issues: issues.filter(issue => issue.start >= span.start && issue.start < span.end + 1) }))
    // Charge only a check that produced a result; persistence failures must not
    // fail the response the user already received.
    try { await creditLedger.charge(req.user.id, cost) } catch { /* ledger write failures are non-fatal */ }
    return res.json({ requestId, tone: paid ? parsed.tone : 'neutral', language: parsed.language, checkedLength: target.length, issues, sentences })
  } catch {
    return res.status(502).json({ error: 'AI proofreading is temporarily unavailable. Please try again.', requestId })
  }
})
export default router
