import { useEffect, useState, type ReactNode } from 'react'
import { Icon } from '../Icon'
import './codicLanding.css'

const examples = [
  { action: 'Explore', icon: 'search', prompt: 'Show me how a request moves through this project.' },
  { action: 'Edit', icon: 'compose', prompt: 'Add a loading state to the search results.' },
  { action: 'Review', icon: 'branch', prompt: 'Review my changes and flag any missing tests.' },
] as const

// The three faces and terminal prompt follow assets/brand/codic-logo.svg.
// Separate paths let the mark assemble without animating the rest of the UI.
function AnimatedMark() {
  return <svg className="cx-intro-mark" viewBox="0 0 128 128" fill="none" aria-hidden="true">
    <path className="cx-intro-spine" d="M28 38a14 14 0 0 0-7 12v28a14 14 0 0 0 7 12l11-14V52z" fill="#f28c68" />
    <path className="cx-intro-top" d="m39 52 25-15 20 12 17-10-28-17a17 17 0 0 0-18 0L28 38z" fill="#ffb594" />
    <path className="cx-intro-bottom" d="m28 90 27 16a17 17 0 0 0 18 0l28-17-17-10-20 12-25-15z" fill="#d97757" />
    <g stroke="#fff4e8" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round">
      <path className="cx-intro-chevron" pathLength="1" d="m57 51 16 13-16 13" />
      <path className="cx-intro-cursor" d="M82 64h17" />
    </g>
  </svg>
}

// Interpolate between two contours to draw the copper ribbon along each edge.
const contours = Array.from({ length: 42 }, (_, i) =>
  <path key={i} d={`M-40 ${330 - i * 4} C140 ${310 - i * 7} 190 ${-80 + i * 6} 365 ${60 + i * 1.5} S540 ${125 - i * 4} 650 ${8 - i * 4}`} />
)

function ProductIntro() {
  const [example, setExample] = useState<typeof examples[number]>(examples[0])
  const [paused, setPaused] = useState(document.hidden)
  useEffect(() => {
    const onVisibility = () => setPaused(document.hidden)
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  return <aside className="cx-intro" aria-label="About Codic" data-paused={paused}>
    <svg className="cx-intro-wave" viewBox="0 0 600 800" preserveAspectRatio="none" aria-hidden="true" fill="none" stroke="currentColor">
      <g>{contours}</g>
      <g transform="rotate(180 300 400)">{contours}</g>
    </svg>
    <div className="cx-intro-brand">
      <AnimatedMark />
      <span>Codic</span>
    </div>
    <div className="cx-intro-examples">
      <div role="group" aria-label="Example prompts">
        {examples.map(item => <button key={item.action} type="button" aria-pressed={example === item}
          onClick={() => setExample(item)}><Icon name={item.icon} size={16} />{item.action}</button>)}
      </div>
      <p aria-live="polite" aria-atomic="true"><span key={example.action}>“{example.prompt}”</span></p>
    </div>
  </aside>
}

export function CodicLanding({ children }: { children: ReactNode }) {
  return <div className="cx-welcome cx-landing">
    <div className="cx-landing-content">{children}</div>
    <ProductIntro />
  </div>
}
