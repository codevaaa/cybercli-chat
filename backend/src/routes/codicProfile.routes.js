import { Router } from 'express'
import { PNG } from 'pngjs'
import { z } from 'zod'
import { requireAuth } from '../middleware/auth.js'
import CodicProfile from '../models/CodicProfile.js'

const router = Router()
const handle = z.string().trim().toLowerCase().regex(/^[a-z0-9_]{3,30}$/, 'Choose 3–30 letters, numbers or underscores.')
const updateSchema = z.object({
  name: z.string().trim().min(1, 'Enter your name.').max(64, 'Names can contain up to 64 characters.')
    .regex(/^[^\p{Cc}\u202a-\u202e\u2066-\u2069]+$/u, 'Enter a name without control characters.'),
  username: handle,
  avatar: z.string().max(65536, 'Choose a smaller profile photo.'),
  isPublic: z.boolean(),
  revision: z.number().int().nonnegative(),
}).strict()

// Normalize the fixed-size preview sent by the client. Only decoded pixels survive.
function normalizeAvatar(value) {
  if (!value) return ''
  const prefix = 'data:image/png;base64,'
  if (!value.startsWith(prefix)) return null
  const raw = value.slice(prefix.length)
  const png = Buffer.from(raw, 'base64')
  if (png.length < 33 || png.toString('base64') !== raw || png.toString('ascii',12,16) !== 'IHDR'
      || png.readUInt32BE(16) !== 96 || png.readUInt32BE(20) !== 96 || png[24] !== 8 || png[28] !== 0) return null
  try {
    const image = PNG.sync.read(png)
    if (image.width !== 96 || image.height !== 96) return null
    return prefix + PNG.sync.write({ width: 96, height: 96, data: image.data }).toString('base64')
  } catch { return null }
}

const publicFields = ({ name, username, avatar }) => ({ name, username, avatar })
const ownFields = doc => doc ? { ...publicFields(doc), isPublic: doc.isPublic, revision: doc.revision }
  : { name: '', username: '', avatar: '', isPublic: false, revision: 0 }
const conflict = res => res.status(409).json({ error: 'Your profile changed on another device. Reopen the editor to refresh it.' })
function requireSession(req, res, next) {
  if (req.user?.viaApiKey) return res.status(403).json({ error: 'Sign in to manage your profile.' })
  return next()
}

router.get('/profiles/:username', async (req, res, next) => {
  const username = handle.safeParse(req.params.username)
  try {
    const profile = username.success ? await CodicProfile.findOne({ username: username.data, isPublic: true }) : null
    if (!profile) return res.status(404).json({ error: 'Profile unavailable.' })
    return res.json({ profile: publicFields(profile) })
  } catch (error) { return next(error) }
})
router.get('/profile', requireAuth, requireSession, async (req, res, next) => {
  try {
    const profile = await CodicProfile.findById(req.user.id)
    return res.json({ profile: ownFields(profile) })
  } catch (error) { return next(error) }
})
router.put('/profile', requireAuth, requireSession, async (req, res, next) => {
  const parsed = updateSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile.' })
  const { revision, ...fields } = parsed.data
  const avatar = normalizeAvatar(fields.avatar)
  if (avatar === null) return res.status(400).json({ error: 'Choose a valid 96 × 96 PNG profile photo.' })
  try {
    await CodicProfile.init()
    const profile = await CodicProfile.findOneAndUpdate(
      { _id: req.user.id, revision },
      { $set: { ...fields, avatar }, $inc: { revision: 1 } },
      { returnDocument: 'after', runValidators: true, upsert: revision === 0 },
    )
    if (!profile) return conflict(res)
    return res.json({ profile: ownFields(profile) })
  } catch (error) {
    if (error.code === 11000) {
      if (error.keyPattern?.username) return res.status(409).json({ error: 'That username is already taken.' })
      return conflict(res)
    }
    return next(error)
  }
})
export default router
