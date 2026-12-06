import UsageAnalytics from '../../models/UsageAnalytics.js'

// Credits are the user-facing unit of a plan's monthly token allowance. This
// module is the single swappable seam for billing: today it is a LOCAL STUB
// backed by the UsageAnalytics token quota, but a real ledger can replace
// `creditLedger` without touching any route. All labels/values are ORIGINAL to
// Codic (the user-facing unit is simply "Credits").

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

/**
 * LOCAL STUB credit ledger backed by the monthly token quota. Replaceable by a
 * real ledger that implements the same `balance`/`charge` interface.
 */
class UsageAnalyticsCreditLedger {
  /** Current credit balance for a user: { label, total, used, remaining, resetsAt }. */
  async balance(userId) {
    const analytics = await UsageAnalytics.getOrCreate(userId)
    const limit = Number(analytics?.quota?.monthly_token_limit)
    const used = Number(analytics?.quota?.tokens_used_this_month || 0)
    const balance = creditsOf(Number.isFinite(limit) ? limit : null, used)
    return { ...balance, resetsAt: analytics?.quota?.resets_at || null }
  }

  /** Deduct whole credits by recording their token equivalent against the quota. */
  async charge(userId, credits) {
    const amount = Math.max(0, Math.ceil(credits || 0))
    if (amount === 0) return
    const analytics = await UsageAnalytics.getOrCreate(userId)
    analytics.quota.tokens_used_this_month = Number(analytics.quota.tokens_used_this_month || 0) + amount * TOKENS_PER_CREDIT
    await analytics.save()
  }
}

export const creditLedger = new UsageAnalyticsCreditLedger()
