import { automaticWithheld, toolProbePassed } from './providerCanary.js'

// Fixed, server-side OpenAI-compatible provider routes. Keys and model IDs are
// selected through environment variables; no provider URL is accepted from a
// client or tenant setting.
const validModel = value => typeof value === 'string' && !value.split('/').some(part => !part || part === '.' || part === '..') && /^[\w./:@+-]{1,200}$/.test(value)
const MODEL_TIERS = new Set(['free', 'fast', 'balanced', 'reasoning', 'premium'])

// Default gateway capabilities. Additional models always require their own
// explicit tool flag. This is a routing policy, not proof of a tool call.
export const TOOL_CAPABLE_PROVIDERS = new Set([
  'seek100', 'radox', 'brahma', 'apinex', 'openrouter', 'gemini', 'groq',
  'mistral', 'cerebras', 'nvidia', 'huggingface', 'opencode', 'llm7',
  'apifreellm', 'cloudflare',
])

function configuredTier(provider, model) {
  const requested = process.env[provider.tierEnv]?.trim().toLowerCase()
  if (requested) return MODEL_TIERS.has(requested) ? requested : 'premium'
  if (provider.defaultTier === 'free' && model !== provider.defaultModel) return 'premium'
  return provider.defaultTier || 'premium'
}

function automaticRequested(provider, model, tier) {
  const configured = process.env[provider.automaticEnv]?.trim().toLowerCase()
  if (configured === 'true') return true
  if (configured === 'false') return false
  // Only the known free Seek100 default receives an opt-in default. A custom
  // model must be explicitly classified and opted in by the operator.
  return provider.defaultAutomatic === true && model === provider.defaultModel && tier === 'free'
}

