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
}
