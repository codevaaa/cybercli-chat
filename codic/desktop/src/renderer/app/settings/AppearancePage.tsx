import { useState } from 'react'
import { settingsClient, useDesktopSettings } from '../settingsClient'
import { CODIC_THEMES, customThemesFrom, isHexColor, serializeCustomTheme, themeIdFromName, type CodicTheme } from './appearanceThemes'
import { Row, Section } from './SpecialPages'

// Every control on this page writes through window.codic.settings (settingsClient). Keys match desktopSettings.ts.
const APPEARANCE_KEYS = [
  'chat-width', 'word-wrap-code', 'composer-context', 'show-context-window-usage', 'appearanceTheme', 'appearanceThemeId', 'appearanceSeparateModes', 'appearanceAccent', 'appearanceBackground', 'appearanceForeground',
  'appearanceContrast', 'appearanceTranslucentSidebar', 'appearanceLightCodeThemeId', 'appearanceDarkCodeThemeId', 'appearanceDiffMarkerStyle',
  'review-diff-view', 'sansFontSize', 'codeFontSize', 'uiFontFamily', 'codeFontFamily', 'useFontSmoothing', 'usePointerCursors', 'reduced-motion-preference',
]

const SCHEMES: Array<[string, string]> = [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']]
const LIGHT_CODE_THEMES: Array<[string, string]> = [['codic-light', 'Codic Light'], ['github-light', 'GitHub Light'], ['solarized-light', 'Solarized Light']]
const DARK_CODE_THEMES: Array<[string, string]> = [['codic-dark', 'Codic Dark'], ['github-dark', 'GitHub Dark'], ['solarized-dark', 'Solarized Dark']]
const MOTION_STOPS = ['off', 'system', 'on'] as const
const MOTION_LABELS: Record<(typeof MOTION_STOPS)[number], string> = { off: 'Full motion', system: 'Match system', on: 'Reduced' }

const emptyDraft = (): CodicTheme => ({ id: '', name: '', mode: 'dark', bg: '#121212', surface: '#1e1e1e', accent: '#d97757', fg: '#ececea' })

function Swatches({ theme }: { theme: CodicTheme }) {
  return (
    <span className="cx-theme-swatches" aria-hidden="true">
      {[theme.fg, theme.bg].map(base => <span key={base} className="cx-theme-swatch" style={{background: `radial-gradient(circle at 20% 85%, ${base}, ${theme.accent} 75%, ${theme.surface})`}}/> )}
    </span>
  )
}

export function AppearancePage() {
  const values = useDesktopSettings()
  const [creating, setCreating] = useState(false)
  const [draft, setDraft] = useState<CodicTheme>(emptyDraft)
  const [msg, setMsg] = useState('')

  const set = (patch: Record<string, unknown>) => void settingsClient.set(patch)
  const str = (key: string, fallback = '') => { const v = values[key]; return typeof v === 'string' ? v : fallback }
  const num = (key: string, fallback: number) => { const v = values[key]; return typeof v === 'number' ? v : fallback }
  const on = (key: string) => values[key] === true

  const toggleRow = (key: string, label: string, desc?: string) => (
    <Row label={label} desc={desc}>
      <button type="button" role="switch" aria-checked={on(key)} aria-label={label} className={`cx-switch${on(key) ? ' on' : ''}`} onClick={() => set({ [key]: !on(key) })}><span className="cx-switch-thumb" /></button>
    </Row>
  )
  const choiceRow = (key: string, label: string, options: Array<[string, string]>, desc?: string) => (
    <Row label={label} desc={desc}>
      <select className="cx-select" aria-label={label} value={str(key)} onChange={(e) => set({ [key]: e.target.value })}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </Row>
  )

  const mode = str('appearanceTheme', 'system')
  const activeId = str('appearanceThemeId')
  const custom = customThemesFrom(values.appearanceCustomThemes)
  const themes = [...CODIC_THEMES, ...custom]

  const applyTheme = (t: CodicTheme) =>
    set({ appearanceThemeId: t.id, appearanceTheme: t.mode, appearanceAccent: t.accent, appearanceBackground: t.bg, appearanceForeground: t.fg })
  const useSystemColors = () => set({ appearanceThemeId: '', appearanceAccent: null, appearanceBackground: null, appearanceForeground: null })

  const saveDraft = () => {
    if (!draft.name.trim()) { setMsg('Give the theme a name.'); return }
    for (const c of [draft.bg, draft.surface, draft.accent, draft.fg]) if (!isHexColor(c)) { setMsg('Pick a colour for every swatch.'); return }
    const id = themeIdFromName(draft.name)
    const record: Record<string, string> = { ...(values.appearanceCustomThemes && typeof values.appearanceCustomThemes === 'object' && !Array.isArray(values.appearanceCustomThemes) ? (values.appearanceCustomThemes as Record<string, string>) : {}) }
    record[id] = serializeCustomTheme({ ...draft, id })
    void settingsClient.set({ appearanceCustomThemes: record }).then((ok) => {
      if (!ok) { setMsg('The theme could not be saved.'); return }
      applyTheme({ ...draft, id, custom: true }); setCreating(false); setDraft(emptyDraft()); setMsg('')
    })
  }
  const deleteTheme = (id: string) => {
    const record = { ...(values.appearanceCustomThemes as Record<string, string>) }
    delete record[id]
    const patch: Record<string, unknown> = { appearanceCustomThemes: record }
    if (activeId === id) Object.assign(patch, { appearanceThemeId: '', appearanceAccent: null, appearanceBackground: null, appearanceForeground: null })
    set(patch)
  }

  const uiFamily = str('uiFontFamily').trim()
  const codeFamily = str('codeFontFamily').trim()
  const uiSize = num('sansFontSize', 14)
  const codeSize = num('codeFontSize', 12)
  const motionPref = str('reduced-motion-preference', 'system') as (typeof MOTION_STOPS)[number]
  const motionIndex = Math.max(0, MOTION_STOPS.indexOf(motionPref))

  return (
    <>
      <Section title="Color scheme">
        <div className="cx-scheme-grid" role="radiogroup" aria-label="Color scheme">
          {SCHEMES.map(([value, label]) => (
            <button key={value} type="button" role="radio" aria-checked={mode === value} className={`cx-scheme-card${mode === value ? ' on' : ''}`} onClick={() => set({ appearanceTheme: value, appearanceThemeId:'', appearanceBackground:null, appearanceForeground:null, appearanceAccent:null })}>
              <span className="cx-scheme-chip" data-scheme={value} aria-hidden="true" />
              <span className="cx-scheme-label">{label}</span>
            </button>
          ))}
        </div>
      </Section>

      <Section title="Themes">
        <div className="cx-theme-grid">
          <button type="button" className={`cx-theme-card${activeId === '' ? ' on' : ''}`} aria-pressed={activeId === ''} onClick={useSystemColors}>
            <Swatches theme={{...emptyDraft(), accent:'#9651f6'}}/>
            <span className="cx-theme-name">Codic Modern</span>
          </button>
          {themes.map((t) => (
            <span key={t.id} className="cx-theme-cell">
              <button type="button" className={`cx-theme-card${activeId === t.id ? ' on' : ''}`} aria-pressed={activeId === t.id} onClick={() => applyTheme(t)}>
                <Swatches theme={t} />
                <span className="cx-theme-name">{t.name}{t.custom && <span className="cx-badge">Custom</span>}</span>
              </button>
              {t.custom && <button type="button" className="cx-link danger cx-theme-remove" aria-label={`Remove ${t.name}`} onClick={() => deleteTheme(t.id)}>Remove</button>}
            </span>
          ))}
        </div>
        {creating ? (
          <div className="cx-form">
            <label>Name<input className="cx-input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
            <label>Base mode<select className="cx-select" value={draft.mode} onChange={(e) => setDraft({ ...draft, mode: e.target.value === 'light' ? 'light' : 'dark' })}><option value="dark">Dark</option><option value="light">Light</option></select></label>
            <div className="cx-theme-colors">
              {(['bg', 'surface', 'accent', 'fg'] as const).map((part) => (
                <label key={part} className="cx-theme-color"><span>{part === 'bg' ? 'Background' : part === 'fg' ? 'Foreground' : part === 'surface' ? 'Surface' : 'Accent'}</span>
                  <input type="color" aria-label={`${part} colour`} value={draft[part]} onChange={(e) => setDraft({ ...draft, [part]: e.target.value })} /></label>
              ))}
            </div>
            <div className="cx-actions"><button type="button" className="cx-button primary" onClick={saveDraft}>Save theme</button><button type="button" className="cx-button" onClick={() => { setCreating(false); setMsg('') }}>Cancel</button></div>
          </div>
        ) : (
          <div className="cx-actions"><button type="button" className="cx-button" onClick={() => { setDraft(emptyDraft()); setCreating(true) }}>Create theme</button></div>
        )}
        {msg && <p role="alert" className="cx-error">{msg}</p>}
      </Section>

      <Section title="Interface">
        {toggleRow('appearanceSeparateModes', 'Separate light and dark modes', 'Keep different colours for each mode.')}
        {toggleRow('appearanceTranslucentSidebar', 'Translucent sidebar')}
        {toggleRow('usePointerCursors', 'Pointer cursors on controls')}
        <Row label="Contrast" desc="Border and muted-text strength.">
          <span className="cx-number"><input type="range" className="cx-range" min={0} max={100} step={5} aria-label="Contrast" value={num('appearanceContrast', 50)} onChange={(e) => set({ appearanceContrast: Number(e.target.value) })} /><span className="cx-unit">{num('appearanceContrast', 50)}</span></span>
        </Row>
        {toggleRow('composer-context', 'Composer context', 'Keep the workspace and branch below the composer for new chats.')}
        {toggleRow('show-context-window-usage', 'Context window indicator', 'Show available context statistics while drafting.')}
        {choiceRow('chat-width','Chat width',[['compact','Compact'],['comfortable','Comfortable'],['wide','Wide']])}
        {choiceRow('appearanceDiffMarkerStyle', 'Diff markers', [['color', 'Color'], ['symbols', '+ / \u2212 symbols']])}
        {choiceRow('review-diff-view', 'Diff view', [['unified', 'Unified'], ['split', 'Split']])}
        {choiceRow('appearanceLightCodeThemeId', 'Code theme (light)', LIGHT_CODE_THEMES)}
        {choiceRow('appearanceDarkCodeThemeId', 'Code theme (dark)', DARK_CODE_THEMES)}
      </Section>

      <Section title="Motion" hint="Less motion reduces animation across the app.">
        <Row label="Interface motion" desc={MOTION_LABELS[MOTION_STOPS[motionIndex]]}>
          <input type="range" className="cx-range" min={0} max={2} step={1} aria-label="Interface motion" aria-valuetext={MOTION_LABELS[MOTION_STOPS[motionIndex]]} value={motionIndex} onChange={(e) => set({ 'reduced-motion-preference': MOTION_STOPS[Number(e.target.value)] })} />
        </Row>
      </Section>

      <Section title="Typography">
        <Row label="UI font" desc="Leave empty for the system font."><input className="cx-input" aria-label="UI font" placeholder="System default" value={str('uiFontFamily')} onChange={(e) => set({ uiFontFamily: e.target.value })} /></Row>
        <Row label="UI font size"><span className="cx-number"><input type="range" className="cx-range" min={11} max={20} step={1} aria-label="UI font size" value={uiSize} onChange={(e) => set({ sansFontSize: Number(e.target.value) })} /><span className="cx-unit">{uiSize}px</span></span></Row>
        <Row label="Code font" desc="Leave empty for the monospace default."><input className="cx-input" aria-label="Code font" placeholder="Monospace default" value={str('codeFontFamily')} onChange={(e) => set({ codeFontFamily: e.target.value })} /></Row>
        <Row label="Code font size"><span className="cx-number"><input type="range" className="cx-range" min={10} max={20} step={1} aria-label="Code font size" value={codeSize} onChange={(e) => set({ codeFontSize: Number(e.target.value) })} /><span className="cx-unit">{codeSize}px</span></span></Row>
        {toggleRow('word-wrap-code','Word wrap', 'Wrap long lines in chat code blocks.')}
        {toggleRow('useFontSmoothing', 'Font smoothing')}
        <div className="cx-type-preview" aria-label="Typography preview">
          <p className="cx-type-sample" style={{ fontFamily: uiFamily || undefined, fontSize: `${uiSize}px` }}>The quick brown fox jumps over the lazy dog &mdash; 1234567890</p>
          <pre className="cx-type-code cx-preview-diff"><span>− const retries = 1</span>{'\n'}<span>+ const retries = 3</span></pre>
          <pre className="cx-type-code" style={{ fontFamily: codeFamily || undefined, fontSize: `${codeSize}px` }}>{'const greet = (name: string) => `Hello, ${name}`'}</pre>
        </div>
      </Section>

      <div className="cx-actions"><button type="button" className="cx-button" onClick={() => void settingsClient.reset(APPEARANCE_KEYS)}>Restore appearance defaults</button></div>
    </>
  )
}
