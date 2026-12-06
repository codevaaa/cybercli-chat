// Command registry and default keybindings, modelled on the Codex Desktop command table
// (docs/codex-re/desktop-screens-and-settings.md section 7). Pure module, shared by main and renderer.

export type CommandGroup = 'Chats' | 'Composer' | 'Navigation' | 'Panels' | 'Git' | 'Review' | 'Settings' | 'App' | 'Other'

export interface CommandDef {
  id: string
  title: string
  /** Title used in the application menu. Absent means the command is not in the menu. */
  menuTitle?: string
  group: CommandGroup
  /** Default accelerators, `CmdOrCtrl` resolves to Ctrl on Windows/Linux and Cmd on macOS. */
  keys: string[]
}

const c = (id: string, title: string, group: CommandGroup, keys: string[] = [], menuTitle?: string): CommandDef =>
  ({ id, title, group, keys, ...(menuTitle ? { menuTitle } : {}) })

const numbered = (prefix: string, title: string, mod: string, count: number, group: CommandGroup): CommandDef[] =>
  Array.from({ length: count }, (_, i) => c(`${prefix}${i + 1}`, `${title} ${i + 1}`, group, [`${mod}+${i + 1}`]))

export const COMMANDS: readonly CommandDef[] = [
  c('newTask', 'New chat', 'Chats', ['CmdOrCtrl+N', 'CmdOrCtrl+Shift+O'], 'New Chat'),
  c('newProjectlessTask', 'New standalone chat', 'Chats', ['CmdOrCtrl+Alt+O'], 'New Standalone Chat'),
  c('temporaryChat', 'New temporary chat', 'Chats', ['CmdOrCtrl+Shift+N']),
  c('openThreadInNewWindow', 'Open in new window', 'Chats', [], 'Open in New Window'),
  c('archiveThread', 'Archive chat', 'Chats', ['CmdOrCtrl+Shift+A'], 'Archive Chat'),
  c('deleteChat', 'Delete chat', 'Chats'),
  c('markThreadUnread', 'Mark as unread', 'Chats', ['CmdOrCtrl+Shift+U']),
  c('toggleThreadPin', 'Pin or unpin chat', 'Chats', ['CmdOrCtrl+Alt+P'], 'Pin/Unpin Chat'),
  c('forkThread', 'Branch chat', 'Chats'),
  c('renameThread', 'Rename chat', 'Chats'),
  c('copyConversationMarkdown', 'Copy as Markdown', 'Chats'),
  c('copyLastCodeBlock', 'Copy last code block', 'Chats', ['CmdOrCtrl+Shift+;']),
  c('searchChats', 'Search chats', 'Navigation', ['CmdOrCtrl+K'], 'Search Chats...'),
  c('commandPalette', 'Command palette', 'Navigation', ['CmdOrCtrl+Shift+P'], 'Command Palette'),
  c('nextThreadNeedingAttention', 'Next chat needing attention', 'Navigation', ['CmdOrCtrl+Alt+A']),
  c('previousThread', 'Previous sidebar item', 'Navigation', ['CmdOrCtrl+Alt+[', 'CmdOrCtrl+Alt+Left'], 'Previous Sidebar Item'),
  c('nextThread', 'Next sidebar item', 'Navigation', ['CmdOrCtrl+Alt+]', 'CmdOrCtrl+Alt+Right'], 'Next Sidebar Item'),
  c('previousTab', 'Previous tab', 'Navigation', ['CmdOrCtrl+Shift+[', 'Ctrl+Shift+Tab', 'Ctrl+PageUp'], 'Previous Tab'),
  c('nextTab', 'Next tab', 'Navigation', ['CmdOrCtrl+Shift+]', 'Ctrl+Tab', 'Ctrl+PageDown'], 'Next Tab'),
  c('navigateBack', 'Back', 'Navigation', ['CmdOrCtrl+['], 'Back'),
  c('navigateForward', 'Forward', 'Navigation', ['CmdOrCtrl+]'], 'Forward'),
  c('focusComposer', 'Focus composer', 'Navigation', ['CmdOrCtrl+Shift+L']),
  c('findInThread', 'Find in chat', 'Navigation', ['CmdOrCtrl+F'], 'Find'),
  c('openFolder', 'Open folder', 'Navigation', ['CmdOrCtrl+O'], 'Open Folder...'),
  c('newProject', 'New project', 'Navigation', [], 'New Project...'),
  ...numbered('thread', 'Go to chat', 'CmdOrCtrl', 9, 'Navigation'),
  ...numbered('recentThread', 'Go to recent chat', 'CmdOrCtrl+Alt', 6, 'Navigation'),
  c('filePicker', 'Go to file', 'Navigation', ['CmdOrCtrl+P'], 'Go to File...'),
  c('projectSearch', 'Search in project', 'Navigation', ['CmdOrCtrl+Alt+Shift+F']),
  c('closeTab', 'Close tab', 'Panels', ['CmdOrCtrl+W'], 'Close Tab'),
  c('closeTabsToRight', 'Close tabs to the right', 'Panels'),
  c('splitTabRight', 'Split tab to the right', 'Panels', ['CmdOrCtrl+\\']),
  c('unsplitTabs', 'Unsplit tabs', 'Panels', ['CmdOrCtrl+Alt+\\']),
  c('openInEditor', 'Open project in editor', 'Navigation', ['CmdOrCtrl+Alt+E']),
  c('initializeGit', 'Initialize Git', 'Git'),
  c('addProjectAction', 'Add project action', 'Other'),
  c('openUsage', 'Usage and credits', 'Settings'),
  c('openDownloads', 'Downloads', 'App'),
  c('openPullRequests', 'Pull requests', 'Navigation'),
  c('buyCredits', 'Buy credits', 'App'),
  c('composer.toggleQueueMode', 'Switch between queue and steer', 'Composer', ['CmdOrCtrl+Alt+Q']),
  c('composer.openPermissions', 'Open permissions menu', 'Composer', ['CmdOrCtrl+Alt+Shift+P']),
  c('composer.openModelPicker', 'Select model and effort', 'Composer', ['Ctrl+Shift+M']),
  c('composer.openProjectPicker', 'Open project picker', 'Composer', ['CmdOrCtrl+Alt+Shift+O']),
  c('composer.submitInBackground', 'Send message in background', 'Composer', ['CmdOrCtrl+Enter']),
  c('composer.submit', 'Send message', 'Composer'),
  c('composer.steer', 'Steer prompt', 'Composer'),
  c('composer.queue', 'Queue prompt', 'Composer'),
  c('composer.clear', 'Clear prompt', 'Composer'),
  c('composer.addFiles', 'Attach files and folders', 'Composer'),
  c('composer.cycleReasoningEffort', 'Cycle reasoning effort', 'Composer'),
  c('composer.increaseReasoningEffort', 'Increase reasoning effort', 'Composer'),
  c('composer.decreaseReasoningEffort', 'Decrease reasoning effort', 'Composer'),
  c('composer.togglePlanMode', 'Toggle plan mode', 'Composer', ['Shift+Tab']),
  c('composer.toggleWorktreeMode', 'Toggle Local/Worktree', 'Composer'),
  c('approval.approve', 'Approve request', 'Composer', ['Enter']),
  c('approval.decline', 'Decline request', 'Composer', ['Escape']),
  c('toggleSidebar', 'Toggle sidebar', 'Panels', ['CmdOrCtrl+B', 'CmdOrCtrl+Shift+S'], 'Toggle Sidebar'),
  c('toggleFileTreePanel', 'Toggle navigation panel', 'Panels', ['CmdOrCtrl+Shift+E'], 'Toggle Navigation Panel'),
  c('toggleTerminal', 'Open terminal', 'Panels', ['Control+`', 'CmdOrCtrl+J'], 'Open Terminal'),
  c('toggleSidePanel', 'Toggle changes panel', 'Panels', ['CmdOrCtrl+Alt+B'], 'Toggle Changes Panel'),
  c('openReviewTab', 'Open Changes tab', 'Panels', ['Ctrl+Shift+G']),
  c('showWorkspaceTabView', 'Full view', 'Panels', ['CmdOrCtrl+Shift+F']),
  c('stepWorkspaceLayout', 'Cycle workspace layout', 'Panels', ['CmdOrCtrl+Shift+B']),
  c('newTab', 'New tab', 'Panels', ['CmdOrCtrl+T'], 'New Tab'),
  c('reopenClosedTab', 'Reopen closed panel tab', 'Panels', ['CmdOrCtrl+Shift+T']),
  c('closeOtherTabs', 'Close other tabs', 'Panels', ['CmdOrCtrl+Alt+W']),
  c('git.commit', 'Commit or push', 'Git'),
  c('git.createPullRequest', 'Create PR', 'Git'),
  c('git.createBranch', 'Create branch', 'Git'),
  c('review.start', 'Start code review', 'Review'),
  c('settings', 'Settings', 'Settings', ['CmdOrCtrl+,'], 'Settings...'),
  c('mcpSettings', 'MCP servers', 'Settings'),
  c('openSkills', 'Go to skills', 'Settings'),
  c('openPlugins', 'Go to plugins', 'Settings'),
  c('manageTasks', 'Manage scheduled tasks', 'Settings'),
  c('keyboardShortcuts', 'Open keyboard shortcut settings', 'Settings'),
  c('showKeyboardShortcuts', 'Show keyboard shortcuts', 'Settings', ['CmdOrCtrl+/'], 'Keyboard Shortcuts'),
  c('forceReloadSkills', 'Force reload skills', 'Settings'),
  c('toggleDebugModal', 'Toggle debug panel', 'Other', ['Ctrl+D']),
  c('undoAppAction', 'Undo last action', 'Other', ['CmdOrCtrl+Z']),
  c('redoAppAction', 'Redo last action', 'Other', ['Ctrl+Y', 'CmdOrCtrl+Shift+Z']),
  c('clearAllUnreads', 'Clear all unreads', 'Other', ['Shift+Escape']),
  c('openAvatarOverlay', 'Toggle companion', 'App', ['Alt+Space'], 'Toggle Companion'),
  c('logOut', 'Log out', 'App', [], 'Log Out'),
  c('feedback', 'Feedback', 'App'),
  ...Array.from({ length: 9 }, (_, i) => c(`environmentAction${i + 1}`, `Environment action ${i + 1}`, 'Other')),
]

