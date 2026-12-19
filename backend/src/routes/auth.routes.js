import { listApplications } from './careers.routes.js'
import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { refreshEditorSession } from '../services/auth/editorSession.js'
import { syncAccountRegistry } from '../services/auth/accountRegistry.js'
import { createAuthAvailability } from '../services/auth/availability.js'
import { requireAuth } from '../middleware/auth.js'
import supabase from '../config/supabase.js'
import User from '../models/User.js'
import UserSettings from '../models/UserSettings.js'
import CodicDevice from '../models/CodicDevice.js'
import CodicAuthHandoff from '../models/CodicAuthHandoff.js'
import UsageAnalytics from '../models/UsageAnalytics.js'
import UsageLog from '../models/UsageLog.js'
import CodicProfile from '../models/CodicProfile.js'
import CodicDirectUsage from '../models/CodicDirectUsage.js'
import Thread from '../models/Thread.js'
import Message from '../models/Message.js'
import ApiKey from '../models/ApiKey.js'
import Folder from '../models/Folder.js'
import Persona from '../models/Persona.js'
import Snippet from '../models/Snippet.js'
import Project from '../models/Project.js'
import Workflow from '../models/Workflow.js'
import ImageUsage from '../models/ImageUsage.js'

const router = Router()
const authAvailability = createAuthAvailability({ url: process.env.SUPABASE_URL, key: process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_KEY })
router.get('/health', async (_req, res) => {
  const status = await authAvailability()
  res.setHeader('Cache-Control', 'no-store')
  res.status(status.ready ? 200 : 503).json(status)
})
router.post('/ide-refresh', rateLimit({ windowMs: 60000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false }), refreshEditorSession)
router.post('/session/refresh', rateLimit({ windowMs: 60000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false }), refreshEditorSession)

// Client IP, honouring the proxy (Render/Vercel) forwarding header.
function clientIp(req) {
  const fwd = req.headers['x-forwarded-for']
  if (typeof fwd === 'string' && fwd.length) return fwd.split(',')[0].trim()
  return req.ip || req.connection?.remoteAddress || ''
}

/**
 * POST /api/v1/auth/sync
 * Called by every client right after login/signup. Upserts the user in our
 * registry, records activity, and returns ban status. A banned account gets
 * a 403 so the client refuses entry.
 */
router.post('/sync', requireAuth, async (req, res, next) => {
  try {
    const { id, email } = req.user
    if (!id) return res.status(401).json({ error: 'Unauthorized' })

    const platform = (req.body?.platform || 'web').toString().slice(0, 20)
    const ip = clientIp(req)

    const user = await syncAccountRegistry({ store: User, identity: req.user, platform, ip })

    res.json({ banned: false, plan: user.plan || 'free', status: user.status })
  } catch (err) {
    if (err.status === 403) return res.status(403).json({ banned: true, reason: err.message })
    if (err.status === 503) return res.status(503).json({ error: 'Could not connect your account. Please try again shortly.' })
    next(err)
  }
})

// Check if a user actually exists in the MongoDB registry (useful after Supabase OAuth login)
router.post('/check-user', requireAuth, async (req, res, next) => {
  try {
    const { id } = req.user
    if (!id) return res.status(401).json({ error: 'Unauthorized' })

    const user = await User.findOne({ supabase_id: id }).lean()
    if (!user) {
      return res.json({ exists: false })
    }
    
    const isBanned = user.status === 'banned' || user.status === 'suspended'
    res.json({ exists: true, banned: isBanned, status: user.status })
  } catch (err) {
    next(err)
  }
})

// Get currently logged in user info + usage counters
router.get('/me', requireAuth, async (req, res) => {
  try {
    const { getKaliUsage, getSandboxUsage, getKaliLimit, getSandboxLimit } = await import('../utils/usageHelper.js')
    const userDoc = await User.findOne({ supabase_id: req.user.id }).lean()
    const plan = userDoc?.plan || req.user.plan || 'free'

    const [kali, sandbox] = await Promise.all([
      getKaliUsage(req.user.id, plan),
      getSandboxUsage(req.user.id, plan),
    ])

    res.json({
      user: req.user,
      plan,
      usage: {
        kali,
        sandbox,
      },
    })
  } catch (err) {
    // Fallback: return basic user info even if usage lookup fails
    res.json({ user: req.user, plan: req.user.plan || 'free' })
  }
})

