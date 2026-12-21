import mongoose from 'mongoose'
import { getPlan, monthlyTokenLimit } from '../config/plans.js'

const DailyUsageSchema = new mongoose.Schema({
  date: { type: Date, required: true },
  requests_count: { type: Number, default: 0 },
  tokens_input: { type: Number, default: 0 },
  tokens_output: { type: Number, default: 0 },
  cost: { type: Number, default: 0 },
  models_used: [{
    model: String,
    provider: String,
    source: { type: String, enum: ['codic'] },
    input: Number,
    output: Number,
    count: Number,
    tokens: Number
  }],
  commands_executed: { type: Number, default: 0 },
  files_modified: { type: Number, default: 0 }
})

const UsageAnalyticsSchema = new mongoose.Schema({
  user_id: { 
    type: String, 
    required: true, 
    unique: true,
    index: true 
  },
  
  // Current period tracking
  current_period_start: { type: Date, default: Date.now },
  current_period_end: Date,
  
  // Aggregated stats
  total_requests: { type: Number, default: 0 },
  total_tokens_input: { type: Number, default: 0 },
  total_tokens_output: { type: Number, default: 0 },
  total_cost: { type: Number, default: 0 },
  total_commands: { type: Number, default: 0 },
  total_sessions: { type: Number, default: 0 },
  
  // Model breakdown
  model_usage: [{
    model: String,
    provider: String,
    total_requests: Number,
    total_tokens: Number,
    total_cost: Number,
    avg_response_time_ms: Number,
    last_used: Date
  }],
  
  // Daily breakdown (last 90 days)
  daily_usage: [DailyUsageSchema],
  
  // Feature usage
  features_used: [{
    feature: String,
    count: { type: Number, default: 0 },
    last_used: { type: Date, default: Date.now }
  }],
  
  // Quota tracking (Token based like Claude)
  quota: {
    plan: { type: String, default: 'free' },
    monthly_token_limit: { type: Number, default: 500000 },
    tokens_used_this_month: { type: Number, default: 0 },
    pay_as_you_go_enabled: { type: Boolean, default: false },
    resets_at: Date
  },
  
  // Performance metrics
  performance: {
    avg_response_time_ms: { type: Number, default: 0 },
    satisfaction_score: { type: Number, default: 0 },
    error_rate: { type: Number, default: 0 }
  }
}, {
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  optimisticConcurrency: true,
})

// Indexes
UsageAnalyticsSchema.index({ user_id: 1, 'daily_usage.date': -1 })
UsageAnalyticsSchema.index({ 'quota.resets_at': 1 })

// Method to track usage
UsageAnalyticsSchema.methods.trackUsage = async function(...args) {
  // Parallel agent turns may start with the same quota snapshot. Retry a
  // version conflict on a fresh document so totals and model rows stay paired.
  let analytics = this
  for (let attempt = 0; ; attempt++) {
    try {
      return await recordUsage.call(analytics, ...args)
    } catch (error) {
      if (error.name !== 'VersionError' || attempt >= 12) throw error
      analytics = await this.constructor.getOrCreate(this.user_id)
    }
  }
}

