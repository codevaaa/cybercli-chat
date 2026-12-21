import { Router } from 'express'
import { requireAuth } from '../middleware/auth.js'
import { publicId } from '../services/llm/publicModels.js'
import UsageAnalytics from '../models/UsageAnalytics.js'
import { getPlan } from '../config/plans.js'
import { webTurns } from '../middleware/generationBudget.js'
import Message from '../models/Message.js'

const router = Router()

router.get('/', requireAuth, async (req, res) => {
  try {
    const totalMessages = await Message.countDocuments({ user_id: req.user.id })
    
    // Sum tokens_in and tokens_out
    const tokenStats = await Message.aggregate([
      { $match: { user_id: req.user.id } },
      {
        $group: {
          _id: null,
          total_tokens_in: { $sum: '$tokens_in' },
          total_tokens_out: { $sum: '$tokens_out' }
        }
      }
    ])

    const totalTokensIn = tokenStats[0]?.total_tokens_in || 0
    const totalTokensOut = tokenStats[0]?.total_tokens_out || 0
    const currentPlan = req.user.plan || 'free'
    
    const limitTotal = getPlan(currentPlan).requestsPerHour
    const [analytics, bucket] = await Promise.all([
      UsageAnalytics.getOrCreate(req.user.id,currentPlan),
      webTurns.get('user:' + req.user.id),
    ])
    const limitRemaining = Math.max(0, limitTotal - (bucket?.totalHits || 0))
    const { monthly_token_limit, tokens_used_this_month, resets_at } = analytics.quota

    res.json({
      total_messages: totalMessages,
      total_tokens_in: totalTokensIn,
      total_tokens_out: totalTokensOut,
      current_plan: currentPlan,
      monthly_token_limit, tokens_used_this_month, resets_at,
      monthly_tokens_remaining: Math.max(0,monthly_token_limit-tokens_used_this_month),
      rate_limit_resets_at: bucket?.resetTime || null,
      rate_limit_remaining: limitRemaining,
      rate_limit_total: limitTotal,
    })
  } catch (error) {
    res.status(500).json({ error: 'Could not load usage.' })
  }
})

router.get('/history', requireAuth, async (req, res) => {
  try {
    const match = { user_id: req.user.id, role: 'assistant' }
    if (req.query.days !== undefined) {
      if (!['7', '28', '90'].includes(req.query.days)) {
        return res.status(400).json({ error: 'Choose 7, 28 or 90 days.' })
      }
      const start = new Date()
      start.setUTCHours(0, 0, 0, 0)
      start.setUTCDate(start.getUTCDate() - Number(req.query.days) + 1)
      match.createdAt = { $gte: start }
    }
    const pipeline = [
      { $match: match },
      { 
        $group: {
          _id: {
            date: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
            model: "$model"
          },
          requests: { $sum: 1 },
          measured: { $sum: { $cond: [{ $or: [{ $gt: ['$tokens_in', 0] }, { $gt: ['$tokens_out', 0] }] }, 1, 0] } },
          tokens_in: { $sum: "$tokens_in" },
          tokens_out: { $sum: "$tokens_out" }
        }
      },
      { $sort: { "_id.date": -1 } }
    ]
    const results = await Message.aggregate(pipeline)
    
    const formatted = results.map(r => ({
      date: r._id.date,
      model: !r._id.model ? 'Unknown' : r._id.model === 'council' ? 'council' : publicId(r._id.model) || 'auto',
      requests: r.requests,
      measured: r.measured,
      tokens_in: r.tokens_in || 0,
      tokens_out: r.tokens_out || 0
    }))
    
    res.json({ history: formatted })
  } catch (error) {
    res.status(500).json({ error: 'Could not load usage.' })
  }
})

export default router