// Get profile stats (message + thread counts) for the logged-in user
router.get('/me/stats', requireAuth, async (req, res, next) => {
  try {
    const userId = req.user.id
    const [threadsCreated, messagesSent] = await Promise.all([
      Thread.countDocuments({ user_id: userId }),
      Message.countDocuments({ user_id: userId, role: 'user' }),
    ])
    res.json({
      threadsCreated,
      messagesSent,
      plan: req.user.plan || 'free',
    })
  } catch (err) {
    next(err)
  }
})

// Mock/Token refresh endpoint
router.post('/refresh', (req, res) => {
  res.json({ message: 'Token refresh endpoint' })
})

// Revoke a session
router.delete('/sessions/:id', requireAuth, (req, res) => {
  res.json({ message: 'Session revoked', id: req.params.id })
})

// DELETE /api/v1/auth/delete-account
// Securely deletes user account from Supabase Auth and purges MongoDB records
router.delete('/delete-account', requireAuth, async (req, res, next) => {
  if (req.user.viaApiKey) return res.status(403).json({ error: 'Sign in to manage your account.' })
  try {
    const userId = req.user.id
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' })
    }

    // 1. Delete from Supabase Auth via Admin Client
    const { error: authError } = await supabase.auth.admin.deleteUser(userId)
    if (authError) {
      return res.status(500).json({ error: 'Could not delete your login.' })
    }

    // 2. Wipe all associated data from MongoDB
    await Promise.all([
      User.deleteOne({ supabase_id: userId }),
      CodicAuthHandoff.deleteMany({ user_id: userId }),
      CodicDevice.deleteMany({ user_id: userId }),
      UsageAnalytics.deleteMany({ user_id: userId }),
      UsageLog.deleteMany({ userId }),
      UserSettings.deleteOne({ user_id: userId }),
      CodicProfile.deleteOne({ _id: userId }),
      CodicDirectUsage.deleteMany({user_id:userId}),
      Thread.deleteMany({ user_id: userId }),
      Message.deleteMany({ user_id: userId }),
      ApiKey.deleteMany({ user_id: userId }),
      Folder.deleteMany({ user_id: userId }),
      Persona.deleteMany({ user_id: userId }),
      Snippet.deleteMany({ user_id: userId }),
      Project.deleteMany({ user_id: userId }),
      Workflow.deleteMany({ user_id: userId }),
      ImageUsage.deleteMany({ identifier: userId }),
    ])

    res.json({ success: true, message: 'Account and associated data deleted successfully' })
  } catch (err) {
    next(err)
  }
})

// ── Admin moderation ────────────────────────────────────────────────────────
// Gate: the caller must be an admin. Admin user ids live in ADMIN_USER_IDS
// (comma-separated Supabase ids) in the backend env.
function isAdmin(req) {
  const admins = (process.env.ADMIN_USER_IDS || '').split(',').map((s) => s.trim()).filter(Boolean)
  return req.user?.id && admins.includes(req.user.id)
}

function requireAdmin(req, res, next) {
  if (!isAdmin(req)) return res.status(403).json({ error: 'Admin access required' })
  next()
}

router.get('/admin/careers', requireAuth, requireAdmin, (req,res,next) => req.user?.viaApiKey ? res.sendStatus(403) : next(), listApplications)

// List users (paginated, newest first). Optional ?status= and ?q= filters.
router.get('/admin/users', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1)
    const limit = Math.min(100, parseInt(req.query.limit) || 50)
    const filter = {}
    if (req.query.status) filter.status = String(req.query.status)
    if (req.query.q) {
      const q = String(req.query.q)
      filter.$or = [{ email: new RegExp(q, 'i') }, { name: new RegExp(q, 'i') }, { supabase_id: q }]
    }
    const [users, total] = await Promise.all([
      User.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      User.countDocuments(filter),
    ])
    res.json({ users, total, page, limit })
  } catch (err) { next(err) }
})

