// Toast queue shared by the shell. Plain store so non-React code (notifications, update events) can push.
export type ToastKind = 'info' | 'success' | 'error' | 'attention'
export interface Toast { id: number; kind: ToastKind; title: string; body?: string; actionLabel?: string; actionHash?: string; sticky?: boolean; requestId?: string | number }
type Listener = () => void
export const MAX_TOASTS = 4
class ToastStore {
  private items: Toast[] = []
  private waiting: Toast[] = []
  private next = 1
  private listeners = new Set<Listener>()
  subscribe = (l: Listener) => { this.listeners.add(l); return () => { this.listeners.delete(l) } }
  getSnapshot = (): Toast[] => this.items
  push(t: Omit<Toast, 'id'>): number {
    const duplicate = (x: Toast) => x.requestId !== undefined || t.requestId !== undefined
      ? x.requestId === t.requestId
      : x.kind === t.kind && x.title === t.title && x.body === t.body && x.actionHash === t.actionHash
    const existing = this.items.find(duplicate) ?? this.waiting.find(duplicate)
    if (existing) return existing.id
    const id = this.next++
    if (this.items.length === MAX_TOASTS) {
      const oldest = this.items.find(x => !x.sticky)
      if (!oldest) {
        // All visible slots are waiting for answers. Queue only actionable requests.
        if (t.sticky) this.waiting.push({ ...t, id })
        return id
      }
      this.items = this.items.filter(x => x !== oldest)
    }
    this.items = [...this.items, { ...t, id }]
    this.emit()
    return id
  }
  resolveRequest(requestId: string | number): void {
    const match = (t: Toast) => t.requestId === requestId
    const request = this.items.find(match) ?? this.waiting.find(match)
    if (request) this.dismiss(request.id)
  }
  dismiss(id: number): void {
    this.waiting = this.waiting.filter(t => t.id !== id)
    const items = this.items.filter(t => t.id !== id)
    if (items.length === this.items.length) return
    const next = this.waiting.shift()
    this.items = next ? [...items, next] : items
    this.emit()
  }
  clear(): void { this.items = []; this.waiting = []; this.emit() }
  private emit() { for (const l of this.listeners) l() }
}
export const toasts = new ToastStore()
