import { Router } from 'express'
import { APINEX_MODELS, APINEX_SUBSCRIPTION_MODELS, apinexId } from '../services/llm/apinex.js'
import { hasKeys } from '../services/llm/keyPool.js'
import { publicBrowserModels } from '../services/llm/browserProviders.js'

import { automaticStatus } from '../services/llm/providerCanary.js'

const router = Router()

const ALL_MODELS = [
  { id: 'madhav', name: 'Madhav', provider: 'Codeva', free: false, tier: 'reasoning', description: 'Analysis and research' },
  { id: 'council', name: 'Council Mode', provider: 'Cybermind Infrastructure', free: false, description: 'Multi-Agent Synthesis Engine' },
  { id: 'brahma-v1', name: 'Brahma V1', provider: 'CodeVaa Local', free: true, localOnly: true, description: 'Local vision and coding model fine-tuned by the CodeVaa team' }
]

const catalog = () => [
  ...ALL_MODELS,
  ...publicBrowserModels(),
  ...(hasKeys('apinex') ? APINEX_MODELS.map(id => ({
    id: apinexId(id),
    name: id.slice(5),
    provider: 'APINEX',
    free: !APINEX_SUBSCRIPTION_MODELS.has(id),
    requiresSubscription: APINEX_SUBSCRIPTION_MODELS.has(id),
    description: 'APINex server-side model route',
  })) : []),
]

router.get('/', (req, res) => {
  const models = catalog()
  const automatic = models.filter(model => model.automatic).map(model => model.id)
  res.set('Cache-Control', 'no-store')
  res.json({ models, routing: { defaultModel: automatic[0] || null, automatic, status: automaticStatus(automatic.length) } })
})

router.get('/:id', (req, res) => {
  const requested = req.params.id
  const model = catalog().find(m => m.id === requested)
  if (!model) return res.status(404).json({ error: 'Model not found' })
  res.json(model)
})

export default router