const PROVIDERS = Object.freeze([
  { id: 'selora/default', provider: 'selora', name: 'Selora', envPrefix: 'SELORA', modelEnv: 'SELORA_MODEL', tierEnv: 'SELORA_TIER', automaticEnv: 'SELORA_AUTOMATIC', defaultTier: 'premium', toolsEnv: 'SELORA_SUPPORTS_TOOLS', baseURL: 'https://api.selora.lol/v1' },
  { id: 'bansos/default', provider: 'bansos', name: 'Bansos', envPrefix: 'BANSOS', modelEnv: 'BANSOS_MODEL', tierEnv: 'BANSOS_TIER', automaticEnv: 'BANSOS_AUTOMATIC', defaultTier: 'premium', toolsEnv: 'BANSOS_SUPPORTS_TOOLS', baseURL: 'https://bansos.gratis/v1' },
  { id: 'seek100/default', provider: 'seek100', name: '100milionseek', envPrefix: 'SEEK100', modelEnv: 'SEEK100_MODEL', tierEnv: 'SEEK100_TIER', automaticEnv: 'SEEK100_AUTOMATIC', toolsEnv: 'SEEK100_SUPPORTS_TOOLS', defaultTier: 'free', defaultAutomatic: true, baseURL: 'https://100milionseek.top/v1', defaultModel: 'deepseek-v4.1-flash-free' },
  { id: 'freemodel/default', provider: 'freemodel', name: 'FreeModel', envPrefix: 'FREEMODEL', modelEnv: 'FREEMODEL_MODEL', tierEnv: 'FREEMODEL_TIER', automaticEnv: 'FREEMODEL_AUTOMATIC', defaultTier: 'premium', toolsEnv: 'FREEMODEL_SUPPORTS_TOOLS', baseURL: 'https://freemodel.in/v1' },
  { id: 'crowllm/default', provider: 'crowllm', name: 'CrowLLM', envPrefix: 'CROWLLM', modelEnv: 'CROWLLM_MODEL', tierEnv: 'CROWLLM_TIER', automaticEnv: 'CROWLLM_AUTOMATIC', defaultTier: 'premium', toolsEnv: 'CROWLLM_SUPPORTS_TOOLS', baseURL: 'https://crowllm.com/v1' },
  { id: 'cantrustai/default', provider: 'cantrustai', name: 'CanTrustAI', envPrefix: 'CANTRUSTAI', modelEnv: 'CANTRUSTAI_MODEL', tierEnv: 'CANTRUSTAI_TIER', automaticEnv: 'CANTRUSTAI_AUTOMATIC', defaultTier: 'premium', toolsEnv: 'CANTRUSTAI_SUPPORTS_TOOLS', baseURL: 'https://api.cantrustai.xyz/v1' },
  { id: 'bazaarlink/default', provider: 'bazaarlink', name: 'BazaarLink', envPrefix: 'BAZAARLINK', modelEnv: 'BAZAARLINK_MODEL', tierEnv: 'BAZAARLINK_TIER', automaticEnv: 'BAZAARLINK_AUTOMATIC', defaultTier: 'premium', toolsEnv: 'BAZAARLINK_SUPPORTS_TOOLS', baseURL: 'https://api.bazaarlink.ai/v1' },
  { id: 'unorouter/default', provider: 'unorouter', name: 'UnoRouter', envPrefix: 'UNOROUTER', modelEnv: 'UNOROUTER_MODEL', tierEnv: 'UNOROUTER_TIER', automaticEnv: 'UNOROUTER_AUTOMATIC', defaultTier: 'premium', toolsEnv: 'UNOROUTER_SUPPORTS_TOOLS', baseURL: 'https://api.unorouter.com/v1' },
  { id: 'apinex/default', provider: 'apinex', name: 'APINex', envPrefix: 'APINEX', modelEnv: 'APINEX_MODEL', tierEnv: 'APINEX_TIER', automaticEnv: 'APINEX_AUTOMATIC', defaultTier: 'premium', baseURL: 'https://api.apinex.bond/v1' },
  { id: 'radox/default', provider: 'radox', name: 'Radox AI', envPrefix: 'RADOX', modelEnv: 'RADOX_MODEL', tierEnv: 'RADOX_TIER', automaticEnv: 'RADOX_AUTOMATIC', defaultTier: 'premium', baseURL: 'https://radoxai.com/v1', defaultModel: 'deepseek-v4-flash-0731' },
  { id: 'aihubmix/default', provider: 'aihubmix', name: 'AIHubMix', envPrefix: 'AIHUBMIX', modelEnv: 'AIHUBMIX_MODEL', tierEnv: 'AIHUBMIX_TIER', automaticEnv: 'AIHUBMIX_AUTOMATIC', defaultTier: 'premium', toolsEnv: 'AIHUBMIX_SUPPORTS_TOOLS', baseURL: 'https://aihubmix.com/v1' },
  { id: 'llm7/default', provider: 'llm7', name: 'LLM7', envPrefix: 'LLM7', modelEnv: 'LLM7_MODEL', tierEnv: 'LLM7_TIER', automaticEnv: 'LLM7_AUTOMATIC', defaultTier: 'premium', baseURL: 'https://api.llm7.io/v1' },
  // OpenCode Zen's free models may reject requests outside OpenCode. Configure
  // a model that the Zen account permits through its Chat Completions API.
  { id: 'opencode/default', provider: 'opencode', name: 'OpenCode Zen', envPrefix: 'OPENCODE', modelEnv: 'OPENCODE_MODEL', tierEnv: 'OPENCODE_TIER', automaticEnv: 'OPENCODE_AUTOMATIC', defaultTier: 'premium', baseURL: 'https://opencode.ai/zen/v1' },
  { id: 'gemini/default', provider: 'gemini', name: 'Google Gemini', envPrefix: 'GEMINI', modelEnv: 'GEMINI_MODEL', tierEnv: 'GEMINI_TIER', automaticEnv: 'GEMINI_AUTOMATIC', defaultTier: 'premium', baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai' },
  { id: 'openrouter/default', provider: 'openrouter', name: 'OpenRouter', envPrefix: 'OPENROUTER', modelEnv: 'OPENROUTER_MODEL', tierEnv: 'OPENROUTER_TIER', automaticEnv: 'OPENROUTER_AUTOMATIC', defaultTier: 'premium', baseURL: 'https://openrouter.ai/api/v1' },
  { id: 'groq/default', provider: 'groq', name: 'Groq', envPrefix: 'GROQ', modelEnv: 'GROQ_MODEL', tierEnv: 'GROQ_TIER', automaticEnv: 'GROQ_AUTOMATIC', defaultTier: 'premium', baseURL: 'https://api.groq.com/openai/v1' },
])

// Read only credential presence. Values remain exclusively in the key pool.
function configuredPrefixes() {
  const prefixes = new Set()
  for (const key of Object.keys(process.env)) {
    const match = /^([A-Z0-9_]+)_API_KEY(?:[1-9]|[1-4][0-9]|50)?$/.exec(key)
    if (match && process.env[key]?.trim()) prefixes.add(match[1])
  }
  return prefixes
}

// Additional IDs are namespaced to prevent shadowing gateway routes. Extra models
// are manual, premium by default, even on a provider with an automatic free default.
export function browserProviders({ forCanary = false } = {}) {
  const keys = configuredPrefixes()
  const routes = PROVIDERS.flatMap(provider => {
    const model = process.env[provider.modelEnv]?.trim() || provider.defaultModel || ''
    const tier = configuredTier(provider, model)
    const keyed = keys.has(provider.envPrefix)
    const configured = keyed && validModel(model)
    const supportsTools = toolProbePassed({ id: provider.id, model }) || provider.supportsTools === true || Boolean(provider.toolsEnv && process.env[provider.toolsEnv]?.trim().toLowerCase() === 'true')
    const primary = { ...provider, model, tier, supportsTools, configured,
      automatic: configured && tier === 'free' && automaticRequested(provider, model, tier) }
    if (!keyed) return [primary]
    const extra = new Map()
    for (const entry of (process.env[provider.envPrefix + '_MODELS'] || '').split(',')) {
      const [id, level = 'premium', capability, ...unknown] = entry.split('|').map(p => p.trim())
      if (provider.provider.length + 12 + id.length > 160 || !validModel(id) || id === model || !MODEL_TIERS.has(level) || extra.has(id) ||
          (capability && capability !== 'tools') || unknown.length) continue
      extra.set(id, { ...provider, id: provider.provider + '/configured/' + id,
        model: id, tier: level, configured: true, automatic: false, supportsTools: capability === 'tools' })
      if (extra.size === 30) break
    }
    return [primary, ...extra.values()]
  })
  // A duplicate ID must not silently inherit a weaker entitlement.
  for (const entry of routes) {
    if (entry.automatic && (providerModelTier(entry.model, routes) !== 'balanced' || (!forCanary && automaticWithheld(entry)))) entry.automatic = false
  }
  return routes
}

export const providerDefinitions = () => PROVIDERS.map(({ id, provider, name, baseURL }) => ({ id, provider, name, baseURL }))

// Admin-only projection. Do not spread configuration, model IDs or extra route
// names here. An operator may have pasted a credential into any of those fields.
export function providerReadiness() {
  const routes = browserProviders()
  const keys = configuredPrefixes()
  return routes.filter(route => route.id === route.provider + '/default').map(route => {
    const { provider, envPrefix, model, tier, automatic, configured } = route
    const modelState = !model ? 'missing' : validModel(model) ? 'valid' : 'invalid'
    const hasCredential = keys.has(envPrefix)
    const extras = routes.filter(item => item.provider === provider && item !== route)
    let reason
    if (!hasCredential) reason = 'missing_credential'
    else if (!configured) reason = modelState === 'missing' ? 'missing_model' : 'invalid_model'
    else if (automatic) reason = 'automatic'
    else if (automaticWithheld(route)) reason = 'withheld'
    else if (tier !== 'free') reason = 'non_free_tier'
    else if (!automaticRequested(route, model, tier)) reason = 'manual_only'
    else reason = 'conflicting_tier'
    return {
      provider, hasCredential, modelState, tier, automatic, reason,
      toolsAllowed: configured && (TOOL_CAPABLE_PROVIDERS.has(provider) || route.supportsTools),
      additionalManualModels: extras.length,
      additionalToolModels: extras.filter(item => item.supportsTools).length,
    }
  })
}

export const browserProviderMap = () => Object.fromEntries(browserProviders()
  .filter(item => item.configured)
  .map(item => [item.id, { provider: item.provider, model: item.model, purpose: 'general', tier: item.tier }]))
export const browserProvider = id => browserProviders().find(item => item.id === id)
export const automaticBrowserModels = () => browserProviders()
  .filter(item => item.configured && item.automatic)
  .map(item => item.id)
export function publicBrowserModels() {
  const routes = browserProviders().filter(item => item.configured)
  return routes.map(({ id, name, model, tier, automatic, supportsTools }) => {
    const effective = providerModelTier(model, routes)
    const entitled = tier === 'free' && effective === 'balanced' ? 'free' : effective
    return {
      id, name: name + ' · ' + model, provider: name, model,
      free: ['free', 'fast', 'balanced'].includes(entitled),
      tier: entitled,
      automatic: automatic && entitled === 'free',
      supportsTools,
      description: 'Configured server-side model: ' + model,
    }
  })
}

export const providerModelTier = (model, routes = browserProviders()) => {
  const matches = routes.filter(item => item.configured && item.model === model)
  if (!matches.length) return 'premium'
  // If two providers expose an identical model ID with different entitlements,
  // apply the more restrictive tier because the gateway only passes the ID.
  const rank = { free: 0, fast: 1, balanced: 2, reasoning: 3, premium: 4 }
  const tier = matches.reduce((current, item) => rank[item.tier] > rank[current] ? item.tier : current, 'free')
  return tier === 'free' ? 'balanced' : tier
}
