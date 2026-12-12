import {useEffect,useRef} from 'react'

// Perspective projection of a stack of elliptical fins along a twisted loop.
export default function Orbit({phase=0,paused=false}){
  const canvas=useRef(null)
  const angle=useRef(0)
  useEffect(()=>{
    const el=canvas.current,ctx=el.getContext('2d')
    if(!ctx)return
    let frame,visible=false,prev=0,tilt=0,target=0
    const motion=matchMedia('(prefers-reduced-motion: reduce)')
    const {sin,cos,PI}=Math
    function draw(now){
      if(!visible||document.hidden)return
      if(!paused&&!motion.matches)frame=requestAnimationFrame(draw)
      if(now&&now-prev<33)return
      if(!paused&&!motion.matches)angle.current+=Math.min(50,now-prev)*.00025
      prev=now
      tilt+=(target-tilt)*.08
      const s=el.width,t=angle.current+phase*1.63
      ctx.clearRect(0,0,s,s)
      const fins=[]
      const a=.6+sin(t)*.34+tilt,b=-.63+phase*.51+sin(t*.6)*.12
      const project=(x,y,z)=>{
        const h=y*cos(a)-z*sin(a),d=y*sin(a)+z*cos(a),k=s*.295/(1-d*.18)
        return [s*.5+(x*cos(b)-h*sin(b))*k,s*.5+(h*cos(b)+x*sin(b))*k,d]
      }
      for(let i=0;i<134;i++){
        const u=2*PI*i/134,twist=u*1.5+t
        const r=1+.09*sin(3*u+t),z=.30*sin(2*u+t)
        const pts=[]
        for(let j=0;j<46;j++){
          const v=2*PI*j/46
          const m=.55*cos(v),n=.29*sin(v)
          const radius=r+m*cos(twist)-n*sin(twist)
          pts.push(project(radius*cos(u),radius*sin(u),z+m*sin(twist)+n*cos(twist)))
        }
        fins.push({pts,d:project(r*cos(u),r*sin(u),z)[2],u})
      }
      fins.sort((a,b)=>a.d-b.d)
      for(const {pts,d,u} of fins){
        const [x,y]=pts[0],[xx,yy]=pts[23]
        const g=ctx.createLinearGradient(x,y,xx,yy)
        const light=.5+.5*cos(u*3+t*1.6)
        const hue=[16,28,197][phase]
        const shade=(l)=>'hsl('+hue+' 86% '+l+'%)'
        g.addColorStop(0,shade(28+light*43+d*9))
        g.addColorStop(.22,shade(13+light*22))
        g.addColorStop(.6,shade(6+light*8))
        g.addColorStop(1,shade(23+(1-light)*40+d*9))
        ctx.beginPath()
        for(const [x,y] of pts)ctx.lineTo(x,y)
        ctx.closePath()
        ctx.fillStyle=g
        ctx.fill()
        ctx.strokeStyle='hsla('+(hue+8)+' 96% '+(68+light*20)+'% / '+(.46+.21*d+.21*light)+')'
        ctx.lineWidth=s*.00115
        ctx.stroke()
      }
    }
    function resume(){cancelAnimationFrame(frame);prev=0;draw(0)}
    function pointer(e){target=(e.offsetX/el.clientWidth-.5)*.55}
    const resize=new ResizeObserver(()=>{
      el.width=el.height=Math.min(1450,Math.round(el.clientWidth*Math.min(2,devicePixelRatio)))
      resume()
    })
    const observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;resume()})
    observer.observe(el);resize.observe(el)
    el.addEventListener('pointermove',pointer)
    document.addEventListener('visibilitychange',resume)
    motion.addEventListener('change',resume)
    return ()=>{cancelAnimationFrame(frame);observer.disconnect();resize.disconnect();el.removeEventListener('pointermove',pointer);document.removeEventListener('visibilitychange',resume);motion.removeEventListener('change',resume)}
  },[phase,paused])
  return <canvas ref={canvas} aria-hidden="true" className="cv-orbit"/>
}
