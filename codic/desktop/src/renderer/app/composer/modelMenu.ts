import type { ModelInfo } from '../protocol'
import { EFFORT_LABELS, EFFORT_ORDER } from './composerLogic'
export const toggleFavorite = (favorites: string[], slug: string): string[] => (favorites.includes(slug) ? favorites.filter((s) => s !== slug) : [...favorites, slug])
/** Favorites first (in the order they were pinned), then the rest; filtered by name, slug or description. */
export function arrangeModels(models: ModelInfo[], favorites: string[], filter: string): { favorites: ModelInfo[]; others: ModelInfo[] } {
  const q = filter.trim().toLowerCase()
  const shown = q ? models.filter((m) => `${m.displayName} ${m.slug} ${m.description ?? ''}`.toLowerCase().includes(q)) : models
  const bySlug = new Map(shown.map(m=>[m.slug,m]))
  const pinned = new Set(favorites)
  const fav = [...pinned].map(s => bySlug.get(s)).filter((m): m is ModelInfo => !!m)
  return { favorites: fav, others: shown.filter((m) => !pinned.has(m.slug)) }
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

export function costExplanation(effort: string | null | undefined): string {
  const label = EFFORT_LABELS[effort ?? 'medium'] ?? 'Medium'
  return label + ' effort. Credits depend on actual token usage, including helper work. Each credit covers 1,000 tokens.'
}
/** Selector heading reflecting the active model and effort, e.g. "Swift \u00b7 High effort". */
export function selectorHeading(model: ModelInfo | null | undefined, effort: string | null | undefined): string {
  const name = model?.displayName ?? 'Model'
  const label = effort ? EFFORT_LABELS[effort] ?? effort : null
  return label ? `${name} \u00b7 ${label} effort` : name
}

/** Swap only the two visible rows. Keep other providers and filtered rows in their slots. */
export function swapModelRows(order:string[],catalog:string[],a:string,b:string) {
  const next=[...new Set([...order,...catalog])]
  const i=next.indexOf(a),j=next.indexOf(b)
  if(i<0 || j<0) return order
  next[i]=b
  next[j]=a
  return next
}

export function visibilityChange(hidden:string[],matched:string[]) {
  const existing=new Set(hidden)
  const enable=matched.every(key=>existing.has(key))
  for(const key of matched) {
    if(enable) existing.delete(key)
    else existing.add(key)
  }
  return {enable,next:[...existing]}
}
