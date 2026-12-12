import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import type { CompanionState } from '../../../shared/contracts'
import { builtInPets, defaultLibrary, maxCustomPets, petShapes, type Pet, type PetLibrary, type PetShape } from '../../../shared/pets'
import { Dialog } from '../dialogs/Dialog'
import { Icon } from '../Icon'
import './pets.css'

const Model = lazy(()=>import('../../CompanionModel3D'))
const shapes:Record<PetShape,string> = {bot:'Robot',octopus:'Octopus',owl:'Owl',sprout:'Sprout'}
export function shortcutLabel(key:string | null) {
  return key?.replace('Super', window.codic?.app?.getPlatform?.()==='darwin' ? 'Cmd':'Win') ?? ''
}
export function usePetState() {
  const [state,setState] = useState<CompanionState>({activity:'idle',enabled:false,library:defaultLibrary,shortcut:null})
  const [error,setError] = useState('')
  useEffect(()=>{
    const api = window.codic?.companion
    if (!api?.getState) return
    let live = true
    let fresh = false
    const off = api.onStateChange(s=>{fresh=true;setState(s)})
    void api.getState().then(s=>{if(live && !fresh) setState(s)}).catch(e=>{if(live) setError(String(e.message))})
    return ()=>{live=false;off()}
  },[])
  const toggle = async () => {
    try {setError(''); await window.codic.companion.toggle()}
    catch(e) { setError(e instanceof Error ? e.message : 'Could not change pet visibility.') }
  }
  return {state,error,setError,toggle}
}

function Preview({pet}:{pet:Pet}) {
  const [fallback,setFallback] = useState(false)
  const unavailable = useCallback(()=>setFallback(true),[])
  const [play,setPlay] = useState(false)
  return <span className="cx-pet-preview" onPointerEnter={()=>setPlay(true)} onPointerLeave={()=>setPlay(false)}>
    {fallback ? <span className="cx-pet-fallback" style={{background:pet.color}}>{shapes[pet.variant]}</span>
      : <Suspense fallback={<span>Loading…</span>}><Model activity={play?'working':'idle'} preview variant={pet.variant} color={pet.color} onFallback={unavailable}/></Suspense>}
  </span>
}

export function PetsPage() {
  const {state:{enabled,library,shortcut},error,setError,toggle} = usePetState()
  const [draft,setDraft] = useState<Pet|null>(null)
  const [saving,setSaving] = useState(false)
  const [confirming,setConfirming] = useState(false)
  const editing = library.custom.some(p=>p.id===draft?.id)
  const dismiss = ()=>{setDraft(null);setError('');setConfirming(false)}
  const save = async (next:PetLibrary) => {
    if(saving) return
    setSaving(true)
    try {await window.codic.companion.configure(next);dismiss()}
    catch(e){setError(e instanceof Error ? e.message : 'Unable to save pets.')}
    finally {setSaving(false)}
  }
  return <section className="cx-pets">
    <div className="cx-pet-heading">
      <p>{shortcut ? <>Show and focus your pet with <kbd>{shortcutLabel(shortcut)}</kbd></> : 'Show your companion here or in the account menu.'}</p>
      <button className="cx-button" onClick={()=>void toggle()}>{enabled?'Hide mini':'Show mini'}</button>
    </div>
    <div className="cx-pet-heading"><h3>My pets</h3>
      <button className="cx-button" disabled={library.custom.length>=maxCustomPets} onClick={()=>{setError('');setDraft({id:'custom-'+crypto.randomUUID(),name:'',color:'#9970ff',variant:'octopus'})}}>Create pet</button>
    </div>
    {error && !draft && <p role="alert" className="cx-error">{error}</p>}
    <div className="cx-pet-grid">
      <button className="cx-pet-tile" aria-pressed={library.selected==='none'} disabled={saving} onClick={()=>void save({...library,selected:'none'})}>
        <span className="cx-pet-preview"><span className="cx-mini-demo"><Icon name="compose"/><Icon name="activity"/><Icon name="chevron"/></span></span>
        <strong>None</strong><small>Keep only the mini controls.</small>
      </button>
      {[...builtInPets,...library.custom].map(pet=><div key={pet.id} className="cx-pet-holder">
        <button className="cx-pet-tile" disabled={saving} aria-label={'Choose '+pet.name} aria-pressed={library.selected===pet.id} onClick={()=>void save({...library,selected:pet.id})}>
          <Preview pet={pet}/><strong>{pet.name}</strong><small>{builtInPets.find(p=>p.id===pet.id)?.description ?? 'Custom '+shapes[pet.variant].toLowerCase()}</small>
        </button>
        {pet.id.startsWith('custom-') && <button type="button" className="cx-link" aria-label={'Edit '+pet.name} onClick={()=>{setError('');setDraft(pet)}}><Icon name="compose"/></button>}
      </div>)}
    </div>
    {draft && <Dialog title={editing?'Edit pet':'Create pet'} onClose={dismiss}>
      <form className="cx-create-pet" onSubmit={e=>{
        e.preventDefault()
        const custom = editing ? library.custom.map(p=>p.id===draft.id ? draft : p) : [...library.custom,draft]
        void save({custom,selected:draft.id})
      }}>
        <Preview pet={draft}/>
        <label>Name<input className="cx-input" autoFocus required maxLength={32} placeholder="Name your pet" value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
        <label>Character<select className="cx-select" value={draft.variant} onChange={e=>setDraft({...draft,variant:e.target.value as PetShape})}>
          {petShapes.map(s=><option key={s} value={s}>{shapes[s]}</option>)}
        </select></label>
        <label>Color<input type="color" value={draft.color} onChange={e=>setDraft({...draft,color:e.target.value})}/></label>
        {error && <p role="alert" className="cx-error">{error}</p>}
        <div className="cx-actions cx-modal-actions">
          {editing && <button type="button" disabled={saving} className="cx-button danger" onClick={()=>{
            if(!confirming) {setConfirming(true);return}
            void save({selected:library.selected===draft.id?'codi':library.selected,custom:library.custom.filter(p=>p.id!==draft.id)})
          }}>{confirming?'Confirm removal':'Remove'}</button>}
          <button type="button" className="cx-button" onClick={dismiss}>Cancel</button>
          <button className="cx-button primary" disabled={!draft.name.trim() || saving}>Save and select</button>
        </div>
      </form>
    </Dialog>}
  </section>
}
