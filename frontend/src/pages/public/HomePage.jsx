import {useState} from 'react'
import {Link} from 'react-router-dom'
import {ArrowUpRight,ArrowRight,Pause,Play,MessagesSquare,SquareTerminal,PanelsTopLeft} from 'lucide-react'
import SEOHead,{StructuredData} from '@components/seo/SEOHead'
import Orbit from '@components/landing/Orbit'
import './home.css'

const modes=[
  {name:'Chat',icon:MessagesSquare,heading:'One question.',end:'Many angles.',body:'Compare answers from different AI models, talk through a problem, or bring your files into the conversation.',cta:'Start a chat',href:'/chat',more:'Explore models',to:'/models'},
  {name:'Code',icon:SquareTerminal,heading:'Your project.',end:'In focus.',body:'Open a local project in Codic, ask parallel agents to trace a change, then review the edits before you apply them.',cta:'Explore Codic',href:'/codic',more:'Developer tools',to:'/developers'},
  {name:'Browse',icon:PanelsTopLeft,heading:'Read closely.',end:'Write clearly.',body:'Ask about the page you’re reading. Select a paragraph and compare revisions before you replace a word.',cta:'Explore the extension',href:'/chrome-extension',more:'Read the guide',to:'/docs'}
]
const examples=[
  ['Planning','What would make this release easier to support?', 'Keep the rollout small and publish a rollback checklist.', 'Track which steps confuse new users before widening access.', 'Invite one team, track setup failures and document how to roll back.'],
  ['Design','How should a dashboard look before the first project?', 'Let people start with a blank project in one click.', 'Show an example so people understand what they can build.', 'Lead with Create project and offer a separate, clearly labeled sample.'],
  ['Writing','How can we shorten this release announcement?', 'Open with the change users will notice.', 'Keep the migration instructions easy to find.', 'Use one sentence for the change, then link to the migration guide.']
]
const paths=[
  ['Council Mode','Bring several models into one discussion and read their combined answer.','/council-mode'],
  ['Voice chat','Talk through an idea when typing gets in the way.','/voice-chat'],
  ['Projects','Keep source material and conversations together.','/projects'],
  ['Workflows','Connect recurring tasks into a sequence you can run again.','/workflows']
]
export default function HomePage(){
  const [phase,setPhase]=useState(0),[paused,pause]=useState(false),[active,select]=useState(0)
  const mode=modes[phase]
  const [example,choose]=useState(0)
  const [,question,...answers]=examples[example]
  return <div className="cv-home">
    <SEOHead title="Codeva — AI chat, coding and browser tools" description="Compare AI models, work on local projects in Codic and get writing help in your browser." path="/" structuredData={[StructuredData.organization(),StructuredData.website()]}/>
    <section className="cv-scene cv-wrap" data-art={phase}>
      <div className="cv-intro">
        <div className="cv-switch" role="group" aria-label="Explore Codeva">{modes.map(({name,icon:Icon},i)=><button key={name} aria-pressed={i===phase} onClick={()=>setPhase(i)}><Icon size={16}/>{name}</button>)}</div>
        <div aria-live="polite" key={phase} className="cv-copy">
          <h1>{mode.heading}<br/><em>{mode.end}</em></h1>
          <p>{mode.body}</p>
          <div className="cv-ctas"><Link className="cv-pill" to={mode.href}>{mode.cta}<ArrowRight size={18}/></Link><Link to={mode.to}>{mode.more}<ArrowUpRight size={16}/></Link></div>
        </div>
      </div>
      <div className="cv-show"><Orbit phase={phase} paused={paused}/>
        <button className="cv-pause" aria-label={paused?'Play animation':'Pause animation'} onClick={()=>pause(!paused)}>{paused?<Play size={15}/>:<Pause size={15}/>}</button>
      </div>
    </section>
    <section className="cv-paper"><div className="cv-wrap cv-chapters">
      <div><span className="cv-kicker">01 / Workspace</span><h2>Make room<br/>for <em>context.</em></h2><Link to="/features">All features <ArrowUpRight size={18}/></Link></div>
      <div>{paths.map(([name,body,href],i)=><article key={name}>
        <button aria-expanded={active===i} onClick={()=>select(i===active?-1:i)}><small>0{i+1}</small>{name}<span>{active===i?'−':'+'}</span></button>
        {active===i&&<div className="cv-copy"><p>{body}</p><Link to={href}>Open {name}<ArrowUpRight size={16}/></Link></div>}
      </article>)}</div>
    </div></section>
    <section className="cv-wrap cv-studio">
      <div><span className="cv-kicker">02 / Codic desktop preview</span><h2>From a question<br/>to a <em>code review.</em></h2>
        <p>Choose a provider, inspect a local project and review what changed. Try the interactive walkthrough before installing.</p>
        <Link to="/codic" className="cv-pill">Meet Codic <ArrowRight size={17}/></Link></div>
      <div className="cv-terminal"><div>●　●　●　　　 codic / review</div><pre>{'$ /swarm Trace the login flow\n\n  ↳ Routes       /auth/login\n  ↳ Session      authStore.js\n  ↳ Tests        authFlow.test.ts\n\n'}<b>✓ Ready for review</b></pre><small>Example workspace</small></div>
    </section>
    <section className="cv-lab"><div className="cv-wrap">
      <span className="cv-kicker">03 / Council Mode · Example discussion</span>
      <h2>One question.<br/><em>Two perspectives.</em></h2>
      <div className="cv-switch" role="group" aria-label="Council examples">{examples.map(([label],i)=><button key={label} aria-pressed={i===example} onClick={()=>choose(i)}>{label}</button>)}</div>
      <div key={question} aria-live="polite" className="cv-copy"><h3>{question}</h3>
      <div className="cv-voices">{answers.map((answer,i)=><div key={i}><span className="cv-kicker">{['Perspective A','Perspective B','Combined answer'][i]}</span><p>{answer}</p></div>)}</div></div>
      <Link to="/council-mode">Explore Council Mode <ArrowUpRight size={18}/></Link>
    </div></section>
    <section className="cv-wrap cv-build"><span className="cv-kicker">04 / For developers</span>
      <h2>Test your prompt.<br/><em>Then build with it.</em></h2>
      <div className="cv-ctas"><Link to="/playground" className="cv-pill">Open playground <ArrowRight size={17}/></Link><Link to="/docs">Read the docs <ArrowUpRight size={16}/></Link></div>
    </section>
    <section className="cv-wrap cv-resources">{[['Model catalog','Explore your options','/models'],['Plans and pricing','Compare plans','/pricing'],['API reference','Build with Codeva','/api-reference']].map(([label,name,url])=><Link key={url} to={url}><span className="cv-kicker">{label}</span>{name}<ArrowUpRight/></Link>)}</section>
  </div>
}
