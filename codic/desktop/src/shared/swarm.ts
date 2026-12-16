export const DEFAULT_HELPERS = 3
export const MAX_HELPERS = 8
export const HELPER_LIMITS = Array.from({ length: MAX_HELPERS }, (_, index) => index + 1)

/** The configuration UI writes strings. Zero explicitly opts out of delegation. */
export function helperLimit(value: unknown): number {
  if (value == null) return DEFAULT_HELPERS
  if ((typeof value !== 'number' && typeof value !== 'string') || !/^[0-8]$/.test(String(value))) {
    throw new Error('Choose Off or a parallel helper limit from 1 to 8.')
  }
  return Number(value)
}

/** Parse only direct user input, before attachments and prior chat context are appended. */
export function explicitSwarmQuestion(prompt: string, enabled: boolean): string | undefined {
  const match = /^\/swarm(?:\s+([\s\S]*))?$/i.exec(prompt.trim())
  if (!match) return undefined
  if (!enabled) throw new Error('Enable parallel helpers in Settings to use /swarm.')
  const task = match[1]?.trim()
  if (!task) throw new Error('Add a task after /swarm.')
  if (task.length > 4000) throw new Error('Keep the /swarm task under 4,001 characters.')
  return task
}
