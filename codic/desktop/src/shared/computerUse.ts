export const windowActions = {
  minimize: 'Minimize',
  maximize: 'Maximize',
  restore: 'Restore to normal size',
} as const

export type WindowAction = keyof typeof windowActions
export type WindowSelection = { id: string; app: string; expires: number }

export interface ComputerUse {
  choose(): Promise<WindowSelection>
  apply(id: string, action: WindowAction): Promise<'cancelled' | 'verified' | 'unconfirmed'>
  stop(): Promise<void>
  onStopped(listener: () => void): () => void
}

// Strict, local grammar. Unrecognized or compound instructions have no effect.
export function proposeWindowAction(text: string): WindowAction | undefined {
  if (text.length > 100) return
  const command = text.trim().toLowerCase().replace(/\s+/gu, ' ').replace(/[.!।]$/, '')
  for (const [action, names] of [
    ['maximize', ['maximize', 'maximise', 'bada karo', 'बड़ा करो']],
    ['minimize', ['minimize', 'minimise', 'minimize karo', 'मिनिमाइज़ करो']],
    ['restore', ['restore', 'restore karo', 'वापस लाओ']],
  ] as const) {
    for (const name of names) {
      if ([name, name + ' window', name + ' the window', 'window ' + name, 'विंडो ' + name].includes(command)) return action
    }
  }
}
