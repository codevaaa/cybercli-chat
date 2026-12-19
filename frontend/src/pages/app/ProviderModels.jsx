import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, ChevronLeft, Lock, RefreshCw, Search } from 'lucide-react'
import api from '../../lib/api.js'

const tiers = { free: 0, fast: 0, balanced: 0, reasoning: 1, premium: 2 }
const plans = { free: 0, pro: 1, max: 2, enterprise: 2 }

export function providerOptions(models, plan) {
  const level = plans[plan] ?? 0
  const choices = new Map()
  if (!Array.isArray(models)) return []
  for (const row of models) {
    const { id, name, provider, model, tier, free, requiresSubscription, supportsTools } = row || {}
    if (typeof id !== 'string' || !/^[a-z0-9_-]+\/(?:default|configured\/[\w./:@+-]+|free\/[\w./:@+-]+)$/i.test(id)) continue
    if (!provider || typeof provider !== 'string' || choices.has(id)) continue
    const label = typeof model === 'string' && model.trim() ? model : name
    if (typeof label !== 'string' || !label.trim()) continue
    const minLevel = requiresSubscription ? 1 : (tiers[tier] ?? (free === true ? 0 : 2))
    choices.set(id, {
      id,
      tag: label,
      provider,
      tools: supportsTools === true,
      locked: level < minLevel,
      plan: ['Free', 'Pro', 'Max'][minLevel],
    })
  }
  return [...choices.values()].sort((a,b) => Number(a.locked) - Number(b.locked) || a.provider.localeCompare(b.provider))
}

export function useProviderModels(plan, enabled) {
  const query = useQuery({
    queryKey: ['chat-provider-catalog'],
    queryFn: async ({signal}) => {
      const {data} = await api.get('/models', {signal})
      if (!Array.isArray(data?.models)) throw new Error('Invalid model catalog')
      return data
    },
    enabled,
    staleTime: 60_000,
    retry: 1,
  })
  return { ...query, models: providerOptions(query.data?.models, plan) }
}

export function AutomaticNotice({plan, selected}) {
  const {data, isError} = useProviderModels(plan, true)
  const automatic = data?.routing?.automatic
  if (isError || !Array.isArray(automatic) || automatic.length || !/^(?:auto|codeva\/|codeva-)/.test(selected || 'auto')) return null
  return <p role="status" className="text-xs leading-relaxed text-text-secondary mb-2 text-center">
    {data.routing.status === 'unavailable'
      ? 'Auto is paused after repeated provider failures. Choose another model or try again later.'
      : 'Auto has no configured model. Choose a connected provider or ask the admin to enable one.'}{' '}
    <a className="text-accent underline" target="_blank" rel="noreferrer" href="/status">Check routing</a>
  </p>
}

export function ModelBrowser({ catalog, extras, selected, onSelect, onBack, onUpgrade }) {
  const [search, setSearch] = useState('')
  const {models, isFetching, isError, refetch} = catalog
  const term = search.trim().toLowerCase()
  const matches = m => [m.provider, m.tag, m.id].some(s => s?.toLowerCase().includes(term))
  const providers = models.filter(matches)
  const aliases = extras.filter(matches)
  const choice = m => (
    <button
      key={m.id}
      type="button"
      aria-pressed={selected === m.id}
      title={m.id}
      onClick={() => m.locked ? onUpgrade() : onSelect(m.id)}
      className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-foreground-primary hover:bg-foreground-primary/5 aria-pressed:bg-accent/10"
    >
      <span className="min-w-0">
        <span className="block truncate text-[13px] font-medium">{m.tag}</span>
        {m.provider && <span className="block text-[11px] text-foreground-secondary">{m.provider}{m.tools ? ' · Tools' : ''}</span>}
      </span>
      {m.locked
        ? <span className="flex items-center gap-1 text-[11px] text-foreground-secondary"><Lock size={12} />{m.plan}</span>
        : selected === m.id && <Check className="shrink-0 text-accent" size={15} />}
    </button>
  )
  return (
    <div className="flex max-h-[min(380px,45dvh)] flex-col">
      <div className="flex items-center justify-between gap-2 px-2 py-1">
        <button type="button" onClick={onBack} className="flex items-center gap-1 p-1 text-xs text-foreground-secondary"><ChevronLeft size={15}/>All models</button>
        <button type="button" disabled={isFetching} onClick={() => refetch()} aria-label="Refresh models" className="p-2 text-foreground-secondary">
          <RefreshCw size={13} className={isFetching ? 'animate-spin' : ''}/>
        </button>
      </div>
      <label className="mx-2 mb-2 flex shrink-0 items-center gap-2 rounded-lg border border-border-subtle px-2 py-2 text-foreground-muted">
        <Search size={14} />
        <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Find a model or provider" aria-label="Find a model or provider" className="min-w-0 flex-1 bg-transparent text-xs text-foreground-primary" />
      </label>
      <div className="min-h-0 overflow-y-auto overscroll-contain p-1">
        {isError && <p role="alert" className="px-3 py-2 text-xs text-foreground-secondary">Couldn’t refresh models. Try again.</p>}
        {isFetching && !models.length && <p role="status" className="px-3 py-2 text-xs text-foreground-secondary">Loading models…</p>}
        {providers.length > 0 && <section aria-label="Provider models">{providers.map(choice)}</section>}
        {aliases.length > 0 && <section aria-label="Codeva models">
          <p className="px-3 pb-1 pt-2 text-[11px] font-medium text-foreground-muted">Codeva</p>
          {aliases.map(choice)}
        </section>}
        {!providers.length && !aliases.length && !isFetching && !isError && <p className="px-3 py-2 text-xs text-foreground-secondary">No models match this search.</p>}
      </div>
    </div>
  )
}
