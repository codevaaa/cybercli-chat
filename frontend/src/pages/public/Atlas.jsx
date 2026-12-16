import {useEffect,useRef,useState} from 'react'
import {Link} from 'react-router-dom'
import {ArrowUpRight,Pause,Play} from 'lucide-react'
import SEOHead from '@components/seo/SEOHead'
import Terminal from './codic/Terminal'
import './codic/launch.css'
import './atlas.css'

// Two folded hemispheres connected by a midline. Project the points and depth
// sort the lit paths. No GPU context, texture download or external assets.
function Circuit({stack}) {
  const ref=useRef(null)
  const [paused,toggle]=useState(()=>window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  useEffect(()=>{
    const el=ref.current,ctx=el.getContext('2d')
    if(!ctx||!window.IntersectionObserver||!window.ResizeObserver)return
    let frame,visible=false,time=0,last=0,tilt=0
    const lines=[]
    for(const side of [-1,1])for(let i=0;i<30;i++){
      const a=(i+.5)*Math.PI/30,points=[]
      for(let j=0;j<=84;j++){
        const b=j*Math.PI/42
        const pulse=1+.064*Math.sin(9*b+Math.sin(a*7)*2)+.036*Math.cos(17*a+3*b)
        const k=Math.sin(a)*pulse
        points.push([side*(.055+.52*k*(1+Math.cos(b))),.88*Math.cos(a)*pulse+.12*Math.sin(b)*k,.96*k*Math.sin(b)])
      }
      lines.push(points)
    }
    function draw(now){
      if(!paused&&visible) frame=requestAnimationFrame(draw)
      if(last&&now-last<32)return
      time+=paused?0:Math.min(50,now-last)*.001
      last=now
      const w=el.clientWidth,h=el.clientHeight,d=Math.min(1.6,window.devicePixelRatio||1)
      if(!w||!h)return
      if(el.width!==Math.round(w*d)||el.height!==Math.round(h*d)){el.width=w*d;el.height=h*d}
      const r=Math.min(w,h)*.36
      ctx.setTransform(d,0,0,d,w*d/2,h*d/2);ctx.clearRect(-w/2,-h/2,w,h)
      const yaw=.43+.38*Math.sin(time*.62)+tilt
      const c=Math.cos(yaw),s=Math.sin(yaw)
      const project=([x,y,z])=>{const depth=z*c-x*s;return [(x*c+z*s)*r,(y*.94-depth*.32)*r,depth]}
      const layers=stack?Array.from({length:6},(_,i)=>{
        const y=(i-2.5)*.33+Math.sin(time*2+i*.4)*.05
        return [[-1,y,-.72],[1,y,-.72],[1,y,.72],[-1,y,.72],[-1,y,-.72]]
      }):lines
      const paths=layers.map(line=>line.map(project))
      if(!stack)paths.sort((a,b)=>a[0][2]-b[0][2])
      paths.forEach((line,i)=>{
        ctx.beginPath();line.forEach(([x,y])=>ctx.lineTo(x,y))
        if(stack){ctx.fillStyle='#231a18ed';ctx.fill()}
        ctx.lineWidth=stack?1.8:1.25
        ctx.strokeStyle='rgba(255,'+(115+Math.round(85*i/paths.length))+',110,'+(.28+.67*i/paths.length)+')';ctx.stroke()
        const p=line[Math.floor((time*.22+i*.37)%1*(line.length-1))]
        ctx.fillStyle='#ffe8c8';ctx.beginPath();ctx.arc(p[0],p[1],stack?3:1.8,0,7);ctx.fill()
      })
    }
    const observer=new IntersectionObserver(([e])=>{visible=e.isIntersecting;cancelAnimationFrame(frame);last=0;if(visible)draw(performance.now())})
    observer.observe(el)
    const resize=new ResizeObserver(()=>{if(paused){last=0;draw(performance.now())}})
    resize.observe(el)
    el.onpointermove=e=>{if(!paused)tilt=e.offsetX/el.clientWidth-.5}
    return ()=>{visible=false;observer.disconnect();resize.disconnect();cancelAnimationFrame(frame);el.onpointermove=null}
  },[paused,stack])
  return <div className="at-circuit"><canvas aria-hidden="true" ref={ref}/><button aria-label={paused?'Play animation':'Pause animation'} onClick={()=>toggle(!paused)}>{paused?<Play size={15}/>:<Pause size={15}/>}</button></div>
}

export function Atlas({title,summary,category,art,actions=[],children,path}) {
  const host=useRef(null)
  useEffect(()=>{
    const section=document.getElementById(location.hash.slice(1))
    if(section&&host.current.contains(section))section.scrollIntoView()
  },[path])
  useEffect(()=>{
    if(!window.IntersectionObserver||!window.matchMedia||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return
    const el=host.current
    let observer,disposed=false,context
    import('gsap').then(({gsap})=>{
      if(disposed)return
      context=gsap.context(()=>{
        gsap.from(el.querySelectorAll('.at-intro>*'),{opacity:0,y:16,stagger:.065,duration:.48,ease:'power2.out'})
      },el)
      observer=new IntersectionObserver(entries=>entries.forEach(e=>{
        if(e.isIntersecting){observer.unobserve(e.target);gsap.from(e.target,{opacity:.35,y:20,duration:.52,clearProps:'opacity,transform'})}
      }))
      el.querySelectorAll('.at-section').forEach(n=>observer.observe(n))
    }).catch(()=>{})
    return ()=>{disposed=true;observer?.disconnect();context?.revert()}
  },[])
  return <div className="at-shell" ref={host}><SEOHead title={title} description={summary} path={path}/>
    <header className="at-hero" data-art={art||'none'}><div className="at-intro">
      <span className="at-eyebrow">{category}</span><h1>{title}</h1><p>{summary}</p>
      {!!actions.length&&<div className="at-actions">{actions.map(([label,to])=><Link key={to} to={to}>{label}<ArrowUpRight size={15}/></Link>)}</div>}
    </div>{art==='computer'?<Terminal/>:art?<Circuit stack={art==='stack'}/>:null}</header>
    {children}
  </div>
}
export function Group({title,children,id}){return <section id={id} className="at-section"><h2>{title}</h2>{children}</section>}
export function Paths({items}){return <div className="at-paths">{items.map(([title,text,to],i)=>{
  const Inner=to?Link:'div'
  return <Inner key={title} to={to}><small>0{i+1}</small><strong>{title}{to&&<ArrowUpRight size={18}/>}</strong><p>{text}</p></Inner>
})}</div>}
