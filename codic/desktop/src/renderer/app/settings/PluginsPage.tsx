import { useState } from 'react'
import github from 'simple-icons/icons/github.svg'
import gitlab from 'simple-icons/icons/gitlab.svg'
import npm from 'simple-icons/icons/npm.svg'
import pypi from 'simple-icons/icons/pypi.svg'
import crates from 'simple-icons/icons/rust.svg'
import rubygems from 'simple-icons/icons/rubygems.svg'
import { plugins, type Plugin, type PluginResult } from '../../../shared/plugins'
import { callAppServer, useAppServerQuery, writeConfigValue } from '../appServerClient'
import { settingsHash } from '../router'
import { Icon } from '../Icon'
import './plugins.css'

const brands = { github, gitlab, npm, pypi, crates, rubygems }
type Config = { config: { public_plugins?: Record<string, boolean> }; publicPlugins?: boolean }

function PluginLookup({ plugin }: { plugin: Plugin }) {
  const [query, setQuery] = useState('')
  const [result, setResult] = useState<PluginResult>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [copied, setCopied] = useState(false)

  async function lookup() {
    if (loading || !query.trim()) return
    setLoading(true)
    setResult(undefined)
    setCopied(false)
    setError('')
    try {
      setResult(await callAppServer<PluginResult>('codic/plugins/lookup', { id: plugin.id, query: query.trim() }))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load public results.')
    } finally { setLoading(false) }
  }

  async function copy() {
    if (!result) return
    try {
      await navigator.clipboard.writeText(['Public data from ' + plugin.host + ' for ' + result.query, ...result.entries].join('\n'))
      setError('')
      setCopied(true)
    } catch { setError('Clipboard access failed. Select and copy the results manually.') }
  }

  return <form onSubmit={e => { e.preventDefault(); void lookup() }}>
    <label>
      {plugin.category === 'Repositories' ? 'Public project path' : 'Package name'}
      <input className="cx-input" placeholder={plugin.example} disabled={loading} value={query}
        onChange={e => { setQuery(e.target.value); setError(''); setResult(undefined) }} autoComplete="off" maxLength={214} spellCheck={false}/>
    </label>
    <span className="cx-muted">Only this name goes to {plugin.host} when you run a lookup.</span>
    <button type="submit" className="cx-button" disabled={loading || !query.trim()}>{loading ? 'Looking up…' : 'Look up'}</button>
    {error && <span className="cx-error" role="alert">{error}</span>}
    {result && <div role="status">
      {result.entries.length ? <>
        <ul>{result.entries.map((entry,i) => <li key={i}>{entry}</li>)}</ul>
        <button className="cx-link" type="button" onClick={() => void copy()}>{copied ? 'Copied' : 'Copy for chat'}</button>
      </> : <span className="cx-muted">No open issues found for {result.query}.</span>}
    </div>}
  </form>
}

export function PluginsPage() {
  const config = useAppServerQuery<Config>('config/read', {})
  const [enabledOnly, setEnabledOnly] = useState(false)
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [expanded, setExpanded] = useState('')
  const [saving, setSaving] = useState('')
  const [error, setError] = useState('')
  const enabled = (p: Plugin) => config.data?.config.public_plugins?.[p.id] === true
  const visible = plugins.filter(p => (!enabledOnly || enabled(p)) && (!category || p.category === category)
    && [p.title, p.description, p.host].join(' ').toLowerCase().includes(search.trim().toLowerCase()))

  async function toggle(plugin: Plugin) {
    if (saving || config.loading) return
    const next = !enabled(plugin)
    setSaving(plugin.id)
    setError('')
    try {
      await writeConfigValue('public_plugins.' + plugin.id, next)
      setExpanded(next ? plugin.id : '')
      config.reload()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save plugin settings.')
    } finally { setSaving('') }
  }

  return <section className="cx-plugins" aria-label="Plugin catalog">
    <div className="cx-plugins-toolbar">
      <div role="group" aria-label="Show plugins">
        <button type="button" className="cx-button" aria-pressed={!enabledOnly} onClick={() => setEnabledOnly(false)}>Browse</button>
        <button type="button" className="cx-button" aria-pressed={enabledOnly} onClick={() => setEnabledOnly(true)}>Enabled ({plugins.filter(enabled).length})</button>
      </div>
      <select aria-label="Catalog" className="cx-select" value={category} onChange={e => setCategory(e.target.value)}>
        <option value="">All catalogs</option>
        <option>Repositories</option><option>Packages</option>
      </select>
    </div>
    <label className="cx-plugins-search"><Icon name="search"/>
      <input type="search" className="cx-input" aria-label="Search plugins" placeholder="Search plugins" value={search} onChange={e => setSearch(e.target.value)}/>
    </label>
    <p className="cx-muted">Built-in, read-only lookups. You choose what to query and which results to copy into chat.</p>
    {error && <p role="alert" className="cx-error">{error}</p>}
    {config.error ? <p role="alert">{config.error} <button className="cx-link" onClick={config.reload}>Retry</button></p>
      : !config.data ? <p role="status">Loading plugins…</p>
      : !config.data.publicPlugins ? <p className="cx-notice">Switch to the built-in runtime to use these lookups.</p>
      : visible.length ? <div className="cx-plugins-grid">
        {visible.map(plugin => {
          const active = enabled(plugin)
          const open = active && expanded === plugin.id
          return <article key={plugin.id} aria-label={plugin.title}>
            <header>
              <span className={'cx-plugins-brand ' + plugin.id} aria-hidden="true"><span style={{ maskImage:'url("' + brands[plugin.id] + '")' }}/></span>
              <div><strong>{plugin.title}</strong><span className="cx-muted">{plugin.host}</span></div>
            </header>
            <p>{plugin.description}</p>
            <div className="cx-plugins-buttons">
              {active && <button type="button" className="cx-button" aria-expanded={open} onClick={() => setExpanded(open ? '' : plugin.id)}>{open ? 'Close' : 'Open'}</button>}
              <button type="button" className={active ? 'cx-link' : 'cx-button'} disabled={!!saving || config.loading} onClick={() => void toggle(plugin)}>
                {saving === plugin.id ? 'Saving…' : active ? 'Disable' : 'Enable'}
              </button>
            </div>
            {open && <PluginLookup plugin={plugin}/>}
          </article>
        })}
      </div> : <p className="cx-notice">No matching plugins. <button className="cx-link" onClick={() => { setCategory(''); setSearch(''); setEnabledOnly(false) }}>Browse all</button></p>}
    <nav aria-label="Related settings">
      <a href={settingsHash('git-settings')}>Connect a GitHub account</a>
      <a href={settingsHash('skills-settings')}>Manage skills</a>
      <a href={settingsHash('mcp-settings')}>MCP configuration</a>
    </nav>
  </section>
}