async function recordUsage(model, provider, tokensIn, tokensOut, cost, responseTimeMs, { enforceLimit = false, source } = {}) {
  if (enforceLimit && Number.isFinite(this.quota.monthly_token_limit) &&
      this.quota.tokens_used_this_month + tokensIn + tokensOut > this.quota.monthly_token_limit) return false
  const now = new Date()
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  
  // Update totals
  this.total_requests += 1
  this.total_tokens_input += tokensIn
  this.total_tokens_output += tokensOut
  this.total_cost += cost
  this.quota.tokens_used_this_month += (tokensIn + tokensOut)
  
  // Update model usage
  const modelEntry = this.model_usage.find(m => m.model === model && m.provider === provider)
  if (modelEntry) {
    modelEntry.total_requests += 1
    modelEntry.total_tokens += (tokensIn + tokensOut)
    modelEntry.total_cost += cost
    modelEntry.last_used = now
    // Update rolling average
    const oldAvg = modelEntry.avg_response_time_ms || 0
    modelEntry.avg_response_time_ms = oldAvg + (responseTimeMs - oldAvg) / modelEntry.total_requests
  } else {
    this.model_usage.push({
      model,
      provider,
      total_requests: 1,
      total_tokens: tokensIn + tokensOut,
      total_cost: cost,
      avg_response_time_ms: responseTimeMs,
      last_used: now
    })
  }
  
  // Update daily usage
  const dailyEntry = this.daily_usage.find(d => 
    new Date(d.date).getTime() === today.getTime()
  )
  
  // Keep historical untagged rows separate even when provider and model match.
  const modelRow = {
    model, provider, count: 1, tokens: tokensIn + tokensOut,
    ...(source === 'codic' ? { source, input: tokensIn, output: tokensOut } : {}),
  }
  if (dailyEntry) {
    dailyEntry.requests_count += 1
    dailyEntry.tokens_input += tokensIn
    dailyEntry.tokens_output += tokensOut
    dailyEntry.cost += cost
    
    const modelDaily = dailyEntry.models_used.find(m => m.model === model && m.provider === provider && m.source === modelRow.source)
    if (modelDaily) {
      modelDaily.count += 1
      modelDaily.tokens += (tokensIn + tokensOut)
      if (modelDaily.source === 'codic') {
        modelDaily.input += tokensIn
        modelDaily.output += tokensOut
      }
    } else {
      dailyEntry.models_used.push(modelRow)
    }
  } else {
    // Keep only last 90 days
    if (this.daily_usage.length >= 90) {
      this.daily_usage = this.daily_usage.slice(-89)
    }
    
    this.daily_usage.push({
      date: today,
      requests_count: 1,
      tokens_input: tokensIn,
      tokens_output: tokensOut,
      cost,
      models_used: [modelRow]
    })
  }
  
  // Update performance metrics
  const oldPerfAvg = this.performance.avg_response_time_ms || 0
  this.performance.avg_response_time_ms = oldPerfAvg + (responseTimeMs - oldPerfAvg) / this.total_requests
  
  this.updated_at = now
  return this.save()
}

// Method to track feature usage
UsageAnalyticsSchema.methods.trackFeature = async function(featureName) {
  const feature = this.features_used.find(f => f.feature === featureName)
  
  if (feature) {
    feature.count += 1
    feature.last_used = new Date()
  } else {
    this.features_used.push({
      feature: featureName,
      count: 1,
      last_used: new Date()
    })
  }
  
  return this.save()
}

// Upsert protects concurrent first launches. Only the first caller can
// advance an expired period. Changing plans must not reset spent tokens.
UsageAnalyticsSchema.statics.getOrCreate = async function(userId, planName) {
  const now = new Date()
  const nextMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))
  const plan = getPlan(planName).id
  const initial = {
    user_id: userId, current_period_start: now, current_period_end: nextMonth,
    quota: { plan, monthly_token_limit: monthlyTokenLimit(plan), tokens_used_this_month: 0, pay_as_you_go_enabled: false, resets_at: nextMonth },
  }
  const query = { user_id: userId }
  let analytics = await this.findOne(query)
  if (!analytics) {
    try {
      analytics = await this.findOneAndUpdate(query, { $setOnInsert: initial }, {
        upsert: true, returnDocument: 'after', setDefaultsOnInsert: true,
      })
    } catch (error) {
      if (error.code !== 11000) throw error
      analytics = await this.findOne(query)
    }
  }
  const expired = analytics.quota.resets_at && new Date(analytics.quota.resets_at) <= now
  const planChanged = planName && (analytics.quota.plan !== plan ||
    (plan === 'enterprise' && analytics.quota.monthly_token_limit === monthlyTokenLimit('free')))
  if (expired || planChanged) {
    const quota = { ...(analytics.quota.toObject?.() ?? analytics.quota) }
    if (planChanged) {
      quota.plan = plan
      quota.monthly_token_limit = monthlyTokenLimit(plan)
    }
    if (expired) {
      quota.tokens_used_this_month = 0
      quota.resets_at = nextMonth
    }
    // Use a version predicate so a concurrent debit cannot be discarded.
    const updated = await this.findOneAndUpdate(
      { ...query, __v: analytics.__v },
      { $set: { quota, ...(expired ? { current_period_start: now, current_period_end: nextMonth } : {}) }, $inc: { __v: 1 } },
      { returnDocument: 'after' },
    )
    analytics = updated || await this.findOne(query)
  }
  return typeof analytics.save === 'function' ? analytics : new this(analytics)
}

const UsageAnalytics = mongoose.model('UsageAnalytics', UsageAnalyticsSchema)

export default UsageAnalytics
