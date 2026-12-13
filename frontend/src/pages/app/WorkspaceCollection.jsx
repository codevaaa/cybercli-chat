import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, ArrowUpRight, Folder, Layers, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuthStore } from '@stores/authStore.js'
import { CodevaWordmark } from '../../components/ui/CodevaLogo'
import api from '../../lib/api'
import { MODELS, workspaceModel } from './workspaceModels'
import './directory.css'
import './collection.css'

function Editor({ item, project, removing, onClose, save }) {
  const dialog = useRef(null)
  const label = project ? 'project' : 'workflow'
  const title = (removing ? 'Delete ' : item._id ? 'Edit ' : 'New ') + label
  useEffect(()=>{ dialog.current.showModal() },[])
  function submit(event) {
    event.preventDefault()
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    if (!removing && (!fields.name.trim() || (!project && !fields.prompt.trim()))) return
    save.mutate({ id:item._id, removing, fields })
  }
  return <dialog aria-labelledby="collection-title" ref={dialog} onCancel={e=>{if(save.isPending)e.preventDefault()}} onClose={onClose}>
    <form onSubmit={submit}>
      <div className="cv-collection-row">
        <h2 id="collection-title">{title}</h2>
        <button type="button" aria-label="Close" disabled={save.isPending} onClick={onClose}><X size={19}/></button>
      </div>
      {removing ? <p>Delete “{item.name}”? {project && 'Existing chats will stay in your library.'} This cannot be undone.</p> :
        <>
          <label>Name<input name="name" required pattern=".*\S.*" maxLength={100} defaultValue={item.name}/></label>
          <label>Description<input name="description" maxLength={2000} defaultValue={item.description}/></label>
          <label>{project ? 'Project instructions' : 'Prompt template'}
            <textarea name={project?'custom_instructions':'prompt'} rows={5} maxLength={project?5000:20000}
              required={!project} defaultValue={project?item.custom_instructions:item.prompt}
              onChange={e=>e.target.setCustomValidity(!project && !e.target.value.trim() ? 'Enter a prompt.' : '')}
              placeholder={project?'What should every chat in this project know?':'Write a prompt to reuse in new chats.'}/>
          </label>
          <label>Starting model<select name="model" defaultValue={workspaceModel(item.model).id}>
            {MODELS.map(model=><option value={model.id} key={model.id}>{model.tag}</option>)}
          </select></label>
        </>}
      {save.isError && <p role="alert">Could not {removing?'delete':'save'} this {label}. Check your connection and try again.</p>}
      <div className="cv-collection-actions">
        <button type="button" disabled={save.isPending} onClick={onClose}>Cancel</button>
        <button className="primary" disabled={save.isPending}>{save.isPending?'Working…':removing?'Delete':item._id?'Save changes':'Create '+label}</button>
      </div>
    </form>
  </dialog>
}

