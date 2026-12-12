import {Link} from 'react-router-dom'
import {ArrowUp} from 'lucide-react'
import {FOOTER_SECTIONS} from '@lib/constants'
import {CodevaWordmark} from '@components/ui/CodevaLogo'
export default function Footer(){
  return <footer className="cv-footer"><div className="cv-wrap">
    <div className="cv-end"><Link to="/"><CodevaWordmark size={44}/></Link>
      <button onClick={()=>window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})}>Back to top <ArrowUp size={15}/></button>
    </div>
    <div className="cv-links">{FOOTER_SECTIONS.map((group,i)=><div key={group.title}>
      <h2>{group.title}</h2>
      {i===0&&<><Link to="/codic">Codic desktop</Link><Link to="/chrome-extension">Chrome extension</Link></>}
      {i===1&&<><Link to="/chat">AI chat</Link><Link to="/codic/account">Codic account</Link></>}
      {group.links.map(l=><Link to={l.href} key={l.href}>{l.label}</Link>)}
    </div>)}</div>
    <div className="cv-end"><small>© {new Date().getFullYear()} Codeva</small><Link to="/contact">Contact the team ↗</Link></div>
  </div></footer>
}
