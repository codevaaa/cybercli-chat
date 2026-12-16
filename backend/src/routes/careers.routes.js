import { createHash } from 'node:crypto'
import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import mongoose from 'mongoose'
import { z } from 'zod'

const router = Router()
const slug = z.string().max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
const opening = z.strictObject({
  slug: slug.refine(value => value !== 'general'),
  title: z.string().trim().min(2).max(90),
  location: z.string().trim().min(2).max(100),
  type: z.string().trim().min(2).max(60),
  description: z.string().trim().min(20).max(3000),
})
const openingList = z.array(opening).max(100).refine(
  roles => new Set(roles.map(role => role.slug)).size === roles.length
)
const general = {
  slug: 'general',
  title: 'General interest',
  description: 'Tell us where you would like to contribute and describe something you built or improved. This is an expression of interest for future opportunities.',
}

function getRoles() {
  const published = openingList.parse(JSON.parse(process.env.CAREERS_OPENINGS_JSON || '[]'))
  return [...published, general]
}

const application = z.strictObject({
  role: slug,
  name: z.string().trim().min(1).max(100).regex(/^[^\r\n]+$/),
  email: z.string().trim().max(254).email().toLowerCase(),
  portfolio: z.string().trim().max(512).refine(value => {
    if (!value) return true
    try {
      const url = new URL(value)
      return url.protocol === 'https:' && !url.username && !url.password
    } catch { return false }
  }).optional(),
  note: z.string().trim().min(30).max(2000),
  consent: z.literal(true),
})

const schema = new mongoose.Schema({
  _id: String,
  role: String, name: String, email: String, portfolio: String,
  note: String, consent: Boolean, submittedAt: Date,
}, { bufferCommands: false, versionKey: false })
schema.index({ submittedAt: -1, _id: -1 })
const Application = mongoose.models.CareerApplication || mongoose.model('CareerApplication', schema)

router.get('/', (_req, res) => {
  try {
    return res.json({ roles: getRoles() })
  } catch {
    return res.status(503).json({ error: 'Role listings are temporarily unavailable.' })
  }
})

const limit = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Please wait 15 minutes before submitting again.' },
})

router.post('/', limit, async (req, res) => {
  if (!req.is('application/json')) return res.status(415).json({ error: 'Send a JSON application.' })
  const parsed = application.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Check your contact details, HTTPS link, statement and consent.' })
  const data = parsed.data
  try {
    if (!getRoles().some(role => role.slug === data.role)) {
      return res.status(410).json({ error: 'This role is no longer open.' })
    }
    // An identical retry cannot create or overwrite a previous submission.
    const _id = createHash('sha256').update(JSON.stringify([data.role, data.email])).digest('hex')
    await Application.create({ ...data, _id, submittedAt: new Date() })
  } catch (err) {
    // Return the same receipt for duplicates so the endpoint cannot reveal who applied.
    if (err.code !== 11000 || !err.keyPattern?._id) {
      return res.status(503).json({ error: 'Applications are temporarily unavailable. Please retry later.' })
    }
  }
  return res.status(200).json({ received: true })
})

// Mounted only under the authenticated admin routes. Omit internal document IDs.
export async function listApplications(req, res) {
  res.set('Cache-Control', 'private, no-store')
  const page = Number(req.query.page ?? 1)
  if (!Number.isInteger(page) || page < 1 || page > 10000) {
    return res.status(400).json({ error: 'Invalid page.' })
  }
  try {
    const rows = await Application.find({}, { _id: 0 }).sort({ submittedAt: -1, _id: -1 })
      .skip((page - 1) * 25).limit(26).lean()
    return res.json({ page, applications: rows.slice(0, 25), hasMore: rows.length > 25 })
  } catch {
    return res.status(503).json({ error: 'Applications are temporarily unavailable.' })
  }
}

export default router
