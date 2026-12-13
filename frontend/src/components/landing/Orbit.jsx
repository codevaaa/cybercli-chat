import {useEffect,useRef} from 'react'

// Rotating wave field sampled on a sphere, with inclined satellite tracks.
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
      const hue=[17,37,192][phase], spin=t*.72, pitch=.33+tilt
      const project=(x,y,z)=>{
        const h=y*cos(pitch)-z*sin(pitch),d=y*sin(pitch)+z*cos(pitch)
        const k=s*.355/(1-d*.22)
        return [s*.5+(x*.894+h*.448)*k,s*.5+(h*.894-x*.448)*k,d]
      }
      ctx.save()
      ctx.globalCompositeOperation='lighter'
      const halo=ctx.createRadialGradient(s*.42,s*.42,0,s*.5,s*.5,s*.5)
      halo.addColorStop(0,'hsla('+hue+' 95% 50% / .19)')
      halo.addColorStop(.7,'hsla('+hue+' 95% 50% / .06)')
      halo.addColorStop(1,'transparent')
      ctx.fillStyle=halo
      ctx.fillRect(0,0,s,s)
      for(let j=-38;j<=38;j++){
        const lat=j*PI/78,r=cos(lat),y=sin(lat)
        const n=Math.ceil(r*155)
        for(let i=0;i<n;i++){
          const lon=(i+j*.25)*2*PI/n+spin
          const wave=sin(lon*3+lat*5+t)*cos(lat*4-t)*r
          const radius=r*(1+.13*wave+.03*cos(lon*8+lat*7))
          const [u,v,z]=project(radius*cos(lon),y+.045*wave,radius*sin(lon))
          const intensity=Math.min(1,.42+.41*z+.3*wave+.18*cos(lat*12+lon*2))
          if(intensity<.07)continue
          ctx.fillStyle='hsl('+(hue+wave*8)+' 96% '+(44+intensity*39)+'%)'
          ctx.globalAlpha=intensity
          const size=s*(.001+.004*intensity)
          ctx.fillRect(u,v,size,size)
        }
      }
      for(let i=0;i<3;i++){
        const orbit=u=>project((1.26+i*.04)*cos(u),(.08+i*.16)*sin(u),1.15*sin(u))
        ctx.beginPath()
        for(let k=0;k<=180;k++)ctx.lineTo(...orbit(k*PI/90).slice(0,2))
        ctx.globalAlpha=.34-i*.08
        ctx.strokeStyle='#ffe6d6'
        ctx.lineWidth=s*.0012
        ctx.stroke()
        const [x,y]=orbit(t*(1+i*.4)+i*2.2)
        const star=ctx.createRadialGradient(x,y,0,x,y,s*.048)
        star.addColorStop(0,'white')
        star.addColorStop(.16,'hsl('+hue+' 100% 71%)')
        star.addColorStop(1,'transparent')
        ctx.globalAlpha=.97
        ctx.fillStyle=star
        ctx.fillRect(x-s*.05,y-s*.05,s*.1,s*.1)
      }
      ctx.restore()
    }
    function resume(){cancelAnimationFrame(frame);prev=0;draw(0)}
    function pointer(e){if(!paused&&!motion.matches)target=(e.offsetX/el.clientWidth-.5)*.55}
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
