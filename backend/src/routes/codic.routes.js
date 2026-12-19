import { Router } from 'express'
import directUsage from './codicDirectUsage.js'
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import rateLimit from 'express-rate-limit'
import CodicDevice from '../models/CodicDevice.js'
import CodicAuthHandoff from '../models/CodicAuthHandoff.js'
import User from '../models/User.js'
import { bindDevice, denyDeviceSession, isRevokedSession, verifiedSessionId } from '../services/auth/codicSession.js'
import { rotateCodicProviderSession } from '../services/auth/codicProvider.js'
import UsageAnalytics from '../models/UsageAnalytics.js'
import { requireAuth } from '../middleware/auth.js'
import { serveTurn, codicTurnLimiter } from '../services/coder/chatTurn.js'
import { getPlan } from '../config/plans.js'
import { CodicRateLimitStore } from '../services/CodicRateLimitStore.js'
import { getCoderCatalog as getModelCatalog } from '../services/coder/turnCore.js'

const router = Router()

const codicHandoffIssueLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyGenerator: req => String(req.user.id),
  store: new CodicRateLimitStore({ prefix: 'codic-handoff-issue' }),
  passOnStoreError: false,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many Codic sign-in attempts. Please wait before trying again.',
    code: 'CODIC_HANDOFF_RATE_LIMITED',
  },
})
const codicHandoffRedeemLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  store: new CodicRateLimitStore({ prefix: 'codic-handoff-redeem' }),
  passOnStoreError: false,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many Codic sign-in handoff attempts. Please wait before trying again.',
    code: 'CODIC_HANDOFF_RATE_LIMITED',
  },
})



const deviceSchema = z.object({
  deviceId: z.string().uuid(),
  platform: z.enum(['macos', 'windows', 'linux']),
  appVersion: z.string().trim().min(1).max(40).regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/),
  displayName: z.string().trim().max(80).optional().default(''),
}).strict()

const handoffIssueSchema = z.object({
  challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  // Supabase owns the refresh-token format and does not promise a fixed
  // minimum length. Require a nonblank bounded string; redemption validates it.
  refreshToken: z.string().trim().min(1).max(8_192),
}).strict()

const handoffRedeemSchema = z.object({
  ticket: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  verifier: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  device: deviceSchema.optional(),
}).strict()

const codicHandoffKey = () => {
  const encoded = process.env.CODEVA_CODIC_HANDOFF_KEY || ''
  if (!encoded) {
    const serverSecret = process.env.SUPABASE_SERVICE_KEY || ''
    if (serverSecret.length < 32) throw new Error('Codic sign-in handoff encryption is not configured.')
    return createHmac('sha256', serverSecret).update('codeva:codic:auth-handoff:v1').digest()
  }
  if (!/^[A-Za-z0-9+/]{43}=$/.test(encoded)) throw new Error('Codic sign-in handoff encryption is not configured.')
  const key = Buffer.from(encoded, 'base64')
  if (key.length !== 32 || key.toString('base64') !== encoded) throw new Error('Codic sign-in handoff encryption is not configured.')
  return key
}

const encryptHandoffSession = (session, key) => {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(session), 'utf8'), cipher.final()])
  return [iv, cipher.getAuthTag(), encrypted].map(value => value.toString('base64url')).join('.')
}

const decryptHandoffSession = (payload, key) => {
  const [ivText, tagText, encryptedText, extra] = String(payload || '').split('.')
  if (!ivText || !tagText || !encryptedText || extra) throw new Error('Invalid handoff payload.')
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivText, 'base64url'))
  decipher.setAuthTag(Buffer.from(tagText, 'base64url'))
  const decrypted = Buffer.concat([decipher.update(Buffer.from(encryptedText, 'base64url')), decipher.final()]).toString('utf8')
  return JSON.parse(decrypted)
}

const sha256Hex = value => createHash('sha256').update(value).digest('hex')

const refreshPrefix = 'codic1.'
const refreshKey = () => createHmac('sha256', codicHandoffKey()).update('codic:device-refresh:v1').digest()
const sealRefresh = (binding, token) => refreshPrefix + encryptHandoffSession({ ...binding, token }, refreshKey())
const refreshSchema = z.object({
  device: deviceSchema,
  refresh_token: z.string().min(1).max(16_384).regex(/^\S+$/),
}).strict()

