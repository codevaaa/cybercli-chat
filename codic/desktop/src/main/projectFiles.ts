import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'
// File listing and text search inside a saved project, for the file picker and project search dialogs.
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'release', 'out', 'build', '.next', '.cache', 'coverage', '.venv', '__pycache__', 'target'])
export const MAX_LISTED_FILES = 8000
export const MAX_SEARCH_RESULTS = 200
export const MAX_SEARCH_FILE_BYTES = 1_000_000
export interface SearchHit { file: string; line: number; text: string }
function walk(root: string, visit: (relative: string, absolute: string) => boolean): void {
  const stack = ['']
  while (stack.length) {
    const rel = stack.pop() as string
    let entries
    try { entries = readdirSync(path.join(root, rel), { withFileTypes: true }) } catch { continue }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    const dirs: string[] = []
    for (const entry of entries) {
      const child = rel ? `${rel}/${entry.name}` : entry.name
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) { if (!SKIP_DIRS.has(entry.name)) dirs.push(child) }
      else if (entry.isFile() && !visit(child, path.join(root, child))) return
    }
    for (const d of dirs.reverse()) stack.push(d)
  }
}
export function listProjectFiles(root: string, limit = MAX_LISTED_FILES): string[] {
  const out: string[] = []
  walk(root, (rel) => { out.push(rel); return out.length < limit })
  return out
}
export function searchProject(root: string, query: string, limit = MAX_SEARCH_RESULTS): SearchHit[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return []
  const hits: SearchHit[] = []
  walk(root, (rel, abs) => {
    try {
      if (statSync(abs).size > MAX_SEARCH_FILE_BYTES) return true
      const buf = readFileSync(abs)
      if (buf.subarray(0, 4096).includes(0)) return true
      const lines = buf.toString('utf8').split(/\r?\n/)
      for (let i = 0; i < lines.length; i += 1) {
        if (lines[i].toLowerCase().includes(needle)) {
          hits.push({ file: rel, line: i + 1, text: lines[i].trim().slice(0, 240) })
          if (hits.length >= limit) return false
        }
      }
    } catch { /* unreadable file: skip */ }
    return true
  })
  return hits
}
/** Resolve a project-relative file path and refuse anything that leaves the project root. */
export function resolveInsideProject(root: string, relative: string): string | null {
  if (typeof relative !== 'string' || !relative || relative.includes('\0')) return null
  const abs = path.resolve(root, relative)
  const rel = path.relative(root, abs)
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null
  // A symlink inside the project must not lead outside it.
  try {
    const real = path.relative(realpathSync(root), realpathSync(abs))
    if (real.startsWith('..') || path.isAbsolute(real)) return null
  } catch { /* target does not exist yet: the lexical check is enough */ }
  return abs
}
