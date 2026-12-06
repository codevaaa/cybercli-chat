import type { ModelInfo } from '../protocol'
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
