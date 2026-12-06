import { useEffect, useMemo, useRef, useState } from 'react'
import { matchSlashCommands, parseSlashCommand, type SlashAction } from '../../../shared/slashCommands'
import { useAppServerQuery } from '../appServerClient'
import type { ModelInfo, UserInput } from '../protocol'
import { settingsClient, useDesktopSettings } from '../settingsClient'
import { ConfirmDialog } from '../dialogs/Dialog'
import { FilePicker } from '../dialogs/PickerDialogs'
import { arrangeModels, followUpChoice, otherChoice, toggleFavorite, type FollowUpChoice } from './modelMenu'
import { COMMAND_EVENT } from '../commandEvents'
import { cycleEffort, EFFORT_LABELS, estimateTokens, PERMISSION_PRESETS, shouldSubmit, type EnterBehavior } from './composerLogic'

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
  running: boolean
  disabled?: boolean
  disabledReason?: string
  placeholder?: string
  /** Project folder, used by the attach menu's file picker. */
  cwd?: string | null
  contextUsage?: { used: number; window: number | null } | null
  onSubmit(payload: ComposerSubmit): Promise<void> | void
  onSlash(action: SlashAction): void
  onStop?(): void
}

export function Composer(props: ComposerProps) {
  const settings = useDesktopSettings()
  const platform = window.codic?.app.getPlatform() ?? 'win32'
  const models = useAppServerQuery<{ data: ModelInfo[]; defaultModel?: string | null }>('model/list', {})
  const [draft, setDraft] = useState('')
  const [model, setModel] = useState<string | null>(null)
  const [effort, setEffort] = useState<string | null>(null)
  const [preset, setPreset] = useState<(typeof PERMISSION_PRESETS)[number]>(PERMISSION_PRESETS[0])
  const [planMode, setPlanMode] = useState(false)
  const [menu, setMenu] = useState<'model' | 'effort' | 'permissions' | 'attach' | null>(null)
  const [modelFilter, setModelFilter] = useState('')
  const [pickFile, setPickFile] = useState(false)
  const [mentions, setMentions] = useState<Array<{ name: string; path: string }>>([])
  const [slashIndex, setSlashIndex] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmFull, setConfirmFull] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)

  const list = models.data?.data ?? []
  const current = list.find((m) => m.slug === (model ?? models.data?.defaultModel)) ?? list.find((m) => !m.locked) ?? null
  const efforts = current?.supportedReasoningEfforts ?? []
  const activeEffort = effort && efforts.includes(effort) ? effort : current?.defaultReasoningEffort ?? null
  const slashMatches = useMemo(() => matchSlashCommands(draft, props.running), [draft, props.running])

  useEffect(() => {
    const onCmd = (e: Event) => {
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
  const arranged = useMemo(() => arrangeModels(list, favorites, modelFilter), [list, favorites, modelFilter])
  const primaryChoice = followUpChoice(settings.followUpQueueMode)
  const submit = async (choice?: FollowUpChoice) => {
    const text = draft.trim()
    if (!text || busy || props.disabled) return
    const slash = parseSlashCommand(text)
    if (slash) {
      const action = slash.command.build(slash.argument)
      if (!action) { setError(`/${slash.command.name} needs an argument.`); return }
      if (action.type === 'toggle-plan-mode') setPlanMode((v) => !v)
      else if (action.type === 'open-model-picker') setMenu('model')
      else if (action.type === 'open-reasoning-picker') setMenu('effort')
      else props.onSlash(action)
      setDraft('')
      setError('')
      return
    }
    setBusy(true)
    setError('')
    try {
      await props.onSubmit({ input: [{ type: 'text', text }, ...mentions.filter((m) => text.includes(`@${m.name}`)).map((m) => ({ type: 'mention' as const, name: m.name, path: m.path }))], mode: props.running ? choice ?? primaryChoice : undefined, model: current?.slug ?? null, effort: activeEffort, approvalPolicy: preset.approvalPolicy, sandbox: preset.sandbox, planMode })
      setDraft('')
      setMentions([])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The message could not be sent.')
    } finally { setBusy(false) }
  }

  const usagePct = props.contextUsage?.window ? Math.min(100, Math.round((props.contextUsage.used / props.contextUsage.window) * 100)) : null

  return (
    <div className="cx-composer" data-plan={planMode}>
      {settings['show-educational-tips'] === true && !draft && <div className="cx-tip">Type <kbd className="cx-kbd">/</kbd> for commands. {planMode ? 'Plan mode is on.' : ''}</div>}
      {slashMatches.length > 0 && (
        <ul className="cx-slash" role="listbox" aria-label="Slash commands">
          {slashMatches.map((c, i) => (
            <li key={c.name} role="option" aria-selected={i === slashIndex} className={i === slashIndex ? 'active' : ''}
              onMouseDown={(e) => { e.preventDefault(); setDraft(`/${c.name}${c.takesArgument ? ' ' : ''}`); ref.current?.focus() }}>
              <span>/{c.name}</span><span className="cx-muted">{c.description}</span>
            </li>
          ))}
        </ul>
      )}
      <textarea ref={ref} className="cx-composer-input" aria-label="Message" rows={2} value={draft} disabled={props.disabled}
        placeholder={props.disabled ? props.disabledReason : props.placeholder ?? (props.running ? 'Send a follow-up' : 'Ask Codic to do anything')}
        onChange={(e) => { setDraft(e.target.value); setSlashIndex(0) }}
        onKeyDown={(e) => {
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
          <div className="cx-menu-anchor">
            <button type="button" className="cx-chip" aria-label="Attach" aria-haspopup="menu" aria-expanded={menu === 'attach'} onClick={() => setMenu(menu === 'attach' ? null : 'attach')}>+</button>
            {menu === 'attach' && (
              <ul className="cx-popover" role="menu" aria-label="Attach">
                <li role="menuitem" aria-disabled={!props.cwd} onClick={() => { setMenu(null); if (props.cwd) setPickFile(true) }}>Add file from project...</li>
                <li role="menuitem" onClick={() => { setMenu(null); window.location.hash = '#/skills' }}>Skills</li>
              </ul>
            )}
          </div>
          <div className="cx-menu-anchor">
            <button type="button" className="cx-chip" aria-haspopup="listbox" aria-expanded={menu === 'model'} onClick={() => setMenu(menu === 'model' ? null : 'model')}>
              {models.error ? 'Models unavailable' : current?.displayName ?? 'Model'}
            </button>
            {menu === 'model' && (
              <div className="cx-popover cx-model-menu">
                <input className="cx-input" aria-label="Filter models" placeholder="Choose model" value={modelFilter} onChange={(e) => setModelFilter(e.target.value)} />
                <ul role="listbox" aria-label="Model">
                  {models.error && <li className="cx-muted">{models.error}</li>}
                  {[...arranged.favorites, ...arranged.others].map((m) => (
                    <li key={m.slug} role="option" aria-selected={m.slug === current?.slug} aria-disabled={m.locked}
                      className={`${m.slug === current?.slug ? 'active' : ''}${m.locked ? ' locked' : ''}`}
                      onClick={() => { if (m.locked) return; setModel(m.slug); setMenu(null); setModelFilter('') }}>
                      <button type="button" className={`cx-star${favorites.includes(m.slug) ? ' on' : ''}`} aria-label={favorites.includes(m.slug) ? `Remove ${m.displayName} from favorites` : `Add ${m.displayName} to favorites`} aria-pressed={favorites.includes(m.slug)}
                        onClick={(e) => { e.stopPropagation(); void settingsClient.set({ 'favorite-models': toggleFavorite(favorites, m.slug) }) }}>{favorites.includes(m.slug) ? '\u2605' : '\u2606'}</button>
                      <span>{m.displayName}</span><span className="cx-muted">{m.locked ? `Requires ${m.tier ?? 'upgrade'}` : m.description ?? ''}</span>
                    </li>
                  ))}
                  {!models.error && !arranged.favorites.length && !arranged.others.length && <li className="cx-muted">No models match.</li>}
                </ul>
              </div>
            )}
          </div>
          {efforts.length > 0 && (
            <div className="cx-menu-anchor">
              <button type="button" className="cx-chip" aria-haspopup="listbox" aria-expanded={menu === 'effort'} onClick={() => setMenu(menu === 'effort' ? null : 'effort')}>{EFFORT_LABELS[activeEffort ?? ''] ?? 'Effort'}</button>
              {menu === 'effort' && (
                <ul className="cx-popover" role="listbox" aria-label="Reasoning effort">
                  {efforts.map((e) => <li key={e} role="option" aria-selected={e === activeEffort} className={e === activeEffort ? 'active' : ''} onClick={() => { setEffort(e); setMenu(null) }}>{EFFORT_LABELS[e] ?? e}</li>)}
                </ul>
              )}
            </div>
          )}
          <div className="cx-menu-anchor">
            <button type="button" className="cx-chip" aria-haspopup="listbox" aria-expanded={menu === 'permissions'} onClick={() => setMenu(menu === 'permissions' ? null : 'permissions')}>{preset.label}</button>
            {menu === 'permissions' && (
              <ul className="cx-popover" role="listbox" aria-label="Permissions">
                {PERMISSION_PRESETS.map((p) => (
                  <li key={p.id} role="option" aria-selected={p.id === preset.id} className={p.id === preset.id ? 'active' : ''}
                    onClick={() => { if (p.id === 'full-access') setConfirmFull(true); else setPreset(p); setMenu(null) }}>{p.label}</li>
                ))}
                <li role="option" aria-selected={false} onClick={() => { setMenu(null); window.location.hash = '#/settings/agent' }}>Custom...</li>
                <li className="cx-muted" role="presentation">Sandbox: policy (no OS isolation)</li>
              </ul>
            )}
          </div>
          <button type="button" className={`cx-chip${planMode ? ' on' : ''}`} aria-pressed={planMode} onClick={() => setPlanMode((v) => !v)}>Plan</button>
        </div>
        <div className="cx-composer-right">
          {settings['show-context-window-usage'] === true && (
            <span className="cx-muted" title="Context window usage">{usagePct !== null ? `${usagePct}% context` : `~${estimateTokens(draft)} tokens`}</span>
          )}
          {props.running && props.onStop && <button type="button" className="cx-button" onClick={props.onStop}>Stop</button>}
          {props.running && <button type="button" className="cx-button" title={otherChoice(primaryChoice) === 'queue' ? 'Send after the current turn' : 'Send into the current turn'} disabled={!draft.trim() || busy || props.disabled} onClick={() => void submit(otherChoice(primaryChoice))}>{otherChoice(primaryChoice) === 'queue' ? 'Queue' : 'Steer'}</button>}
          <button type="button" className="cx-button primary" disabled={!draft.trim() || busy || props.disabled} onClick={() => void submit()}>{props.running ? (primaryChoice === 'queue' ? 'Queue' : 'Steer') : 'Start'}</button>
        </div>
      </div>
      {error && <p role="alert" className="cx-error">{error}</p>}
      {confirmFull && <ConfirmDialog id="fullAccess" onCancel={() => setConfirmFull(false)} onConfirm={() => { setPreset(PERMISSION_PRESETS[2]); setConfirmFull(false) }} />}
      {pickFile && props.cwd && (
        <FilePicker cwd={props.cwd} onClose={() => setPickFile(false)} onPick={(file) => {
          const name = file.slice(file.lastIndexOf('/') + 1)
          setMentions((m) => [...m, { name, path: `${props.cwd}/${file}` }])
          setDraft((d) => `${d}${d && !d.endsWith(' ') ? ' ' : ''}@${name} `)
          setPickFile(false)
          ref.current?.focus()
        }} />
      )}    </div>
  )
}
