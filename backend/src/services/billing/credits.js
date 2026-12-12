import UsageAnalytics from '../../models/UsageAnalytics.js'

// Writing credits are units of the same token allowance used by Codic.

export const TOKENS_PER_CREDIT = 1000
export const CREDIT_LABEL = 'Credits'

/**
 * Pure helper: turn a monthly token limit + tokens used into a credit balance.
 * `limit === null` means an unlimited plan (total/remaining stay null).
 */
export function creditsOf(limit, used) {
  const safeUsed = Number.isFinite(used) ? used : 0
  const total = limit === null ? null : Math.floor(limit / TOKENS_PER_CREDIT)
  const spent = Math.ceil(safeUsed / TOKENS_PER_CREDIT)
  return { label: CREDIT_LABEL, total, used: spent, remaining: total === null ? null : Math.max(0, total - spent) }
}

/** Credits a proofreading check of `text` costs (at least one credit per check). */
export function estimateWritingCredits(text) {
  const tokens = Math.ceil((typeof text === 'string' ? text.length : 0) / 4)
  return Math.max(1, Math.ceil(tokens / TOKENS_PER_CREDIT))
}

class UsageAnalyticsCreditLedger {
  /** Current credit balance for a user: { label, total, used, remaining, resetsAt }. */
  async balance(userId, plan) {
    const analytics = await UsageAnalytics.getOrCreate(userId, plan)
    const limit = Number(analytics?.quota?.monthly_token_limit)
    const used = Number(analytics?.quota?.tokens_used_this_month || 0)
    const balance = creditsOf(Number.isFinite(limit) ? limit : null, used)
    return { ...balance, resetsAt: analytics?.quota?.resets_at || null }
  }

  /** Deduct whole credits by recording their token equivalent against the quota. */
  async charge(userId, credits) {
    if (!Number.isSafeInteger(credits) || credits < 1) throw new RangeError('Invalid credit amount')
    const analytics = await UsageAnalytics.getOrCreate(userId)
    const recorded = await analytics.trackUsage('writing', 'codeva', credits * TOKENS_PER_CREDIT, 0, 0, 0, { enforceLimit: true })
    return recorded !== false
  }
}

export const creditLedger = new UsageAnalyticsCreditLedger()
