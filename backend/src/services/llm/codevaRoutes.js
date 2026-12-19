import { browserProviders } from './browserProviders.js'
import { automaticWithheld } from './providerCanary.js'

export const modelAliases = {
  ravan: 'opencode/default',
  abhimanyu: 'seek100/default',
  madhav: 'freemodel/default',
  yudhishthir: 'aihubmix/default',
  bheem: 'unorouter/default',
  arjun: 'llm7/default',
  nakul: 'radox/default',
  sahadeva: 'gemini/default',
  chanakya: 'apinex/default',
  shiv: 'openrouter/default',
  auto: 'auto',
}

// Only explicit server routes can back an alias. Client input never selects an
// upstream URL, model or credential outside the catalog.
export function aliasName(id) {
  const name = String(id).toLowerCase().replace(/^codeva\//, '').replace(/^codeva-([a-z]+)-v1$/, '$1')
  return name !== 'auto' && Object.hasOwn(modelAliases, name) ? name : null
}

export function configuredAlias(id, routes = browserProviders()) {
  const name = aliasName(id)
  if (!name) return null
  const explicit = process.env['CODEVA_' + name.toUpperCase() + '_ROUTE']?.trim()
  const available = routes.filter(item => item.configured)
  if (explicit) return available.find(item => item.id === explicit)?.id || 'codeva/unavailable'
  const preferred = available.find(item => item.id === modelAliases[name])
  if (preferred?.automatic) return preferred.id
  const fallback = available.find(item => item.automatic)
  // A null result allows the legacy alias mapping to reselect its default.
  if (!fallback && preferred && automaticWithheld(preferred)) return 'codeva/unavailable'
  return fallback?.id || null
}

export function resolveCoderModel(id) {
  const name = aliasName(id)
  return name ? configuredAlias(id) || modelAliases[name] : id
}

export function resolveAgentModel(id) {
  const short = String(id || 'auto').toLowerCase().replace(/^codeva\//, '')
  if (short === 'panchayat') return 'council'
  if (short === 'vishwakarma') return 'huggingface/FLUX.1-schnell'
  if (short === 'ravan' && !configuredAlias(id)) return 'codeva-ravan-v1'
  return resolveCoderModel(id || 'auto')
}
