import { settingsClient } from './settingsClient'
import { Fragment, useState, type ReactNode } from 'react'

// Small, safe Markdown renderer: headings, paragraphs, lists, block quotes, fenced code, inline code,
// emphasis and links. Raw HTML is shown as text, never parsed.

export type Block =
  | { type: 'heading'; level: number; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'code'; lang: string; code: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'quote'; text: string }
  | { type: 'rule' }

export function parseBlocks(src: string): Block[] {
  const lines = src.replace(/\r\n/g, '\n').split('\n')
  const blocks: Block[] = []
  let para: string[] = []
  const flush = () => { if (para.length) { blocks.push({ type: 'paragraph', text: para.join('\n') }); para = [] } }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const fence = /^\s*(```+|~~~+)\s*([\w+-]*)\s*$/.exec(line)
    if (fence) {
      flush()
      const marker = fence[1]
      const body: string[] = []
      i++
      while (i < lines.length && !lines[i].trim().startsWith(marker)) body.push(lines[i++])
      blocks.push({ type: 'code', lang: fence[2] ?? '', code: body.join('\n') })
      continue
    }
    if (!line.trim()) { flush(); continue }
    const h = /^(#{1,6})\s+(.*)$/.exec(line)
    if (h) { flush(); blocks.push({ type: 'heading', level: h[1].length, text: h[2].trim() }); continue }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { flush(); blocks.push({ type: 'rule' }); continue }
    if (/^\s*>/.test(line)) {
      flush()
      const q: string[] = []
      while (i < lines.length && /^\s*>/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ''))
      i--
      blocks.push({ type: 'quote', text: q.join('\n') })
      continue
    }
    const li = /^\s*([-*+]|\d+[.)])\s+(.*)$/.exec(line)
    if (li) {
      flush()
      const ordered = /\d/.test(li[1])
      const items: string[] = []
      while (i < lines.length) {
        const m = /^\s*([-*+]|\d+[.)])\s+(.*)$/.exec(lines[i])
        if (m && /\d/.test(m[1]) === ordered) { items.push(m[2]); i++; continue }
        if (lines[i].trim() && /^\s{2,}/.test(lines[i]) && items.length) { items[items.length - 1] += `\n${lines[i].trim()}`; i++; continue }
        break
      }
      i--
      blocks.push({ type: 'list', ordered, items })
      continue
    }
    para.push(line)
  }
  flush()
  return blocks
}

export type Inline = { type: 'text'; text: string } | { type: 'code'; text: string } | { type: 'strong'; children: Inline[] } | { type: 'em'; children: Inline[] } | { type: 'link'; href: string; children: Inline[] }

/** Only http(s) and mailto links become clickable. */
export const safeHref = (href: string): string | null => (/^(https?:\/\/|mailto:)/i.test(href.trim()) ? href.trim() : null)

export function parseInline(text: string): Inline[] {
  const out: Inline[] = []
  let buf = ''
  const push = () => { if (buf) { out.push({ type: 'text', text: buf }); buf = '' } }
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    if (ch === '\\' && i + 1 < text.length && /[\\`*_[\]()#+\-.!]/.test(text[i + 1])) { buf += text[i + 1]; i += 2; continue }
    if (ch === '`') {
      const end = text.indexOf('`', i + 1)
      if (end > i) { push(); out.push({ type: 'code', text: text.slice(i + 1, end) }); i = end + 1; continue }
    }
    if ((ch === '*' || ch === '_') && text[i + 1] === ch) {
      const end = text.indexOf(ch + ch, i + 2)
      if (end > i + 2) { push(); out.push({ type: 'strong', children: parseInline(text.slice(i + 2, end)) }); i = end + 2; continue }
    }
    if ((ch === '*' || ch === '_') && text[i + 1] && text[i + 1] !== ' ') {
      const end = text.indexOf(ch, i + 1)
      if (end > i + 1 && (ch === '*' || !/\w/.test(text[i - 1] ?? ''))) { push(); out.push({ type: 'em', children: parseInline(text.slice(i + 1, end)) }); i = end + 1; continue }
    }
    if (ch === '[') {
      const close = text.indexOf(']', i + 1)
      if (close > i && text[close + 1] === '(') {
        const end = text.indexOf(')', close + 2)
        if (end > close) {
          push()
          out.push({ type: 'link', href: text.slice(close + 2, end), children: parseInline(text.slice(i + 1, close)) })
          i = end + 1
          continue
        }
      }
    }
    const auto = /^https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"]/.exec(text.slice(i))
    if (auto && !/\w/.test(text[i - 1] ?? '')) { push(); out.push({ type: 'link', href: auto[0], children: [{ type: 'text', text: auto[0] }] }); i += auto[0].length; continue }
    buf += ch
    i++
  }
  push()
  return out
}

