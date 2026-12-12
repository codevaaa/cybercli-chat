import { useState } from 'react'
import { ActionMenu, type MenuEntry } from '../ActionMenu'
import { threadTitle, type Thread } from '../protocol'
import { queuedCount, threadActions } from '../session'
import { settingsClient, useDesktopSettings } from '../settingsClient'
import { threadStore } from '../threadStore'
import { callAppServer } from '../appServerClient'
import type { DialogRequest } from '../dialogs/dialogTypes'
import { Dialog } from '../dialogs/Dialog'
import { itemsToMarkdown } from '../thread/ThreadItems'
import type { WorkspaceInfo } from '../../../shared/contracts'

type Page = 'Chat actions' | 'Move to project' | 'Move to section' | 'Branch chat' | 'Share' | 'Copy'
export type MenuAnchor = {anchor:HTMLElement; row:string; thread:Thread}
export function ThreadMenu({target,projects,activeThreadId,onClose,onRename,onDialog,notify}:{
  target:MenuAnchor; projects:WorkspaceInfo[]; activeThreadId:string|null; onClose():void; onRename():void;
  onDialog(d:DialogRequest):void; notify(message:string):void
}) {
  const {anchor,thread} = target
  const {id,cwd} = thread
  const settings=useDesktopSettings()
  const [page,setPage] = useState<Page>('Chat actions')
  const [creating,setCreating] = useState(false)
  const [name,setName] = useState('')
  const [destination,setDestination] = useState<WorkspaceInfo|null>(null)
  const sectionMap = settings['thread-sections'] as Record<string,string>
  const sections = [...new Set(Object.values(sectionMap).filter(Boolean))].sort((a,b)=>a.localeCompare(b))
  const list=(key:string)=>(settings[key] as string[])??[]
  const pinned=list('pinned-thread-ids').includes(id)
  const unread=list('unread-thread-ids').includes(id)
  const run = (task:Promise<unknown>,notice?:string)=>{
    onClose()
    void task.then(()=>{if(notice) notify(notice)}).catch(e=>notify(e instanceof Error?e.message:String(e)))
  }
  const save=(patch:Record<string,unknown>)=>run(settingsClient.set(patch).then(ok=>{
    if(!ok) throw new Error(settingsClient.lastError??'Unable to save the change.')
  }))
  const toggle=(key:string)=>save({[key]:list(key).includes(id)?list(key).filter(x=>x!==id):[...list(key),id]})
  const dialog=(request:DialogRequest)=>{onClose();onDialog(request)}
  const copy=(s:string)=>run(window.codic.history.copyText(s),'Copied.')
  const moveToSection=(section:string)=>{
    const next={...sectionMap}
    if(section) next[id]=section
    else delete next[id]
    save({'thread-sections':next,'pinned-thread-ids':list('pinned-thread-ids').filter(x=>x!==id)})
  }
  const move=async(project:WorkspaceInfo)=>{
    if(queuedCount(id)) throw new Error('Clear queued messages before moving this chat.')
    await callAppServer('codic/thread/move',{threadId:id,cwd:project.path})
    const next={...sectionMap}
    delete next[id]
    await settingsClient.set({'thread-sections':next,'pinned-thread-ids':list('pinned-thread-ids').filter(x=>x!==id)})
  }
  if (creating) return <Dialog title="New section" onClose={onClose}>
    <form onSubmit={e=>{e.preventDefault();if(name.trim()) moveToSection(name.trim())}}>
      <input autoFocus className="cx-input" value={name} onChange={e=>setName(e.target.value)} aria-label="Section name" placeholder="Section name" maxLength={48}/>
      <div className="cx-actions cx-modal-actions">
        <button type="button" className="cx-button" onClick={onClose}>Cancel</button>
        <button type="submit" className="cx-button primary" disabled={!name.trim()}>Move to section</button>
      </div>
    </form>
  </Dialog>
  if (destination) return <Dialog title="Move chat to another project?" onClose={onClose}>
    <p className="cx-modal-body">Future turns will use <strong>{destination.path}</strong> with this conversation’s history. Files stay where they are. Checkpoints can be restored only in their original project.</p>
    <div className="cx-actions cx-modal-actions">
      <button type="button" className="cx-button" onClick={onClose}>Cancel</button>
      <button type="button" className="cx-button primary" onClick={()=>run(move(destination),'Chat moved.')}>Move chat</button>
    </div>
  </Dialog>
  const sub=(label:Exclude<Page,'Chat actions'>,icon:string,separator=false):MenuEntry=>({label,icon,separator,submenu:true,select:()=>setPage(label)})
  const back=()=>setPage('Chat actions')
  const entries:MenuEntry[] = page==='Chat actions'?[
    {label:'Rename',icon:'compose',key:'R',select:onRename},
    {label:pinned?'Unpin':'Pin',icon:'pin',key:'P',select:()=>pinned?dialog({type:'unpinThread',threadId:id}):toggle('pinned-thread-ids')},
    {label:unread?'Mark as read':'Mark as unread',icon:'eye',key:'U',select:()=>toggle('unread-thread-ids')},
    {label:'Open in new window',icon:'window',key:'W',select:()=>run(window.codic.window.chatAction(id,'open'))},
    sub('Move to project','folder'),sub('Move to section','panel'),
    sub('Branch chat','branch',true),sub('Share','share',true),sub('Copy','copy'),
    {label:'Archive',icon:'archive',key:'A',separator:true,select:()=>{
      if(threadStore.get().activeTurn[id]) return dialog({type:'stopAndArchive',threadId:id})
      run(threadActions.archive(id).then(()=>{if(activeThreadId===id && window.location.hash==='#/local/'+encodeURIComponent(id)) window.location.hash='#/new'}))
    }},
    {label:'Permanently delete',icon:'trash',danger:true,select:()=>dialog({type:'deleteThread',threadId:id})},
  ]:[{label:page,icon:'back',select:back}]
  switch(page){
    case 'Move to project':
      for(const project of projects) entries.push({label:(settings['project-names'] as Record<string,string>)[project.path]||project.name,title:project.path,icon:project.path===cwd?'check':'folder',disabled:project.path===cwd,select:()=>setDestination(project)})
      entries.push({label:'Manage projects',separator:true,icon:'folder',select:()=>{onClose();window.location.hash='#/projects'}})
      break
    case 'Move to section':
      for (const label of sections) entries.push({label,icon:sectionMap[id]===label?'check':'panel',select:()=>moveToSection(label)})
      entries.push({label:'New section…',icon:'plus',select:()=>setCreating(true)})
      if(sectionMap[id]) entries.push({label:'Remove from section',icon:'close',select:()=>moveToSection('')})
      break
    case 'Branch chat':
      entries.push({label:'Fork',icon:'branch',select:()=>run(threadActions.fork(id).then(t=>{window.location.hash='#/local/'+encodeURIComponent(t.id)}))},
        {label:'Summarize into a new chat',icon:'spark',select:()=>dialog({type:'summarize',threadId:id})})
      break
    case 'Share':
      entries.push({label:'Save messages as Markdown',icon:'download',select:()=>run(window.codic.window.chatAction(id,'save').then(saved=>{if(saved)notify('Messages saved.')}))},
        {label:'Link pull request',icon:'branch',select:()=>dialog({type:'linkPr',threadId:id})})
      break
    case 'Copy':
      entries.push({label:'Chat title',icon:'chat',select:()=>copy(threadTitle(thread))},
        {label:'Working directory',icon:'folder',disabled:!cwd,select:()=>copy(cwd)},
        {label:'Chat ID',icon:'copy',select:()=>copy(id)},
        {label:'Conversation as Markdown',icon:'file',select:()=>run(callAppServer<{thread:Thread}>('thread/read',{threadId:id,includeTurns:true})
          .then(result=>window.codic.history.copyText(itemsToMarkdown(result.thread.turns.flatMap(t=>t.items)))),'Conversation copied.')})
      break
  }
  return <ActionMenu anchor={anchor} label={page} close={onClose} entries={entries} back={page==='Chat actions'?undefined:back}/>
}
