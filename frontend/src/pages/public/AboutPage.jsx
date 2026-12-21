import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowUpRight, Check, Link2, Pause, Play, AudioLines, Code2, Braces, ArrowRight } from 'lucide-react'
import { motion, useReducedMotion, useScroll, useTransform } from 'framer-motion'
import SEOHead from '@components/seo/SEOHead'
import './about.css'

const people = [
  {
    id:'chandan-pandey', name:'Chandan Pandey', role:'Founder & CEO',
    photo:'/chandan.jpeg?v=2', tone:'#ffa67c', focus:'Product direction',
    text:'Chandan started Codeva so he could compare AI models in a single conversation. With Codic, he’s taking that idea into the codebase, where developers can run agents side by side and review each change.',
    background:'His work spans full-stack development, cybersecurity and digital forensics. He also founded CyberMind CLI and Syaahi.',
    project:['Explore Codic','/codic'], portfolio:'https://chandanpandey.netlify.app/',
  },
  {
    id:'rishab-thakur', name:'Rishab Thakur', role:'Co-founder & CTO',
    photo:'/Rishab_thakur.jpeg', tone:'#b6c3fa', focus:'Platform architecture',
    text:'Rishab leads engineering at Codeva. His focus is the architecture behind the workspace, from the services that handle a conversation to the interfaces developers use to build on it.',
    background:'A shared platform lets people select a model in chat and work with the same model names through the developer API.',
    project:['Read the API reference','/api-reference'],
  },
  {
    id:'manish-kumar-singh', name:'Manish Kumar Singh', role:'Co-founder · Cloud, DevOps & frontend',
    photo:'/manish.jpeg', tone:'#91d5bf', focus:'Infrastructure & interfaces',
    text:'Manish co-founded Codeva and works on both the cloud infrastructure behind Codeva and the frontend people use every day. His work connects the release process to the experience of opening the app.',
    background:'That work brings together deployment, service availability and the details of how the interface behaves across screen sizes.',
    project:['View service status','/status'],
  },
]

const products = [
  [AudioLines,'Chat & voice','Talk through a problem, switch assistants or pick up an earlier conversation.','/voice'],
  [Code2,'Codic','Take a task into your repository and inspect the proposed changes.','/codic'],
  [Braces,'Developer API','Turn the prompts you rely on into a repeatable part of your application.','/api-reference'],
]
const principles = [
  ['01','Choose the right model','Compare the six assistants by task and see which ones your plan includes.','/models'],
  ['02','Decide what to share','Read how Codeva handles account information and workspace data.','/privacy-policy'],
  ['03','Check the answer','Try a prompt in the playground and inspect the output before you use it.','/playground'],
]

function Profile({person:p,index,still}) {
  const ref = useRef(null)
  const {scrollYProgress} = useScroll({target:ref,offset:['start end','end start']})
  const y = useTransform(scrollYProgress,[0,1],['-5%','5%'])
  const [copy,setCopy] = useState('')
  useEffect(()=>{
    if(!copy) return
    const timer=setTimeout(()=>setCopy(''),2500)
    return ()=>clearTimeout(timer)
  },[copy])
  async function share() {
    const url = new URL('#'+p.id,window.location.href)
    try { await navigator.clipboard.writeText(url.href); setCopy('Link copied') }
    catch { window.location.hash=p.id; setCopy('Link in address bar') }
  }
  return <article ref={ref} id={p.id} className="ab-profile" style={{'--tone':p.tone}}>
    <div className="ab-photo">
      <motion.img loading="lazy" decoding="async" src={p.photo} alt={p.name} style={still ? {} : {y}}/>
      <span>0{index+1} &nbsp; / &nbsp; 03</span>
    </div>
    <motion.div className="ab-bio" initial={still?false:{opacity:0,y:32}} whileInView={{opacity:1,y:0}}
      viewport={{once:true,amount:.1}} transition={{duration:still?0:.55}}>
      <small>{p.focus}</small>
      <h3>{p.name}</h3>
      <strong>{p.role}</strong>
      <p>{p.text}</p><p>{p.background}</p>
      <div className="ab-links">
        {p.portfolio && <a href={p.portfolio} target="_blank" rel="noopener noreferrer">Portfolio <ArrowUpRight size={17}/></a>}
        <Link to={p.project[1]}>{p.project[0]} <ArrowRight size={16}/></Link>
        <button onClick={share} aria-label={'Copy profile link for '+p.name} title="Copy profile link">
          {copy ? <Check size={16}/> : <Link2 size={17}/>}
        </button>
        <span role="status">{copy}</span>
      </div>
    </motion.div>
  </article>
}