// Ban (or suspend) a user.
router.post('/admin/users/:id/ban', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const { reason, status } = req.body || {}
    const newStatus = status === 'suspended' ? 'suspended' : 'banned'
    const user = await User.findOneAndUpdate(
      { supabase_id: req.params.id },
      {
        status: newStatus,
        ban_reason: (reason || 'Violated usage policy').toString().slice(0, 500),
        banned_at: new Date(),
        banned_by: req.user.id,
      },
      { new: true },
    )
    if (!user) return res.status(404).json({ error: 'User not found' })

    // Revoke all active sessions immediately via Supabase admin.
    try { await supabase.auth.admin.signOut(req.params.id) } catch { /* best effort */ }

    res.json({ success: true, user })
  } catch (err) { next(err) }
})

// Lift a ban.
router.post('/admin/users/:id/unban', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const user = await User.findOneAndUpdate(
      { supabase_id: req.params.id },
      { status: 'active', ban_reason: '', banned_at: null, banned_by: '' },
      { new: true },
    )
    if (!user) return res.status(404).json({ error: 'User not found' })
    res.json({ success: true, user })
  } catch (err) { next(err) }
})

// Add a moderation flag/strike. Three high-severity strikes auto-ban.
router.post('/admin/users/:id/flag', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const { reason, severity = 'low', meta } = req.body || {}
    const user = await User.findOne({ supabase_id: req.params.id })
    if (!user) return res.status(404).json({ error: 'User not found' })

    user.flags.push({ reason: (reason || 'flag').toString().slice(0, 300), severity, meta })
    const weight = severity === 'high' ? 3 : severity === 'medium' ? 2 : 1
    user.strikes = (user.strikes || 0) + weight

    if (user.strikes >= 5 && user.status === 'active') {
      user.status = 'banned'
      user.ban_reason = 'Automatic ban: repeated policy violations'
      user.banned_at = new Date()
      user.banned_by = 'system'
      try { await supabase.auth.admin.signOut(req.params.id) } catch { /* best effort */ }
    }

    await user.save()
    res.json({ success: true, user })
  } catch (err) { next(err) }
})

// ── Set plan for a user (admin only) ──────────────────────────────────────────
router.post('/admin/users/:id/set-plan', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const { plan } = req.body || {}
    const validPlans = ['free', 'pro', 'max', 'enterprise']
    if (!validPlans.includes(plan)) {
      return res.status(400).json({ error: `Invalid plan. Must be one of: ${validPlans.join(', ')}` })
    }

    // Update in MongoDB
    const user = await User.findOneAndUpdate(
      { supabase_id: req.params.id },
      { plan },
      { new: true, upsert: true }
    )

    // Also update in Supabase user_metadata for JWT sync
    try {
      await supabase.auth.admin.updateUserById(req.params.id, {
        user_metadata: { plan_tier: plan }
      })
    } catch (e) {
      console.error('[SetPlan] Supabase metadata update failed:', e.message)
    }

    // Clear plan cache so it takes effect immediately
    // (planCache is in auth.js middleware — it self-expires in 60s)
    res.json({ success: true, user_id: req.params.id, plan, user })
  } catch (err) { next(err) }
})

// ── Bulk set plan by email (admin only) ──────────────────────────────────────
router.post('/admin/set-plan-by-email', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const { email, plan } = req.body || {}
    if (!email || !plan) return res.status(400).json({ error: 'email and plan required' })

    const validPlans = ['free', 'pro', 'max', 'enterprise']
    if (!validPlans.includes(plan)) {
      return res.status(400).json({ error: `Invalid plan. Valid: ${validPlans.join(', ')}` })
    }

    // Find Supabase user by email
    const { data: { users: sbUsers }, error } = await supabase.auth.admin.listUsers()
    if (error) return res.status(500).json({ error: error.message })

    const sbUser = sbUsers?.find(u => u.email?.toLowerCase() === email.toLowerCase())
    if (!sbUser) return res.status(404).json({ error: `User not found: ${email}` })

    // Update MongoDB
    await User.findOneAndUpdate(
      { supabase_id: sbUser.id },
      { plan, email: sbUser.email },
      { upsert: true, new: true }
    )

    // Update Supabase metadata
    await supabase.auth.admin.updateUserById(sbUser.id, {
      user_metadata: { plan_tier: plan }
    })

    res.json({ success: true, email, plan, user_id: sbUser.id })
  } catch (err) { next(err) }
})

export default router
