import {useEffect,useState} from 'react'
import {Link} from 'react-router-dom'
import {ArrowLeft,ArrowUpRight,Check,Play,Square,SlidersHorizontal} from 'lucide-react'
import {useTTS} from '../../hooks/useTTS'
import {VOICE_MODELS,savedVoiceIndex} from './voiceChoices'
import {Lotus} from './Narad'
import './voiceStudio.css'

export default function VoiceStudio(){
  const [index,select]=useState(savedVoiceIndex)
  const [sample,setSample]=useState('Hello! What would you like to work on together?')
  const {speak,stop,isPlaying,isLoading,unlock,updateVoiceSettings,fallback}=useTTS()
  const busy=isPlaying||isLoading
  const active=VOICE_MODELS[index]
  useEffect(()=>()=>stop(),[stop])
  const preview=()=>{
    if(busy)return stop()
    unlock()
    updateVoiceSettings({provider:'auto',voice:active.id})
    speak(sample)
  }
  return <main className="vs" style={{'--orb':active.color}}>
    <header><Link to="/chat"><ArrowLeft size={16}/> Chat</Link><strong>Voice studio</strong><Link to="/chat?settings=voice"><SlidersHorizontal size={17}/> Settings</Link></header>
    <div className="vs-grid">
      <section>
        <small>01 / VOICE CHAT</small>
        <div className={'vs-wave'+(busy?' vs-busy':'')} aria-hidden>
          {Array.from({length:39},(_,i)=><i key={i} style={{height:(.2+.8*Math.sin(i/38*Math.PI))*Math.abs(24+76*Math.cos(i*1.6))+'%',animationDelay:-i*.09+'s'}}/>)}
        </div>
        <h1>Find your voice</h1>
        <div className="cv-voice-controls">{VOICE_MODELS.map((v,i)=>
          <button key={v.id} aria-pressed={i===index} onClick={()=>{stop();select(i);localStorage.setItem('voice_page_index',String(i));updateVoiceSettings({provider:'auto',voice:v.id})}}>
            <i style={{'--orb':v.color}}/><span>{v.label}<small>{v.desc}</small></span>{i===index&&<Check size={16}/>}
          </button>)}</div>
        <div className="vs-sample"><input aria-label="Preview text" value={sample} maxLength={300} onChange={e=>setSample(e.target.value)}/>
          <button aria-label={busy?'Stop preview':'Preview voice'} onClick={preview} disabled={!sample.trim()}>{busy?<Square size={15}/>:<Play size={16}/>}</button></div>
        {fallback&&<p role="status">Using your device voice.</p>}
        <Link to="/voice-chat">Open voice chat <ArrowUpRight size={18}/></Link>
      </section>
      <section><small>02 / PERSONAL COMPANION</small>
        <Lotus/><h2>Meet Narad</h2>
        <p>Talk through a plan, share a note or keep track of a deadline. Switch between messages and calls in the same conversation.</p>
        <Link to="/voice-chat?mode=narad">Open Narad <ArrowUpRight size={18}/></Link>
      </section>
    </div>
  </main>
}
