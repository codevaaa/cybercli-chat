import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Pause, Play, ArrowUpRight } from 'lucide-react'
import { MotionConfig } from 'framer-motion'
import { CodevaMark } from '../../components/ui/CodevaLogo'
import { authFlowQuery } from '../../lib/authFlow.js'
import './authScene.css'

// Keep the sign-in controls independent of the WebGL bundle and GPU support.
function Sculpture() {
  const host = useRef(null)
  const [paused, setPaused] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? true)
  const pausedRef = useRef(paused)
  useEffect(() => { pausedRef.current = paused }, [paused])
  useEffect(() => {
    if (!window.WebGL2RenderingContext) return
    const element = host.current
    let stopped = false, cleanup
    import('./authSculpture.js').then(({ createSculpture }) => {
      if (!stopped) cleanup = createSculpture(element, pausedRef)
    }).catch(() => { /* CSS artwork remains visible when WebGL is unavailable. */ })
    return () => { stopped = true; cleanup?.() }
  }, [])
  return <div className="auth-piece" ref={host}>
    <div className="auth-wire" aria-hidden="true">{Array.from({length:22},(_,i)=><i key={i} style={{transform:'rotate(' + i*8 + 'deg) rotateX(52deg)'}} />)}</div>
    <button type="button" aria-label={paused?'Play animation':'Pause animation'} onClick={()=>setPaused(p=>!p)}>
      {paused ? <Play size={14}/> : <Pause size={14}/>}
    </button>
  </div>
}

export default function AuthScene({ children, legacy = false }) {
  const [params] = useSearchParams()
  const target = params.get('redirect')
  const destination = params.get('next')==='/codic/account' ? 'Codic account' : { codic:'Codic', desktop:'Codeva Desktop', ide:'MrCodevaa', cli:'Codeva CLI' }[target] || (params.get('from') === 'extension' ? 'Codeva for Chrome' : '')
  let invalid = ''
  if (!legacy || params.get('port')) {
    try { authFlowQuery(params) } catch (error) { invalid = error.message }
  }
  const label = typeof destination === 'string' && destination ? destination : 'Codeva'
  return <MotionConfig reducedMotion="user">
    <main className={'auth-scene'+(legacy?' auth-legacy':'')}>
      <aside className="auth-art">
        <Link to="/" className="auth-wordmark" aria-label="Codeva home"><CodevaMark size={34}/>Codeva</Link>
        <Sculpture/>
        <div className="auth-caption">
          <strong>{label==='Codic' ? <>From browser<br/>to <em>desktop.</em></> : <>Pick up where<br/>you <em>left off.</em></>}</strong>
          <p>{label==='Codic' ? 'Sign in here, then open Codic on this device.' : 'One account for chat, projects and Codic.'}</p>
        </div>
      </aside>
      <section className="auth-pane" aria-label="Account access">
        <div className="auth-destination">{label} <span aria-hidden="true">/</span> Account</div>
        {invalid ? <div role="alert"><h1>Check your sign-in link</h1><p>{invalid}</p><Link className="auth-restart" to="/auth/login">Sign in on the web <ArrowUpRight size={16}/></Link></div> : children}
        <nav className="auth-support" aria-label="Account help">
          <Link to="/help">Help</Link><Link to="/legal/privacy">Privacy</Link><Link to="/legal/consumer-terms">Terms</Link>
        </nav>
      </section>
    </main>
  </MotionConfig>
}
