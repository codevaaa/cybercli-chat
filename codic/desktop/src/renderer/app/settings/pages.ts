// Declarative description of the settings pages (docs screens section 5). Field pages are rendered generically
// and write through window.codic.settings; `special` pages have their own component.

export type FieldControl =
  | { type: 'toggle' }
  | { type: 'select'; options: Array<{ value: string; label: string }> }
  | { type: 'number'; min: number; max: number; step?: number; unit?: string }
  | { type: 'text'; placeholder?: string; multiline?: boolean }
  | { type: 'color' }

export interface SettingField {
  key: string
  label: string
  description?: string
  control: FieldControl
  /** Only show on these platforms (process.platform values). */
  platforms?: string[]
  /** Another setting must have this value for the field to be shown. */
  showWhen?: { key: string; equals: unknown }
}

export interface FieldSection { title?: string; fields: SettingField[] }

export type SpecialPageId =
  | 'computer-use'
  | 'configuration' | 'personalization' | 'keyboard-shortcuts' | 'mcp' | 'skills' | 'hooks' | 'providers'
  | 'worktrees' | 'environments' | 'archived-chats' | 'storage' | 'account' | 'usage' | 'debug' | 'about'
  | 'appearance' | 'mini-pets' | 'project' | 'snapshots' | 'integrations' | 'plugins' | 'scheduled-tasks' | 'connections'

export type SettingsPage =
  | { slug: string; label: string; group: string; kind: 'fields'; sections: FieldSection[]; resettable?: boolean }
  | { slug: string; label: string; group: string; kind: 'special'; id: SpecialPageId; search?: string[] }

const opts = (...pairs: Array<[string, string]>) => pairs.map(([value, label]) => ({ value, label }))
const toggle: FieldControl = { type: 'toggle' }

// Group render order. Debug/About live in the trailing System group so they never precede Integrations.
export const SETTINGS_GROUPS = ['App', 'Coding', 'Integrations', 'Data & Privacy', 'Account', 'System'] as const

