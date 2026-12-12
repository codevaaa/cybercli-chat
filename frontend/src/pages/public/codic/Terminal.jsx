import { useEffect, useRef, useState } from 'react'
import { Pause, Play } from 'lucide-react'

export default function Terminal() {
  const canvas = useRef(null)
  const terminal = useRef(null)
  const [paused, setPaused] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const respectPreference = event => setPaused(event.matches)
    media?.addEventListener?.('change', respectPreference)
    return () => media?.removeEventListener?.('change', respectPreference)
  }, [])

  useEffect(() => {
    if (!window.WebGL2RenderingContext || !window.ResizeObserver || !window.IntersectionObserver) {
      setFailed(true)
      return
    }
    const surface = canvas.current
    let alive = true
    const fallback = () => {
      terminal.current?.dispose()
      terminal.current = null
      setFailed(true)
      setReady(false)
    }
    surface.addEventListener('webglcontextlost', fallback)
    import('./terminalScene').then(({ startTerminal }) => {
      if (!alive) return
      // Browsers can expose the interface with GPU access disabled by policy.
      const context = surface.getContext('webgl2', { antialias: true, alpha: true, powerPreference: 'low-power' })
      if (!context) { fallback(); return }
      terminal.current = startTerminal(surface, context)
      setReady(true)
    }).catch(() => { if (alive) fallback() })
    return () => {
      alive = false
      surface.removeEventListener('webglcontextlost', fallback)
      terminal.current?.dispose()
      terminal.current = null
    }
  }, [])

  useEffect(() => { terminal.current?.pause(paused) }, [ready, paused])

  return (
    <div className="codic-stage">
      {!ready && <img src="/codic/terminal.webp" alt="A cream and orange desktop terminal with a smiling face" />}
      <canvas ref={canvas} aria-hidden="true" />
      {ready && <>
        <button type="button" className="codic-screen-button" aria-label="Change the terminal greeting" title="Tap the terminal"
          onPointerMove={event => {
            const rect = event.currentTarget.getBoundingClientRect()
            terminal.current?.point((event.clientX - rect.left) / rect.width * 2 - 1, (event.clientY - rect.top) / rect.height * 2 - 1)
          }}
          onPointerLeave={() => terminal.current?.point(0, 0)}
          onClick={() => terminal.current?.greet()} />
        <button type="button" className="codic-motion" onClick={() => setPaused(value => !value)} aria-label={paused ? 'Play animation' : 'Pause animation'}>
          {paused ? <Play size={15} /> : <Pause size={15} />}
        </button>
      </>}
      {!failed && ready && <span aria-hidden="true" className="codic-hint">Tap to say hello</span>}
    </div>
  )
}
