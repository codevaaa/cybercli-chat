import { createContext, useContext, useState, useSyncExternalStore, type SetStateAction } from 'react'
import type { UserInput } from '../protocol'
import type { PermissionPreset } from './composerLogic'

type Draft = {
  files: {name:string; path:string}[]
  images: UserInput[]
  skill: Extract<UserInput, {type:'skill'}> | null
  plan: boolean
  model: string | null
  effort: string | null
  permission: PermissionPreset | null
  goalOpen: boolean
  goal: string
  cap: string
}
const defaults: Draft = {
  files:[], images:[], skill:null, plan:false, model:null, effort:null, permission:null,
  goalOpen:false, goal:'', cap:'',
}

/** Only the current renderer owns draft selections. No file contents, voice recordings or image bytes. */
export class DraftStore {
  private drafts = new Map<string, Draft>()
  private listeners = new Set<() => void>()
  subscribe = (listener:()=>void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  read(key:string) { return this.drafts.get(key) ?? defaults }
  write<K extends keyof Draft>(key:string, field:K, update:SetStateAction<Draft[K]>) {
    const draft = this.read(key)
    const value = typeof update === 'function' ? update(draft[field]) : update
    if (Object.is(draft[field],value)) return
    this.drafts.set(key, {...draft, [field]:value})
    for (const listener of this.listeners) listener()
  }
  retain(tabIds:Set<string>, threadIds:Set<string>) {
    for (const key of this.drafts.keys()) {
      const alive = key.startsWith('new:') ? tabIds.has(key.split(':',2)[1]) : threadIds.has(key)
      if (!alive) this.drafts.delete(key)
    }
  }
}

export const DraftContext = createContext<DraftStore | null>(null)
export function useDraftField<K extends keyof Draft>(key:string | undefined, field:K) {
  const shared = useContext(DraftContext)
  const [local] = useState(()=>new DraftStore())
  const store = shared ?? local
  const value = useSyncExternalStore(store.subscribe, () => store.read(key ?? '')[field])
  return [value, (update:SetStateAction<Draft[K]>)=>store.write(key ?? '',field,update)] as const
}