export const SETTINGS_PAGES: readonly SettingsPage[] = [
  {
    slug: 'general-settings', label: 'General', group: 'App', kind: 'fields', resettable: true, sections: [
      { title: 'Application', fields: [
        { key: 'localeOverride', label: 'App language', description: 'Auto detect follows your system.', control: { type: 'select', options: opts(['', 'Auto detect'], ['en', 'English']) } },
        { key: 'launchAtLogin', label: 'Launch at login', description: 'Open Codic when you sign in to this computer.', control: toggle },
        { key: 'confirm-before-close', label: 'Confirm before closing', control: { type: 'select', options: opts(['never', 'Never'], ['keyboardOnly', 'Close shortcut only'], ['always', 'Always']) } },
        { key: 'preventSleepWhileRunning', label: 'Prevent sleep while running', description: 'Keep the computer awake while a turn is running.', control: toggle },
        { key: 'tray-enabled', label: 'Show tray icon', control: toggle },
        { key: 'close-to-tray', label: 'Keep running in the tray when closed', control: toggle, showWhen: { key: 'tray-enabled', equals: true } },
      ] },
      { title: 'Opening files and links', fields: [
        { key: 'open-link-in-target-preference', label: 'Web links open in', control: { type: 'select', options: opts(['external-browser', 'Default browser'], ['in-app-browser', 'In-app browser']) } },
        { key: 'open-local-url-in-target-preference', label: 'Local URLs open in', control: { type: 'select', options: opts(['external-browser', 'Default browser'], ['in-app-browser', 'In-app browser']) } },
        { key: 'external-browser-link-shortcut', label: 'Modifier-click opens default browser', control: { type: 'select', options: opts(['unassigned', 'Unassigned'], ['primary', 'Ctrl/Cmd+click'], ['alt', 'Alt+click'], ['primary-shift', 'Ctrl/Cmd+Shift+click']) } },
        { key: 'integratedTerminalShell', label: 'Integrated terminal shell', control: { type: 'select', options: opts(['', 'System default'], ['powershell', 'PowerShell'], ['commandPrompt', 'Command Prompt'], ['gitBash', 'Git Bash'], ['wsl', 'WSL']) }, platforms: ['win32'] },
      ] },
      { title: 'Chats', fields: [
        { key: 'autoArchiveAfterDays', label: 'Automatically archive inactive chats', description: '0 turns this off.', control: { type: 'number', min: 0, max: 3650, unit: 'days' } },
        { key: 'default-workspace-full-view', label: 'Full view by default', description: 'New tasks start with the workspace in full view.', control: toggle },
        { key: 'sidebar-show-projects-in-recents', label: 'Show project chats in Recents', control: toggle },
        { key: 'sidebar-group-by', label: 'Group sidebar by', control: { type: 'select', options: opts(['project', 'Project'], ['recent', 'Recent']) } },
        { key: 'primary-number-shortcut-target', label: 'Ctrl/Cmd+number selects', control: { type: 'select', options: opts(['tabs', 'Tabs'], ['sidebar', 'Sidebar chats']) } },
        { key: 'ambient-suggestions-enabled', label: 'Home suggestions', control: toggle },
      ] },
      { title: 'Composer', fields: [
        { key: 'followUpQueueMode', label: 'Follow-up behavior', description: 'What happens when you send a message while a turn is running.', control: { type: 'select', options: opts(['steer', 'Steer'], ['queue', 'Queue'], ['interrupt', 'Interrupt and send']) } },
        { key: 'composerEnterBehavior', label: 'Enter behavior', control: { type: 'select', options: opts(['enter', 'Enter sends'], ['cmdIfMultiline', 'Ctrl+Enter sends multiline messages'], ['cmdAlways', 'Ctrl+Enter always sends']) } },
        { key: 'composerPlainTextMode', label: 'Plain text composer', description: 'Show code, Markdown and links as literal text.', control: toggle },
        { key: 'show-context-window-usage', label: 'Show context usage', control: toggle },
        { key: 'show-educational-tips', label: 'Show tips above the composer', control: toggle },
        { key: 'composer-predictions-enabled', label: 'Show predictions', control: toggle },
        { key: 'reviewDelivery', label: 'Review delivery', control: { type: 'select', options: opts(['inline', 'Inline'], ['detached', 'Detached']) } },
      ] },
    ],
  },
  { slug: 'appearance', label: 'Appearance', group: 'App', kind: 'special', id: 'appearance', search: ['Color scheme', 'Theme', 'Themes', 'Accent', 'Contrast', 'Typography', 'UI font', 'Font size', 'Code font', 'Font smoothing', 'Motion', 'Diff colors', 'Translucent sidebar'] },
  { slug: 'keyboard-shortcuts', label: 'Keybindings', group: 'App', kind: 'special', id: 'keyboard-shortcuts', search: ['Shortcut', 'Keybinding', 'Hotkey'] },
  {
    slug: 'notifications', label: 'Notifications', group: 'App', kind: 'fields', sections: [
      { fields: [
        { key: 'notifications-turn-mode', label: 'Turn completion', description: 'When to notify you that a chat finished.', control: { type: 'select', options: opts(['off', 'Off'], ['unfocused', 'When unfocused'], ['always', 'Always']) } },
        { key: 'notifications-permissions-enabled', label: 'Permission requests', control: toggle },
        { key: 'notifications-questions-enabled', label: 'Questions', control: toggle },
        { key: 'notifications-previews-enabled', label: 'Prompt previews on this device', description: 'Show the start of your prompt in system notifications. Anyone who can see your lock screen may be able to read it.', control: toggle },
        { key: 'notifications-sound', label: 'Sound', control: { type: 'select', options: opts(['default', 'System default'], ['none', 'None']) } },
      ] },
    ],
  },
  { slug: 'personalization', label: 'Personalization', group: 'App', kind: 'special', id: 'personalization', search: ['Custom instructions', 'AGENTS.md'] },
  { slug: 'agent', label: 'Configuration', group: 'App', kind: 'special', id: 'configuration', search: ['Approval', 'Sandbox', 'Permissions', 'Web search', 'Reasoning'] },

  { slug: 'project', label: 'Project', group: 'Coding', kind: 'special', id: 'project', search: ['Project name', 'Pin', 'Archive project'] },
  { slug: 'gateways', label: 'Providers', group: 'Coding', kind: 'special', id: 'providers', search: ['Model provider', 'Subagents', 'API key', 'Base URL', 'Usage'] },
  {
    slug: 'git-settings', label: 'Source Control', group: 'Coding', kind: 'fields', sections: [
      { fields: [
        { key: 'git-branch-prefix', label: 'Branch prefix', control: { type: 'text', placeholder: 'codex/' } },
        { key: 'git-always-force-push', label: 'Always force push', description: 'Uses --force-with-lease.', control: toggle },
        { key: 'git-create-pull-request-as-draft', label: 'Create draft pull requests', control: toggle },
        { key: 'git-pull-request-merge-method', label: 'Pull request merge method', control: { type: 'select', options: opts(['merge', 'Merge'], ['squash', 'Squash']) } },
        { key: 'git-pr-poll-interval-seconds', label: 'Pull request refresh interval', control: { type: 'number', min: 15, max: 300, unit: 's' } },
        { key: 'git-review-mode', label: 'Review source', control: { type: 'select', options: opts(['full', 'All changes'], ['last-turn-only', 'Last turn only']) } },
        { key: 'git-show-sidebar-pr-icons', label: 'Show pull request icons in the sidebar', control: toggle },
        { key: 'git-worktree-root', label: 'Worktree root', control: { type: 'text', placeholder: 'Default location' } },
        { key: 'git-commit-instructions', label: 'Commit instructions', control: { type: 'text', multiline: true } },
        { key: 'git-pr-instructions', label: 'Pull request instructions', control: { type: 'text', multiline: true } },
      ] },
    ],
  },
  { slug: 'worktrees', label: 'Worktrees', group: 'Coding', kind: 'special', id: 'worktrees', search: ['Worktree', 'Branch folder'] },
  { slug: 'environments', label: 'Environments', group: 'Coding', kind: 'special', id: 'environments', search: ['Setup script', 'Cleanup script'] },
  { slug: 'mini-pets', label: 'Mini & Pets', group: 'App', kind: 'special', id: 'mini-pets', search: ['Companion','3D pet','Create pet','Mini'] },
  { slug: 'snapshots', label: 'SnapShots', group: 'Coding', kind: 'special', id: 'snapshots', search: ['Snapshot', 'Capture', 'Screenshot'] },
  { slug: 'scheduled-tasks', label: 'Scheduled Tasks', group: 'Coding', kind: 'special', id: 'scheduled-tasks', search: ['Schedule', 'Automation', 'Recurring'] },
  { slug: 'hooks-settings', label: 'Hooks', group: 'Coding', kind: 'special', id: 'hooks', search: ['Hook', 'Lifecycle command'] },

  { slug: 'integrations', label: 'Integrations', group: 'Integrations', kind: 'special', id: 'integrations', search: ['Browser', 'Devices', 'In-app browser', 'Open links'] },
  { slug: 'computer-use', label: 'Computer use', group: 'Integrations', kind: 'special', id: 'computer-use', search: ['Window control', 'Minimize', 'Maximize', 'Restore window', 'Windows apps'] },
  { slug: 'plugins-settings', label: 'Plugins', group: 'Integrations', kind: 'special', id: 'plugins', search: ['Plugin', 'MCP', 'Skills', 'Extensions'] },
  { slug: 'mcp-settings', label: 'MCP servers', group: 'Integrations', kind: 'special', id: 'mcp', search: ['MCP', 'Server', 'Tools'] },
  { slug: 'skills-settings', label: 'Skills', group: 'Integrations', kind: 'special', id: 'skills', search: ['Skill', 'SKILL.md'] },
  { slug: 'connections', label: 'Connections', group: 'Integrations', kind: 'special', id: 'connections', search: ['Remote', 'SSH', 'Terminal shell', 'Backend'] },

  { slug: 'archived-chats', label: 'Archive', group: 'Data & Privacy', kind: 'special', id: 'archived-chats', search: ['Archived chats', 'Delete chats'] },
  { slug: 'storage', label: 'Storage', group: 'Data & Privacy', kind: 'special', id: 'storage', search: ['Device storage', 'Data folder', 'Clean up'] },

  { slug: 'account', label: 'Account', group: 'Account', kind: 'special', id: 'account', search: ['Email', 'Plan', 'Sign out'] },
  { slug: 'usage', label: 'Usage', group: 'Account', kind: 'special', id: 'usage', search: ['Credits', 'Tokens', 'Requests'] },

  { slug: 'debug', label: 'Debug', group: 'System', kind: 'special', id: 'debug', search: ['Diagnostics', 'Logs', 'Trace'] },
  { slug: 'about', label: 'About', group: 'System', kind: 'special', id: 'about', search: ['Version', 'Updates', 'Automatic update checks', 'Download updates', 'Update app when idle'] },
]

