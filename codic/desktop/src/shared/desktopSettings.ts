// Desktop settings registry (docs/codex-re/desktop-screens-and-settings.md section 6), in-scope rows only.
// Pure module: validators and defaults. Storage lives in main/desktopSettingsStore.ts.

import { browserProfile, profileNames } from './browserProfiles'
export type SettingStorage = 'configuration' | 'global-state' | 'persisted-atom'
export type AgentAccess = 'read-write' | 'read-only' | 'hidden'

export interface SettingDef<T = unknown> {
  key: string
  storage: SettingStorage
  agentAccess: AgentAccess
  default: T
  description: string
  validate(value: unknown): value is T
}

const bool = (v: unknown): v is boolean => typeof v === 'boolean'
const str = (v: unknown): v is string => typeof v === 'string' && v.length <= 4096
const strOrNull = (v: unknown): v is string | null => v === null || str(v)
const oneOf = <T extends string>(...options: T[]) => (v: unknown): v is T => typeof v === 'string' && (options as string[]).includes(v)
const intRange = (min: number, max: number) => (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max
const numRange = (min: number, max: number) => (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
const strArray = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 512 && v.every(str)
// Up to 32 custom endpoints with 250 models each, plus gateway models.
const modelSlugs = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 8192 && v.every(key=>str(key) && key.length<=256)
const strRecord = (v: unknown): v is Record<string, string> =>
  !!v && typeof v === 'object' && !Array.isArray(v) && Object.entries(v as object).length <= 512 && Object.entries(v as Record<string, unknown>).every(([k, x]) => k.length < 256 && str(x))
const color = (v: unknown): v is string | null => v === null || (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v))

function def<T>(key: string, storage: SettingStorage, agentAccess: AgentAccess, defaultValue: T, validate: (v: unknown) => v is T, description: string): SettingDef<T> {
  return { key, storage, agentAccess, default: defaultValue, validate, description }
}

export const UI_FONT_SIZE = { min: 11, max: 20 }
export const CODE_FONT_SIZE = { min: 10, max: 20 }
export const CODE_THEMES = ['codic-dark', 'codic-light', 'github-dark', 'github-light', 'solarized-dark', 'solarized-light'] as const

export const DESKTOP_SETTINGS: readonly SettingDef[] = [
  // Git (global-state)
  def('git-branch-prefix', 'global-state', 'read-write', 'codex/', str, 'Prefix for branches Codic creates'),
  def('git-always-force-push', 'global-state', 'read-write', false, bool, 'Whether Codic always force-pushes (with lease)'),
  def('git-create-pull-request-as-draft', 'global-state', 'read-write', true, bool, 'Create pull requests as drafts'),
  def('git-pull-request-merge-method', 'global-state', 'read-write', 'merge', oneOf('merge', 'squash'), 'Preferred pull request merge method'),
  def('git-pr-poll-interval-seconds', 'global-state', 'read-write', 15, intRange(15, 300), 'Minimum seconds between automatic PR refreshes'),
  def('git-review-mode', 'global-state', 'read-write', 'full', oneOf('full', 'last-turn-only'), 'Whether review uses all sources or only the last turn'),
  def('git-show-sidebar-pr-icons', 'global-state', 'read-write', true, bool, 'Show pull request icons in the sidebar'),
  def('git-worktree-root', 'global-state', 'read-write', '', str, 'Directory for managed git worktrees'),
  def('git-commit-instructions', 'global-state', 'read-only', '', str, 'Custom git commit instructions'),
  def('git-pr-instructions', 'global-state', 'read-only', '', str, 'Custom pull request instructions'),
  def('worktree-auto-cleanup-enabled', 'global-state', 'hidden', false, bool, 'Automatically clean up old worktrees'),
  def('worktree-keep-count', 'global-state', 'hidden', 15, intRange(1, 500), 'How many recent worktrees to keep'),
  def('worktree-confirm-before-delete', 'global-state', 'hidden', true, bool, 'Ask before deleting a worktree'),
  def('worktree-default-creation-preference', 'global-state', 'read-only', 'ask', oneOf('ask', 'always', 'never'), 'Default for creating managed worktrees'),
  // Keys are `<project path>::setup` and `<project path>::cleanup`; values are shell scripts run at the project root.
  def('local-environment-scripts', 'global-state', 'read-write', {} as Record<string, string>, strRecord, 'Per-project worktree setup and cleanup scripts'),
  def('ambient-suggestions-enabled', 'global-state', 'read-write', false, bool, 'Home page suggestions'),
  // Appearance (configuration)
  def('appearanceTheme', 'configuration', 'read-write', 'dark', oneOf('system', 'light', 'dark'), 'Preferred appearance mode'),
  def('appearanceSeparateModes', 'configuration', 'read-write', false, bool, 'Use separate light and dark customisation'),
  def('appearanceAccent', 'configuration', 'read-write', null as string | null, color, 'Accent colour'),
  def('appearanceBackground', 'configuration', 'read-write', null as string | null, color, 'Background colour'),
  def('appearanceForeground', 'configuration', 'read-write', null as string | null, color, 'Foreground colour'),
  def('appearanceContrast', 'configuration', 'read-write', 50, intRange(0, 100), 'Contrast level'),
  def('appearanceTranslucentSidebar', 'configuration', 'read-write', false, bool, 'Translucent sidebar'),
  def('appearanceThemeId', 'configuration', 'read-write', '', str, 'Id of the selected appearance theme preset (empty = system colours)'),
  def('appearanceCustomThemes', 'configuration', 'read-write', {} as Record<string, string>, strRecord, 'User-created appearance themes, keyed by id (value is JSON)'),
  def('appearanceLightCodeThemeId', 'configuration', 'read-write', 'codic-light', oneOf(...CODE_THEMES), 'Code theme in light mode'),
  def('appearanceDarkCodeThemeId', 'configuration', 'read-write', 'codic-dark', oneOf(...CODE_THEMES), 'Code theme in dark mode'),
  def('appearanceDiffMarkerStyle', 'configuration', 'read-write', 'color', oneOf('color', 'symbols'), 'Diff marker style'),
  def('sansFontSize', 'configuration', 'read-write', 14, numRange(UI_FONT_SIZE.min, UI_FONT_SIZE.max), 'Base UI font size'),
  def('codeFontSize', 'configuration', 'read-write', 12, numRange(CODE_FONT_SIZE.min, CODE_FONT_SIZE.max), 'Code font size'),
  def('uiFontFamily', 'configuration', 'read-write', '', str, 'UI font family (empty = system)'),
  def('codeFontFamily', 'configuration', 'read-write', '', str, 'Code font family (empty = monospace default)'),
  def('useFontSmoothing', 'configuration', 'read-write', true, bool, 'Font smoothing'),
  def('usePointerCursors', 'configuration', 'read-write', false, bool, 'Use pointer cursors on interactive controls'),
  def('reduced-motion-preference', 'global-state', 'read-write', 'system', oneOf('system', 'on', 'off'), 'Reduce interface motion'),
  // General / composer
  def('localeOverride', 'configuration', 'read-write', null as string | null, strOrNull, 'Explicit locale override'),
  def('browser-zoom', 'configuration', 'read-write', 100, intRange(50, 200), 'Default zoom in browser tabs'),
  def('browser-profile', 'configuration', 'read-write', 'default', browserProfile, 'Browser session for new pages'),
  def('browser-profiles', 'configuration', 'hidden', {}, profileNames, 'Names of browser profiles on this device'),
  def('browser-viewport', 'configuration', 'read-write', 'fill', oneOf('fill', 'tablet', 'phone'), 'Browser viewport width'),
  def('open-link-in-target-preference', 'configuration', 'read-write', 'external-browser', oneOf('in-app-browser', 'external-browser'), 'Where web links open'),
  def('open-local-url-in-target-preference', 'configuration', 'read-write', 'external-browser', oneOf('in-app-browser', 'external-browser'), 'Where local URLs open'),
  def('external-browser-link-shortcut', 'configuration', 'read-write', 'primary', oneOf('unassigned', 'primary', 'alt', 'primary-shift'), 'Modifier-click opens link in default browser'),
  def('open-in-target-preferences', 'global-state', 'read-write', {} as Record<string, string>, strRecord, 'Preferred targets for opening paths'),
  def('custom_file_handlers', 'configuration', 'read-write', {} as Record<string, string>, strRecord, 'Custom file handlers'),
  def('integratedTerminalShell', 'configuration', 'read-write', null as string | null, (v): v is string | null => v === null || oneOf('powershell', 'commandPrompt', 'gitBash', 'wsl', 'system')(v), 'Integrated terminal shell'),
  def('launchAtLogin', 'configuration', 'read-write', false, bool, 'Launch Codic when you sign in to the computer'),
  def('automaticUpdateChecks', 'configuration', 'hidden', true, bool, 'Check for Codic updates on startup and every six hours'),
  def('automaticUpdateDownloads', 'configuration', 'hidden', true, bool, 'Download verified Windows updates in the background'),
  def('autoInstallUpdatesWhenIdle', 'configuration', 'hidden', false, bool, 'Install downloaded updates when Codic is in the tray and the computer is idle'),
  def('confirm-before-close', 'persisted-atom', 'read-write', 'keyboardOnly', oneOf('never', 'keyboardOnly', 'always'), 'When to confirm before closing'),
  def('preventSleepWhileRunning', 'configuration', 'read-write', false, bool, 'Keep the computer awake while a turn runs'),
  def('projectlessWorkspaceRoot', 'configuration', 'hidden', null as string | null, strOrNull, 'Folder for chats outside projects'),
  def('defaultProjectParent', 'configuration', 'hidden', null as string | null, strOrNull, 'Parent folder for new projects'),
  def('autoArchiveAfterDays', 'configuration', 'read-write', 0, intRange(0, 3650), 'Archive local chats after N inactive days (0 = never)'),
  def('default-workspace-full-view', 'persisted-atom', 'read-write', false, bool, 'New tasks start with workspace in full view'),
  def('primary-number-shortcut-target', 'persisted-atom', 'read-write', 'tabs', oneOf('sidebar', 'tabs'), 'Number shortcuts select sidebar tasks or tabs'),
  def('sidebar-show-projects-in-recents', 'persisted-atom', 'read-write', false, bool, 'Project chats also appear in Recents'),
  def('sidebar-group-by', 'persisted-atom', 'read-write', 'project', oneOf('project', 'recent'), 'Sidebar grouping'),
  def('followUpQueueMode', 'configuration', 'read-write', 'steer', oneOf('queue', 'steer', 'interrupt'), 'Follow-up prompts while a turn is running'),
  def('composerEnterBehavior', 'configuration', 'read-write', 'enter', oneOf('enter', 'cmdIfMultiline', 'cmdAlways'), 'Enter key behaviour in the composer'),
  def('composerPlainTextMode', 'configuration', 'read-write', false, bool, 'Show prompts and replies as literal text'),
  def('chat-width', 'persisted-atom', 'read-write', 'comfortable', oneOf('compact','comfortable','wide'), 'Reading width for conversations'),
  def('word-wrap-code', 'persisted-atom', 'read-write', true, bool, 'Wrap long lines in code blocks'),
  def('composer-context', 'persisted-atom', 'read-write', true, bool, 'Show workspace and branch under new chats'),
  def('default-chat-model', 'configuration', 'read-write', '', str, 'Default model for new threads'),
  def('provider-health-seconds', 'configuration', 'hidden', 300, (v):v is number=>v===0||intRange(30,3600)(v), 'Codeva status refresh interval in seconds'),
  def('show-context-window-usage', 'persisted-atom', 'read-write', false, bool, 'Show context window usage in the composer'),
  def('show-educational-tips', 'persisted-atom', 'read-write', false, bool, 'Show tips above the composer'),
  def('composer-predictions-enabled', 'persisted-atom', 'hidden', true, bool, 'Predict the next message'),
  def('reviewDelivery', 'configuration', 'read-write', 'inline', oneOf('inline', 'detached'), 'How code review results are delivered'),
  def('pinned-thread-ids', 'global-state', 'hidden', [] as string[], strArray, 'Pinned chats'),
  def('thread-sections', 'global-state', 'hidden', {} as Record<string, string>, strRecord, 'Section name per chat'),
  def('preferred-editor', 'global-state', 'hidden', '', str, 'Last editor chosen in project details'),
  def('hidden-models', 'persisted-atom', 'hidden', [] as string[], modelSlugs, 'Models hidden from the model picker'),
  def('model-order', 'persisted-atom', 'hidden', [] as string[], modelSlugs, 'Model picker order'),
  def('project-models', 'global-state', 'hidden', {} as Record<string,string>, strRecord, 'Default model for new project chats'),
  def('favorite-models', 'persisted-atom', 'hidden', [] as string[], modelSlugs, 'Models pinned to the top of the model picker'),
  def('legal-accepted-version', 'global-state', 'hidden', '', str, 'Version of the terms accepted on the welcome screen'),
  def('welcome-completed', 'global-state', 'hidden', false, bool, 'Whether the welcome flow has been completed'),
  def('active-project-path', 'global-state', 'hidden', '', str, 'Project used for new chats and workspace tools'),
  def('project-icons', 'global-state', 'hidden', {} as Record<string, string>, strRecord, 'Icon chosen for each project, keyed by project path'),
  def('project-actions', 'global-state', 'hidden', {} as Record<string, string>, strRecord, 'Per-project actions as JSON, keyed by project path'),
  def('project-names', 'global-state', 'hidden', {} as Record<string, string>, strRecord, 'Display name chosen for each project, keyed by project path'),
  // Seamed local signed-webhook trigger config as JSON ({url, secretEnv}), keyed by project path.
  def('scheduled-task-webhooks', 'global-state', 'hidden', {} as Record<string, string>, strRecord, 'Per-project signed-webhook trigger config as JSON, keyed by project path'),
  def('pinned-project-paths', 'global-state', 'hidden', [] as string[], strArray, 'Projects pinned to the top of the Projects list'),
  def('archived-project-paths', 'global-state', 'hidden', [] as string[], strArray, 'Projects hidden from the Projects list'),
  def('thread-goals', 'global-state', 'hidden', {} as Record<string, string>, strRecord, 'Per-chat goal and credit budget as JSON, keyed by chat id'),
  def('thread-linked-pull-requests', 'global-state', 'hidden', {} as Record<string, string>, strRecord, 'Pull request URL linked to each chat, keyed by chat id'),
  def('unread-thread-ids', 'global-state', 'hidden', [] as string[], strArray, 'Chats marked unread'),
  def('sidebar-collapsed', 'persisted-atom', 'hidden', false, bool, 'Sidebar collapsed'),
  def('side-panel-open', 'persisted-atom', 'hidden', false, bool, 'Side panel open'),
  def('side-panel-tab', 'persisted-atom', 'hidden', 'review', oneOf('review', 'terminal', 'files'), 'Active side panel tab'),
  def('sidebar-width', 'persisted-atom', 'hidden', 280, intRange(200, 520), 'Sidebar width in px'),
  def('side-panel-width', 'persisted-atom', 'hidden', 460, intRange(280, 900), 'Side panel width in px'),
  def('review-diff-view', 'persisted-atom', 'read-write', 'unified', oneOf('unified', 'split'), 'Diff view style'),
  // Notifications
  def('notifications-previews-enabled', 'persisted-atom', 'read-only', false, bool, 'Show prompt previews in system notifications on this device'),
  def('notifications-sound', 'persisted-atom', 'read-write', 'default', oneOf('default', 'none'), 'Notification sound'),
  def('notifications-turn-mode', 'global-state', 'read-write', 'unfocused', oneOf('off', 'unfocused', 'always'), 'When turn-completion notifications are shown'),
  def('notifications-permissions-enabled', 'global-state', 'read-write', true, bool, 'Show permission notifications'),
  def('notifications-questions-enabled', 'global-state', 'read-write', true, bool, 'Show question notifications'),
  // Keyboard
  def('keybindingOverrides', 'configuration', 'read-write', {} as Record<string, string[]>, (v): v is Record<string, string[]> =>
    !!v && typeof v === 'object' && !Array.isArray(v) && Object.values(v as object).every(strArray), 'Per-command keybinding overrides'),
  // Shell integration
  def('tray-enabled', 'configuration', 'read-write', true, bool, 'Show the system tray icon'),
  def('close-to-tray', 'configuration', 'read-write', false, bool, 'Keep Codic running in the tray when the window is closed'),
  // Companion
  def('pet-visibility', 'persisted-atom', 'read-write', 'always-visible', oneOf('always-visible', 'on-demand'), 'Whether the companion stays visible'),
  // Snapshots (SnapShots settings page)
  def('snapshotFormat', 'persisted-atom', 'read-write', 'png', oneOf('png', 'jpeg', 'markdown'), 'Format used when saving a workspace snapshot'),
  def('snapshotAutoCapture', 'persisted-atom', 'read-write', false, bool, 'Capture a snapshot automatically when a turn finishes'),
  // Hooks, environments and personalisation live in config.toml and project files, not here.
]

const BY_KEY = new Map(DESKTOP_SETTINGS.map((s) => [s.key, s]))
export const getSettingDef = (key: string): SettingDef | undefined => BY_KEY.get(key)

export type DesktopSettingValues = Record<string, unknown>

export function defaultSettings(): DesktopSettingValues {
  const out: DesktopSettingValues = {}
  for (const s of DESKTOP_SETTINGS) out[s.key] = structuredCloneSafe(s.default)
  return out
}

function structuredCloneSafe<T>(v: T): T {
  return v && typeof v === 'object' ? (JSON.parse(JSON.stringify(v)) as T) : v
}

/** Merge stored values over defaults, discarding unknown keys and values that fail validation. */
export function sanitizeSettings(stored: unknown): DesktopSettingValues {
  const out = defaultSettings()
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return out
  for (const [key, value] of Object.entries(stored as Record<string, unknown>)) {
    const d = BY_KEY.get(key)
    if (d && d.validate(value)) out[key] = value
  }
  return out
}

export class SettingValidationError extends Error {
  constructor(public key: string, message: string) {
    super(message)
    this.name = 'SettingValidationError'
  }
}

export function assertValidSetting(key: string, value: unknown): void {
  const d = BY_KEY.get(key)
  if (!d) throw new SettingValidationError(key, `Unknown setting: ${key}`)
  if (!d.validate(value)) throw new SettingValidationError(key, `Invalid value for ${key}`)
}