router.post('/session/refresh', rateLimit({
  windowMs: 60_000, max: 30, standardHeaders: true, legacyHeaders: false,
  store: new CodicRateLimitStore({ prefix: 'codic-refresh' }), passOnStoreError: false,
}), async (req, res) => {
  res.set('Cache-Control', 'no-store')
  const parsed = refreshSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'A Codic device and refresh credential are required.' })
  const { device, refresh_token: credential } = parsed.data
  const { deviceId } = device
  try {
    const key = refreshKey()
    let grant
    if (credential.startsWith(refreshPrefix)) {
      try { grant = decryptHandoffSession(credential.slice(refreshPrefix.length), key) }
      catch { return denyDeviceSession(res) }
      if (grant.device_id !== deviceId || !await CodicDevice.exists({
        user_id: grant.user_id, device_id: deviceId, active_session: grant.active_session, revoked_at: null,
      })) return denyDeviceSession(res)
    }
    const session = await rotateCodicProviderSession(grant ? grant.token : credential)
    if (!session) return denyDeviceSession(res)
    const userId = session.user?.id
    const sessionId = verifiedSessionId(session.access_token, userId)
    if (!userId || !sessionId || !session.refresh_token || !Number.isSafeInteger(session.expires_in) || session.expires_in <= 0) {
      throw new Error('Incomplete session.')
    }
    if (grant && (grant.user_id !== userId || grant.active_session !== sessionId)) return denyDeviceSession(res)
    const account = await User.findOne({ supabase_id: userId }).select('status').lean()
    if (!account || ['banned', 'suspended'].includes(account.status)) return denyDeviceSession(res)
    // Older installs send their existing provider token once. The provider
    // authenticates its owner and session before any migration can occur.
    // Repeat the active-session guard after the network call to catch removals.
    if (!await bindDevice(userId, sessionId, device)) return denyDeviceSession(res)
    const binding = { user_id: userId, device_id: deviceId, active_session: sessionId }
    return res.json({
      access_token: session.access_token, refresh_token: sealRefresh(binding, session.refresh_token),
      expires_in: session.expires_in, user: { id: userId },
    })
  } catch {
    return res.status(503).json({ error: 'Could not renew this Codic session. Try again shortly.' })
  }
})

// Public only to the extent that the opaque, one-use ticket is. The desktop
// proves possession of its verifier before these encrypted session tokens are
// released; raw Supabase credentials never travel in the deep-link URL.
router.post('/auth-handoffs/redeem', codicHandoffRedeemLimiter, async (req, res, next) => {
  const parsed = handoffRedeemSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Start sign-in again from Codic. The secure handoff is invalid.' })
  try {
    const { ticket, verifier } = parsed.data
    const ticketHash = sha256Hex(ticket)
    const record = await CodicAuthHandoff.findOne({ ticket_hash: ticketHash, expires_at: { $gt: new Date() } }).lean()
    if (!record) return res.status(410).json({ error: 'This Codic sign-in link has expired or was already used. Start sign-in again.' })
    const actualChallenge = createHash('sha256').update(verifier).digest('base64url')
    const actual = Buffer.from(actualChallenge)
    const expected = Buffer.from(record.challenge)
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return res.status(400).json({ error: 'This sign-in link belongs to another Codic request.' })
    const consumed = await CodicAuthHandoff.findOneAndDelete({ _id: record._id, ticket_hash: ticketHash, challenge: record.challenge, expires_at: { $gt: new Date() } }).lean()
    if (!consumed) return res.status(410).json({ error: 'This Codic sign-in link has already been used. Start sign-in again.' })
    const session = decryptHandoffSession(consumed.encrypted_session, codicHandoffKey())
    if (typeof session.access_token !== 'string' || typeof session.refresh_token !== 'string') throw new Error('Invalid handoff session.')
    const sessionId = verifiedSessionId(session.access_token, consumed.user_id)
    const device = parsed.data.device
    if (device) {
      if (!sessionId || !await bindDevice(consumed.user_id, sessionId, device, true)) return denyDeviceSession(res)
      session.refresh_token = sealRefresh({
        user_id: consumed.user_id, device_id: device.deviceId, active_session: sessionId,
      }, session.refresh_token)
    } else if (sessionId && await isRevokedSession(consumed.user_id, sessionId)) {
      // A previously issued legacy ticket cannot restore a removed device.
      return denyDeviceSession(res)
    }
    res.set('Cache-Control', 'no-store')
    return res.json({ session })
  } catch (error) {
    if (/handoff encryption is not configured/i.test(error.message || '')) return res.status(503).json({ error: 'Codic sign-in is temporarily unavailable. Please contact Codeva support.' })
    return next(error)
  }
})

