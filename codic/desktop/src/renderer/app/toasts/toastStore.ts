// Toast queue shared by the shell. Plain store so non-React code (notifications, update events) can push.
export type ToastKind = 'info' | 'success' | 'error' | 'attention'
export interface Toast { id: number; kind: ToastKind; title: string; body?: string; actionLabel?: string; actionHash?: string; sticky?: boolean }
type Listener = () => void
export const MAX_TOASTS = 4
class ToastStore {
  private items: Toast[] = []
  private next = 1
  private listeners = new Set<Listener>()
  subscribe = (l: Listener) => { this.listeners.add(l); return () => { this.listeners.delete(l) } }
  getSnapshot = (): Toast[] => this.items
  push(t: Omit<Toast, 'id'>): number {
    const id = this.next++
    this.items = [...this.items.filter((x) => !(x.title === t.title && x.body === t.body)), { ...t, id }].slice(-MAX_TOASTS)
    this.emit()
    return id
  }
  dismiss(id: number): void { this.items = this.items.filter((t) => t.id !== id); this.emit() }
  clear(): void { this.items = []; this.emit() }
  private emit() { for (const l of this.listeners) l() }
}
export const toasts = new ToastStore()
