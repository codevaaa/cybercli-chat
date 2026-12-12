// Pure composer decisions, unit-tested.

export type EnterBehavior = 'enter' | 'cmdIfMultiline' | 'cmdAlways'
export type FollowUpMode = 'queue' | 'steer' | 'interrupt'

export interface KeyLike { key: string; shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean; isComposing?: boolean }

/** Whether a keydown in the composer should submit. `primary` is Ctrl on Windows/Linux, Cmd on macOS. */
export function shouldSubmit(e: KeyLike, draft: string, behavior: EnterBehavior, platform = 'win32'): boolean {
  if (e.key !== 'Enter' || e.isComposing || e.shiftKey || e.altKey) return false
  const primary = platform === 'darwin' ? e.metaKey : e.ctrlKey
  switch (behavior) {
    case 'enter': return true
    case 'cmdAlways': return primary
    case 'cmdIfMultiline': return draft.includes('\n') ? primary : true
  }
}

export type SendPlan =
  | { type: 'start' }
  | { type: 'steer'; turnId: string }
  | { type: 'queue' }
  | { type: 'interrupt-then-start'; turnId: string }

/** What sending does while a turn may be running (General > Follow-up behavior). */
export function planSend(activeTurnId: string | null, mode: FollowUpMode): SendPlan {
  if (!activeTurnId) return { type: 'start' }
  if (mode === 'steer') return { type: 'steer', turnId: activeTurnId }
  if (mode === 'queue') return { type: 'queue' }
  return { type: 'interrupt-then-start', turnId: activeTurnId }
}

export const EFFORT_LABELS: Record<string, string> = { none: 'None', minimal: 'Minimal', low: 'Light', medium: 'Medium', high: 'High', xhigh: 'Extra High' }
export const EFFORT_ORDER = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh']

export function cycleEffort(current: string, supported: string[], direction: 1 | -1 | 0 = 0): string {
  const list = EFFORT_ORDER.filter((e) => supported.includes(e))
  if (!list.length) return current
  const i = list.indexOf(current)
  if (direction === 0) return list[(i + 1) % list.length]
  const j = Math.min(list.length - 1, Math.max(0, (i < 0 ? 0 : i) + direction))
  return list[j]
}

export interface PermissionPreset { id: 'default' | 'read-only' | 'full-access' | 'review-edits'; label: string; approvalPolicy: string; sandbox: string }
export const PERMISSION_PRESETS: PermissionPreset[] = [
  { id: 'default', label: 'Default', approvalPolicy: 'on-request', sandbox: 'workspace-write' },
  { id: 'read-only', label: 'Read only', approvalPolicy: 'on-request', sandbox: 'read-only' },
  { id: 'full-access', label: 'Full access', approvalPolicy: 'never', sandbox: 'danger-full-access' },
  { id: 'review-edits', label: 'Review edits', approvalPolicy: 'untrusted', sandbox: 'workspace-write' },
]

export function presetFor(approvalPolicy: unknown, sandbox: unknown): PermissionPreset | null {
  return PERMISSION_PRESETS.find((p) => p.approvalPolicy === approvalPolicy && p.sandbox === sandbox) ?? null
}

/** `@path` mention being typed at the caret, for fuzzy file search. */
export function mentionAtCaret(draft: string, caret: number): { query: string; start: number } | null {
  const before = draft.slice(0, caret)
  const m = /(^|\s)@([^\s@]*)$/.exec(before)
  return m ? { query: m[2], start: caret - m[2].length - 1 } : null
}

/** Rough token estimate: 4 characters per token. */
export const estimateTokens = (text: string): number => Math.ceil(text.length / 4)

/** Build an image attachment input from a URL or a local file path; null when the value is unusable. */
export function buildImageInput(value: string): { type: 'image'; url: string } | { type: 'localImage'; path: string } | null {
  const v = value.trim()
  if (!v || v.length > 4096) return null
  if (/^https?:\/\//i.test(v)) return { type: 'image', url: v }
  return { type: 'localImage', path: v }
}
