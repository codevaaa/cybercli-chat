// Renderer-side copy of the app-server protocol shapes it consumes (plan 0.5.2).
// The renderer must not import cybercoder code, so these mirror cybercoder/packages/app-server/src/protocol/types.ts.

export type ItemStatus = 'inProgress' | 'completed' | 'failed' | 'declined'
export type ApprovalDecision = 'accept' | 'acceptForSession' | 'decline' | 'cancel'

export type UserInput =
  | { type: 'text'; text: string }
  | { type: 'image'; url: string }
  | { type: 'localImage'; path: string }
  | { type: 'skill'; name: string; path: string }
  | { type: 'mention'; name: string; path: string }

export interface FileUpdateChange { path: string; kind: { type: 'add' | 'delete' | 'update'; movePath?: string | null }; diff: string }

export type ThreadItem =
  | { type: 'helper'; id: string; agentId: string; label: string; skill: string; status: 'running' | 'done' | 'error' | 'cancelled'; report: string; model: string; durationMs?: number; toolCalls?: number }
  | { type: 'userMessage'; id: string; content: UserInput[] }
  | { type: 'agentMessage'; id: string; text: string; phase?: string | null }
  | { type: 'reasoning'; id: string; summary: string[]; content: string[] }
  | { type: 'plan'; id: string; text: string }
  | { type: 'commandExecution'; id: string; command: string; cwd: string; status: ItemStatus; aggregatedOutput: string | null; exitCode: number | null; durationMs: number | null }
  | { type: 'fileChange'; id: string; changes: FileUpdateChange[]; status: ItemStatus }
  | { type: 'mcpToolCall'; id: string; server: string; tool: string; arguments: unknown; result?: unknown; error?: { message: string } | null; status: ItemStatus; durationMs: number | null }
  | { type: 'webSearch'; id: string; query: string }
  | { type: 'contextCompaction'; id: string }
  | { type: 'enteredReviewMode'; id: string; review: string }
  | { type: 'exitedReviewMode'; id: string; review: string }

export type TurnStatus = 'completed' | 'interrupted' | 'failed' | 'inProgress'
export interface Turn { id: string; items: ThreadItem[]; status: TurnStatus; error: { message: string; code?: string } | null }

export type ThreadStatus =
  | { type: 'notLoaded' } | { type: 'idle' } | { type: 'systemError' }
  | { type: 'active'; activeFlags: Array<'waitingOnApproval' | 'waitingOnUserInput'> }

export interface Thread {
  tokenUsage?: TokenUsage
  id: string
  preview: string
  modelProvider: string
  model?: string | null
  createdAt: number
  updatedAt: number
  status: ThreadStatus
  path: string | null
  cwd: string
  forkedFromId: string | null
  name: string | null
  turns: Turn[]
}

export interface ModelInfo {
  slug: string
  displayName: string
  description?: string
  tier?: string
  locked?: boolean
  supportedReasoningEfforts?: string[]
  defaultReasoningEffort?: string
}

export interface PlanStep { step: string; status: 'pending' | 'in_progress' | 'completed' }

export interface TokenUsage { inputTokens: number; outputTokens: number; totalTokens: number; contextWindow: number | null }

export interface PendingServerRequest {
  id: number | string
  method: string
  threadId: string | null
  turnId: string | null
  itemId: string | null
  params: Record<string, unknown>
}

/** Seconds or milliseconds epoch to milliseconds. */
export const toMs = (t: number): number => (t < 1e12 ? t * 1000 : t)
export const threadTitle = (t: Pick<Thread, 'name' | 'preview' | 'id'>): string => (t.name || t.preview || 'New chat').split('\n')[0].slice(0, 120)
