import { ProviderStatusBanner } from '../status/ProviderStatusBanner'
import { browserIntent } from '../../../shared/browserIntent'
import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react'
import { usePopup } from '../usePopup'
import { VoiceDraft } from './VoiceDraft'
import { BrowserAttachment } from './BrowserAttachment'
import { useDraftField } from './draftState'
import { matchSkills, parseSkill, type SkillOption } from './skillCommands'
import { Icon } from '../Icon'
import { matchSlashCommands, parseSlashCommand, type SlashAction } from '../../../shared/slashCommands'
import { useAppServerQuery } from '../appServerClient'
import type { ModelInfo, UserInput } from '../protocol'
import { settingsClient, useDesktopSettings } from '../settingsClient'
import { ConfirmDialog } from '../dialogs/Dialog'
import { FilePicker } from '../dialogs/PickerDialogs'
import { MAX_CONTEXT_FILES } from '../../../shared/attachmentPolicy'
import { DEFAULT_HELPERS } from '../../../shared/swarm'
import { isEndpoint } from '../../../shared/providers'
import { followUpChoice, otherChoice, toggleFavorite, type FollowUpChoice } from './modelMenu'
import { ModelSelector } from './ModelSelector'
import { COMMAND_EVENT } from '../commandEvents'
import { cycleEffort, estimateTokens, PERMISSION_PRESETS, shouldSubmit, type EnterBehavior } from './composerLogic'

export interface ComposerSubmit {
  input: UserInput[]
  model: string | null
  effort: string | null
  approvalPolicy: string
  sandbox: string
  planMode: boolean
  /** Set when sent while a turn runs: explicit Queue or Steer button. */
  mode?: FollowUpChoice
}

export interface ComposerProps {
  browserPreview?: string
  onRemovePreview?(): void
  running: boolean
  needsSignIn?: boolean
  draftKey?: string
  threadModel?: string | null
  composerRef?: Ref<{ suggest(text: string): void }>
  disabled?: boolean
  disabledReason?: string
  placeholder?: string
  /** Project folder, used by the attach menu's file picker. */
  cwd?: string | null
  contextUsage?: { used: number; window: number | null } | null
  onSubmit(payload: ComposerSubmit): Promise<void> | void
  onSlash(action: SlashAction): void
  onGoal?(): void
  onStop?(): void
}

