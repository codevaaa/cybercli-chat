import { responseLanguage } from '../lib/responseLanguage.js'
import { Router } from 'express'
import { requireAuth } from '../middleware/auth.js'
import UserSettings from '../models/UserSettings.js'

const router = Router()

// Get user settings (or create defaults if none exist)
router.get('/', requireAuth, async (req, res) => {
  try {
    const settings = await UserSettings.findOneAndUpdate(
      { user_id: req.user.id },
      { $setOnInsert: { user_id: req.user.id } },
      { returnDocument: 'after', upsert: true, timestamps: false }
    )
    res.json(settings)
  } catch (error) {
    if (error.name === 'ValidationError') return res.status(400).json({ error: 'Invalid setting value.' })
    res.status(500).json({ error: 'Settings are unavailable.' })
  }
})

// Update user settings
router.patch('/', requireAuth, async (req, res) => {
  try {
    const patch = req.body
    const fields = Object.keys(patch || {})
    if (!fields.length || fields.some(key => {
      if (['user_id','_id','__v','createdAt','updatedAt','two_factor'].includes(key)) return true
      const type = UserSettings.schema.paths[key]?.instance
      const value = patch[key]
      if (key === 'narad_name') return typeof value !== 'string' || !value.trim() || value.length > 32
      if (key === 'narad_reminders') return !Array.isArray(value) || value.length > 12 || value.some(row=>{
        if (typeof row !== 'string' || row.length>190) return true
        const [at,...rest]=row.split('|')
        return !/^\d{13}$/.test(at) || !rest.join('|').trim() || rest.join('|').length>160
      })
      if (key === 'language') return !responseLanguage(value)
      if (key === 'memories') return !Array.isArray(value) || value.length > 200 || value.some(item => typeof item !== 'string' || item.length > 2048)
      if (type === 'String') return typeof value !== 'string'
      if (type === 'Boolean') return typeof value !== 'boolean'
      if (type === 'Number') return !Number.isFinite(value)
      return true
    })) return res.status(400).json({ error: 'Invalid setting or value.' })
    const settings = await UserSettings.findOneAndUpdate(
      { user_id: req.user.id },
      { $set: patch },
      { returnDocument: 'after', upsert: true, runValidators: true }
    )
    res.json(settings)
  } catch (error) {
    if (error.name === 'ValidationError') return res.status(400).json({ error: 'Invalid setting value.' })
    res.status(500).json({ error: 'Settings are unavailable.' })
  }
})

export default router
