import type { AppServerMessage } from '../shared/contracts.js'

/** Only allocated while previews are enabled. The server sends prompt text separately from alerts. */
export class NotificationPreviews {
  private prompts = new Map<string, { turnId: string; excerpt: string }>()

  clear() { this.prompts.clear() }

  observe(message: AppServerMessage): string | undefined {
    const { method, kind } = message
    if (kind !== 'request' && method !== 'turn/completed' && method !== 'item/completed' && method !== 'thread/deleted') return
    const p = message.params as {
      threadId?: unknown; turnId?: unknown; turn?: { id?: unknown }
      item?: { type?: unknown; content?: unknown }
    } | null
    const threadId = p?.threadId
    if (typeof threadId !== 'string' || !threadId) return
    if (method === 'thread/deleted') {
      this.prompts.delete(threadId)
      return
    }
    const turnId = p?.turnId ?? p?.turn?.id
    if (typeof turnId !== 'string' || !turnId) return
    if (method === 'item/completed') {
      if (p?.item?.type !== 'userMessage' || !Array.isArray(p.item.content)) return
      const text = p.item.content.find(part => part?.type === 'text' && typeof part.text === 'string')?.text
      this.prompts.delete(threadId)
      if (typeof text !== 'string') return
      const chars = Array.from(text.slice(0, 512).replace(/[\s\p{Cc}\p{Bidi_Control}]+/gu, ' ').trim())
      if (!chars.length) return
      const excerpt = chars.length > 80 ? chars.slice(0, 79).join('') + '…' : chars.join('')
      // Bound retained text even when the server never sends a terminal event.
      if (this.prompts.size >= 64) this.prompts.delete(this.prompts.keys().next().value!)
      this.prompts.set(threadId, { turnId, excerpt })
      return
    }
    const prompt = this.prompts.get(threadId)
    if (prompt?.turnId !== turnId) return
    if (method === 'turn/completed') this.prompts.delete(threadId)
    return prompt.excerpt
  }
}
