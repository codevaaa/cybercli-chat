import { verifyJWT } from '../config/supabase.js'
import supabase from '../config/supabase.js'
import ApiKey from '../models/ApiKey.js'
import CLISession from '../models/CLISession.js'
import User from '../models/User.js'
import { checkDeviceSession } from '../services/auth/codicSession.js'

// Short-lived in-memory cache of user_id -> plan to avoid a Supabase lookup on
// every API-key request. Entries expire after 60s so plan upgrades take effect
// quickly without hammering the auth DB under load.
const planCache = new Map()
const PLAN_TTL_MS = 60_000

// API keys created by ApiKey.generate use sk-codeva-. Keep accepting the
// earlier sk_cyber_ prefix so keys created before the format change still work.
const API_KEY_PREFIXES = ['sk-codeva-', 'sk_cyber_']
const isApiKeyToken = (token) => typeof token === 'string' && API_KEY_PREFIXES.some(prefix => token.startsWith(prefix))

export async function activeApiKey(token) {
  if (!isApiKeyToken(token) || token.length > 1024) return null
  const key = await ApiKey.findOne({ key_hash: ApiKey.hashKey(token), is_active: true })
  if (key?.expires_at && !(new Date(key.expires_at) > new Date())) return null
  return key
}

// Short-lived cache of user_id -> ban status, so the global ban gate doesn't
// hit MongoDB on every request. A freshly banned user is locked out within 30s.
const banCache = new Map()
const BAN_TTL_MS = 30_000
// A request passes through optional auth before a protected router. Cache
// only identities resolved by this middleware, never an arbitrary req.user.
const verifiedRequests = new WeakMap()
const reuseIdentity = req => {
  const verified = verifiedRequests.get(req)
  if (!verified || verified.authorization !== req.headers.authorization) return false
  req.user = verified.user
  return true
}

export async function resolveUserPlan(userId) {
  if (!userId) return 'free'
  const cached = planCache.get(userId)
  if (cached && Date.now() - cached.at < PLAN_TTL_MS) return cached.plan
  let plan = 'free'
  try {
    const { data } = await supabase.from('users').select('plan').eq('id', userId).single()
    if (data?.plan) plan = String(data.plan).toLowerCase()
  } catch {
    // Network/DB hiccup — fall back to free; cache briefly to avoid a storm.
  }
  planCache.set(userId, { plan, at: Date.now() })
  return plan
}

/**
 * Returns true if the user is banned/suspended in our registry.
 * Fails OPEN (returns false) on DB errors so an outage never locks everyone out,
 * but a definitive banned record is always enforced.
 */
export async function isUserBanned(userId) {
  if (!userId) return false
  const cached = banCache.get(userId)
  if (cached && Date.now() - cached.at < BAN_TTL_MS) return cached.banned
  let banned = false
  try {
    const doc = await User.findOne({ supabase_id: userId }).select('status').lean()
    banned = doc ? (doc.status === 'banned' || doc.status === 'suspended') : false
  } catch {
    banned = false
  }
  banCache.set(userId, { banned, at: Date.now() })
  return banned
}

export const requireAuth = async (req, res, next) => {
  if (reuseIdentity(req)) return next()
  const authHeader = req.headers.authorization

  if (!authHeader) {
    return res.status(401).json({ error: 'Missing authorization header' })
  }

  // Check if it's a Codeva API key
  let token = authHeader
  if (authHeader.startsWith('Bearer ')) {
    token = authHeader.split(' ')[1]
  }

  if (isApiKeyToken(token)) {
    try {
      const apiKeyDoc = await activeApiKey(token)
      if (!apiKeyDoc) {
        return res.status(401).json({ error: 'Invalid or deactivated API key' })
      }
      // Update last used time + usage count asynchronously
      ApiKey.updateOne(
        { _id: apiKeyDoc._id },
        { $set: { last_used_at: new Date() }, $inc: { usage_count: 1 } },
      ).catch(() => console.warn('API key usage could not be updated.'))

      // Resolve the user's REAL plan (cached) so model access is plan-gated,
      // not hardcoded. API-key users get exactly what their subscription allows.
      const plan = await resolveUserPlan(apiKeyDoc.user_id)

      // Global ban gate also applies to API-key access.
      if (await isUserBanned(apiKeyDoc.user_id)) {
        return res.status(403).json({ error: 'Account suspended', banned: true })
      }

      req.user = {
        id: apiKeyDoc.user_id,
        email: `api-user-${apiKeyDoc.user_id.substring(0, 8)}@codeva.local`,
        plan,
        viaApiKey: true,
      }
      return next()
    } catch (err) {
      return next(err)
    }
  }

  // Fallback to Supabase JWT verification
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Invalid authorization header format' })
  }

  const { user, error, unavailable } = await verifyJWT(token)
  if (unavailable) return res.status(503).json({ error: 'The account sign-in service is temporarily unavailable. Please try again shortly.', code: 'AUTH_PROJECT_UNAVAILABLE' })

  if (error || !user) {
    return res.status(401).json({ error: 'Invalid or expired token' })
  }

  // Global ban gate — a suspended account cannot use the API at all.
  if (!await checkDeviceSession(token, user.id, res)) return
  if (await isUserBanned(user.id)) {
    return res.status(403).json({ error: 'Account suspended', banned: true })
  }

  // Prefer the authoritative plan from the users table; fall back to JWT metadata.
  const dbPlan = await resolveUserPlan(user.id)
  req.user = {
    id: user.id,
    email: user.email,
    plan: dbPlan || user.user_metadata?.plan_tier || 'free',
    auth_profile: { name: user.user_metadata?.full_name || user.user_metadata?.name || '', avatar_url: user.user_metadata?.avatar_url || '', provider: user.app_metadata?.provider || 'email' },
  }

  next()
}