const BY_ID = new Map(COMMANDS.map((cmd) => [cmd.id, cmd]))
export const getCommand = (id: string): CommandDef | undefined => BY_ID.get(id)

/**
 * Commands whose accelerator is registered on the application menu. The original workbench still handles its own
 * keystrokes (new chat, find, sidebar...) in the renderer, so only commands the new screens own are registered here.
 * Registering both would consume the key in the menu and starve the workbench handler.
 */
export const MENU_OWNED_COMMANDS: ReadonlySet<string> = new Set(['settings', 'showKeyboardShortcuts', 'commandPalette'])

/** Per-command user overrides. An empty array means "unbound". Missing key means default. */
export type KeybindingOverrides = Record<string, string[]>

const MODIFIER_ORDER = ['CmdOrCtrl', 'Ctrl', 'Alt', 'Shift']

/** Canonical accelerator string: fixed modifier order, normalised key names. */
export function normalizeAccelerator(accelerator: string, platform: NodeJS.Platform | string = 'win32'): string {
  const parts = accelerator.split('+').map((p) => p.trim()).filter(Boolean)
  if (!parts.length) return ''
  const key = parts[parts.length - 1]
  const mods = new Set<string>()
  for (const raw of parts.slice(0, -1)) {
    const m = raw.toLowerCase()
    if (m === 'cmdorctrl' || m === 'commandorcontrol') mods.add('CmdOrCtrl')
    else if (m === 'cmd' || m === 'command' || m === 'super' || m === 'meta') mods.add(platform === 'darwin' ? 'CmdOrCtrl' : 'Super')
    else if (m === 'ctrl' || m === 'control') mods.add(platform === 'darwin' ? 'Ctrl' : 'CmdOrCtrl')
    else if (m === 'alt' || m === 'option') mods.add('Alt')
    else if (m === 'shift') mods.add('Shift')
  }
  const order = [...MODIFIER_ORDER, 'Super']
  const k = key.length === 1 ? key.toUpperCase() : key === 'Esc' ? 'Escape' : key === 'Return' ? 'Enter' : key
  return [...order.filter((m) => mods.has(m)), k].join('+')
}

