import { memo, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion, AnimatePresence, useReducedMotion, useScroll, useTransform } from 'framer-motion'
import { ArrowUpRight, ArrowRight, ArrowDown, Pause, Play } from 'lucide-react'
import { MODELS } from '../app/workspaceModels'
import './modelGallery.css'

const artwork = [
  ['#f3aa84', 5, 'Turn rough notes into clear messages, stories and drafts.'],
  ['#83d9bb', 3, 'Get quick answers or pull the key points out of a long read.'],
  ['#ff8175', 4, 'Trace a bug, review a patch or work through a new feature.'],
  ['#ecc576', 7, 'Compare sources and build an argument from the evidence.'],
  ['#b2a3ff', 6, 'Check claims, spot contradictions and find gaps in a draft.'],
  ['#83c4ed', 8, 'Weigh trade-offs and turn a complicated goal into a plan.'],
]
export const MODEL_CARDS = MODELS.map((m, i) => ({
  id: m.id, name: m.tag, provider: 'Codeva', themeColor: artwork[i][0],
  tier: m.paid ? 'Pro' : 'Free', description: artwork[i][2], capabilities: m.caps,
  petals: artwork[i][1], index: i,
}))

// Project a twisted ring onto the page. Build the paths once, then rotate just
// the parent layer so scroll and hover never have to re-compute the geometry.
function contours(lobes, count) {
  return Array.from({length: count}, (_, i) => {
    const phase = Math.PI * 2 * i / count
    let path = ''
    for (let j = 0; j < 200; j++) {
      const t = j * Math.PI / 100
      const angle = t + 0.17 * Math.sin(lobes * t + phase)
      const r = 58 + 13 * Math.sin(t * lobes) + 20 * Math.cos(t * 2 + phase)
      path += (j ? 'L' : 'M') + (r * Math.cos(angle)).toFixed(2) + ' ' + (r * Math.sin(angle)).toFixed(2)
    }
    return path + 'Z'
  })
}
const shapes = new Map(artwork.map(([,n]) => [n, contours(n, 22)]))
const halo = contours(3, 72)
const Sculpture = memo(function Sculpture({ petals }) {
  const paths = petals ? shapes.get(petals) : halo
  return <svg aria-hidden="true" viewBox="-105 -105 210 210" fill="none" className="mg-art">
    {!petals && <>
      <circle r="101" stroke="currentColor" strokeDasharray=".3 1.9" strokeWidth="1.3" opacity=".56"/>
      <circle r="96" stroke="currentColor" strokeWidth=".17" opacity=".5"/>
      {MODEL_CARDS.map(({themeColor,id}, i) => <circle key={id} r="1.65" cy="-96" fill={themeColor} transform={'rotate('+i*60+')'}/>)}
    </>}
    <g stroke="currentColor" strokeWidth={petals ? 1.15 : 0.36}>
      {paths.map((d,i) => <path key={i} d={d} opacity={0.48+0.4*Math.cos(i/paths.length*6.28)}/>)}
    </g>
  </svg>
})

export default function ModelsPage() {
  const [filter,setFilter] = useState('All')
  const reduced = useReducedMotion()
  const [paused,setPaused] = useState(false)
  const still = reduced || paused
  const { scrollY, scrollYProgress } = useScroll()
  const rotate = useTransform(scrollY, [0,700], [0,85])
  const offset = useTransform(scrollY, [0,700], [0,70])
  const results = MODEL_CARDS.filter(m => filter === 'All' || m.tier === filter)
  return <div className={'cv-catalog mg'+(still?' mg-still':'')}>
    <motion.div className="mg-progress" style={{scaleX:scrollYProgress}}/>
    <div className="cv-wrap">
      <header className="mg-hero">
        <motion.div initial={still ? false : {opacity:0,y:20}} animate={{opacity:1,y:0}} transition={{duration:.55}}>
          <div className="mg-eyebrow"><span/> Codeva models</div>
          <h1>Find your <em>model.</em></h1>
          <p>Six assistants for different kinds of work. Start with two for free, or unlock all six with Pro.</p>
          <a href="#assistants" className="mg-explore">Explore models <ArrowDown size={16}/></a>
        </motion.div>
        <div className="mg-stage">
          <motion.div style={still ? {} : {rotate,y:offset}}><Sculpture/></motion.div>
          {!reduced && <button aria-label={paused ? 'Play animations' : 'Pause animations'} onClick={()=>setPaused(!paused)}>
            {paused ? <Play size={14}/> : <Pause size={14}/>}
          </button>}
        </div>
      </header>
      <section id="assistants" aria-label="Model catalog">
        <div className="mg-tabs">
          {['All','Free','Pro'].map((tier,i) => <button key={tier} aria-pressed={filter===tier} onClick={()=>setFilter(tier)}>
            {filter===tier && <motion.span layoutId="model-filter" transition={{duration:still ? 0 : .22}}/>}
            {['All Models','Free','Pro'][i]} <small>{[6,2,4][i]}</small>
          </button>)}
          <Link to="/pricing">Compare plans <ArrowUpRight size={16}/></Link>
        </div>
        <div aria-live="polite" className="sr-only">{results.length} models available</div>
        <motion.div className="mg-grid" layout={!still}>
          <AnimatePresence mode="popLayout">
            {results.map((model,i) => <motion.article key={model.id} layout={!still}
              initial={still ? false : {opacity:0,y:28}} whileInView={{opacity:1,y:0}}
              viewport={{once:true,amount:.08}} exit={{opacity:0}}
              transition={{duration:still?0:.36,delay:still?0:(i%3)*.065}}
              style={{'--ink':model.themeColor}}>
              <div className="mg-meta"><span>0{model.index+1} / 06</span><b>{model.tier}</b></div>
              <Sculpture petals={model.petals}/>
              <h3>{model.name}</h3>
              <p>{model.description}</p>
              <div className="mg-actions">
                <Link to={'/models/'+model.id} aria-label={'Details for '+model.name}>Details <ArrowUpRight size={15}/></Link>
                <Link to={'/chat?model='+encodeURIComponent(model.id)} aria-label={'Chat with '+model.name}>Open in chat <ArrowRight size={16}/></Link>
              </div>
            </motion.article>)}
          </AnimatePresence>
        </motion.div>
      </section>
    </div>
  </div>
}