router.use(requireAuth)
router.use('/direct-usage',directUsage)

router.post('/auth-handoffs', codicHandoffIssueLimiter, async (req, res, next) => {
  const parsed = handoffIssueSchema.safeParse(req.body)
  if (!parsed.success) {
    const invalidChallenge = parsed.error.issues.some(issue => issue.path[0] === 'challenge')
    return res.status(400).json({
      error: invalidChallenge
        ? 'The Codic sign-in challenge is invalid. Start sign-in again from Codic.'
        : 'The Codeva sign-in session is incomplete. Sign in to Codeva again, then return to Codic.',
    })
  }
  if (req.user?.viaApiKey) return res.status(403).json({ error: 'Sign in through the Codeva website to connect Codic.' })
  const accessToken = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '')?.[1]
  if (!accessToken || accessToken.length > 8_192) return res.status(401).json({ error: 'A valid Codeva website session is required.' })
  try {
    const key = codicHandoffKey()
    const ticket = randomBytes(32).toString('base64url')
    const { challenge, refreshToken } = parsed.data
    await CodicAuthHandoff.create({
      user_id: req.user.id,
      ticket_hash: sha256Hex(ticket),
      challenge,
      encrypted_session: encryptHandoffSession({ access_token: accessToken, refresh_token: refreshToken }, key),
      expires_at: new Date(Date.now() + 2 * 60_000),
    })
    res.set('Cache-Control', 'no-store')
    return res.status(201).json({ ticket, expiresIn: 120 })
  } catch (error) {
    if (/handoff encryption is not configured/i.test(error.message || '')) return res.status(503).json({ error: 'Codic sign-in is not configured on this server yet.' })
    return next(error)
  }
})

// Return only a count. Session material and ticket identifiers stay server-side.
router.route('/auth-handoffs')
  .get(async (req, res, next) => {
    if (req.user.viaApiKey) return res.sendStatus(403)
    try {
      const pending = await CodicAuthHandoff.countDocuments({ user_id: req.user.id, expires_at: { $gt: new Date() } })
      return res.set('Cache-Control','private, no-store').json({ pending })
    } catch (error) { return next(error) }
  })
  .delete(async (req, res, next) => {
    if (req.user.viaApiKey) return res.sendStatus(403)
    try {
      const result = await CodicAuthHandoff.deleteMany({ user_id: req.user.id, expires_at: { $gt: new Date() } })
      return res.set('Cache-Control','private, no-store').json({ cancelled: result.deletedCount })
    } catch (error) { return next(error) }
  })

const renameSchema = z.object({
  displayName: z.string().trim().min(1).max(80).regex(/^[^\x00-\x1f\x7f]+$/),
}).strict()
router.put('/devices/:deviceId', async (req, res, next) => {
  if (req.user.viaApiKey) return res.sendStatus(403)
  const parsed = renameSchema.safeParse(req.body)
  if (!parsed.success || !z.string().uuid().safeParse(req.params.deviceId).success) {
    return res.status(400).json({ error: 'Select a device and enter a name up to 80 characters.' })
  }
  try {
    const result = await CodicDevice.updateOne(
      { user_id: req.user.id, device_id: req.params.deviceId, revoked_at: null },
      { $set: { alias: parsed.data.displayName } }, { runValidators: true },
    )
    if (!result.matchedCount) return res.status(404).json({ error: 'Device not found.' })
    return res.set('Cache-Control', 'private, no-store').json({ displayName: parsed.data.displayName })
  } catch (error) { return next(error) }
})

