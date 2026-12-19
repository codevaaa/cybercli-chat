import { randomUUID } from 'node:crypto'

interface Vault {
  encryptString(text: string): Buffer
  decryptString(data: Buffer): string
}

// One active composer per window. No draft files, project paths or attachments.
// A renderer cannot choose the previous owner or redeem a different window's ticket.
export class DraftRecovery {
  private entries = new Map<number, { owner: string; ticket: string; expires: number; data?: Buffer }>()
  constructor(private vault: Vault, private now = Date.now) {}

  begin(windowId: number, owner: unknown) {
    this.drop(windowId)
    if (typeof owner !== 'string' || !owner || this.entries.size >= 16) return
    const ticket = randomUUID()
    this.entries.set(windowId, { owner, ticket, expires: this.now() + 5000 })
    return ticket
  }

  save(windowId: number, ticket: unknown, text: unknown) {
    this.sweep()
    const entry = this.entries.get(windowId)
    if (!entry || entry.ticket !== ticket || entry.data) return
    if (typeof text !== 'string' || text.length > 64000 || !text.trim()) return this.drop(windowId)
    try {
      entry.data = this.vault.encryptString(text)
      entry.expires = this.now() + 30 * 60_000
    } catch { this.drop(windowId) }
  }

  available(windowId: number, owner: unknown) {
    this.sweep()
    const entry = this.entries.get(windowId)
    return !!entry?.data && entry.owner === owner
  }

  take(windowId: number, verifiedOwner: unknown, discard: boolean) {
    if (!this.available(windowId, verifiedOwner)) return null
    const entry = this.entries.get(windowId)!
    try { return discard ? null : this.vault.decryptString(entry.data!) }
    catch { return null }
    finally { this.drop(windowId) }
  }

  drop(windowId: number) {
    this.entries.get(windowId)?.data?.fill(0)
    this.entries.delete(windowId)
  }

  sweep(clear = false) {
    for (const [id, entry] of this.entries) if (clear || entry.expires <= this.now()) this.drop(id)
  }
}
