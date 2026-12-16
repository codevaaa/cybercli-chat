import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { randomUUID } from 'node:crypto'
import { grammarInput, grammarMessages, parseGrammar, rewriteMessages } from '../services/writing/grammar.js'
import { cacheKeyFor, getCached, setCached } from '../utils/responseCache.js'
import { requestLifetime } from '../services/llm/requestLifetime.js'
import { requireAuth } from '../middleware/auth.js'
import { llmGateway } from '../services/llm/gateway.js'
import { getPlan } from '../config/plans.js'
import { creditLedger, estimateWritingCredits } from '../services/billing/credits.js'
// Sentence-level proofreading for the Codic desktop app and the browser
// extension. Submitted text is never logged.
const router = Router()
const SERVICE_VERSION = '1.0.0'
export const checkLimiter = rateLimit({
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
function proofreadResult(content, input, range, plan) {
  const target = input.text.slice(range.start, range.end)
  const parsed = parseGrammar(content, target)
  const dictionary = new Set((input.dictionary || []).map(word => word.normalize('NFKC').toLocaleLowerCase()))
  const paid = plan.id !== 'free'
  const allowedTypes = paid ? PAID_ISSUE_TYPES : FREE_ISSUE_TYPES
  const issues = parsed.issues
    .filter(issue => allowedTypes.has(issue.type))
    .filter(issue => issue.type !== 'spelling' || !dictionary.has(issue.original.normalize('NFKC').toLocaleLowerCase()))
    .map(issue => ({ ...issue, start: issue.start + range.start, end: issue.end + range.start }))
    .filter(issue => input.text.slice(issue.start, issue.end) === issue.original)
  const sentences = splitSentences(input.text)
    .filter(span => span.end > range.start && span.start < range.end)
    .map(span => ({ ...span, issues: issues.filter(issue => issue.start >= span.start && issue.start < span.end) }))
  return { tone: paid ? parsed.tone : 'neutral', language: parsed.language, checkedLength: target.length, issues, sentences }
}

function rewriteResult(content, input, mode) {
  if (typeof content !== 'string' || !content.trim() || content.length > 16_000) throw new Error('Invalid rewrite')
  return { original: input.text, rewritten: content.trim(), mode }
}

// The legacy grammar API and the sentence checker use the same account,
// limiter, provider, dictionary, and credit policy. Only the older API keeps
// its account-scoped cache. Live field text and rewrites bypass that cache.
export function writingHandler(action) {
  const rewrite = action === 'rewrite'
  return async (req, res) => {
    const requestId = req.id || randomUUID()
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Request-Id', requestId)
    let input, messages, range, target
    try {
      input = grammarInput(req.body)
      range = parseRange(action === 'check' ? req.body.range : undefined, input.text.length)
      if (!range) throw new Error('range must be integer offsets inside the text with start before end.')
      target = input.text.slice(range.start, range.end)
      if (target.trim().length < 2 || !target.isWellFormed()) throw new Error('The selected range has no checkable text.')
      messages = rewrite ? rewriteMessages(req.body) : grammarMessages({ ...input, text: target })
    } catch (error) {
      return res.status(400).json({ error: error.message, requestId })
    }
    const plan = getPlan(req.user.plan)
    const key = action === 'grammar' && cacheKeyFor(messages, JSON.stringify([req.user.id, plan.id]))
    const cached = key && getCached(key)
    if (cached) return res.json({ ...cached, requestId, cached: true })
    const cost = estimateWritingCredits(target)
    const exhausted = resetsAt => {
      res.setHeader('Retry-After', String(retryAfterSeconds(resetsAt)))
      return res.status(429).json({ error: 'You have used all of your writing credits for this billing period.', requestId })
    }
    const lifetime = requestLifetime(res)
    try {
      const balance = await creditLedger.balance(req.user.id, plan.id)
      lifetime.signal.throwIfAborted()
      if (balance.remaining !== null && balance.remaining < cost) return exhausted(balance.resetsAt)
      const result = await llmGateway.completeNonStream({
        messages, model: 'auto', task: 'writing', temperature: rewrite ? 0.3 : 0.1,
        plan: plan.id, signal: lifetime.signal,
      })
      lifetime.signal.throwIfAborted()
      if (result?.error || !result) throw new Error('Unavailable')
      const payload = rewrite ? rewriteResult(result.content, input, req.body.mode)
        : proofreadResult(result.content, input, range, plan)
      // Another accepted request may have used the last credit while this
      // one was running. Conditional debit prevents a negative balance.
      if (await creditLedger.charge(req.user.id, cost) === false) return exhausted(balance.resetsAt)
      if (key) setCached(key, payload)
      if (!res.destroyed) return res.json({ ...payload, requestId, ...(key ? { cached: false } : {}) })
    } catch {
      if (!res.destroyed) return res.status(502).json({
        error: rewrite ? 'The writing editor is temporarily unavailable. Your draft has been kept. Please try again.'
          : 'AI proofreading is temporarily unavailable. Please try again.',
        requestId,
      })
    } finally {
      lifetime.dispose()
    }
  }
}

router.post('/check', requireAuth, checkLimiter, writingHandler('check'))
export default router