export default function WorkspaceCollection({kind}) {
  const project=kind==='projects'
  const label=project?'project':'workflow'
  const title=project?'Projects':'Workflows'
  const Icon=project?Folder:Layers
  const [search,setSearch]=useState('')
  const [sort,setSort]=useState('recent')
  const [editor,setEditor]=useState(null)
  const owner=useAuthStore(s=>s.user?.id)
  const cache=useQueryClient()
  const queryKey=[kind,owner]
  const {data=[],isLoading,isError,refetch}=useQuery({
    queryKey, retry:1,
    queryFn:async ({signal})=>{
      const {data}=await api.get('/'+kind,{signal})
      const items=Array.isArray(data)?data:data?.[kind]
      if (!Array.isArray(items)) throw new Error('Invalid collection')
      return items
    }
  })
  const chats=useQuery({
    queryKey:['workspaceDirectory','library',owner],
    enabled:project,
    queryFn:async ({signal})=>{
      const {data}=await api.get('/chat',{signal})
      if (!Array.isArray(data?.threads)) throw new Error('Invalid library')
      return data.threads
    }
  })
  const grouped=new Map()
  for(const thread of chats.data || []) {
    if(!thread.project_id) continue
    if(!grouped.has(thread.project_id)) grouped.set(thread.project_id,[])
    grouped.get(thread.project_id).push(thread)
  }
  const save=useMutation({
    mutationFn:async ({id,removing,fields})=>{
      const path='/'+kind+(id?'/'+encodeURIComponent(id):'')
      if (removing) return api.delete(path)
      return id ? api.put(path,fields) : api.post(path,fields)
    },
    onSuccess:async (_,action)=>{
      if (!action.removing) setSearch('')
      if (action.removing && project) await cache.invalidateQueries({queryKey:['workspaceDirectory','library',owner]})
      await cache.invalidateQueries({queryKey})
      setEditor(null)
    }
  })
  function open(item={},removing=false) {
    save.reset()
    setEditor({item,removing})
  }
  const results=data.filter(item=>[item.name,item.description,item.prompt,item.custom_instructions]
    .join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  if (sort==='name') results.sort((a,b)=>a.name.localeCompare(b.name))
  return <main className="cv-directory cv-collection">
    <header><Link to="/chat"><CodevaWordmark size={31}/></Link><Link to="/chat"><ArrowLeft size={15}/>Back to chat</Link></header>
    <section>
      <small>Workspace / {title}</small>
      <div className="cv-collection-row">
        <div><h1>{title}</h1><p>{project?'Keep related chats together with shared instructions.':'Save prompts and start a fresh draft with your chosen model.'}</p></div>
        <div className="cv-collection-actions">
          {project && <Link to="/projects/studio/new">Build an app / ऐप बनाएं <ArrowUpRight size={16}/></Link>}
          <button className="primary" onClick={()=>open()}><Plus size={17}/>New {label}</button>
        </div>
      </div>
      <div className="cv-tools">
        <label><Search size={17}/><input type="search" aria-label={'Search '+kind} placeholder={'Search '+kind} value={search} onChange={e=>setSearch(e.target.value)}/></label>
        <select value={sort} aria-label={'Sort '+kind} onChange={e=>setSort(e.target.value)}>
          <option value="recent">Recently updated</option><option value="name">Name A–Z</option>
        </select>
      </div>
      {project && chats.isError && <p role="alert">Could not load chats. <button onClick={()=>chats.refetch()}>Retry</button></p>}
      {isError && <p role="alert">Could not load {kind}. <button onClick={()=>refetch()}>Retry</button></p>}
      {isLoading ? <p role="status">Loading {kind}…</p> : !results.length && !isError ?
        <div className="cv-collection-empty">
          <div className="cv-collection-stack" aria-hidden="true"><i/><i/><i><Icon size={36}/></i></div>
          <h2>{data.length?'No matches':'Create your first '+label}</h2>
          {data.length ? <button onClick={()=>setSearch('')}>Clear search</button> :
            <button onClick={()=>open()}>{project?'Add project instructions':'Write a template'} <ArrowUpRight size={16}/></button>}
        </div> :
        <div className="cv-collection-grid">{results.map(item=>
          <article key={item._id}>
            <div className="cv-collection-row">
              <Icon size={25}/>
              <div className="cv-collection-actions">
                <button aria-label={'Edit '+item.name} onClick={()=>open(item)}><Pencil size={16}/></button>
                <button aria-label={'Delete '+item.name} onClick={()=>open(item,true)}><Trash2 size={16}/></button>
              </div>
            </div>
            <h2>{item.name}</h2>
            <p>{item.description || (project?item.custom_instructions:item.prompt)}</p>
            {project && grouped.has(item._id) && <details>
              <summary>Chats ({grouped.get(item._id).length})</summary>
              {grouped.get(item._id).map(thread=><Link key={thread._id} to={'/chat/'+thread._id}>{thread.title || 'Untitled chat'}</Link>)}
            </details>}
            <small>{workspaceModel(item.model).tag}{item.updatedAt && ' · '+new Date(item.updatedAt).toLocaleDateString()}</small>
            <div className="cv-collection-row">
              <Link to={'/chat?'+label+'='+encodeURIComponent(item._id)}>{project?'Start chat':'Open draft'}<ArrowUpRight size={16}/></Link>
              {project && <Link to={'/projects/studio/'+item._id}>App studio</Link>}
            </div>
          </article>
        )}</div>}
    </section>
    {editor && <Editor {...editor} project={project} save={save} onClose={()=>setEditor(null)}/>}
  </main>
}