export function effectiveKeys(cmd: CommandDef, overrides: KeybindingOverrides = {}): string[] {
  const own = overrides[cmd.id]
  return (own ?? cmd.keys).map((k) => normalizeAccelerator(k)).filter(Boolean)
}

/** Build the keystroke-to-command map. The first command to claim a key wins; later claims are reported. */
export function buildKeymap(overrides: KeybindingOverrides = {}): { map: Map<string, string>; conflicts: Array<{ key: string; commands: string[] }> } {
  const map = new Map<string, string>()
  const claims = new Map<string, string[]>()
  for (const cmd of COMMANDS) {
    for (const key of effectiveKeys(cmd, overrides)) {
      const list = claims.get(key) ?? []
      list.push(cmd.id)
      claims.set(key, list)
      if (!map.has(key)) map.set(key, cmd.id)
    }
  }
  const conflicts = [...claims].filter(([, ids]) => ids.length > 1).map(([key, commands]) => ({ key, commands }))
  return { map, conflicts }
}

/** Commands (other than `commandId`) that already use `accelerator`. Used by the rebinding UI. */
export function findConflicts(commandId: string, accelerator: string, overrides: KeybindingOverrides = {}): string[] {
  const target = normalizeAccelerator(accelerator)
  if (!target) return []
  return COMMANDS.filter((cmd) => cmd.id !== commandId && effectiveKeys(cmd, overrides).includes(target)).map((cmd) => cmd.id)
}

