import { browserProviders } from './browserProviders.js'
import * as keys from './keyPool.js'
import { automaticWithheld } from './providerCanary.js'

export const modelAliases = {
  ravan: 'opencode/default',
  abhimanyu: 'seek100/default',
  madhav: 'freemodel/default',
  yudhishthir: 'aihubmix/default',
  arjun: 'llm7/default',
  chanakya: 'apinex/default',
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
  if (explicit) {
    const route = available.find(item => item.id === explicit)
    if (!route) return 'codeva/unavailable'
    // Replace slow free Crow chat routes at selection time. Choose only one
    // upstream per turn, never retry a billable request or override paid aliases.
    if (route.provider === 'crowllm' && route.tier === 'free' &&
        (name === 'arjun' || name === 'abhimanyu') && process.env.CODEVA_FAST_FREE !== 'false') {
      if (name === 'abhimanyu' && available.some(r => r.id === 'seek100/default' && r.automatic)) {
        return 'seek100/default'
      }
      if (keys.hasKeys('groq') && keys.getPoolStats().groq?.available) {
        return name === 'arjun' ? 'groq/llama-3.1-8b' : 'groq/llama-3.3-70b'
      }
    }
    return route.id
  }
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
