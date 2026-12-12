import { useEffect, useState } from 'react'
import type { CodicEditorInfo, GitStatusInfo } from '../../../shared/contracts'
import type { TokenUsage } from '../protocol'
import { Icon } from '../Icon'
import { threadActions } from '../session'
import { emitCommand } from '../commandEvents'
import { ActionMenu } from '../ActionMenu'
import { settingsClient,useDesktopSettings } from '../settingsClient'
import { effectiveKeys, formatAccelerator, getCommand, sanitizeOverrides } from '../../../shared/commands'
import { preferredEditor } from './topMenuModel'

function editorGlyph(editor:CodicEditorInfo) {
  const colors: Record<string,string> = {vscode:'#087ac1',kiro:'#845be6',antigravity:'#157d81',trae:'#24844d',mrcodevaa:'#a25630'}
  if(editor.id==='file-manager') return <Icon name="folder"/>
  const color = colors[editor.id]
  return color ? <span className="cx-editor-icon" aria-hidden="true" style={{background:color}}>{editor.label.charAt(0)}</span> : <Icon name="window"/>
}

interface Props {
  cwd: string | null
  title: string
  threadId: string | null
  usage?: TokenUsage
  running: boolean
  onCommit(): void
  onClose(): void
  notify(message: string, kind?: 'info' | 'error'): void
}

export function ProjectCard({ cwd,title,threadId,usage,running,onCommit,onClose,notify }: Props) {
  const [editors,setEditors] = useState<CodicEditorInfo[]>([])
  const [anchor,setAnchor] = useState<HTMLElement|null>(null)
  const settings = useDesktopSettings()
  const selected = preferredEditor(editors,settings['preferred-editor'])
  const shortcut = effectiveKeys(getCommand('openInEditor')!,sanitizeOverrides(settings.keybindingOverrides))[0]
  const hint = shortcut ? formatAccelerator(shortcut,window.codic?.app.getPlatform()) : ''
  const launch = async(editor:CodicEditorInfo)=>{
    setAnchor(null)
    if(!cwd || busy) return
    setBusy(true)
    try {
      await window.codic.project.openInEditor({workspacePath:cwd, editorId:editor.id})
      if(!await settingsClient.set({'preferred-editor':editor.id})) notify('Could not save your preferred editor.','error')
    } catch(e) {fail(e)} finally {setBusy(false)}
  }
  const [git,setGit] = useState<GitStatusInfo | null>(null)
  const [busy,setBusy] = useState(false)
  useEffect(() => {
    let active = true
    if (!cwd) return
    const update = () => {
      void window.codic.git.status(cwd).then(g => { if (active) setGit(g) }).catch(() => { if (active) setGit(null) })
    }
    void window.codic.project.probeEditors().then(list => { if (active) setEditors(list) }).catch(() => {})
    update()
    window.addEventListener('focus',update)
    return () => { active = false; window.removeEventListener('focus',update) }
  }, [cwd,running])
  const fail = (e:unknown) => notify(e instanceof Error ? e.message : String(e),'error')
  const folder = cwd?.split(/[\\/]/).pop()
  const limit = usage?.contextWindow
  return <aside className="cx-project-card" aria-label="Project details">
    <header><span>{title}</span><button aria-label="Hide details" onClick={onClose}><Icon name="close" size={14}/></button></header>
    <button title={cwd ?? 'Choose project'} onClick={()=> { window.location.hash = '#/projects' }}><Icon name="folder"/><span>{folder || 'Choose project'}</span><Icon name="chevron" /></button>
    <div className="cx-launcher">
      <button type="button" disabled={!cwd || !selected || busy} title={hint} onClick={()=>void launch(selected)}>
        {selected ? editorGlyph(selected) : <Icon name="window"/>}
        <span>{selected?'Open in '+selected.label:'Open in editor'}</span>
      </button>
      <button type="button" disabled={!cwd || !selected || busy} aria-label="Choose editor" aria-haspopup="menu" aria-expanded={!!anchor}
        onClick={e=>setAnchor(anchor?null:e.currentTarget)} onKeyDown={e=>{if(e.key==='ArrowDown'){e.preventDefault();setAnchor(e.currentTarget)}}}>
        <Icon name="chevron"/>
      </button>
      {anchor && <ActionMenu anchor={anchor} alignRight close={()=>setAnchor(null)} label="Open in editor"
        entries={[selected,...editors.filter(ed=>ed!==selected)].map(ed=>({
          label:ed.label,glyph:editorGlyph(ed),hint:ed===selected?hint:undefined,select:()=>void launch(ed)
        }))}/>}
    </div>
    <button disabled={!cwd} onClick={()=>emitCommand('addProjectAction')}><Icon name="plus"/>Add project script</button>
    {cwd && <><hr/>
      {git?.isRepository ? <>
        <button onClick={()=>emitCommand('switchBranch')}><Icon name="branch"/><span>{git.branch ?? 'Detached HEAD'}</span><Icon name="chevron"/></button>
        <button onClick={onCommit}><Icon name="checkCircle"/>Commit</button>
      </> : <button disabled={!git} onClick={()=>emitCommand('initializeGit')}><Icon name="branch"/>Initialize Git</button>}
      <button onClick={()=>emitCommand('openReviewTab')}><Icon name="file"/><span>Changes</span>{git?.isRepository && <small>{git.changed} files</small>}</button>
    </>}
    {threadId && <><hr/><section>
      <strong>{limit ? 'Context window' : 'Processed tokens'}</strong>
      <span>{usage?.totalTokens.toLocaleString() ?? '—'}{limit ? ' / '+limit.toLocaleString() : ''}</span>
      {limit && <progress value={usage?.totalTokens} max={limit}/>}
      {!limit && <p>The provider hasn’t reported a context limit.</p>}
      <button disabled={busy || running} onClick={()=>{
        setBusy(true)
        void threadActions.compact(threadId).then(()=>notify('Context compacted.')).catch(fail).finally(()=>setBusy(false))
      }}>{busy ? 'Compacting…' : 'Compact context'}</button>
    </section></>}
  </aside>
}
