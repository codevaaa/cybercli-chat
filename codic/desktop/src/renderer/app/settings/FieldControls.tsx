import { useEffect, useState } from 'react'
import { settingsClient } from '../settingsClient'
import { getSettingDef } from '../../../shared/desktopSettings'
import { visibleFields, type FieldSection, type SettingField } from './pages'

/** Select values use '' for "unset"; the stored value is null when the setting's default is null. */
const toStored = (key: string, raw: string): unknown => (raw === '' && getSettingDef(key)?.default === null ? null : raw)
const toDisplay = (value: unknown): string => (value === null || value === undefined ? '' : String(value))

function Control({ field, value }: { field: SettingField; value: unknown }) {
  const c = field.control
  const id = `setting-${field.key}`
  const [draft, setDraft] = useState<string>(toDisplay(value))
  useEffect(() => setDraft(toDisplay(value)), [value])

  switch (c.type) {
    case 'toggle':
      return (
        <button id={id} type="button" role="switch" aria-checked={value === true} aria-label={field.label}
          className={`cx-switch${value === true ? ' on' : ''}`} onClick={() => void settingsClient.set({ [field.key]: value !== true })}>
          <span className="cx-switch-thumb" />
        </button>
      )
    case 'select':
      return (
        <select id={id} className="cx-select" aria-label={field.label} value={toDisplay(value)}
          onChange={(e) => void settingsClient.set({ [field.key]: toStored(field.key, e.target.value) })}>
          {c.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      )
    case 'number':
      return (
        <span className="cx-number">
          <input id={id} className="cx-input" type="number" aria-label={field.label} min={c.min} max={c.max} step={c.step ?? 1} value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => {
              const n = Number(draft)
              if (draft.trim() === '' || !Number.isFinite(n)) { setDraft(toDisplay(value)); return }
              const clamped = Math.min(c.max, Math.max(c.min, n))
              void settingsClient.set({ [field.key]: clamped }).then((ok) => { if (!ok) setDraft(toDisplay(value)) })
            }}
            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
          {c.unit && <span className="cx-unit">{c.unit}</span>}
        </span>
      )
    case 'text':
      return c.multiline ? (
        <textarea id={id} className="cx-input cx-textarea" aria-label={field.label} rows={3} value={draft} placeholder={c.placeholder}
          onChange={(e) => setDraft(e.target.value)} onBlur={() => { if (draft !== toDisplay(value)) void settingsClient.set({ [field.key]: draft }) }} />
      ) : (
        <input id={id} className="cx-input" type="text" aria-label={field.label} value={draft} placeholder={c.placeholder}
          onChange={(e) => setDraft(e.target.value)} onBlur={() => { if (draft !== toDisplay(value)) void settingsClient.set({ [field.key]: draft }) }}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
      )
    case 'color':
      return (
        <span className="cx-color">
          <input id={id} type="color" aria-label={field.label} value={typeof value === 'string' ? value : '#808080'}
            onChange={(e) => void settingsClient.set({ [field.key]: e.target.value })} />
          <button type="button" className="cx-link" disabled={value === null} onClick={() => void settingsClient.set({ [field.key]: null })}>Default</button>
        </span>
      )
  }
}

export function FieldRow({ field, value }: { field: SettingField; value: unknown }) {
  return (
    <div className="cx-row" data-setting={field.key}>
      <label className="cx-row-text" htmlFor={`setting-${field.key}`}>
        <span className="cx-row-label">{field.label}</span>
        {field.description && <span className="cx-row-desc">{field.description}</span>}
      </label>
      <div className="cx-row-control"><Control field={field} value={value} /></div>
    </div>
  )
}

export function FieldSections({ sections, values }: { sections: FieldSection[]; values: Record<string, unknown> }) {
  const platform = window.codic?.app.getPlatform() ?? 'win32'
  return (
    <>
      {sections.map((section, i) => {
        const fields = visibleFields(section.fields, values, platform)
        if (!fields.length) return null
        return (
          <section key={section.title ?? i} className="cx-section">
            {section.title && <h3 className="cx-section-title">{section.title}</h3>}
            <div className="cx-card">{fields.map((f) => <FieldRow key={f.key} field={f} value={values[f.key]} />)}</div>
          </section>
        )
      })}
    </>
  )
}