/** Sanitise overrides loaded from disk: drop unknown commands and malformed entries. */
export function sanitizeOverrides(value: unknown): KeybindingOverrides {
  const out: KeybindingOverrides = {}
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out
  for (const [id, keys] of Object.entries(value as Record<string, unknown>)) {
    if (!BY_ID.has(id) || !Array.isArray(keys)) continue
    out[id] = keys.filter((k): k is string => typeof k === 'string' && k.length > 0 && k.length < 64).slice(0, 4)
  }
  return out
}

export interface KeyEventLike {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  shiftKey: boolean
}

/** Convert a DOM keyboard event to a canonical accelerator, or '' when only a modifier is pressed. */
export function acceleratorFromEvent(e: KeyEventLike, platform: NodeJS.Platform | string = 'win32'): string {
  if (['Control', 'Shift', 'Alt', 'Meta', 'AltGraph'].includes(e.key)) return ''
  const mods: string[] = []
  const primary = platform === 'darwin' ? e.metaKey : e.ctrlKey
  if (primary) mods.push('CmdOrCtrl')
  if (platform === 'darwin' && e.ctrlKey) mods.push('Ctrl')
  if (platform !== 'darwin' && e.metaKey) mods.push('Super')
  if (e.altKey) mods.push('Alt')
  if (e.shiftKey) mods.push('Shift')
  const key = e.key === ' ' ? 'Space' : e.key === 'ArrowLeft' ? 'Left' : e.key === 'ArrowRight' ? 'Right' : e.key === 'ArrowUp' ? 'Up' : e.key === 'ArrowDown' ? 'Down' : e.key
  return normalizeAccelerator([...mods, key].join('+'), platform)
}

/** Human readable label, for example `CmdOrCtrl+Shift+P` becomes `Ctrl+Shift+P` on Windows. */
export function formatAccelerator(accelerator: string, platform: NodeJS.Platform | string = 'win32'): string {
  return accelerator.split('+').map((p) => (p === 'CmdOrCtrl' ? (platform === 'darwin' ? '\u2318' : 'Ctrl') : p === 'Alt' && platform === 'darwin' ? '\u2325' : p)).join(platform === 'darwin' ? '' : '+')
}

/** Electron accelerator strings cannot express every Codex binding (`MouseBack`, bare `Enter`). */
export function isMenuSafeAccelerator(accelerator: string): boolean {
  if (!accelerator.includes('+')) return false
  if (/Mouse/.test(accelerator)) return false
  return !/^(Shift\+)?(Escape|Enter|Tab)$/.test(accelerator)
}
