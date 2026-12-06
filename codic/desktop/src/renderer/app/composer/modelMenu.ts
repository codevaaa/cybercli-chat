import type { ModelInfo } from '../protocol'
import { EFFORT_LABELS, EFFORT_ORDER } from './composerLogic'
export const toggleFavorite = (favorites: string[], slug: string): string[] => (favorites.includes(slug) ? favorites.filter((s) => s !== slug) : [...favorites, slug].slice(-64))
/** Favorites first (in the order they were pinned), then the rest; filtered by name, slug or description. */
export function arrangeModels(models: ModelInfo[], favorites: string[], filter: string): { favorites: ModelInfo[]; others: ModelInfo[] } {
  const q = filter.trim().toLowerCase()
  const shown = q ? models.filter((m) => `${m.displayName} ${m.slug} ${m.description ?? ''}`.toLowerCase().includes(q)) : models
  const fav = favorites.map((s) => shown.find((m) => m.slug === s)).filter((m): m is ModelInfo => !!m)
  return { favorites: fav, others: shown.filter((m) => !favorites.includes(m.slug)) }
}
export type FollowUpChoice = 'queue' | 'steer'
/** Which choice a plain Enter performs while a turn runs, and the other one for the secondary button. */
export const otherChoice = (c: FollowUpChoice): FollowUpChoice => (c === 'queue' ? 'steer' : 'queue')
export const followUpChoice = (setting: unknown): FollowUpChoice => (setting === 'queue' ? 'queue' : 'steer')

export interface EffortLevel { id: string; label: string }
/** Discrete reasoning-effort levels the active model supports, in ascending order, for the selector's dot slider. */
export function effortLevels(model: ModelInfo | null | undefined): EffortLevel[] {
  const supported = model?.supportedReasoningEfforts ?? []
  return EFFORT_ORDER.filter((e) => supported.includes(e)).map((e) => ({ id: e, label: EFFORT_LABELS[e] ?? e }))
}

// Local stub: Credits a single request is expected to spend. Higher reasoning effort spends more.
// Believable values behind the swappable credits seam -- no request is actually billed here.
export const EFFORT_CREDIT_COST: Record<string, number> = { none: 1, minimal: 1, low: 2, medium: 3, high: 6, xhigh: 9 }
export function creditsPerRequest(effort: string | null | undefined): number {
  return EFFORT_CREDIT_COST[effort ?? 'medium'] ?? EFFORT_CREDIT_COST.medium
}
/** One-line cost explanation under the effort slider, e.g. "About 6 Credits per request at High effort." */
export function costExplanation(effort: string | null | undefined): string {
  const n = creditsPerRequest(effort)
  const label = EFFORT_LABELS[effort ?? 'medium'] ?? 'Medium'
  return `About ${n} ${n === 1 ? 'Credit' : 'Credits'} per request at ${label} effort.`
}
/** Selector heading reflecting the active model and effort, e.g. "Swift \u00b7 High effort". */
export function selectorHeading(model: ModelInfo | null | undefined, effort: string | null | undefined): string {
  const name = model?.displayName ?? 'Model'
  const label = effort ? EFFORT_LABELS[effort] ?? effort : null
  return label ? `${name} \u00b7 ${label} effort` : name
}