export default function AboutPage() {
  const reduce = useReducedMotion()
  const [paused,setPaused] = useState(false)
  const still=paused || reduce
  const {scrollY,scrollYProgress}=useScroll()
  const y=useTransform(scrollY,[0,760],[0,100])
  useEffect(()=>{
    const target=document.getElementById(location.hash.slice(1))
    if (!target) return
    const frame=requestAnimationFrame(()=>target.scrollIntoView({block:'start'}))
    return ()=>cancelAnimationFrame(frame)
  },[])
  return <div className={'ab-page'+(still?' ab-still':'')}>
    <SEOHead title="About Codeva | Our work and team" path="/about"
      description="Meet Chandan Pandey, Rishab Thakur and Manish Kumar Singh, the team building Codeva and Codic."/>
    <motion.div className="ab-progress" style={{scaleX:scrollYProgress}}/>
    <div className="cv-wrap">
      <header className="ab-intro">
        <div>
          <small>About Codeva</small>
          <h1>One question.<br/><em>More than<br/>one answer.</em></h1>
          <p>Codeva began with a simple idea. What if you could ask a question once and compare how different AI models answer it?</p>
          <a href="#topic-0" className="ab-pill">Meet the team <ArrowDown size={17}/></a>
        </div>
        <motion.div className="ab-stack" style={still?{}:{y}}>
          <svg aria-hidden="true" viewBox="0 0 500 500" fill="none">
            {Array.from({length:16},(_,i)=><ellipse key={i} cx="250" cy="250" rx="244" ry={120+i*8} transform={'rotate('+i*11+' 250 250)'} stroke="currentColor" strokeWidth=".65"/>)}
          </svg>
          {people.map((p,i)=><a key={p.id} href={'#'+p.id} aria-label={'Meet '+p.name} style={{'--tone':p.tone}}>
            <div><img src={p.photo} alt="" fetchPriority="high"/></div><span>{['Chandan','Rishab','Manish'][i]} <ArrowUpRight size={14}/></span>
          </a>)}
          {!reduce && <button onClick={()=>setPaused(!paused)} aria-label={paused?'Play animations':'Pause animations'}>
            {paused?<Play size={15}/>:<Pause size={15}/>}
          </button>}
        </motion.div>
      </header>
      <nav className="ab-index" aria-label="On this page">
        {['The team','Our principles','Products','Join us'].map((name,i)=>
          <a key={name} href={'#topic-'+i}><span>0{i+1}</span>{name}<ArrowDown size={16}/></a>)}
      </nav>
      <section id="topic-0">
        <small>01 / The team</small>
        <h2>The people behind <em>Codeva</em></h2>
        {people.map((person,i)=><Profile key={person.id} person={person} index={i} still={still}/>)}
      </section>
    </div>
    <section id="topic-1" className="ab-paper">
      <div className="cv-wrap">
        <div><small>02 / Our principles</small><h2>What matters<br/>in our <em>tools</em></h2></div>
        <div>{principles.map(([n,title,body,route])=><Link to={route} key={n}><span>{n}</span><div><h3>{title}</h3><p>{body}</p></div><ArrowUpRight size={23}/></Link>)}</div>
      </div>
    </section>
    <div className="cv-wrap">
      <section id="topic-2">
        <small>03 / Products</small><h2>How it all <em>fits together</em></h2>
        <div className="ab-products">{products.map(([Icon,name,body,url],i)=>
          <motion.div key={name} initial={still?false:{opacity:0,y:30}} whileInView={{opacity:1,y:0}} viewport={{once:true}} transition={{duration:still?0:.45,delay:still?0:i*.09}}>
            <Link to={url} style={{'--tone':people[i].tone}}><Icon size={36} strokeWidth={1.35}/><ArrowUpRight size={23}/><h3>{name}</h3><p>{body}</p></Link>
          </motion.div>)}</div>
      </section>
      <section id="topic-3" className="ab-close">
        <small>04 / Join us</small><h2>Work with <em>us.</em></h2>
        <Link className="ab-pill" to="/careers">Careers <ArrowUpRight size={17}/></Link>
        <Link className="ab-pill" to="/contact">Contact the team <ArrowRight size={17}/></Link>
      </section>
    </div>
  </div>
}
