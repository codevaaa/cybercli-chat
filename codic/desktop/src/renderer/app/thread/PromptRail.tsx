import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { ThreadItem } from '../protocol'

type Prompt = Extract<ThreadItem, { type: 'userMessage' }>

function previewText(prompt: Prompt) {
  return prompt.content.map(part => part.type === 'text' ? part.text : 'name' in part ? part.name : 'Image')
    .join(' ').trim().slice(0, 150) || 'Message'
}

export function PromptRail({ items, transcript }: { items: ThreadItem[]; transcript: RefObject<HTMLDivElement | null> }) {
  const prompts = items.filter((item): item is Prompt => item.type === 'userMessage')
  const rail = useRef<HTMLElement>(null)
  const [active, setActive] = useState(0)
  const [focused, setFocused] = useState<number | null>(null)
  const [tip, setTip] = useState<{ preview: string; left: number; top: number } | null>(null)
  const selected = useRef<number | null>(null)
  const targets = () => transcript.current?.querySelectorAll<HTMLElement>('[data-user-prompt]')

  useEffect(() => {
    const el = transcript.current
    if (!el || !prompts.length) return
    const update = () => {
      // Several short prompts may share the same final scroll position.
      if (selected.current === el.scrollTop) return
      selected.current = null
      const nodes = targets()
      if (!nodes?.length) return
      const line = el.getBoundingClientRect().top + 20
      let low = 0
      let high = nodes.length - 1
      if (el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 1) low = high
      while (low < high) {
        const mid = Math.ceil((low + high) / 2)
        if (nodes[mid].getBoundingClientRect().top <= line) low = mid
        else high = mid - 1
      }
      setActive(low)
    }
    update()
    el.addEventListener('scroll', update)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    observer?.observe(el)
    return () => {
      el.removeEventListener('scroll', update)
      observer?.disconnect()
    }
  }, [transcript, prompts.length])

  useLayoutEffect(() => {
    const nav = rail.current
    const button = nav?.children[active] as HTMLButtonElement | undefined
    if (!nav || !button || nav.matches(':focus-within, :hover')) return
    if (button.offsetTop < nav.scrollTop) nav.scrollTop = button.offsetTop
    else if (button.offsetTop + button.offsetHeight > nav.scrollTop + nav.clientHeight)
      nav.scrollTop = button.offsetTop + button.offsetHeight - nav.clientHeight
  }, [active, prompts.length])

  if (!prompts.length) return null
  const show = (button: HTMLButtonElement, preview: string) => {
    const bounds = button.getBoundingClientRect()
    setTip({ preview, left: bounds.right + 9, top: bounds.top + bounds.height / 2 })
  }
  return <>
    <nav ref={rail} className="cx-turn-ticks" aria-label="Conversation timeline" onMouseLeave={() => setTip(null)}
      onScroll={() => { if (!rail.current?.contains(document.activeElement)) setTip(null) }}>
      {prompts.map((prompt, index) => {
        const preview = previewText(prompt)
        return <button key={prompt.id} type="button" aria-label={`Jump to message ${index + 1}, ${preview}`}
          aria-current={index === active ? 'location' : undefined}
          tabIndex={index === (focused ?? active) ? 0 : -1}
          onMouseEnter={e => show(e.currentTarget, preview)}
          onFocus={e => { setFocused(index); show(e.currentTarget, preview) }} onBlur={() => { setFocused(null); setTip(null) }}
          onKeyDown={e => {
            if (e.key === 'Escape') setTip(null)
            const next = e.key === 'ArrowDown' ? index + 1 : e.key === 'ArrowUp' ? index - 1
              : e.key === 'Home' ? 0 : e.key === 'End' ? prompts.length - 1 : null
            if (next === null) return
            e.preventDefault()
            const button = rail.current?.children[next]
            if (button instanceof HTMLButtonElement) button.focus()
          }}
          onClick={() => {
            setTip(null)
            targets()?.[index]?.scrollIntoView({ block: 'start', behavior: 'instant' })
            selected.current = transcript.current?.scrollTop ?? null
            setActive(index)
          }}><span /></button>
      })}
    </nav>
    {tip && <div role="tooltip" className="cx-turn-preview" style={{ left: tip.left, top: tip.top }}>{tip.preview}</div>}
  </>
}
