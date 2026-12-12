// Composer slash commands. Names come from the Codex composer.<x>SlashCommand message ids
// (desktop-screens-and-settings.md section 4). Only commands that map to a real action in Codic are listed.

export type SlashAction =
  | { type: 'new-thread' }
  | { type: 'fork-thread' }
  | { type: 'compact' }
  | { type: 'open-model-picker' }
  | { type: 'open-reasoning-picker' }
  | { type: 'toggle-plan-mode' }
  | { type: 'rename-thread'; name: string }
  | { type: 'archive-thread' }
  | { type: 'delete-thread' }
  | { type: 'show-status' }
  | { type: 'navigate'; route: string }
  | { type: 'init-agents-md' }
  | { type: 'start-review' }
  | { type: 'show-diff' }
  | { type: 'feedback' }
  | { type: 'show-usage' }

export interface SlashCommandDef {
  name: string
  description: string
  /** Whether the command takes trailing text. */
  takesArgument: boolean
  /** Disabled while a turn is running. */
  disabledWhileRunning?: boolean
  build(argument: string): SlashAction | null
}

export const SLASH_COMMANDS: readonly SlashCommandDef[] = [
  { name: 'new', description: 'Start a new chat', takesArgument: false, build: () => ({ type: 'new-thread' }) },
  { name: 'fork', description: 'Branch this chat into a new one', takesArgument: false, build: () => ({ type: 'fork-thread' }) },
  { name: 'compact', description: 'Summarise the conversation to free context', takesArgument: false, disabledWhileRunning: true, build: () => ({ type: 'compact' }) },
  { name: 'model', description: 'Choose the model', takesArgument: false, build: () => ({ type: 'open-model-picker' }) },
  { name: 'reasoning', description: 'Choose the reasoning effort', takesArgument: false, build: () => ({ type: 'open-reasoning-picker' }) },
  { name: 'plan', description: 'Toggle plan mode', takesArgument: false, build: () => ({ type: 'toggle-plan-mode' }) },
  { name: 'rename', description: 'Rename this chat', takesArgument: true, build: (a) => (a.trim() ? { type: 'rename-thread', name: a.trim().slice(0, 200) } : null) },
  { name: 'archive', description: 'Archive this chat', takesArgument: false, build: () => ({ type: 'archive-thread' }) },
  { name: 'delete', description: 'Delete this chat', takesArgument: false, build: () => ({ type: 'delete-thread' }) },
  { name: 'status', description: 'Show model, permissions and sandbox status', takesArgument: false, build: () => ({ type: 'show-status' }) },
  { name: 'usage', description: 'Show plan limits and usage', takesArgument: false, build: () => ({ type: 'show-usage' }) },
  { name: 'mcp', description: 'Open MCP server settings', takesArgument: false, build: () => ({ type: 'navigate', route: '/settings/mcp-settings' }) },
  { name: 'skills', description: 'Open skills', takesArgument: false, build: () => ({ type: 'navigate', route: '/skills' }) },
  { name: 'init', description: 'Create an AGENTS.md for this project', takesArgument: false, disabledWhileRunning: true, build: () => ({ type: 'init-agents-md' }) },
  { name: 'review', description: 'Review uncommitted changes', takesArgument: false, disabledWhileRunning: true, build: () => ({ type: 'start-review' }) },
  { name: 'diff', description: 'Open the changes panel', takesArgument: false, build: () => ({ type: 'show-diff' }) },
  { name: 'feedback', description: 'Send feedback', takesArgument: false, build: () => ({ type: 'feedback' }) },
]

export interface ParsedSlash {
  command: SlashCommandDef
  argument: string
}

/** Parse a composer draft that starts with `/name [argument]`. Returns null for plain text or unknown commands. */
export function parseSlashCommand(text: string): ParsedSlash | null {
  const m = /^\/([a-z][a-z0-9-]*)(?:\s+([\s\S]*))?$/i.exec(text.trimStart())
  if (!m) return null
  const command = SLASH_COMMANDS.find((c) => c.name === m[1].toLowerCase())
  if (!command) return null
  return { command, argument: m[2] ?? '' }
}

/** Matches shown in the slash menu while the user types `/ab`. */
export function matchSlashCommands(draft: string, running = false): SlashCommandDef[] {
  const m = /^\/([a-z0-9-]*)$/i.exec(draft.trimStart())
  if (!m) return []
  const prefix = m[1].toLowerCase()
  return SLASH_COMMANDS.filter((c) => c.name.startsWith(prefix) && !(running && c.disabledWhileRunning))
}
