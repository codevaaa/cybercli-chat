import { Router } from 'express'
import { automaticBrowserModels } from '../services/llm/browserProviders.js'
import { publicModels, publicId } from '../services/llm/publicModels.js'
import { automaticStatus } from '../services/llm/providerCanary.js'

const router = Router()

router.get('/', (req, res) => {
  const models = publicModels
  const automatic = automaticBrowserModels().length ? ['auto'] : []
  res.set('Cache-Control', 'no-store')
  res.json({ models, routing: { defaultModel: automatic[0] || null, automatic, status: automaticStatus(automatic.length) } })
})

router.get('/:id', (req, res) => {
  const requested = publicId(req.params.id)
  const model = publicModels.find(m => m.id === requested)
  if (!model) return res.status(404).json({ error: 'Model not found' })
  res.json(model)
})

export default router
