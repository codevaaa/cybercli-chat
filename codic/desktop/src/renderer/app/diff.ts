// Unified diff parser and split-view row builder. No external dependencies.

export type DiffLineKind = 'context' | 'add' | 'del'
export interface DiffLine { kind: DiffLineKind; text: string; oldNo: number | null; newNo: number | null }
export interface DiffHunk { header: string; lines: DiffLine[] }
export interface DiffFile { oldPath: string; newPath: string; status: 'added' | 'deleted' | 'modified' | 'renamed'; binary: boolean; hunks: DiffHunk[]; additions: number; deletions: number }

const stripPrefix = (p: string) => (p === '/dev/null' ? p : p.replace(/^[ab]\//, ''))

export function parseUnifiedDiff(text: string): DiffFile[] {
  const files: DiffFile[] = []
  let file: DiffFile | null = null
  let hunk: DiffHunk | null = null
  let oldNo = 0, newNo = 0
  const start = (oldPath = '', newPath = '') => {
    file = { oldPath, newPath, status: 'modified', binary: false, hunks: [], additions: 0, deletions: 0 }
    files.push(file)
    hunk = null
  }
  const all = text.replace(/\r\n/g, '\n').split('\n')
  for (let idx = 0; idx < all.length; idx++) {
    const raw = all[idx]
    if (raw.startsWith('diff --git ')) {
      const m = /^diff --git a\/(.+?) b\/(.+)$/.exec(raw)
      start(m?.[1] ?? '', m?.[2] ?? '')
      continue
    }
    // A `--- `/`+++ ` pair starts a new file even without a `diff --git` header.
    const headerPair = raw.startsWith('--- ') && (all[idx + 1] ?? '').startsWith('+++ ')
    if (headerPair && hunk) start()
    if (raw.startsWith('--- ') && (!hunk || !file)) {
      if (!file) start()
      const f = file as unknown as DiffFile
      f.oldPath = stripPrefix(raw.slice(4).trim())
      if (f.oldPath === '/dev/null') f.status = 'added'
      continue
    }
    if (raw.startsWith('+++ ') && file && !hunk) {
      const f = file as DiffFile
      f.newPath = stripPrefix(raw.slice(4).trim())
      if (f.newPath === '/dev/null') f.status = 'deleted'
      continue
    }
    if (!file) continue
    const f = file as DiffFile
    if (raw.startsWith('new file mode')) { f.status = 'added'; continue }
    if (raw.startsWith('deleted file mode')) { f.status = 'deleted'; continue }
    if (raw.startsWith('rename from ')) { f.oldPath = raw.slice(12); f.status = 'renamed'; continue }
    if (raw.startsWith('rename to ')) { f.newPath = raw.slice(10); f.status = 'renamed'; continue }
    if (raw.startsWith('Binary files ')) { f.binary = true; continue }
    const h = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(raw)
    if (h) {
      oldNo = Number(h[1]); newNo = Number(h[2])
      hunk = { header: raw, lines: [] }
      f.hunks.push(hunk)
      continue
    }
    if (!hunk) continue
    const hk = hunk as DiffHunk
    if (raw.startsWith('+')) { hk.lines.push({ kind: 'add', text: raw.slice(1), oldNo: null, newNo: newNo++ }); f.additions++ }
    else if (raw.startsWith('-')) { hk.lines.push({ kind: 'del', text: raw.slice(1), oldNo: oldNo++, newNo: null }); f.deletions++ }
    else if (raw.startsWith(' ') || raw === '') { if (raw === '' && hk.lines.length === 0) continue; hk.lines.push({ kind: 'context', text: raw.slice(1), oldNo: oldNo++, newNo: newNo++ }) }
    // "\ No newline at end of file" is ignored.
  }
  // A trailing blank line from the split is not part of the diff.
  for (const fl of files) for (const hk of fl.hunks) {
    const last = hk.lines[hk.lines.length - 1]
    if (last && last.kind === 'context' && last.text === '' ) hk.lines.pop()
  }
  return files
}

export const displayPath = (f: DiffFile) => (f.status === 'deleted' ? f.oldPath : f.newPath || f.oldPath)

export interface SplitRow { left: DiffLine | null; right: DiffLine | null }

/** Pair deletions with following additions so a split view shows them side by side. */
export function toSplitRows(lines: DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = []
  let i = 0
  while (i < lines.length) {
    const l = lines[i]
    if (l.kind === 'context') { rows.push({ left: l, right: l }); i++; continue }
    const dels: DiffLine[] = []; const adds: DiffLine[] = []
    while (i < lines.length && lines[i].kind === 'del') dels.push(lines[i++])
    while (i < lines.length && lines[i].kind === 'add') adds.push(lines[i++])
    for (let k = 0; k < Math.max(dels.length, adds.length); k++) rows.push({ left: dels[k] ?? null, right: adds[k] ?? null })
  }
  return rows
}

/** Totals across files, for the review header. */
export function summarizeDiff(files: DiffFile[]): { files: number; additions: number; deletions: number } {
  return files.reduce((a, f) => ({ files: a.files + 1, additions: a.additions + f.additions, deletions: a.deletions + f.deletions }), { files: 0, additions: 0, deletions: 0 })
}
