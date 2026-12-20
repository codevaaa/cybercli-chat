import { useEffect, useRef, useState } from 'react'
import type { BrowserGuideCommand, BrowserReading, BrowserSource, BrowserState, BrowserSuggestion } from '../../../shared/contracts'
import { Icon } from '../Icon'

export function BrowserGuide({id,page,onClose,model='auto'}:{model?:string;id:string;page?:BrowserState;onClose():void}) {
  const [question,setQuestion] = useState('')
  const [reading,setReading] = useState<BrowserReading>()
  const [choices,setChoices]=useState<BrowserSource[]>()
  const [sources,setSources]=useState<BrowserSource[]>([])
  const [suggestion,setSuggestion] = useState<BrowserSuggestion>()
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const generation = useRef(0)
  const request = (cmd:BrowserGuideCommand)=>window.codic.window.browserGuide(id,cmd)
  const cancel = ()=>{
    generation.current++
    void request({type:'cancel'}).catch(()=>{})
  }
  useEffect(()=>{
    setReading(undefined)
    setChoices(undefined)
    setSources([])
    setSuggestion(undefined)
    setError('')
    setBusy(false)
    return cancel
  },[id,page?.url,page?.loading])
  const run = async(cmd:BrowserGuideCommand)=>{
    const current = ++generation.current
    setBusy(true)
    setError('')
    setSuggestion(undefined)
    if(cmd.type!=='ask') setReading(undefined)
    try {
      const result=await request(cmd)
      if(generation.current!==current) return
      if(result.choices) {setChoices(result.choices);setSources([])}
      if(result.reading) setReading(result.reading)
      setSuggestion(result.suggestion)
    } catch(e) {
      if(generation.current===current) setError(String(e instanceof Error ? e.message : e).replace(/^Error invoking remote method .*?: Error: /,''))
    } finally {
      if(generation.current===current) setBusy(false)
    }
  }
  return <section aria-label="Browser guide" className="cx-browser-guide">
    <div><strong>Ask about this page</strong>
      <button type="button" className="cx-link" disabled={busy || !page || page.loading} onClick={()=>void run({type:'sources'})}>{choices?'Refresh tabs':'Compare tabs'}</button>
      <button type="button" className="cx-link" onClick={onClose} aria-label="Close browser guide"><Icon name="close"/></button>
    </div>
    {choices && <details open={!reading}><summary>{choices.length?'Include up to three more tabs':'No other loaded tabs in this profile'}</summary>
      {choices.map(tab=>{
        const included=sources.some(item=>item.id===tab.id)
        return <label key={tab.id} style={{display:'block'}}>
          <input type="checkbox" checked={included} style={{minWidth:0}} disabled={busy || (!included && sources.length>=3)} onChange={()=>{
            setSources(included?sources.filter(item=>item.id!==tab.id):[...sources,tab])
            setReading(undefined);setSuggestion(undefined)
          }}/> {tab.title} · <bdi dir="ltr">{tab.url}</bdi>
        </label>
      })}
    </details>}
    <small className="cx-muted">Preview text locally. Sending shares {sources.length+1} page excerpt{sources.length?'s':''}, link labels and your question with <strong>{model.replace(/^endpoint:/,'')}</strong> and counts toward usage.</small>
    <form onSubmit={event=>{event.preventDefault(); if(reading && !busy && question.trim()) void run({type:'ask',question,reading,model})}}>
      <input className="cx-input" placeholder="What would you like to find?" aria-label="Browser question" maxLength={1200} value={question} onChange={e=>setQuestion(e.target.value)} disabled={busy}/>
      {busy ? <button className="cx-button" type="button" onClick={()=>{cancel();setBusy(false);setReading(undefined)}}>Stop</button>
        : <button type="button" className="cx-button" disabled={!page || !!page.loading || !!page.error} onClick={()=>void run({type:'read',sources})}>{reading?'Refresh excerpt':'Preview text'}</button>}
      {reading && <button className="cx-button primary" type="submit" disabled={busy || !question.trim()}>Send</button>}
    </form>
    {reading && <details open={!suggestion && !busy}><summary>Page excerpt · {reading.links.length} {reading.links.length===1?'link':'links'}</summary>
      <p>{reading.text}</p>{reading.links.length>0 && <ol>{reading.links.map((label,i)=><li key={i}>{label}</li>)}</ol>}
      {reading.sources?.map((source,i)=><div key={source.id}><strong>{i+2}. {source.title}</strong> · <bdi dir="ltr">{source.url}</bdi><p>{source.text}</p></div>)}
    </details>}
    {busy && <small role="status">Working…</small>}
    {error && <small role="alert">{error}</small>}
    {suggestion && <div className="cx-guide-answer" role="status">
      <p>{suggestion.answer}</p>
      {suggestion.citations?.length?<details open><summary>Quotes matched to the preview</summary>
        {suggestion.citations.map(({source,quote},i)=>{
          const origin=source===1?page:reading?.sources?.[source-2]
          return origin && <blockquote key={i}>
            <q>{quote}</q><br/>
            <button className="cx-link" type="button" onClick={()=>window.dispatchEvent(new CustomEvent('codic-activate-source',{detail:origin.id}))}>
              [{source}] <bdi dir="ltr">{origin.url}</bdi>
            </button>
          </blockquote>
        })}
      </details>:<small className="cx-muted">No matching quotes returned. Check the preview.</small>}
      {suggestion.destination && <><bdi dir="ltr">{suggestion.destination}</bdi>
        <button className="cx-button" type="button" onClick={()=>void run({type:'follow',destination:suggestion.destination!})}>Open suggested link</button>
      </>}
    </div>}
  </section>
}
