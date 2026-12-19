import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { windowActions, type WindowAction, type WindowSelection } from '../shared/computerUse.js'

export interface TargetWindow {
  app: string
  valid(): boolean
  send(action: WindowAction): boolean
  matches(action: WindowAction): boolean
}

// A selection belongs to one renderer. Handles never cross the preload bridge.
export class WindowControl {
  private active?: { owner: number; selection: WindowSelection; target: TargetWindow; pending: boolean }

  select(owner: number, target: TargetWindow): WindowSelection {
    if (this.active?.pending) throw new Error('Finish the pending window action first.')
    const selection = { id: randomUUID(), app: target.app, expires: Date.now() + 60_000 }
    this.active = { owner, selection, target, pending: false }
    return { ...selection }
  }

  stop(owner: number) {
    if (this.active?.owner === owner) this.active = undefined
  }

  async apply(owner: number, id: unknown, action: unknown,
      approve: (app: string, operation: string) => Promise<boolean>, allowed: () => boolean) {
    if (typeof action !== 'string' || !Object.hasOwn(windowActions, action)) throw new Error('Unknown window action.')
    const command = action as WindowAction
    const work = this.active
    if (!work || work.owner !== owner || work.selection.id !== id || work.pending) throw new Error('Choose a window first.')
    work.pending = true
    const current = () => this.active === work && Date.now() < work.selection.expires && allowed() && work.target.valid()
    try {
      if (!current()) throw new Error('The selection expired or the window changed. Select the window again.')
      if (!await approve(work.target.app, windowActions[command])) return 'cancelled' as const
      if (!current()) return 'cancelled' as const
      if (!work.target.send(command)) throw new Error('Windows rejected this action.')
      for (let attempt = 0; attempt < 12; attempt++) {
        await wait(80)
        if (this.active !== work || !work.target.valid()) break
        if (work.target.matches(command)) return 'verified' as const
      }
      return 'unconfirmed' as const
    } finally {
      if (this.active === work) this.active = undefined
    }
  }
}
