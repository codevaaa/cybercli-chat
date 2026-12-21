import {useState,useEffect} from 'react'
import {Link} from 'react-router-dom'
import {ArrowUpRight, Play, Square, Check} from 'lucide-react'
import WorkspaceBar from './WorkspaceBar'
import {useTTS} from '../../hooks/useTTS'
import {VOICE_MODELS,savedVoiceIndex} from './voiceChoices'
import './directory.css'
import './voiceStudio.css'

export default function VoiceStudio({settings=false}) {
  const [index,select]=useState(savedVoiceIndex)
  const [sample,setSample]=useState('Welcome to Codeva. What would you like to work on today?')
  const [,refresh]=useState(0)
  const {voiceSettings:voice,providers,voices,updateVoiceSettings:update,getAvailableVoices,speak,stop,isPlaying,isLoading,fallback,unlock,output}=useTTS()
  const busy=isPlaying || isLoading
  const active=VOICE_MODELS[index]
  useEffect(()=>{
    const changed=()=>refresh(count=>count+1)
    window.speechSynthesis?.addEventListener('voiceschanged',changed)
    return ()=>{
      window.speechSynthesis?.removeEventListener('voiceschanged',changed)
      stop()
    }
  },[stop])
  function choose(i) {
    stop()
    select(i)
    localStorage.setItem('voice_page_index',String(i))
    if (voice.provider!=='browser') update({voice:VOICE_MODELS[i].id})
  }
  function change(fields) {
    stop()
    update(fields)
  }
  function preview(){
    if(busy) return stop()
    unlock()
    if(!settings && voice.provider!=='browser') update({voice:active.id})
    speak(sample)
  }
  return <main className="cv-directory cv-voice">
    <WorkspaceBar voiceSettings={settings}/>
    <section>
      <small>Workspace / Audio</small>
      <h1>{settings?'Voice settings':'Voice studio'}</h1>
      <p>{settings?'Choose how Codeva reads messages aloud on this device.':'Choose a voice to preview before opening a hands-free conversation.'}</p>
      <div className="cv-voice-grid">
        <article style={{'--tone':settings?'#d97757':active.color}}>
          <div className={'cv-voice-orb'+(busy?' speaking':'')} aria-hidden="true">
            {Array.from({length:17},(_,i)=><i key={i} style={{height:12+48*Math.abs(Math.cos(i*1.8))+'px',animationDelay:-i*.21+'s'}}/>)}
          </div>
          <h2>{settings?'Read aloud':active.label}</h2>
          {fallback ? <p role="status">Using browser speech where supported.</p> : busy && <p role="status">{output==='murf'?'Murf':output==='fish'?'Fish Audio':output==='browser'?'Browser':'Google Gemini'}</p>}
          <button onClick={preview} disabled={!sample.trim() || (settings && voice.provider==='browser' && !voices.length)}>
            {busy?<Square size={14}/>:<Play size={14}/>} {busy?'Stop preview':'Preview voice'}
          </button>
        </article>
        <div className="cv-voice-controls">
            <label>Provider<select value={voice.provider} onChange={e=>{
              const provider=e.target.value
              change({provider,voice:provider!=='browser'?active.id:getAvailableVoices(provider)[0]?.id})
            }}>{providers.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          {settings ? <>
            {voices.length ? <label>Reading voice<select value={voice.voice} onChange={e=>change({voice:e.target.value})}>
              {voices.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}
            </select></label> : <p role="status">No browser voices are available on this device.</p>}
            {voice.provider==='browser' && <label>Pitch · {voice.pitch.toFixed(1)}<input type="range" min=".5" max="2" step=".1" value={voice.pitch} onChange={e=>change({pitch:Number(e.target.value)})}/></label>}
          </> : VOICE_MODELS.map((v,i)=>
            <button key={v.id} aria-pressed={i===index} onClick={()=>choose(i)}>
              <i style={{background:v.color}}/><div><strong>{v.label}</strong><p>{v.desc}</p></div>{i===index && <Check size={17}/>}
            </button>)}
          <label>Speed · {voice.speed.toFixed(2)}×<input type="range" min=".5" max="2" step=".05" value={voice.speed} onChange={e=>change({speed:Number(e.target.value)})}/></label>
          <label>Preview text<textarea rows={3} maxLength={500} value={sample} onChange={e=>setSample(e.target.value)}/></label>
          <div>
            <Link to={settings?'/settings':'/voice-settings'}>{settings?'General settings':'Voice settings'}</Link>
            <Link to="/voice-chat">Open voice chat <ArrowUpRight size={16}/></Link>
          </div>
        </div>
      </div>
    </section>
  </main>
}
