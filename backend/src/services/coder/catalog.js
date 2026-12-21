import { getPlan } from '../../config/plans.js'
import { browserProvider } from '../llm/browserProviders.js'
import { TOOL_CAPABLE_PROVIDERS } from '../llm/gateway.js'
import { getCoderCatalog, resolveCoderModel } from './turnCore.js'

export const DEFAULT_CONTEXT_WINDOW = 32_000
const MAX_OUTPUT_CAP = 32_768

// Upstream model families with a known context window, first match wins.
const CONTEXT_WINDOWS = [
  [/codestral/i, 256_000],
  [/gemini-2\.5|gemini-3/i, 1_000_000],
  [/llama-3\.[13]|llama-3\.3|llama-4/i, 128_000],
  [/gpt-4o|gpt-4\.1|gpt-5/i, 128_000],
  [/qwen2\.5|qwen-2\.5/i, 32_000],
  [/deepseek/i, 64_000],
  [/mistral-large|mistral-medium/i, 128_000],
]

const REASONING_MODEL = /(^|[/-])(r1|o\d|qwq|reason|think)|deepseek-r1|gpt-5/i

export const contextWindowFor = upstreamModel => {
  const name = String(upstreamModel || '')
  return CONTEXT_WINDOWS.find(([pattern]) => pattern.test(name))?.[1] ?? DEFAULT_CONTEXT_WINDOW
}

/** Provider id and upstream model name behind a public catalog id; `auto` has neither. */
function routeFor(id) {
  const routeId = resolveCoderModel(id)
  if (routeId === 'auto') return { provider: null, upstream: '' }
  const configured = browserProvider(routeId)
  if (configured) return { extra: routeId.includes('/configured/'), provider: configured.provider, upstream: configured.model, supportsTools: configured.supportsTools }
  const provider = routeId.split('/')[0]
  return { provider, upstream: routeId.slice(provider.length + 1) }
}

function toModelInfo(entry, plan) {
  const { provider, upstream, extra, supportsTools: configuredTools } = routeFor(entry.id)
  const isAuto = entry.id === 'auto'
  const contextWindow = contextWindowFor(upstream)
  const reasoning = !isAuto && (entry.tier === 'reasoning' || REASONING_MODEL.test(upstream))
  // `auto` can fall over to a tool-capable route, so tools are always available.
  const supportsTools = extra ? configuredTools === true
    : isAuto || TOOL_CAPABLE_PROVIDERS.has(provider) || configuredTools === true
  return {
    slug: entry.id,
    displayName: entry.name,
    description: entry.description,
    tier: entry.tier,
    locked: !isAuto && !plan.allowedTiers.includes(entry.tier),
    contextWindow,
    maxOutputTokens: Math.min(MAX_OUTPUT_CAP, Math.floor(contextWindow / 2)),
    supportsTools,
    supportsParallelToolCalls: supportsTools,
    supportedReasoningEfforts: reasoning ? ['low', 'medium', 'high'] : ['none'],
    defaultReasoningEffort: reasoning ? 'medium' : 'none',
    supportsReasoningSummaries: reasoning && REASONING_MODEL.test(upstream),
    // Only Gemini routes have a multimodal path in services/llm/multimodal.js.
    inputModalities: provider === 'gemini' ? ['text', 'image'] : ['text'],
    visibility: 'list',
  }
}

/** Builds the `GET /api/v1/coder/models` payload for a plan. */
export function buildModelCatalog(planName) {
  const plan = getPlan(planName)
  const models = getCoderCatalog().map(entry => toModelInfo(entry, plan))
  const requested = process.env.CODER_DEFAULT_MODEL?.trim()
  const defaultModel = requested && models.some(model => model.slug === requested && !model.locked) ? requested : 'auto'
  return { models, defaultModel, plan: plan.id }
}
