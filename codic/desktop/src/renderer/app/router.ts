// Hash router for the Codex-style screens (docs screens section 3, in-scope routes only).

export type Route =
  | { name: 'home' }
  /** New-thread screen on the app-server path. `#/classic` keeps access to the original workbench. */
  | { name: 'new' }
  /** New-tab in-app browser screen (inventory D): omnibox, Tools grid and a Suggested row. */
  | { name: 'new-tab' }
  | { name: 'usage' }
  | { name: 'thread'; threadId: string }
  | { name: 'projects' }
  | { name: 'archive' }
  | { name: 'skills' }
  | { name: 'plugins' }
  | { name: 'automations' }
  | { name: 'pull-requests' }
  | { name: 'settings'; slug: string; rest: string[] }
  | { name: 'first-run' }
  | { name: 'login' }
  | { name: 'select-workspace' }

export const SETTINGS_DEFAULT_SLUG = 'general-settings'

export function parseRoute(hash: string): Route {
  const raw = hash.replace(/^#/, '').split('?')[0]
  const parts = raw.split('/').filter(Boolean).map((p) => { try { return decodeURIComponent(p) } catch { return p } })
  const [first, second, ...rest] = parts
  switch (first) {
    case undefined: return { name: 'home' }
    case 'classic': return { name: 'home' }
    case 'new': return { name: 'new' }
    case 'usage': return { name: 'usage' }
    case 'new-tab': return { name: 'new-tab' }
    case 'local': return second ? { name: 'thread', threadId: second } : { name: 'home' }
    case 'projects': return { name: 'projects' }
    case 'archive': return { name: 'archive' }
    case 'skills': return { name: 'skills' }
    case 'plugins': return { name: 'plugins' }
    case 'pull-requests': return { name: 'pull-requests' }
    case 'automations': case 'scheduled': return { name: 'automations' }
    case 'settings': return { name: 'settings', slug: second || SETTINGS_DEFAULT_SLUG, rest }
    case 'first-run': case 'welcome': return { name: 'first-run' }
    case 'login': return { name: 'login' }
    case 'select-workspace': return { name: 'select-workspace' }
    default: return { name: 'home' }
  }
}

export function routeToHash(route: Route): string {
  const enc = encodeURIComponent
  switch (route.name) {
    case 'home': return '#/'
    case 'thread': return `#/local/${enc(route.threadId)}`
    case 'settings': return `#/settings/${[route.slug, ...route.rest].map(enc).join('/')}`
    default: return `#/${route.name}`
  }
}

export const settingsHash = (slug: string = SETTINGS_DEFAULT_SLUG) => routeToHash({ name: 'settings', slug, rest: [] })

/** Slug redirects from the Codex router: hidden slugs map to the page that hosts them. */
export function resolveSettingsSlug(slug: string, visibleSlugs: ReadonlySet<string>): string {
  if (visibleSlugs.has(slug)) return slug
  if (slug === 'local-environments') return 'worktrees'
  return visibleSlugs.has(SETTINGS_DEFAULT_SLUG) ? SETTINGS_DEFAULT_SLUG : [...visibleSlugs][0] ?? SETTINGS_DEFAULT_SLUG
}

/** In-memory back/forward history over hash changes, used by the navigateBack/navigateForward commands. */
export class RouteHistory {
  private entries: string[] = []
  private index = -1

  record(hash: string): void {
    if (this.entries[this.index] === hash) return
    this.entries = this.entries.slice(0, this.index + 1)
    this.entries.push(hash)
    this.index = this.entries.length - 1
    if (this.entries.length > 200) { this.entries.shift(); this.index -= 1 }
  }

  back(): string | null {
    if (this.index <= 0) return null
    this.index -= 1
    return this.entries[this.index]
  }

  forward(): string | null {
    if (this.index >= this.entries.length - 1) return null
    this.index += 1
    return this.entries[this.index]
  }
}

// Restore only internal, non-sensitive screens. Never replay query strings,
// account-specific threads or actions supplied in a callback URL.
export function signInReturnHash(hash: string): string {
  const route = parseRoute(hash)
  if (route.name === 'settings') return settingsHash(route.slug)
  if (['projects','usage','archive','skills','plugins','pull-requests','automations','new-tab'].includes(route.name)) return routeToHash(route)
  return '#/new'
}