router.get('/devices', async (req, res, next) => {
  if (req.user.viaApiKey) return res.sendStatus(403)
  try {
    const devices = await CodicDevice.find({ user_id: req.user.id, revoked_at: null })
      .select('device_id platform display_name alias app_version last_seen_at -_id')
      .sort({ last_seen_at: -1, device_id: 1 })
      .limit(50)
      .lean()
    return res.set('Cache-Control', 'private, no-store').json({
      devices: devices.map(({ alias, ...device }) => ({ ...device, display_name: alias || device.display_name })),
    })
  } catch (error) {
    return next(error)
  }
})

router.post('/devices', async (req, res, next) => {
  if (req.user.viaApiKey) return res.sendStatus(403)
  const parsed = deviceSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Provide a valid device ID, platform, app version, and optional display name.' })

  try {
    const sessionId = verifiedSessionId(req.headers.authorization?.split(' ')[1], req.user.id)
    if (!sessionId) return denyDeviceSession(res)
    const device = await bindDevice(req.user.id, sessionId, parsed.data)
    if (!device) return denyDeviceSession(res)
    return res.status(200).json({ device })
  } catch (error) {
    return next(error)
  }
})

router.get('/device-activity', async (req, res, next) => {
  if (req.user.viaApiKey) return res.sendStatus(403)
  try {
    const recent = await CodicDevice.find({ user_id: req.user.id })
      .select('platform alias display_name last_seen_at revoked_at -_id')
      .sort({ updated_at: -1 }).limit(50).lean()
    const activity = recent.flatMap(row => {
      const device = row.alias || row.display_name || row.platform
      const events = []
      if (row.last_seen_at) events.push({ device, kind: 'seen', at: row.last_seen_at })
      if (row.revoked_at) events.push({ device, kind: 'removed', at: row.revoked_at })
      return events
    }).sort((a,b) => b.at - a.at).slice(0, 20)
    res.set('Cache-Control', 'private, no-store').json({ activity })
  } catch (error) { next(error) }
})

router.delete('/devices', async (req, res, next) => {
  if (req.user.viaApiKey) return res.sendStatus(403)
  const current = verifiedSessionId(req.headers.authorization?.split(' ')[1], req.user.id)
  if (!current) return res.status(401).json({ error: 'Sign in again before managing other devices.' })
  try {
    const result = await CodicDevice.updateMany({
      user_id: req.user.id, revoked_at: null, active_session: { $ne: current },
    }, { $set: { revoked_at: new Date() } })
    res.set('Cache-Control', 'private, no-store').json({ removed: result.modifiedCount })
  } catch (error) { next(error) }
})

router.delete('/devices/:deviceId', async (req, res, next) => {
  if (req.user.viaApiKey) return res.sendStatus(403)
  if (!z.string().uuid().safeParse(req.params.deviceId).success) return res.status(400).json({ error: 'Provide a valid device ID.' })
  try {
    const result = await CodicDevice.updateOne(
      { user_id: req.user.id, device_id: req.params.deviceId, revoked_at: null },
      { $set: { revoked_at: new Date() } },
    )
    if (!result.matchedCount) return res.status(404).json({ error: 'Device not found.' })
    return res.json({ revoked: true, deviceId: req.params.deviceId })
  } catch (error) {
    return next(error)
  }
})

router.get('/models', async (req, res, next) => {
  const plan = getPlan(req.user?.plan)
  const models = getModelCatalog().map(model => ({
    ...model,
    locked: model.id !== 'auto' && !plan.allowedTiers.includes(model.tier),
  }))
  try {
    const analytics = await UsageAnalytics.getOrCreate(req.user.id, plan.id)
    const limit = Number(analytics?.quota?.monthly_token_limit)
    const used = Number(analytics?.quota?.tokens_used_this_month || 0)
    const finiteLimit = Number.isFinite(limit)
    return res.json({
      models,
      plan: plan.id,
      limits: {
        requestsPerHour: plan.requestsPerHour,
        monthlyTokens: {
          limit: finiteLimit ? limit : null,
          used: Number.isFinite(used) ? used : 0,
          remaining: finiteLimit ? Math.max(0, limit - used) : null,
          resetsAt: analytics?.quota?.resets_at || null,
        },
      },
    })
  } catch (error) {
    return next(error)
  }
})

router.post('/turns', codicTurnLimiter, serveTurn)

export default router
