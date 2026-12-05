/** Window event used to fan registry commands out to the screen that owns them. */
export const COMMAND_EVENT = 'codic-command'

export function emitCommand(id: string): void {
  window.dispatchEvent(new CustomEvent(COMMAND_EVENT, { detail: { id } }))
}
