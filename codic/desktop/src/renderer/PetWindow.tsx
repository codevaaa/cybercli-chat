import { useCallback, useRef, useEffect, useState, type FormEvent } from 'react'
import type { CompanionActivity } from '../shared/contracts.js'
import CompanionModel3D from './CompanionModel3D.js'
import { defaultLibrary, findPet } from '../shared/pets.js'
import { Icon } from './app/Icon'
import { VoiceDraft } from './app/composer/VoiceDraft'
import './PetWindow.css'

const activityCopy: Record<CompanionActivity, string> = {
  idle: 'Here with you',
  thinking: 'Thinking through your task',
  working: 'Working in your project',
  approval: 'Waiting for your approval',
  completed: 'Task completed',
  error: 'Task needs attention',
  cancelled: 'Task stopped',
}

function CompanionFallback() {
  return <div className="companion-fallback" aria-hidden="true">
    <div className="fallback-orbit fallback-orbit-one" />
    <div className="fallback-orbit fallback-orbit-two" />
    <div className="fallback-shell"><div className="fallback-face"><i /><i /><b /></div></div>
    <span className="fallback-foot fallback-foot-one" />
    <span className="fallback-foot fallback-foot-two" />
  </div>
}

export default function PetWindow() {
  const [library,setLibrary] = useState(defaultLibrary)
  const pet = findPet(library)
  const [expanded,setExpanded] = useState(false)
  const [listening,setListening] = useState(false)
  const [visible,setVisible] = useState(true)
  const [voiceSession,setVoiceSession] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const compose = () => {
    setExpanded(true)
    requestAnimationFrame(()=>input.current?.focus())
  }
  useEffect(()=>{
    const api = window.codic?.companion
    if (!api?.onStateChange) return
    let fresh = false
    const off = api.onStateChange(state=>{
      fresh = true
      setLibrary(state.library)
      setVisible(state.enabled)
      if(!state.enabled) { setExpanded(false); setListening(false) }
    })
    void api.getState().then(s=>{ if(!fresh) setLibrary(s.library) }).catch(()=>undefined)
    let pass:boolean | null = null
    const move = (event:MouseEvent) => {
      const outside = !document.elementFromPoint(event.clientX,event.clientY)?.closest('.companion-card > *')
      if (pass!==outside) { pass=outside; api.passthrough(outside) }
    }
    window.addEventListener('mousemove',move)
    return ()=>{fresh=true;off();window.removeEventListener('mousemove',move)}
  },[])
  const [prompt, setPrompt] = useState('')
  const [activity, setActivity] = useState<CompanionActivity>('idle')
  const [notice, setNotice] = useState('')
  useEffect(() => window.codic?.auth?.onSignedOut(() => {
    setVoiceSession(s => s + 1)
    setPrompt('')
    setNotice('')
    setListening(false)
    setExpanded(false)
  }), [])
  const [busy, setBusy] = useState(false)
  const [webglUnavailable, setWebglUnavailable] = useState(false)
  const showFallback = useCallback(() => setWebglUnavailable(true), [])

  useEffect(() => {
    const companion = window.codic?.companion
    if (!companion) {
      setNotice('Desktop controls are unavailable in this preview.')
      return
    }
    let active = true
    let receivedActivityEvent = false
    const unsubscribe = companion.onActivityChange((nextActivity) => {
      if (active) {
        receivedActivityEvent = true
        setActivity(nextActivity)
        setNotice('')
      }
    })
    void companion.getActivity().then((currentActivity) => {
      if (active && !receivedActivityEvent) setActivity(currentActivity)
    }).catch(() => undefined)
    return () => { active = false; unsubscribe() }
  }, [])

  useEffect(() => {
    if (!notice) return
    const timeout = window.setTimeout(() => setNotice(''), 3_200)
    return () => window.clearTimeout(timeout)
  }, [notice])

  const submitPrompt = async (event: FormEvent) => {
    event.preventDefault()
    const draft = prompt.trim()
    if (!draft || busy) return
    const companion = window.codic?.companion
    if (!companion) {
      setNotice('Open this companion in Codic desktop to place a draft.')
      return
    }
    setBusy(true)
    try {
      await companion.submitPrompt(draft)
      setPrompt('')
      setExpanded(false)
      setNotice('Draft placed in Codic for review')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not open the Codic composer.')
    } finally {
      setBusy(false)
    }
  }

  return <main className="companion-root" aria-label="Codic desktop companion">
    <section className={`companion-card companion-mood-${activity}`} aria-label="Codic companion controls">
      <div className="companion-status" role="status" aria-live="polite">
        <strong>{pet?.name ?? 'Codic mini'}</strong>
        <span>{notice || activityCopy[activity]}</span>
      </div>
      {pet && <div className="companion-stage" aria-label={pet.name} title="Drag to move">
        {!webglUnavailable && <CompanionModel3D activity={activity} color={pet.color} variant={pet.variant} onFallback={showFallback} />}
        {webglUnavailable && <CompanionFallback />}
      </div>}
      <div className="companion-toolbar">
        <button type="button" aria-label="New draft" title="New draft" onClick={compose}><Icon name="compose"/></button>
        {visible && <VoiceDraft key={voiceSession} disabled={busy} onError={setNotice} onActive={setListening}
          onText={text=>{setPrompt(old=>(old.trim() ? old.trimEnd()+' '+text : text).slice(0,4000));compose()}}/>}
        <button type="button" aria-label="Mini controls" aria-expanded={expanded} title="Mini controls" onClick={()=>setExpanded(!expanded)}><Icon name="chevron"/></button>
      </div>
      <form className="companion-prompt" hidden={!expanded} onSubmit={(event) => void submitPrompt(event)}>
        <input id="companion-prompt" ref={input} aria-label="Draft a message for Codic" value={prompt} onChange={event => setPrompt(event.target.value)} maxLength={4000} placeholder="Ask Codic…" autoComplete="off" />
        <button type="submit" disabled={!prompt.trim() || busy || listening} aria-label="Place draft in Codic composer" title="Place draft in Codic composer"><Icon name="up"/></button>
      </form>
      <div className="companion-actions" hidden={!expanded}>
        <button type="button" disabled={!window.codic?.companion} onClick={() => void window.codic?.companion?.focusApp()}>Open Codic</button>
        <button type="button" disabled={!window.codic?.companion || listening} onClick={() => void window.codic?.companion?.hide()}>Hide {pet?.name ?? 'mini'}</button>
      </div>
    </section>
  </main>
}
