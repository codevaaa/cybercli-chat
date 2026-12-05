import { useMemo, useState } from 'react'
import { displayPath, parseUnifiedDiff, toSplitRows, type DiffFile, type DiffLine } from '../diff'

const sign = (l: DiffLine) => (l.kind === 'add' ? '+' : l.kind === 'del' ? '-' : ' ')

function Unified({ file }: { file: DiffFile }) {
  return (
    <table className="cx-diff-table"><tbody>
      {file.hunks.map((h, hi) => [
        <tr key={`h${hi}`} className="cx-diff-hunk"><td colSpan={3}>{h.header}</td></tr>,
        ...h.lines.map((l, li) => (
          <tr key={`${hi}-${li}`} className={`cx-diff-${l.kind}`}>
            <td className="cx-diff-no">{l.oldNo ?? ''}</td><td className="cx-diff-no">{l.newNo ?? ''}</td>
            <td className="cx-diff-text"><span className="cx-diff-sign" aria-hidden="true">{sign(l)}</span>{l.text}</td>
          </tr>
        )),
      ])}
    </tbody></table>
  )
}

function Split({ file }: { file: DiffFile }) {
  return (
    <table className="cx-diff-table split"><tbody>
      {file.hunks.map((h, hi) => [
        <tr key={`h${hi}`} className="cx-diff-hunk"><td colSpan={4}>{h.header}</td></tr>,
        ...toSplitRows(h.lines).map((r, ri) => (
          <tr key={`${hi}-${ri}`}>
            <td className="cx-diff-no">{r.left?.oldNo ?? ''}</td>
            <td className={`cx-diff-text ${r.left ? `cx-diff-${r.left.kind}` : ''}`}>{r.left?.text ?? ''}</td>
            <td className="cx-diff-no">{r.right?.newNo ?? ''}</td>
            <td className={`cx-diff-text ${r.right ? `cx-diff-${r.right.kind}` : ''}`}>{r.right?.text ?? ''}</td>
          </tr>
        )),
      ])}
    </tbody></table>
  )
}

export function DiffFiles({ diff, view, onComment }: { diff: string; view: 'unified' | 'split'; onComment?(path: string): void }) {
  const files = useMemo(() => parseUnifiedDiff(diff), [diff])
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  if (!files.length) return <p className="cx-empty">No changes.</p>
  return (
    <div className="cx-diff">
      {files.map((f, i) => {
        const p = displayPath(f)
        const closed = collapsed[p]
        return (
          <section key={`${p}-${i}`} className="cx-diff-file">
            <header className="cx-diff-file-head">
              <button type="button" className="cx-link" aria-expanded={!closed} onClick={() => setCollapsed((c) => ({ ...c, [p]: !closed }))}>{closed ? '\u25b8' : '\u25be'}</button>
              <span className="cx-diff-path" title={p}>{f.status === 'renamed' ? `${f.oldPath} \u2192 ${f.newPath}` : p}</span>
              <span className="cx-diff-add-count">+{f.additions}</span><span className="cx-diff-del-count">-{f.deletions}</span>
              {onComment && <button type="button" className="cx-link" onClick={() => onComment(p)}>Comment</button>}
            </header>
            {!closed && (f.binary ? <p className="cx-muted">Binary file</p> : view === 'split' ? <Split file={f} /> : <Unified file={f} />)}
          </section>
        )
      })}
    </div>
  )
}