export const SETTINGS_SLUGS: ReadonlySet<string> = new Set(SETTINGS_PAGES.map((p) => p.slug))

// Extra worktree preferences share the Worktrees page; they are declared here so the page can render them as fields.
export const WORKTREE_FIELDS: SettingField[] = [
  { key: 'worktree-auto-cleanup-enabled', label: 'Automatically delete old worktrees', control: toggle },
  { key: 'worktree-keep-count', label: 'Worktrees to keep', control: { type: 'number', min: 1, max: 500 }, showWhen: { key: 'worktree-auto-cleanup-enabled', equals: true } },
  { key: 'worktree-confirm-before-delete', label: 'Ask before deleting', control: toggle },
]

/** Filters fields by platform and showWhen. Pure, tested. */
export function visibleFields(fields: SettingField[], values: Record<string, unknown>, platform: string): SettingField[] {
  return fields.filter((f) => (!f.platforms || f.platforms.includes(platform)) && (!f.showWhen || values[f.showWhen.key] === f.showWhen.equals))
}

/** Every key a fields page writes. Used by tests to prove each control maps to a registered setting. */
export function pageSettingKeys(): string[] {
  const keys = SETTINGS_PAGES.flatMap((p) => (p.kind === 'fields' ? p.sections.flatMap((s) => s.fields.map((f) => f.key)) : []))
  return [...keys, ...WORKTREE_FIELDS.map((f) => f.key)]
}

/** Search across page labels, special-page keywords and field labels. */
export function searchSettings(query: string): Array<{ slug: string; label: string; match: string }> {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const out: Array<{ slug: string; label: string; match: string }> = []
  for (const page of SETTINGS_PAGES) {
    if (page.label.toLowerCase().includes(q)) out.push({ slug: page.slug, label: page.label, match: page.label })
    if (page.kind === 'fields') {
      for (const f of page.sections.flatMap((s) => s.fields)) {
        if (f.label.toLowerCase().includes(q) || f.description?.toLowerCase().includes(q)) out.push({ slug: page.slug, label: page.label, match: f.label })
      }
    } else if (page.search) {
      for (const term of page.search) {
        if (term.toLowerCase().includes(q)) out.push({ slug: page.slug, label: page.label, match: term })
      }
    }
  }
  return out
}
