import { useEffect, useMemo, useState, type ComponentType } from 'react'
import { useDesktopSettings, settingsClient } from '../settingsClient'
import { resolveSettingsSlug, settingsHash } from '../router'
import { BREAKPOINTS } from '../../../shared/layout'
import { SETTINGS_GROUPS, SETTINGS_PAGES, SETTINGS_SLUGS, searchSettings, type SettingsPage as PageDef } from './pages'
import { FieldSections } from './FieldControls'
import { KeyboardShortcutsPage } from './KeyboardShortcutsPage'
import { ConfirmDialog } from '../dialogs/Dialog'
import { GithubSettingsSection } from '../screens/GithubConnect'
import {
  AboutPage, AccountPage, ArchivedChatsPage, ConfigurationPage, DebugPage, EnvironmentsPage, HooksPage, McpPage,
  PersonalizationPage, ProvidersPage, SkillsPage, StoragePage, UsagePage, WorktreesPage,
} from './SpecialPages'
import { AppearancePage } from './AppearancePage'
import { ConnectionsPage, IntegrationsPage, PluginsPage, ProjectPage, ScheduledTasksPage, SnapshotsPage } from './ParityPages'

export const SPECIAL: Record<string, ComponentType> = {
  appearance: AppearancePage, configuration: ConfigurationPage, personalization: PersonalizationPage, 'keyboard-shortcuts': KeyboardShortcutsPage,
  mcp: McpPage, skills: SkillsPage, hooks: HooksPage, providers: ProvidersPage, worktrees: WorktreesPage,
  environments: EnvironmentsPage, 'archived-chats': ArchivedChatsPage, storage: StoragePage, account: AccountPage,
  usage: UsagePage, debug: DebugPage, about: AboutPage,
  project: ProjectPage, snapshots: SnapshotsPage, integrations: IntegrationsPage, plugins: PluginsPage, 'scheduled-tasks': ScheduledTasksPage, connections: ConnectionsPage,
}

function useWindowWidth(): number {
  const [w, setW] = useState(() => window.innerWidth)
  useEffect(() => {
    const on = () => setW(window.innerWidth)
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return w
}

export function PageBody({ page }: { page: PageDef }) {
  const values = useDesktopSettings()
  const [confirmReset, setConfirmReset] = useState(false)
  if (page.kind === 'fields') {
    const resetKeys = page.sections.flatMap((s) => s.fields.map((f) => f.key))
    return (
      <>
        <FieldSections sections={page.sections} values={values} />
        {page.slug === 'git-settings' && <GithubSettingsSection />}
        {page.resettable && (
          <div className="cx-actions"><button type="button" className="cx-button" onClick={() => setConfirmReset(true)}>Restore defaults</button></div>
        )}
        {confirmReset && <ConfirmDialog id="restoreDefaults" onCancel={() => setConfirmReset(false)} onConfirm={() => { setConfirmReset(false); void settingsClient.reset(resetKeys) }} />}
      </>
    )
  }
  const Special = SPECIAL[page.id]
  return Special ? <Special /> : null
}

export function SettingsPage({ slug, onBack }: { slug: string; onBack(): void }) {
  const width = useWindowWidth()
  const asSelect = width < BREAKPOINTS.compact
  const [navOpen, setNavOpen] = useState(true)
  const [query, setQuery] = useState('')
  const resolved = resolveSettingsSlug(slug, SETTINGS_SLUGS)
  const page = SETTINGS_PAGES.find((p) => p.slug === resolved) ?? SETTINGS_PAGES[0]
  const results = useMemo(() => searchSettings(query), [query])
  const go = (s: string) => { setQuery(''); window.location.hash = settingsHash(s) }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement) && !(e.target instanceof HTMLSelectElement)) onBack() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onBack])

  return (
    <div className="cx-settings" data-nav={asSelect ? 'select' : navOpen ? 'open' : 'closed'}>
      <header className="cx-settings-top">
        <button type="button" className="cx-button" onClick={onBack}>&larr; Back to app</button>
        {!asSelect && <button type="button" className="cx-button" aria-expanded={navOpen} aria-controls="cx-settings-nav" onClick={() => setNavOpen((o) => !o)}>{navOpen ? 'Hide menu' : 'Show menu'}</button>}
        <input className="cx-input cx-settings-search" type="search" aria-label="Search settings" placeholder="Search settings" value={query} onChange={(e) => setQuery(e.target.value)} />
      </header>
      <div className="cx-settings-main">
        {asSelect ? (
          <select className="cx-select cx-settings-select" aria-label="Settings section" value={page.slug} onChange={(e) => go(e.target.value)}>
            {SETTINGS_GROUPS.map((g) => <optgroup key={g} label={g}>{SETTINGS_PAGES.filter((p) => p.group === g).map((p) => <option key={p.slug} value={p.slug}>{p.label}</option>)}</optgroup>)}
          </select>
        ) : navOpen && (
          <nav id="cx-settings-nav" className="cx-settings-nav" aria-label="Settings">
            {SETTINGS_GROUPS.map((g) => (
              <div key={g} className="cx-nav-group">
                <div className="cx-nav-title">{g}</div>
                {SETTINGS_PAGES.filter((p) => p.group === g).map((p) => (
                  <a key={p.slug} href={settingsHash(p.slug)} className={`cx-nav-item${p.slug === page.slug ? ' active' : ''}`} aria-current={p.slug === page.slug ? 'page' : undefined}>{p.label}</a>
                ))}
              </div>
            ))}
          </nav>
        )}
        <main className="cx-settings-content">
          {query.trim() ? (
            <section className="cx-section">
              <h2 className="cx-page-title">Search results</h2>
              {results.length === 0 && <p className="cx-muted">Nothing matches &ldquo;{query}&rdquo;.</p>}
              <div className="cx-card">
                {results.map((r, i) => <button key={`${r.slug}-${i}`} type="button" className="cx-result" onClick={() => go(r.slug)}><span>{r.match}</span><span className="cx-muted">{r.label}</span></button>)}
              </div>
            </section>
          ) : (
            <>
              <h2 className="cx-page-title">{page.label}</h2>
              <PageBody page={page} />
            </>
          )}
        </main>
      </div>
    </div>
  )
}
