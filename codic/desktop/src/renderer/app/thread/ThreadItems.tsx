import { commandOutput } from '../../../shared/commandOutput'
import { useState, type ReactNode } from 'react'
import { Markdown } from '../markdown'
import type { PendingServerRequest, PlanStep, ThreadItem } from '../protocol'
import { DiffFiles } from './DiffView'

const statusLabel: Record<string, string> = { inProgress: 'Running', completed: 'Done', failed: 'Failed', declined: 'Declined' }
const fmtMs = (ms: number | null) => (ms === null ? '' : ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`)

function Collapsible({ title, defaultOpen = false, children, meta }: { title: string; defaultOpen?: boolean; children: ReactNode; meta?: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="cx-item-box">
      <button type="button" className="cx-item-head" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span aria-hidden="true">{open ? '\u25be' : '\u25b8'}</span><span className="cx-item-title">{title}</span>{meta}
      </button>
      {open && <div className="cx-item-body">{children}</div>}
    </div>
  )
}

export function ItemView({ item, plain, diffView, onStopHelper }: { onStopHelper?(id: string): void; item: ThreadItem; plain: boolean; diffView: 'unified' | 'split' }) {
  switch (item.type) {
    case 'userMessage':
      return (
        <div className="cx-item cx-user" data-item={item.id}>
          {item.content.map((c, i) => c.type === 'text' ? <Markdown key={i} text={c.text} plain /> : <span key={i} className="cx-badge">{c.type === 'mention' || c.type === 'skill' ? c.name : c.type === 'localImage' ? c.path.split(/[\\/]/).pop() : 'Browser screenshot'}</span>)}
        </div>
      )
    case 'agentMessage':
      return <div className="cx-item cx-agent" data-item={item.id}><Markdown text={item.text} plain={plain} /></div>
    case 'reasoning':
      return item.summary.some((s) => s.trim()) ? (
        <div className="cx-item" data-item={item.id}><Collapsible title="Thinking">{item.summary.map((s, i) => <Markdown key={i} text={s} plain={plain} />)}</Collapsible></div>
      ) : null
    case 'plan':
      return <div className="cx-item" data-item={item.id}><Collapsible title="Plan" defaultOpen><Markdown text={item.text} plain={plain} /></Collapsible></div>
    case 'commandExecution': {
      const output = commandOutput(item.aggregatedOutput ?? '')
      const status = output.failed ? 'failed' : item.status
      return (
        <div className="cx-item" data-item={item.id}>
          <Collapsible title={item.command} defaultOpen={status === 'inProgress' || status === 'failed'}
            meta={<span className={`cx-badge cx-status-${status}`}>{statusLabel[status]}{item.exitCode !== null && item.exitCode !== 0 ? ` (exit ${item.exitCode})` : ''}{item.durationMs !== null ? ` \u00b7 ${fmtMs(item.durationMs)}` : ''}</span>}>
            <div className="cx-muted cx-cwd">{item.cwd}</div>
            <pre className="cx-output">{output.text || (status === 'inProgress' ? 'Running...' : 'No output')}</pre>
          </Collapsible>
        </div>
      )
    }
    case 'fileChange': {
      const diff = item.changes.map((c) => c.diff.startsWith('---') || c.diff.startsWith('diff --git') ? c.diff : `--- a/${c.path}\n+++ b/${c.kind.movePath ?? c.path}\n${c.diff}`).join('\n')
      return (
        <div className="cx-item" data-item={item.id}>
          <Collapsible title={`Edited ${item.changes.length} file${item.changes.length === 1 ? '' : 's'}`} defaultOpen meta={<span className={`cx-badge cx-status-${item.status}`}>{statusLabel[item.status]}</span>}>
            <DiffFiles diff={diff} view={diffView} />
          </Collapsible>
        </div>
      )
    }
    case 'helper':
      return <div className="cx-item" data-item={item.id}>
        <Collapsible title={item.label || item.skill} defaultOpen={item.status === 'running'} meta={<span className="cx-badge">{item.status}</span>}>
          <div className="cx-muted">{[item.skill, item.model, item.durationMs != null ? fmtMs(item.durationMs) : '', item.toolCalls != null ? item.toolCalls + ' tools' : ''].filter(Boolean).join(' · ')}</div>
          {item.report && <Markdown text={item.report} plain={plain} />}
          {item.status === 'running' && <button type="button" className="cx-button" onClick={() => onStopHelper?.(item.agentId)}>Stop helper</button>}
        </Collapsible>
      </div>
    case 'mcpToolCall':
      return (
        <div className="cx-item" data-item={item.id}>
          <Collapsible title={`${item.server} \u203a ${item.tool}`} meta={<span className={`cx-badge cx-status-${item.status}`}>{statusLabel[item.status]}</span>}>
            <pre className="cx-output">{JSON.stringify(item.arguments, null, 2)}</pre>
            {item.error ? <p className="cx-error">{item.error.message}</p> : item.result !== undefined && <pre className="cx-output">{typeof item.result === 'string' ? item.result : JSON.stringify(item.result, null, 2)}</pre>}
          </Collapsible>
        </div>
      )
    case 'webSearch':
      return <div className="cx-item cx-muted" data-item={item.id}>Searched the web for &ldquo;{item.query}&rdquo;</div>
    case 'contextCompaction':
      return <div className="cx-item cx-divider" data-item={item.id}>Context compacted</div>
    case 'enteredReviewMode':
      return <div className="cx-item cx-divider" data-item={item.id}>Review started: {item.review}</div>
    case 'exitedReviewMode':
      return <div className="cx-item" data-item={item.id}><Collapsible title="Review findings" defaultOpen><Markdown text={item.review} plain={plain} /></Collapsible></div>
  }
}

export function PlanChecklist({ steps }: { steps: PlanStep[] }) {
  return (
    <ol className="cx-plan" aria-label="Plan">
      {steps.map((s, i) => <li key={i} data-status={s.status}><span aria-hidden="true">{s.status === 'completed' ? '\u2611' : s.status === 'in_progress' ? '\u25b6' : '\u2610'}</span> {s.step}</li>)}
    </ol>
  )
}

const asText = (v: unknown): string => (typeof v === 'string' ? v : Array.isArray(v) ? v.join(' ') : '')

export function ApprovalCard({ req, onDecide }: { req: PendingServerRequest; onDecide(decision: 'accept' | 'acceptForSession' | 'decline'): void }) {
  const p = req.params
  const isCommand = req.method === 'item/commandExecution/requestApproval'
  return (
    <div className="cx-approval" role="alertdialog" aria-label={isCommand ? 'Approve command' : 'Approve file changes'} tabIndex={-1}>
      <strong>{isCommand ? 'Run this command?' : 'Apply these file changes?'}</strong>
      {isCommand && <pre className="cx-output">{asText(p.command)}</pre>}
      {!isCommand && typeof p.preview === 'string' && p.preview.length > 0 && <pre className="cx-output">{p.preview}</pre>}
      {!isCommand && Array.isArray(p.changes) && <ul>{(p.changes as Array<{ path?: string }>).map((c, i) => <li key={i}>{c.path}</li>)}</ul>}
      {typeof p.reason === 'string' && p.reason && <p className="cx-muted">{p.reason}</p>}
      {typeof p.cwd === 'string' && <p className="cx-muted">in {p.cwd}</p>}
      <div className="cx-actions">
        <button type="button" className="cx-button primary" onClick={() => onDecide('accept')}>Approve <kbd className="cx-kbd">Enter</kbd></button>
        {!isCommand && p.allowSession === true && <button type="button" className="cx-button" onClick={() => onDecide('acceptForSession')}>Approve project edits in this chat</button>}
        <button type="button" className="cx-button" onClick={() => onDecide('decline')}>Decline <kbd className="cx-kbd">Esc</kbd></button>
      </div>
    </div>
  )
}

export function UserInputCard({ req, onAnswer }: { req: PendingServerRequest; onAnswer(answers: Record<string, string>): void }) {
  const questions = Array.isArray(req.params.questions) ? (req.params.questions as Array<{ id?: string; question?: string; options?: Array<{ label?: string }> }>) : []
  const [answers, setAnswers] = useState<Record<string, string>>({})
  return (
    <div className="cx-approval" role="dialog" aria-label="Codic has a question">
      {questions.map((q, i) => {
        const id = q.id ?? String(i)
        return (
          <div key={id} className="cx-question">
            <strong>{q.question}</strong>
            {q.options?.length ? (
              <div className="cx-actions">{q.options.map((o, j) => <button key={j} type="button" className={`cx-chip${answers[id] === o.label ? ' on' : ''}`} onClick={() => setAnswers((a) => ({ ...a, [id]: o.label ?? '' }))}>{o.label}</button>)}</div>
            ) : <input className="cx-input" aria-label={q.question} value={answers[id] ?? ''} onChange={(e) => setAnswers((a) => ({ ...a, [id]: e.target.value }))} />}
          </div>
        )
      })}
      <div className="cx-actions"><button type="button" className="cx-button primary" onClick={() => onAnswer(answers)}>Send answers</button></div>
    </div>
  )
}

/** Plain-text transcript for Copy as Markdown. */
export function itemsToMarkdown(items: ThreadItem[]): string {
  return items.map((it) => {
    switch (it.type) {
      case 'userMessage': return `**You:** ${it.content.map((c) => (c.type === 'text' ? c.text : `[${c.type}]`)).join(' ')}`
      case 'helper': return [it.label, it.report].join('\n')
      case 'agentMessage': return it.text
      case 'commandExecution': return `\`\`\`\n$ ${it.command}\n${it.aggregatedOutput ?? ''}\n\`\`\``
      case 'fileChange': return it.changes.map((c) => `Edited \`${c.path}\``).join('\n')
      case 'plan': return it.text
      case 'webSearch': return `Searched: ${it.query}`
      default: return ''
    }
  }).filter(Boolean).join('\n\n')
}