export const optionalAuth = async (req, res, next) => {
  if (reuseIdentity(req)) return next()
  const authHeader = req.headers.authorization

  if (!authHeader) {
    return next()
  }

  let token = authHeader
  if (authHeader.startsWith('Bearer ')) {
    token = authHeader.split(' ')[1]
  }

  if (isApiKeyToken(token)) {
    try {
      const apiKeyDoc = await activeApiKey(token)
      if (apiKeyDoc) {
        if (await isUserBanned(apiKeyDoc.user_id)) return res.status(403).json({ error: 'Account suspended', banned: true })
        ApiKey.updateOne(
          { _id: apiKeyDoc._id },
          { $set: { last_used_at: new Date() }, $inc: { usage_count: 1 } },
        ).catch(() => console.warn('API key usage could not be updated.'))
        const userPlan = await resolveUserPlan(apiKeyDoc.user_id)
        req.user = {
          id: apiKeyDoc.user_id,
          email: `api-user-${apiKeyDoc.user_id.substring(0, 8)}@codeva.local`,
          plan: userPlan || 'free',
          viaApiKey: true,
        }
        verifiedRequests.set(req, { authorization: authHeader, user: req.user })
      }
    } catch (err) {
      // Ignore errors for optional authentication
    }
    return next()
  }

  // Fallback to Supabase JWT
  if (authHeader.startsWith('Bearer ')) {
    const { user, unavailable } = await verifyJWT(token)
    if (unavailable) return res.status(503).json({ error: 'The account sign-in service is temporarily unavailable. Please try again shortly.', code: 'AUTH_PROJECT_UNAVAILABLE' })
    if (user) {
      if (!await checkDeviceSession(token, user.id, res)) return
      if (await isUserBanned(user.id)) return res.status(403).json({ error: 'Account suspended', banned: true })
      req.user = {
        id: user.id,
        email: user.email,
        plan: await resolveUserPlan(user.id),
        auth_profile: { name: user.user_metadata?.full_name || user.user_metadata?.name || '', avatar_url: user.user_metadata?.avatar_url || '', provider: user.app_metadata?.provider || 'email' },
      }
      verifiedRequests.set(req, { authorization: authHeader, user: req.user })
    }
  }

  next()
}

// CLI Session Authentication
export const authenticateCLI = (req, res, next) => authenticateSession(req, res, next).catch(next)

async function authenticateSession(req, res, next) {
  const authHeader = req.headers.authorization
  const sessionHeader = req.headers['x-cli-session']

  if (!authHeader || !sessionHeader) {
    return res.status(401).json({ 
      error: 'Missing authorization or session header',
      hint: 'Include Authorization: Bearer <api_key> and X-CLI-Session: <session_id>'
    })
  }

  // Extract API key
  let apiKey = authHeader
  if (authHeader.startsWith('Bearer ')) {
    apiKey = authHeader.split(' ')[1]
  }

  // Validate API key
  if (!isApiKeyToken(apiKey)) {
    return res.status(401).json({ error: 'Invalid API key format' })
  }

  const apiKeyDoc = await activeApiKey(apiKey)
  if (!apiKeyDoc) {
    return res.status(401).json({ error: 'Invalid or revoked API key' })
  }
  if (await isUserBanned(apiKeyDoc.user_id)) return res.status(403).json({ error: 'Account suspended', banned: true })

  // Validate session
  const session = await CLISession.findOne({
    session_id: sessionHeader,
    user_id: apiKeyDoc.user_id,
    api_key_id: apiKeyDoc._id,
    expires_at: { $gt: new Date() },
    status: { $in: ['active', 'idle'] }
  })

  if (!session) {
    return res.status(401).json({ 
      error: 'Invalid or expired session',
      hint: 'Authenticate first with POST /api/v1/cli/auth'
    })
  }

  // Update last activity
  session.last_activity_at = new Date()
  await session.save()

  // Attach to request
  req.apiKey = apiKeyDoc
  req.session = session
  req.user = {
    id: apiKeyDoc.user_id,
    plan: await resolveUserPlan(apiKeyDoc.user_id)
  }

  next()
}
