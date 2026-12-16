import {Link} from 'react-router-dom'
import {ArrowUp,ArrowUpRight} from 'lucide-react'
import {FOOTER_SECTIONS} from '@lib/constants'
import {CodevaWordmark} from '@components/ui/CodevaLogo'
export default function Footer(){
  return <footer className="cv-footer"><div className="cv-wrap">
    <div className="cv-signoff">
      <svg aria-hidden="true" viewBox="0 0 600 240" fill="none" preserveAspectRatio="xMidYMid slice">
        {Array.from({length:38},(_,i)=><path key={i} stroke="currentColor" strokeWidth=".9" d={'M0 '+(245-i*3)+' C170 '+(290-i*9)+' 200 '+(-90+i*9)+' 350 '+(68+i*5)+' S540 '+(90-i*6)+' 660 '+(25+i*2)}/>)}
      </svg>
      <Link to="/"><CodevaWordmark size={36}/></Link>
      <p>What’s on your mind?</p>
      <Link to="/chat" className="cv-pill">Start a chat <ArrowUpRight size={17}/></Link>
    </div>
    <div className="cv-end"><span>Explore Codeva</span>
      <button onClick={()=>window.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})}>Back to top <ArrowUp size={15}/></button>
    </div>
    <div className="cv-links">{FOOTER_SECTIONS.map((group,i)=><div key={group.title}>
      <h2><small>0{i+1}</small>{group.title}</h2>
      {i===0&&<><Link to="/codic">Codic desktop</Link><Link to="/chrome-extension">Chrome extension</Link></>}
      {i===1&&<><Link to="/chat">AI chat</Link><Link to="/codic/account">Codic account</Link></>}
      {group.links.map(l=><Link to={l.href} key={l.href}>{l.label}</Link>)}
    </div>)}</div>
    <div className="cv-end"><small>© {new Date().getFullYear()} Codeva</small><Link to="/contact">Contact the team ↗</Link></div>
  </div></footer>
}
