import Terminal from '../public/codic/Terminal'
import '../public/codic/launch.css'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import { MotionConfig } from 'framer-motion'
import { CodevaMark } from '../../components/ui/CodevaLogo'
import { authFlowQuery } from '../../lib/authFlow.js'
import './authScene.css'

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
        <div className="auth-computer"><Terminal/></div>
        <div className="auth-caption">
          <strong>{label==='Codic' ? <>From browser<br/>to <em>desktop.</em></> : <>Pick up where<br/>you <em>left off.</em></>}</strong>
          <p>{label==='Codic' ? 'Complete sign-in on the computer where you opened Codic.' : 'One account for chat, projects and Codic.'}</p>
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