export function openLink(href: string, event?: Pick<MouseEvent,'ctrlKey'|'metaKey'|'shiftKey'|'altKey'>): void {
  const safe = safeHref(href)
  if (!safe) return
  let target: URL
  try { target = new URL(safe) } catch { return }
  const local = ['127.0.0.1','localhost','[::1]'].includes(target.hostname)
  const preference = local ? 'open-local-url-in-target-preference' : 'open-link-in-target-preference'
  const shortcut = settingsClient.getSnapshot()['external-browser-link-shortcut']
  const primary = event?.ctrlKey || event?.metaKey
  const external = shortcut === 'alt' ? event?.altKey : shortcut === 'primary' ? primary : shortcut === 'primary-shift' && primary && event?.shiftKey
  if (!external && settingsClient.getSnapshot()[preference] === 'in-app-browser' && /^https?:$/.test(target.protocol)) {
    window.dispatchEvent(new CustomEvent('codic-open-url',{detail:target.href}))
    return
  }
  window.open(safe, '_blank', 'noopener,noreferrer')
}

function renderInline(nodes: Inline[], keyPrefix = ''): ReactNode[] {
  return nodes.map((n, i) => {
    const k = `${keyPrefix}${i}`
    switch (n.type) {
      case 'text': return <Fragment key={k}>{n.text.split('\n').map((part, j) => (j ? [<br key={`b${j}`} />, part] : part))}</Fragment>
      case 'code': return <code key={k} className="cx-md-code">{n.text}</code>
      case 'strong': return <strong key={k}>{renderInline(n.children, `${k}-`)}</strong>
      case 'em': return <em key={k}>{renderInline(n.children, `${k}-`)}</em>
      case 'link': {
        const href = safeHref(n.href)
        return href
          ? <a key={k} href={href} onClick={(e) => { e.preventDefault(); openLink(href,e) }}>{renderInline(n.children, `${k}-`)}</a>
          : <span key={k}>{renderInline(n.children, `${k}-`)}</span>
      }
    }
  })
}

export function CodeBlock({ code, lang }: { code: string; lang: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="cx-md-pre-wrap">
      <div className="cx-md-pre-bar"><span>{lang || 'text'}</span>
        <button type="button" className="cx-link" onClick={() => { void window.codic?.history.copyText(code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200) }) }}>{copied ? 'Copied' : 'Copy'}</button>
      </div>
      <pre className="cx-md-pre"><code>{code}</code></pre>
    </div>
  )
}

export function Markdown({ text, plain = false }: { text: string; plain?: boolean }) {
  if (plain) return <div className="cx-md cx-md-plain">{text}</div>
  const blocks = parseBlocks(text)
  return (
    <div className="cx-md">
      {blocks.map((b, i) => {
        switch (b.type) {
          case 'heading': { const H = `h${Math.min(6, b.level + 2)}` as 'h3'; return <H key={i}>{renderInline(parseInline(b.text))}</H> }
          case 'paragraph': return <p key={i}>{renderInline(parseInline(b.text))}</p>
          case 'code': return <CodeBlock key={i} code={b.code} lang={b.lang} />
          case 'quote': return <blockquote key={i}>{renderInline(parseInline(b.text))}</blockquote>
          case 'rule': return <hr key={i} />
          case 'list': {
            const L = b.ordered ? 'ol' : 'ul'
            return <L key={i}>{b.items.map((it, j) => <li key={j}>{renderInline(parseInline(it))}</li>)}</L>
          }
        }
      })}
    </div>
  )
}

/** Last fenced code block in a Markdown string (for the copyLastCodeBlock command). */
export function lastCodeBlock(text: string): string | null {
  const blocks = parseBlocks(text).filter((b): b is Extract<Block, { type: 'code' }> => b.type === 'code')
  return blocks.length ? blocks[blocks.length - 1].code : null
}
