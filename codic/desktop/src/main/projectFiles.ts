import { constants, realpathSync } from 'node:fs'
import { open, opendir } from 'node:fs/promises'
import { setImmediate as yieldToUI } from 'node:timers/promises'
import path from 'node:path'
// File listing and text search inside a saved project, for the file picker and project search dialogs.
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'release', 'out', 'build', '.next', '.cache', 'coverage', '.venv', '__pycache__', 'target'])
export const MAX_LISTED_FILES = 8000
export const MAX_SEARCH_RESULTS = 200
export const MAX_SEARCH_FILE_BYTES = 1_000_000
export interface SearchHit { file: string; line: number; text: string }
const scans = new Map<number, AbortController>()

export function cancelProjectScans(owner?: number) {
  if (owner === undefined) {
    for (const scan of scans.values()) scan.abort()
    scans.clear()
  } else {
    scans.get(owner)?.abort()
    scans.delete(owner)
  }
}

// A window can have one active project picker. A late completion cannot clear a newer scan.
export async function scanForWindow<T>(owner: number, scan: (signal: AbortSignal) => Promise<T[]>): Promise<T[]> {
  cancelProjectScans(owner)
  const controller = new AbortController()
  scans.set(owner, controller)
  try {
    const result = await scan(controller.signal)
    return controller.signal.aborted ? [] : result
  } finally {
    if (scans.get(owner) === controller) scans.delete(owner)
  }
}

async function* walk(root: string, signal?: AbortSignal, entryBudget = Infinity) {
  const stack = ['']
  while (stack.length && !signal?.aborted) {
    const rel = stack.pop()!
    let dir
    try {
      dir = await opendir(path.join(root, rel))
    } catch { continue }
    const dirs: string[] = []
    try {
      for await (const entry of dir) {
        if (signal?.aborted || --entryBudget < 0) return
        if (entry.isSymbolicLink()) continue
        const child = rel ? rel + '/' + entry.name : entry.name
        if (entry.isDirectory()) {
          if (!SKIP_DIRS.has(entry.name)) dirs.push(child)
        } else if (entry.isFile()) yield child
      }
    } catch { /* Directory removed during the scan. */ }
    for (const child of dirs.reverse()) stack.push(child)
  }
}

export async function listProjectFiles(root: string, limit = MAX_LISTED_FILES, signal?: AbortSignal, entryBudget = Infinity) {
  const out: string[] = []
  if (limit <= 0) return out
  for await (const file of walk(root, signal, entryBudget)) {
    out.push(file)
    if (out.length >= limit) break
  }
  return signal?.aborted ? [] : out.sort()
}

// Reuse one bounded buffer even when a file grows while being read.
async function readText(file: string, buffer: Buffer, signal?: AbortSignal) {
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const info = await handle.stat()
    if (!info.isFile() || info.size > MAX_SEARCH_FILE_BYTES) return
    let offset = 0
    while (offset < buffer.length && !signal?.aborted) {
      const {bytesRead} = await handle.read(buffer, offset, buffer.length - offset, offset)
      if (!bytesRead) break
      offset += bytesRead
      if (offset >= info.size) break
    }
    if (signal?.aborted || offset > MAX_SEARCH_FILE_BYTES || buffer.subarray(0, Math.min(4096,offset)).includes(0)) return
    return buffer.toString('utf8', 0, offset)
  } finally {
    await handle.close()
  }
}

export async function searchProject(root: string, query: string, limit = MAX_SEARCH_RESULTS, signal?: AbortSignal): Promise<SearchHit[]> {
  const needle = query.trim().toLowerCase()
  if (!needle || limit <= 0 || signal?.aborted) return []
  const hits: SearchHit[] = []
  const buffer = Buffer.allocUnsafe(MAX_SEARCH_FILE_BYTES + 1)
  for await (const file of walk(root, signal)) {
    let text
    try { text = await readText(path.join(root, file), buffer, signal) }
    catch { continue }
    if (!text) continue
    // A newline-heavy file can otherwise allocate a million strings and monopolize Electron.
    let start = 0
    for (let line = 1; start < text.length; line++) {
      if (line % 4096 === 0) await yieldToUI()
      if (signal?.aborted) return []
      const end = text.indexOf('\n', start)
      const value = text.slice(start, end === -1 ? undefined : end)
      if (value.toLowerCase().includes(needle)) {
        hits.push({ file, line, text: value.trim().slice(0, 240) })
        if (hits.length >= limit) return hits
      }
      if (end === -1) break
      start = end + 1
    }
  }
  return signal?.aborted ? [] : hits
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
