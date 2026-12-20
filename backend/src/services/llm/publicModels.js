import { getPlan } from '../../config/plans.js'

export const publicModels = [
  ['Abhimanyu', 'balanced', 'General chat and writing'],
  ['Arjun', 'fast', 'Quick questions and short summaries'],
  ['Ravan', 'reasoning', 'Coding and debugging'],
  ['Madhav', 'reasoning', 'Analysis and research'],
  ['Yudhishthir', 'reasoning', 'Careful review and fact checking'],
  ['Chanakya', 'reasoning', 'Strategy and complex planning'],
].map(([name, tier, description]) => ({
  id: 'codeva/' + name.toLowerCase(), name, tier, description,
  provider: 'Codeva', free: tier !== 'reasoning',
}))

export const autoMode = { id: 'auto', name: 'Auto', description: 'Automatic routing', tier: 'fast' }

export function publicId(value) {
  if (value == null || value === '' || value === 'auto') return 'auto'
  if (typeof value !== 'string') return null
  const name = value.toLowerCase().replace(/^codeva\//, '').replace(/^codeva-([a-z]+)-v1$/, '$1')
  return publicModels.find(item => item.id === 'codeva/' + name)?.id ?? null
}

// Check the public entitlement before resolving the private deployment target.
// A paid alias stays paid even when its underlying route changes.
export function modelProblem(value, planName, { council = false } = {}) {
  const plan = getPlan(planName)
  if (council && ['council', 'panchayat', 'codeva/panchayat'].includes(value)) {
    return plan.features.council ? null : { status: 403, error: 'Council requires a paid Codeva plan.' }
  }
  const id = publicId(value)
  if (!id) return { status: 400, error: 'Choose a Codeva model from the catalog.' }
  if (id === 'auto') return null
  const model = publicModels.find(item => item.id === id)
  return plan.allowedTiers.includes(model.tier) ? null : { status: 403, error: 'This model requires a paid Codeva plan.' }
}

export function publicMessage(message) {
  const raw = message.toObject?.() ?? message
  const { provider, model, councilResponses, ...fields } = raw
  return {
    ...fields, model: model === 'council' ? model : publicId(model) || 'auto',
    ...(councilResponses?.length ? { councilResponses: councilResponses.map(({content}, i) =>
      ({ content, label: 'Reviewer ' + (i + 1) })) } : {}),
  }
}
