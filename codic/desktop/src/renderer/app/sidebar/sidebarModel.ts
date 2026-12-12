import { threadTitle, toMs, type Thread } from '../protocol'

export interface SidebarGroup { key: string; title: string; threads: Thread[] }

const baseName = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() || p

/** Build sidebar sections: Pinned, then by project or a flat Recents list (settings: sidebar-group-by, sidebar-show-projects-in-recents). */
export function buildSidebarGroups(threads: Thread[], opts: { pinned: string[]; groupBy: 'project' | 'recent'; showProjectsInRecents: boolean; sections?: Record<string,string>; search?: string }): SidebarGroup[] {
  const q = opts.search?.trim().toLowerCase() ?? ''
  const visible = threads
    .filter((t) => !q || threadTitle(t).toLowerCase().includes(q) || t.cwd.toLowerCase().includes(q))
    .sort((a, b) => toMs(b.updatedAt) - toMs(a.updatedAt))
  const pinnedSet = new Set(opts.pinned)
  const pinned = visible.filter((t) => pinnedSet.has(t.id))
  const rest:Thread[]=[]
  const sections = new Map<string,Thread[]>()
  for(const t of visible){
    if(pinnedSet.has(t.id)) continue
    const name=opts.sections?.[t.id]
    if(typeof name==='string' && name) sections.set(name,[...(sections.get(name)??[]),t])
    else rest.push(t)
  }
  const groups: SidebarGroup[] = []
  if (pinned.length) groups.push({ key: 'pinned', title: 'Pinned', threads: pinned })
  for(const [title,threads] of sections) groups.push({key:'section:'+title,title,threads})
  if (opts.groupBy === 'recent') {
    if (rest.length) groups.push({ key: 'recent', title: 'Chats', threads: rest })
    return groups
  }
  const byProject = new Map<string, Thread[]>()
  for (const t of rest) byProject.set(t.cwd || '', [...(byProject.get(t.cwd || '') ?? []), t])
  for (const [cwd, list] of byProject) groups.push({ key: `project:${cwd}`, title: cwd ? baseName(cwd) : 'No project', threads: list })
  if (opts.showProjectsInRecents && rest.length) groups.push({ key: 'recent', title: 'Recents', threads: rest.slice(0, 10) })
  return groups
}

export function relativeTime(t: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - toMs(t)) / 1000))
  if (s < 60) return 'now'
  if (s < 3600) return `${Math.floor(s / 60)}m`
  if (s < 86400) return `${Math.floor(s / 3600)}h`
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d`
  return new Date(toMs(t)).toLocaleDateString()
}

/** Flat order used by next/previous sidebar item and Ctrl+1..9. */
export const flattenGroups = (groups: SidebarGroup[]): string[] => {
  const seen = new Set<string>()
  const out: string[] = []
  for (const g of groups) for (const t of g.threads) if (!seen.has(t.id)) { seen.add(t.id); out.push(t.id) }
  return out
}
