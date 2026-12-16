import { useState } from 'react'
import type { ModelInfo } from '../protocol'
import { arrangeModels, costExplanation, effortLevels, selectorHeading } from './modelMenu'

export interface ModelSelectorProps {
  models: ModelInfo[]
  current: ModelInfo | null
  effort: string | null
  favorites: string[]
  error?: string | null
  onSelectModel(slug: string): void
  onSelectEffort(effort: string): void
  onToggleFavorite(slug: string): void
}

/**
 * The composer's model popup: a heading that reflects the active model and effort, a discrete
 * effort slider (dots), a Credits-per-request cost line, and a filterable model list.
 */
export function ModelSelector(props: ModelSelectorProps) {
  const [filter, setFilter] = useState('')
  const levels = effortLevels(props.current)
  const activeIndex = levels.findIndex((l) => l.id === props.effort)
  const arranged = arrangeModels(props.models, props.favorites, filter)
  const rows = [...arranged.favorites, ...arranged.others]
  return (
    <div className="cx-popover cx-model-selector" role="dialog" aria-label="Model and effort">
      <div className="cx-selector-head">{selectorHeading(props.current, props.effort)}</div>
      {levels.length > 0 && (
        <div className="cx-effort">
          <div className="cx-effort-dots" role="radiogroup" aria-label="Reasoning effort">
            {levels.map((l, i) => (
              <button key={l.id} type="button" role="radio" aria-checked={l.id === props.effort} title={l.label} aria-label={`${l.label} effort`}
                className={`cx-effort-dot${i <= activeIndex ? ' on' : ''}${l.id === props.effort ? ' active' : ''}`}
                onClick={() => props.onSelectEffort(l.id)} />
            ))}
          </div>
          <span className="cx-effort-label">{(activeIndex >= 0 ? levels[activeIndex] : levels[0]).label}</span>
        </div>
      )}
      <p className="cx-selector-cost cx-muted">{props.current?.slug.startsWith('endpoint:') ? 'Direct connection. Your provider handles usage and billing.' : costExplanation(props.effort)}</p>
      <input className="cx-input" aria-label="Filter models" placeholder="Choose model" value={filter} onChange={(e) => setFilter(e.target.value)} />
      <ul role="listbox" aria-label="Model">
        {props.error && <li className="cx-muted">{props.error}</li>}
        {rows.map((m) => (
          <li key={m.slug} role="option" aria-selected={m.slug === props.current?.slug} aria-disabled={m.locked}
            className={`${m.slug === props.current?.slug ? 'active' : ''}${m.locked ? ' locked' : ''}`}
            onClick={() => { if (!m.locked) props.onSelectModel(m.slug) }}>
            <button type="button" className={`cx-star${props.favorites.includes(m.slug) ? ' on' : ''}`} aria-pressed={props.favorites.includes(m.slug)}
              aria-label={props.favorites.includes(m.slug) ? `Remove ${m.displayName} from favorites` : `Add ${m.displayName} to favorites`}
              onClick={(e) => { e.stopPropagation(); props.onToggleFavorite(m.slug) }}>{props.favorites.includes(m.slug) ? '\u2605' : '\u2606'}</button>
            <span>{m.displayName}</span><span className="cx-muted">{m.locked ? `Requires ${m.tier ?? 'upgrade'}` : m.description ?? ''}</span>
          </li>
        ))}
        {!props.error && !rows.length && <li className="cx-muted">No models match.</li>}
      </ul>
    </div>
  )
}