export function Composer(props: ComposerProps) {
  const settings = useDesktopSettings()
  const platform = window.codic?.app.getPlatform() ?? 'win32'
  const models = useAppServerQuery<{ data: ModelInfo[]; defaultModel?: string | null }>('model/list', {})
  const key = props.draftKey ? 'codic-draft-' + props.draftKey : null
  const [draft, setDraft] = useState(() => key ? sessionStorage.getItem(key) ?? '' : '')
  useEffect(() => {
    if (!key) return
    if (draft) sessionStorage.setItem(key, draft.slice(0, 64000))
    else sessionStorage.removeItem(key)
  }, [draft, key])
  const config = useAppServerQuery<{ config: Record<string, unknown> }>('config/read', {})
  useEffect(() => {
    const reload = () => { models.reload(); skills.reload(); config.reload() }
    window.addEventListener('codic-session-ready', reload)
    window.addEventListener('codic-config-changed', reload)
    return () => {
      window.removeEventListener('codic-session-ready', reload)
      window.removeEventListener('codic-config-changed', reload)
    }
  }, [])
  const [model, setModel] = useDraftField(props.draftKey, 'model')
  const [effort, setEffort] = useDraftField(props.draftKey, 'effort')
  const [selection, setPreset] = useDraftField(props.draftKey, 'permission')
  const defaultPreset = config.data?.config?.sandbox_mode === 'read-only' ? 1 : config.data?.config?.approval_policy === 'untrusted' ? 3 : 0
  const preset = selection ?? PERMISSION_PRESETS[defaultPreset]
  const [planMode, setPlanMode] = useDraftField(props.draftKey, 'plan')
  const [menu, setMenu] = useState<'model' | 'permissions' | 'attach' | null>(null)
  const attachPopup = usePopup(menu === 'attach', () => setMenu(null), 'above')
  const permissionsPopup = usePopup(menu === 'permissions', () => setMenu(null), 'above')
  const modelPopup = usePopup(menu === 'model', () => setMenu(null), 'above-end')
  const [pickFile, setPickFile] = useState(false)
  const [mentions, setMentions] = useDraftField(props.draftKey, 'files')
  const attachFiles = (files:string[]) => {
    const additions = files.filter(file=>!mentions.some(m=>m.name===file))
    if (additions.length + mentions.length > MAX_CONTEXT_FILES) { setError('Attach up to eight files per message.'); return }
    setMentions([...mentions, ...additions.map(name=>({name, path:`${props.cwd}/${name}`}))])
    setPickFile(false)
    setError('')
    ref.current?.focus()
  }
  const skills = useAppServerQuery<{data:SkillOption[]}>('skills/list', {})
  const [skill, setSkill] = useDraftField(props.draftKey, 'skill')
  const [images, setImages] = useDraftField(props.draftKey, 'images')
  const imageSlots = props.browserPreview ? 2 : 3
  const helperCount = Number(config.data?.config?.parallel_helpers ?? DEFAULT_HELPERS)
  const [pickImage, setPickImage] = useState(false)
  const [slashIndex, setSlashIndex] = useState(0)
  const [suggestionsHidden, setSuggestionsHidden] = useState(false)
  const [busy, setBusy] = useState(false)
  const [voiceActive, setVoiceActive] = useState(false)
  const [error, setError] = useState('')
  const [confirmFull, setConfirmFull] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)
  const [recoverable, setRecoverable] = useState(false)
  const [recovering, setRecovering] = useState(false)
  const [recoveryError, setRecoveryError] = useState(false)
  useEffect(() => {
    let current = true
    const check = () => {
      void window.codic?.auth?.draftRecovery?.('available').then(result => {
        if (current) setRecoverable(result === true)
      }).catch(() => {})
    }
    check()
    window.addEventListener('codic-session-ready', check)
    return () => { current = false; window.removeEventListener('codic-session-ready', check) }
  }, [])
  const recover = async (action: 'restore' | 'discard') => {
    if (recovering || draft) return
    setRecovering(true)
    setRecoveryError(false)
    try {
      const result = await window.codic.auth.draftRecovery(action)
      if (typeof result === 'string') {
        setDraft(prev => prev || result)
        requestAnimationFrame(() => ref.current?.focus())
      }
      setRecoverable(false)
    } catch { setRecoveryError(true) }
    finally { setRecovering(false) }
  }

  useImperativeHandle(props.composerRef, () => ({
    suggest(text) {
      if (busy || props.disabled) return
      setDraft((old) => old.trim() ? old.trimEnd() + '\n' + text : text)
      setError('')
      ref.current?.focus()
    },
  }), [busy, props.disabled])

  const hidden = settings['hidden-models'] as string[]
  const order = settings['model-order'] as string[]
  const ranks = new Map(order.map((key,index)=>[key,index]))
  const excluded = new Set(hidden)
  const rank = (slug:string) => ranks.get(slug) ?? order.length
  const list = (models.data?.data ?? []).filter(m => !excluded.has(m.slug)).sort((a,b) => rank(a.slug)-rank(b.slug))
  const projectModel = props.draftKey?.startsWith('new:') && props.cwd ? (settings['project-models'] as Record<string,string>)[props.cwd] : null
  const selectedSlug = model ?? (props.threadModel || projectModel || String(settings['default-chat-model']||'') || models.data?.defaultModel)
  const current = list.find((m) => !m.locked && m.slug === selectedSlug) ??
    (isEndpoint(selectedSlug) ? null : list.find((m) => !m.locked && !isEndpoint(m.slug)) ?? null)
  const efforts = current?.supportedReasoningEfforts ?? []
  const preferred = effort ?? String(config.data?.config?.model_reasoning_effort ?? '')
  const activeEffort = efforts.includes(preferred) ? preferred : current?.defaultReasoningEffort ?? null
  const slashMatches = useMemo(() => suggestionsHidden ? [] : matchSlashCommands(draft, props.running), [draft, props.running, suggestionsHidden])
  const skillMatches = useMemo(() => suggestionsHidden ? [] : matchSkills(draft, skills.data?.data ?? []), [draft, skills.data, suggestionsHidden])
  const suggestionList = useRef<HTMLUListElement>(null)
  useEffect(()=>{
    suggestionList.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({block:'nearest'})
  },[slashIndex,skillMatches,slashMatches])
  const chooseSkill=(item:SkillOption)=>{
    setSkill({type:'skill',name:item.name,path:item.path})
    setMenu(null)
    setError('')
    setDraft(current=>current.replace(/^\s*\/skill:[^\s]*\s*/i,''))
    setSlashIndex(0)
    ref.current?.focus()
  }

  useEffect(() => {
    const onCmd = (e: Event) => {
      if (ref.current?.closest('.cx-split-pane[data-active=false]')) return
      const id = (e as CustomEvent<{ id: string }>).detail?.id
      if (id === 'focusComposer') ref.current?.focus()
      else if (id === 'composer.openModelPicker') setMenu('model')
      else if (id === 'composer.openPermissions') setMenu('permissions')
      else if (id === 'composer.toggleQueueMode') void settingsClient.set({ followUpQueueMode: primaryChoice === 'queue' ? 'steer' : 'queue' })
      else if (id === 'composer.togglePlanMode') setPlanMode((v) => !v)
      else if (id === 'composer.clear') setDraft('')
      else if (id === 'composer.cycleReasoningEffort' && activeEffort) setEffort(cycleEffort(activeEffort, efforts, 0))
      else if (id === 'composer.increaseReasoningEffort' && activeEffort) setEffort(cycleEffort(activeEffort, efforts, 1))
      else if (id === 'composer.decreaseReasoningEffort' && activeEffort) setEffort(cycleEffort(activeEffort, efforts, -1))
    }
    window.addEventListener(COMMAND_EVENT, onCmd)
    return () => window.removeEventListener(COMMAND_EVENT, onCmd)
  })

  const favorites = (settings['favorite-models'] as string[]) ?? []
  const primaryChoice = followUpChoice(settings.followUpQueueMode)
  const submit = async (choice?: FollowUpChoice) => {
    let text = draft.trim()
    if (!text || busy || voiceActive || props.disabled) return
    const browser = browserIntent(text)
    if (browser) {
      if ('error' in browser) { setError(browser.error); return }
      if (images.length || mentions.length || skill || props.browserPreview) {
        setError('Remove attachments before opening a browser tab.')
        return
      }
      if (props.needsSignIn) { window.location.hash = '#/login'; return }
      window.dispatchEvent(new CustomEvent('codic-open-url', {
        detail: {url: browser.url, model: current?.slug || selectedSlug || 'auto'}
      }))
      setDraft('')
      if (key) sessionStorage.removeItem(key)
      setError('')
      return
    }
    let selectedSkill=skill
    try {
      const command=parseSkill(text,skills.data?.data??[])
      if(command) {
        if(!command.text) { chooseSkill({...command.skill,enabled:true}); return }
        selectedSkill=command.skill
        text=command.text
      }
    } catch(e) { setError(e instanceof Error ? e.message : 'Check the selected skill.'); return }
    if(selectedSkill && !skills.data?.data.some(item=>item.enabled && item.path===selectedSkill?.path)) {
      setError('This skill is unavailable. Remove it or enable it in Skills.')
      return
    }
    if (images.length > imageSlots) { setError('Remove an image or the browser capture. You can send up to three images.'); return }
    if (config.loading) { setError('Loading project permissions. Try again in a moment.'); return }
    if (config.error && !selection) { setError('Choose a permission mode to continue.'); return }
    const slash = parseSlashCommand(text)
    if (slash) {
      const action = slash.command.build(slash.argument)
      if (!action) { setError(`/${slash.command.name} needs an argument.`); return }
      if (action.type === 'toggle-plan-mode') setPlanMode((v) => !v)
      else if (action.type === 'open-model-picker') setMenu('model')
      else if (action.type === 'open-reasoning-picker') setMenu('model')
      else props.onSlash(action)
      setDraft('')
      setError('')
      return
    }
    if (props.needsSignIn) { window.location.hash = '#/login'; return }
    if (!current && (models.data?.data.length || isEndpoint(selectedSlug))) { setError('Select an available model in the model picker.'); return }
    setBusy(true)
    setError('')
    try {
      const attachments: UserInput[] = props.browserPreview ? [...images,{type:'image',url:props.browserPreview}] : images
      await props.onSubmit({ input: [{ type: 'text', text }, ...mentions.map((m) => ({ type: 'mention' as const, name: m.name, path: m.path })), ...attachments, ...(selectedSkill ? [selectedSkill] : [])], mode: props.running ? choice ?? primaryChoice : undefined, model: current?.slug ?? null, effort: activeEffort, approvalPolicy: preset.approvalPolicy, sandbox: preset.sandbox, planMode })
      if (props.browserPreview) props.onRemovePreview?.()
      if (key) sessionStorage.removeItem(key)
      setDraft('')
      setMentions([])
      setImages([])
      setSkill(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The message could not be sent.')
    } finally { setBusy(false) }
  }

  const usagePct = props.contextUsage?.window ? Math.min(100, Math.round((props.contextUsage.used / props.contextUsage.window) * 100)) : null

  return (
    <div className="cx-composer" data-plan={planMode}>
      {!isEndpoint(current?.slug ?? selectedSlug) && <ProviderStatusBanner model={current?.slug ?? selectedSlug}/> }
      {recoverable && !draft && !busy && !props.disabled && <div role="status" className="cx-tip">
        {recoveryError ? 'Could not verify your account. Retry when online.' : 'Restore unsent text here? Check the project before sending.'}{' '}
        <button type="button" className="cx-link" disabled={recovering} onClick={() => void recover('restore')}>Restore draft</button>{' '}
        <button type="button" className="cx-link" disabled={recovering} onClick={() => void recover('discard')}>Discard</button>
      </div>}
      {settings['show-educational-tips'] === true && !draft && <div className="cx-tip">Type <kbd className="cx-kbd">/</kbd> for commands. {planMode ? 'Plan mode is on.' : ''}</div>}
      {skillMatches.length>0 && (
        <ul ref={suggestionList} className="cx-slash" role="listbox" aria-label="Choose a skill">
          {skillMatches.map((s,i)=><li key={s.path} role="option" aria-selected={i===slashIndex} className={i===slashIndex?'active':''}
            onMouseDown={e=>{e.preventDefault();chooseSkill(s)}}>
            <span>/skill:{s.name}</span><span className="cx-muted" style={{overflow:'hidden',whiteSpace:'nowrap',textOverflow:'ellipsis'}}>{s.description}</span>
          </li>)}
        </ul>
      )}
      {slashMatches.length > 0 && (
        <ul ref={suggestionList} className="cx-slash" role="listbox" aria-label="Slash commands">
          {slashMatches.map((c, i) => (
            <li key={c.name} role="option" aria-selected={i === slashIndex} className={i === slashIndex ? 'active' : ''}
              onMouseDown={(e) => { e.preventDefault(); setDraft(`/${c.name}${c.takesArgument ? ' ' : ''}`); ref.current?.focus() }}>
              <span>/{c.name}</span><span className="cx-muted">{c.description}</span>
            </li>
          ))}
        </ul>
      )}
      {skill && <div><button className="cx-chip on" type="button" aria-label={'Remove skill ' + skill.name} onClick={() => setSkill(null)}>{skill.name} ×</button></div>}
      {!!mentions.length && <div className="cx-image-chips" aria-label="Attached files">
        {mentions.map(file=><button key={file.path} type="button" className="cx-chip" aria-label={'Remove '+file.name} onClick={()=>setMentions(mentions.filter(m=>m.path!==file.path))}>{file.name} ×</button>)}
      </div>}
      {props.browserPreview && <BrowserAttachment src={props.browserPreview} onRemove={props.onRemovePreview}
        onComment={comment=>setDraft(old=>old.trim() ? old.trimEnd()+'\n'+comment : comment)}/>}
      {images.length > 0 && (
        <div className="cx-image-chips" aria-label="Image attachments">
          {images.map((im, i) => (
            <span key={i} className="cx-chip">{im.type === 'image' ? im.url : im.type === 'localImage' ? im.path.split('/').pop() : ''}<button type="button" className="cx-link" aria-label="Remove image" onClick={() => setImages(images.filter((_, j) => j !== i))}>&times;</button></span>
          ))}
        </div>
      )}
      {pickImage && props.cwd && <FilePicker cwd={props.cwd} imagesOnly onClose={() => setPickImage(false)} onPick={(file) => {
        setImages(prev => [...prev, { type: 'localImage', path: file }])
        setPickImage(false)
        ref.current?.focus()
      }} />}
      <textarea ref={ref} className="cx-composer-input" aria-label="Message" rows={2} value={draft} disabled={props.disabled || busy || recovering}
        placeholder={props.disabled ? props.disabledReason : props.placeholder ?? (props.running ? 'Send a follow-up' : 'Ask Codic to do anything or /browse a website')}
        onChange={(e) => { setDraft(e.target.value); setSuggestionsHidden(false); setSlashIndex(0) }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape' && (skillMatches.length || slashMatches.length || e.repeat)) {
            e.preventDefault()
            e.stopPropagation()
            setSuggestionsHidden(true)
            setSlashIndex(0)
            return
          }
          if (skillMatches.length) {
            if(e.key==='ArrowDown'||e.key==='ArrowUp') {
              e.preventDefault()
              setSlashIndex(i=>(i+(e.key==='ArrowDown'?1:-1)+skillMatches.length)%skillMatches.length)
              return
            }
            if(e.key==='Tab'||(e.key==='Enter'&&!e.shiftKey)) {e.preventDefault();chooseSkill(skillMatches[slashIndex]??skillMatches[0]);return}
          }
          if (slashMatches.length) {
            if (e.key === 'ArrowDown') { e.preventDefault(); setSlashIndex((i) => (i + 1) % slashMatches.length); return }
            if (e.key === 'ArrowUp') { e.preventDefault(); setSlashIndex((i) => (i - 1 + slashMatches.length) % slashMatches.length); return }
            if (e.key === 'Tab') { e.preventDefault(); const c = slashMatches[slashIndex]; setDraft(`/${c.name}${c.takesArgument ? ' ' : ''}`); return }
          }
          if (e.key === 'Escape' && props.running && props.onStop) { e.preventDefault(); props.onStop(); return }
          if (shouldSubmit(e.nativeEvent, draft, (settings.composerEnterBehavior as EnterBehavior) ?? 'enter', platform)) {
            e.preventDefault()
            if (slashMatches.length && !parseSlashCommand(draft)) { const c = slashMatches[slashIndex]; setDraft(`/${c.name}${c.takesArgument ? ' ' : ''}`); return }
            void submit()
          }
        }} />
      <div className="cx-composer-bar">
        <div className="cx-composer-left">
          <div className="cx-menu-anchor" {...attachPopup}>
            <button type="button" className="cx-chip" aria-label="Attach" aria-haspopup="menu" aria-expanded={menu === 'attach'} onClick={() => setMenu(menu === 'attach' ? null : 'attach')}><Icon name="plus" size={19} /></button>
            {menu === 'attach' && (
              <ul className="cx-popover" role="menu" aria-label="Attach">
                <li tabIndex={-1} role="menuitem" aria-disabled={!props.cwd || mentions.length>=MAX_CONTEXT_FILES} onClick={() => { setMenu(null); if (props.cwd && mentions.length<MAX_CONTEXT_FILES) setPickFile(true) }}><Icon name="paperclip"/>Files and folders</li>
                <li tabIndex={-1} role="menuitem" aria-disabled={!props.cwd || images.length >= imageSlots} onClick={() => { setMenu(null); if (props.cwd && images.length < imageSlots) setPickImage(true) }}><Icon name="file"/>Attach project image…</li>
                {props.onGoal && <li tabIndex={-1} role="menuitem" onClick={() => { setMenu(null); props.onGoal?.() }}><Icon name="checkCircle"/>Goal <small>Set a goal and credit cap</small></li>}
                <li tabIndex={-1} role="menuitem" onClick={() => setMenu('model')}><Icon name="spark"/>Model <small>Switch response model</small></li>
                <li tabIndex={-1} role="menuitem" onClick={() => {
                  setMenu(null)
                  if (!helperCount) { window.location.hash = '#/settings/gateways'; return }
                  setDraft(d => /^\/swarm\b/i.test(d.trimStart()) ? d : '/swarm ' + d.trimStart())
                  ref.current?.focus()
                }}><Icon name="pet"/>/swarm <small>{helperCount ? `Ask ${helperCount} parallel helper${helperCount === 1 ? '' : 's'}` : 'Enable in Providers'}</small></li>
                <li tabIndex={-1} role="menuitem" onClick={() => { setPlanMode(v => !v); setMenu(null) }}><Icon name="activity"/>Plan mode <small>{planMode ? 'Turn off planning' : 'Plan before editing'}</small></li>
                <li tabIndex={-1} role="menuitem" onClick={() => { setMenu(null); window.location.hash = '#/new' }}><Icon name="compose"/>New chat <small>Start in this project</small></li>
                <li tabIndex={-1} role="menuitem" onClick={() => { setMenu(null); window.location.hash = '#/settings/mcp-settings' }}><Icon name="window"/>/mcp <small>Manage servers</small></li>
                {skills.data?.data?.filter(s => s.enabled && s.name && s.path).map(s =>
                  <li tabIndex={-1} role="menuitem" key={s.path} title={s.scope+' · '+s.description} onClick={()=>chooseSkill(s)}><Icon name="file"/>/skill:{s.name} <small>{s.description}</small></li>)}
                <li tabIndex={-1} role="menuitem" onClick={() => { setMenu(null); window.location.hash = '#/skills' }}><Icon name="spark"/>Manage skills</li>
              </ul>
            )}
          </div>
          <div className="cx-menu-anchor" {...permissionsPopup}>
            <button type="button" className="cx-chip" aria-haspopup="listbox" aria-expanded={menu === 'permissions'} onClick={() => setMenu(menu === 'permissions' ? null : 'permissions') }><Icon name="lock" size={14} />{preset.label}<Icon name="chevron" size={12}/></button>
            {menu === 'permissions' && (
              <ul className="cx-popover" role="listbox" aria-label="Permissions">
                {PERMISSION_PRESETS.map((p) => (
                  <li key={p.id} tabIndex={-1} role="option" aria-selected={p.id === preset.id} className={p.id === preset.id ? 'active' : ''}
                    onClick={() => { if (p.id === 'full-access') setConfirmFull(true); else { setPreset(p); ref.current?.focus() } setMenu(null) }}><span>{p.label}</span>{p.id === preset.id && <Icon name="check" size={16} />}</li>
                ))}
                <li tabIndex={-1} role="option" aria-selected={false} onClick={() => { setMenu(null); window.location.hash = '#/settings/agent' }}>Custom…</li>
                <li className="cx-muted" role="presentation">Policy only. No OS isolation.</li>
              </ul>
            )}
          </div>
          {planMode && <button type="button" className="cx-chip on" aria-pressed onClick={() => setPlanMode(false)}>Plan ×</button>}
        </div>
        <div className="cx-composer-right">
          <div className="cx-menu-anchor" {...modelPopup}>
            <button type="button" className="cx-chip" aria-haspopup="dialog" aria-expanded={menu === 'model'} onClick={() => setMenu(menu === 'model' ? null : 'model')}>
              <Icon name="spark" size={15} /><span title={current?.displayName}>{models.error ? 'Choose model' : current?.displayName ?? 'Model'}</span><Icon name="chevron" size={13} />
            </button>
            {menu === 'model' && (
              <ModelSelector models={list} current={current} effort={activeEffort} favorites={favorites} error={models.error}
                onSelectModel={(slug) => { setModel(slug); setMenu(null); ref.current?.focus() }}
                onSelectEffort={(e) => setEffort(e)}
                onToggleFavorite={(slug) => void settingsClient.set({ 'favorite-models': toggleFavorite(favorites, slug) })} />
            )}
          </div>

          {!voiceActive && settings['show-context-window-usage'] === true && (
            <span className="cx-muted" title="Context window usage">{usagePct !== null ? `${usagePct}% context` : `~${estimateTokens(draft)} tokens`}</span>
          )}
          <VoiceDraft disabled={busy || !!props.disabled} needsSignIn={props.needsSignIn} onActive={setVoiceActive} onError={setError}
            onText={text => { setDraft(old => old.trim() ? old.trimEnd() + ' ' + text : text); ref.current?.focus() }} />
          {props.running && props.onStop && <button type="button" className="cx-button" onClick={props.onStop}>Stop</button>}
          {props.running && <button type="button" className="cx-button" title={otherChoice(primaryChoice) === 'queue' ? 'Send after the current turn' : 'Send into the current turn'} disabled={!draft.trim() || busy || voiceActive || props.disabled} onClick={() => void submit(otherChoice(primaryChoice))}>{otherChoice(primaryChoice) === 'queue' ? 'Queue' : 'Steer'}</button>}
          <button type="button" className="cx-button primary" disabled={!draft.trim() || busy || voiceActive || props.disabled} aria-label={props.running ? undefined : 'Submit message'} title={props.running ? undefined : 'Send message'} onClick={() => void submit()}>{props.running ? (primaryChoice === 'queue' ? 'Queue' : 'Steer') : <Icon name="up" size={19} />}</button>
        </div>
      </div>
      {error && <p role="alert" className="cx-error">{error}</p>}
      {confirmFull && <ConfirmDialog id="fullAccess" onCancel={() => setConfirmFull(false)} onConfirm={() => { setPreset(PERMISSION_PRESETS[2]); setConfirmFull(false) }} />}
      {pickFile && props.cwd && (
        <FilePicker cwd={props.cwd} onClose={() => setPickFile(false)} onPick={file=>attachFiles([file])}
          selection={{attached:mentions.map(m=>m.name), onAttach:attachFiles}} />
      )}    </div>
  )
}
