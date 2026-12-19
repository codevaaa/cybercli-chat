import {useAppServerQuery} from '../appServerClient'
import type {ModelInfo} from '../protocol'
import { Icon } from '../Icon'
import { WindowControls } from '../tabs/WorkspaceTabs'
import { AccountChip } from '../account/AccountChip'
import { DownloadsDialog } from '../dialogs/DownloadsDialog'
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
import { PetsPage } from './PetsPage'
import { ComputerUsePage } from './ComputerUsePage'
import { ConnectionsPage, IntegrationsPage, PluginsPage, ProjectPage, ScheduledTasksPage, SnapshotsPage } from './ParityPages'

export const SPECIAL: Record<string, ComponentType> = {
  'computer-use': ComputerUsePage,
  'mini-pets': PetsPage,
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

function ChatDefaults() {
  const values = useDesktopSettings()
  const models = useAppServerQuery<{data:ModelInfo[]}>('model/list',{})
  return <section className="cx-section">
    <h3 className="cx-section-title">New threads</h3>
    <div className="cx-card">
      <div className="cx-row"><div className="cx-row-text">Model<span className="cx-row-desc">Projects can choose a different default.</span></div>
        <select className="cx-select" aria-label="Default model" value={String(values['default-chat-model'] || '')} onChange={e=>void settingsClient.set({'default-chat-model':e.target.value})}>
          <option value="">Account default</option>
          {models.data?.data?.filter(m=>!m.locked && !(values['hidden-models'] as string[]).includes(m.slug)).map(m=><option key={m.slug} value={m.slug}>{m.displayName}</option>)}
        </select>
      </div>
      <div className="cx-row"><div className="cx-row-text">Permissions<span className="cx-row-desc">Control edits and approvals in new chats.</span></div><a className="cx-button" href="#/settings/agent">Configure</a></div>
      <div className="cx-row"><div className="cx-row-text">Workspace</div><a className="cx-button" href="#/settings/project">Project settings</a></div>
    </div>
  </section>
}

export function PageBody({ page }: { page: PageDef }) {
  const values = useDesktopSettings()
  const [confirmReset, setConfirmReset] = useState(false)
  if (page.kind === 'fields') {
    const resetKeys = page.sections.flatMap((s) => s.fields.map((f) => f.key))
    return (
      <>
        {page.slug === 'general-settings' && <ChatDefaults/>}
        <FieldSections sections={page.sections} values={values} />
        {page.slug === 'general-settings' && <a className="cx-link" href="#/settings/about">Version and automatic updates</a>}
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

const primaryPages = ['project','general-settings','appearance','mini-pets','keyboard-shortcuts','snapshots','gateways','integrations','computer-use','plugins-settings','skills-settings','scheduled-tasks','git-settings','storage','connections','archived-chats']
const icons = ['folder','settings','sun','pet','keyboard','window','chat','panel','window','activity','spark','calendar','branch','archive','globe','archive']

export function SettingsPage({ slug, onBack }: { slug: string; onBack(): void }) {
  const width = useWindowWidth()
  const settings = useDesktopSettings()
  const [downloads, setDownloads] = useState(false)
  const asSelect = width < BREAKPOINTS.compact
  const [navOpen, setNavOpen] = useState(true)
  const [query, setQuery] = useState('')
  const resolved = resolveSettingsSlug(slug, SETTINGS_SLUGS)
  const page = SETTINGS_PAGES.find((p) => p.slug === resolved) ?? SETTINGS_PAGES[0]
  const navLink = (p: PageDef) => (
    <a key={p.slug} href={settingsHash(p.slug)} onClick={() => setQuery('')} className={`cx-nav-item${p.slug === page.slug ? ' active' : ''}`} aria-current={p.slug === page.slug ? 'page' : undefined}>
      <Icon name={icons[primaryPages.indexOf(p.slug)] ?? 'settings'}/>{p.label}
    </a>
  )
  const search = <label className="cx-find-settings"><Icon name="search"/><input className="cx-settings-search" type="search" aria-label="Search settings" placeholder="Search" value={query} onChange={e => setQuery(e.target.value)} /><kbd>/</kbd></label>
  const results = useMemo(() => searchSettings(query), [query])
  const go = (s: string) => { setQuery(''); window.location.hash = settingsHash(s) }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === '/' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
      e.preventDefault(); setNavOpen(true); requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.cx-settings-search')?.focus())
    }
    if (!downloads && !document.querySelector('.cx-settings [role=dialog]') && e.key === 'Escape' && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement) && !(e.target instanceof HTMLSelectElement)) onBack() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onBack, downloads])

  return (
    <div className="cx-settings" data-nav={asSelect ? 'select' : navOpen ? 'open' : 'closed'}>
      <header className="cx-settings-top">
        {!asSelect && <button type="button" className="cx-link" aria-label="Toggle settings menu" aria-expanded={navOpen} aria-controls="cx-settings-nav" onClick={() => setNavOpen(!navOpen)}><Icon name="panel"/></button>}
        <button type="button" className="cx-link" aria-label="Back to app" onClick={onBack}><Icon name="back"/></button>
        <button type="button" className="cx-link" aria-label="Forward" onClick={() => window.history.forward()}><Icon name="forward"/></button>
        {(asSelect || !navOpen) && search}
        <WindowControls/>
      </header>
      {downloads && <DownloadsDialog onClose={() => setDownloads(false)}/>}
      <div className="cx-settings-main">
        {asSelect ? (
          <select className="cx-select cx-settings-select" aria-label="Settings section" value={page.slug} onChange={(e) => go(e.target.value)}>
            {SETTINGS_GROUPS.map((g) => <optgroup key={g} label={g}>{SETTINGS_PAGES.filter((p) => p.group === g).map((p) => <option key={p.slug} value={p.slug}>{p.label}</option>)}</optgroup>)}
          </select>
        ) : navOpen && (
          <nav id="cx-settings-nav" className="cx-settings-nav" aria-label="Settings" style={{width: Math.min(width * .4, Number(settings['sidebar-width']) + 4)}}>
            <h1>Settings</h1>
            {search}
            <div className="cx-setting-links">
              {primaryPages.map(slug => navLink(SETTINGS_PAGES.find(p => p.slug === slug)!))}
              <details key={page.slug} open={!primaryPages.includes(page.slug)}>
                <summary>More settings</summary>
                {SETTINGS_PAGES.filter(p => !primaryPages.includes(p.slug)).map(navLink)}
              </details>
            </div>
            <AccountChip onNavigate={h => { window.location.hash = h }} onDownloads={() => setDownloads(true)}/>
          </nav>
        )}
        <main className="cx-settings-content" key={page.slug} data-section={page.slug}>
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
