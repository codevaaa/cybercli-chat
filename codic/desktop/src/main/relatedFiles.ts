import { constants } from 'node:fs'
import { open, realpath } from 'node:fs/promises'
import path from 'node:path'
import { isAllowedTextPath, MAX_CONTEXT_FILES, MAX_CONTEXT_FILE_BYTES } from '../shared/attachmentPolicy.js'
import type { ProjectRelation } from '../shared/contracts.js'
import { listProjectFiles, MAX_LISTED_FILES } from './projectFiles.js'

const extensions = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.css']
const sourceCode = /\.(?:tsx?|jsx?|[mc]js)$/i

// Local suggestion index, not a compiler. Only relative dependencies on eligible project
// files are returned to the picker. Unresolved package names and file contents stay local.
function dependencies(file: string, text: string, files: Set<string>): Set<string> {
  const references = new Set<string>()
  const pattern = /\b(?:from\s*|import\s*(?:\(\s*)?|require\s*\(\s*)["'](\.{1,2}\/[^'"\r\n]{1,300})["']/g
  let remaining = 128
  for (const match of text.matchAll(pattern)) {
    if (!remaining--) break
    const target = path.posix.join(path.posix.dirname(file), match[1])
    const candidates = [target]
    if (target.endsWith('.js')) candidates.push(target.slice(0, -3) + '.ts', target.slice(0, -3) + '.tsx')
    for (const ext of extensions) candidates.push(target + ext, path.posix.join(target, 'index' + ext))
    const resolved = candidates.find(candidate => files.has(candidate))
    if (resolved) references.add(resolved)
  }
  return references
}

async function readSource(root: string, file: string, buffer: Buffer) {
  const abs = path.join(root, file)
  if (await realpath(abs) !== abs) return
  const handle = await open(abs, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const info = await handle.stat()
    if (!info.isFile() || info.nlink !== 1 || info.size > buffer.length) return
    const { bytesRead } = await handle.read(buffer, 0, info.size, 0)
    if (bytesRead !== info.size || buffer.subarray(0, bytesRead).includes(0)) return
    return buffer.toString('utf8', 0, bytesRead)
  } finally {
    await handle.close()
  }
}

export async function relatedFiles(workspace: string, selected: unknown, signal?: AbortSignal): Promise<ProjectRelation[]> {
  if (!Array.isArray(selected) || !selected.length || selected.length > MAX_CONTEXT_FILES ||
      selected.some(file => typeof file !== 'string' || file.length > 1024 || !isAllowedTextPath(file))) {
    throw new Error('Choose supported project files first.')
  }
  const root = await realpath(workspace)
  const listed = await listProjectFiles(root, MAX_LISTED_FILES, signal, 16000)
  if (signal?.aborted) return []
  const files = new Set(listed.filter(file => isAllowedTextPath(file) && !/(^|\/)\./.test(file) && !file.includes('\\')))
  const seeds = new Set<string>(selected)
  if (selected.some(file => !files.has(file))) throw new Error('Choose visible files in the current project index.')
  const relations = new Map<string, ProjectRelation>()
  const buffer = Buffer.allocUnsafe(MAX_CONTEXT_FILE_BYTES)
  // Always process selected files first. Limit content reads to 256 files / 16 MiB.
  let budget = 256
  for (const file of new Set([...seeds, ...files])) {
    if (signal?.aborted) return []
    if (!sourceCode.test(file)) continue
    if (!budget-- || relations.size >= 80) break
    const text = await readSource(root, file, buffer).catch(() => undefined)
    if (!text) continue
    for (const dep of dependencies(file, text, files)) {
      if (relations.size >= 80) break
      if (seeds.has(file) === seeds.has(dep)) continue
      const relation: ProjectRelation = seeds.has(file)
        ? { source: file, direction: 'imports', file: dep }
        : { source: dep, direction: 'imported by', file }
      if (!relations.has(relation.file)) relations.set(relation.file, relation)
    }
  }
  return signal?.aborted ? [] : [...relations.values()]
}
