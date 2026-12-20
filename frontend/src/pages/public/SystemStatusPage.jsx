import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Activity, ArrowUpRight, CheckCircle2, Clock3, Pause, Play, RefreshCw, Search, Waypoints } from 'lucide-react'
import SEOHead from '@components/seo/SEOHead'
import api from '../../lib/api'
import './systemStatus.css'

function useSnapshot(path, interval, paused) {
  return useQuery({
    queryKey: ['service-activity', path],
    queryFn: async ({ signal }) => {
      const { data } = await api.get(path, { signal })
      if (!data?.timestamp || (path === '/status/models' && (!Array.isArray(data.models) || !data.totals))) {
        throw new Error('Missing service data')
      }
      return data
    },
    staleTime: interval - 1000,
    refetchInterval: paused ? false : interval,
    refetchOnWindowFocus: !paused,
    refetchOnReconnect: !paused,
    refetchIntervalInBackground: false,
    retry: 1,
  })
}

const duration = ms => !Number.isFinite(ms) ? '—' : ms < 1000 ? ms + ' ms' : (ms / 1000).toFixed(2) + ' s'
const count = value => Number.isFinite(value) ? value.toLocaleString() : '—'
const time = stamp => new Date(stamp).toLocaleTimeString()
const serviceNames = { api: 'Codeva API', mongodb: 'Database', supabase: 'Account services' }

function Traffic({ activity, peak }) {
  return <span className="ms-chart" role="img" aria-label={'Requests by minute, oldest first. ' + activity.join(', ')}>
    {activity.map((value, i) => <i key={i} title={value + ' requests'} style={{ '--level': value / peak }} />)}
  </span>
}

function ModelBoard({ models }) {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('All')
  const filters = {
    All: () => true,
    Active: model => model.completed + model.failed > 0,
    'With errors': model => model.failed > 0,
    Auto: model => model.automatic,
  }
  const matches = models.filter(model => filters[filter](model) &&
    [model.provider, model.model, model.id].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  const peak = Math.max(1, ...models.flatMap(model => model.activity))

  if (!models.length) return <section id="providers" className="ms-board ms-offline" aria-labelledby="ms-disabled">
    <Waypoints size={28} aria-hidden="true" />
    <div>
      <h2 id="ms-disabled">Hosted chat is unavailable</h2>
      <p>No public chat models are connected to this server. Activity and latency will appear here when a model is connected.</p>
      <p>In Codic, you can still use your own model. Open Settings → Providers → Add provider and choose Custom API Endpoint.</p>
    </div>
    <Link to="/help">Get help <ArrowUpRight size={16} aria-hidden="true" /></Link>
  </section>
  return <section id="providers" className="ms-board" aria-labelledby="ms-models">
    <div className="ms-heading">
      <h2 id="ms-models">Model activity <small>{matches.length} / {models.length}</small></h2>
      <label className="ms-search"><Search size={17} aria-hidden="true" />
        <input type="search" value={search} placeholder="Find model or provider" aria-label="Find model or provider" onChange={e => setSearch(e.target.value)} />
      </label>
    </div>
    <div className="ms-filters" role="group" aria-label="Filter models">
      {Object.keys(filters).map(key => <button key={key} aria-pressed={key === filter} onClick={() => setFilter(key)}>{key}</button>)}
    </div>
    {!matches.length ? <p className="ms-message" role="status">No matching models. <button onClick={() => { setFilter('All'); setSearch('') }}>Clear filters</button></p> :
        <table aria-label="Completed model requests">
          <thead><tr><th>Model</th><th>Last 5 min</th><th>RPM</th><th>Avg. latency</th><th>Replies</th><th>Errors</th></tr></thead>
          <tbody>{matches.map(model => <tr key={model.id}>
            <th scope="row"><span>{model.model}</span><small>{model.provider}{model.automatic && <em>Auto</em>}</small></th>
            <td><Traffic activity={model.activity} peak={peak} /></td>
            <td data-label="RPM">{count(model.rpm)}</td>
            <td data-label="Avg. latency">{duration(model.latencyMs)}</td>
            <td data-label="Replies">{count(model.completed)}</td>
            <td data-label="Errors" className={model.failed ? 'ms-warn' : ''}>{count(model.failed)}</td>
          </tr>)}</tbody>
        </table>}
    <p className="ms-caption">Each bar shows one minute of requests, oldest first. RPM counts replies and failures in the last 60 seconds. Latency measures successful requests from dispatch to the end of generation. A dash means no measurement.</p>
  </section>
}

function History({ data, failed, range, setRange }) {
  const hours = data?.activity ?? []
  const peak = Math.max(1, ...hours.map(h => h.completed + h.failed))
  return <section className="ms-board ms-history" aria-label="Service history">
    <div className="ms-heading">
      <h2>Model history</h2>
      <div className="ms-filters">{['24h','7d'].map(period =>
        <button key={period} aria-pressed={period === range} onClick={() => setRange(period)}>{period === '24h' ? '24 hours' : '7 days'}</button>)}</div>
    </div>
    {failed && <p className="ms-message" role="status">History unavailable. Live activity updates separately.</p>}
    {!failed && !hours.length && <p className="ms-message">Loading hourly totals…</p>}
    {!!hours.length && (data.models?.length ? <>
      <div className="ms-bars" aria-hidden="true">
        {hours.map(h => <div key={h.hour} title={new Date(h.hour).toLocaleString() + ' · ' + h.completed + ' replies · ' + h.failed + ' errors'}>
          <i style={{ height: 100 * h.completed / peak + '%' }} /><i style={{ height: 100 * h.failed / peak + '%' }} />
        </div>)}
      </div>
      <small>Hourly attempts across API instances · Replies in green, errors in orange · Current hour in progress</small>
      <ul>{data.models.map(m => <li key={m.id}>
        <strong>{m.provider} · {m.model}</strong>
        <span>{count(m.completed)} replies · {count(m.failed)} errors</span>
        <span>{duration(m.latencyMs)} average</span>
        <b>{(100 * m.completed / (m.completed + m.failed)).toFixed(1)}% success</b>
      </li>)}</ul>
    </> : <p className="ms-message">No recorded attempts for these models in this period.</p>)}
  </section>
}

export default function SystemStatusPage() {
  const [paused, setPaused] = useState(false)
  const metrics = useSnapshot('/status/models', 15000, paused)
  const [range, setRange] = useState('24h')
  const history = useSnapshot('/status/models/history?range=' + range, 60000, paused)
  const health = useSnapshot('/status', 60000, paused)
  const { models, totals, timestamp, routing } = metrics.data || {}
  const pending = metrics.isFetching || health.isFetching
  const services = health.data?.infrastructure || {}
  const attempts = totals && totals.completed + totals.failed
  const indicators = [
    [Activity, 'Requests / min', count(totals?.rpm), 'Last 60 seconds'],
    [Clock3, 'Avg. latency', duration(totals?.latencyMs), 'Full reply · 5 min'],
    [CheckCircle2, 'Success rate', attempts ? (totals.completed / attempts * 100).toFixed(1) + '%' : '—', attempts ? count(attempts) + ' attempts · 5 min' : 'No recent samples'],
    [Waypoints, 'Auto routes', count(routing?.automaticCount), routing?.automatic === 'unavailable' ? 'Temporarily paused' : 'Eligible models'],
  ]
  return <div className="model-status">
    <SEOHead title="Model status" description="Track recent Codeva request volume, response times and service health." path="/status" />
    <header>
      <div>
        <span className="ms-kicker">Codeva / Operations</span>
        <h1>Model status</h1>
        <p>Generation activity on the API instance serving this page.</p>
      </div>
      <div className="ms-controls">
        <button onClick={() => setPaused(value => !value)}>{paused ? <Play size={15} /> : <Pause size={15} />}{paused ? 'Resume updates' : 'Pause updates'}</button>
        <button disabled={pending} onClick={() => { metrics.refetch(); health.refetch(); history.refetch() }}><RefreshCw size={15} />Refresh</button>
      </div>
    </header>
    <div className="ms-stamp" data-running={Boolean(timestamp && !metrics.isError && !paused)}>
      <i />{timestamp ? 'Sampled ' + time(timestamp) : metrics.isError ? 'Data unavailable' : 'Fetching activity…'}
      {paused ? ' · Updates paused' : !metrics.isError && ' · Every 15 seconds'}
    </div>
    {metrics.isError && <p className="ms-message ms-warn" role="alert">Model activity could not be refreshed. {timestamp ? 'Showing the last successful sample.' : 'Try again in a moment.'}</p>}
    <dl className="ms-totals">
      {indicators.map(([Icon, label, value, hint]) => <div key={label}>
        <dt><Icon size={17} aria-hidden="true" />{label}</dt>
        <dd>{value}<small>{totals ? hint : 'Awaiting data'}</small></dd>
      </div>)}
    </dl>
    {models && <ModelBoard models={models} />}
    <History data={history.data} failed={history.isError} range={range} setRange={setRange} />
    <section className="ms-services">
      <div className="ms-heading"><h2>Core services</h2>{health.data && <small>Checked {time(health.data.timestamp)} · Cached for 1 min</small>}</div>
      {health.isError && <p className="ms-warn" role="alert">Service checks unavailable. Visible results may be out of date.</p>}
      {!health.data && !health.isError && <p>Checking services…</p>}
      {Object.entries(services).map(([key, { status, latency }]) => <div className="ms-service" key={key}>
        <strong>{serviceNames[key] || key}</strong>
        <span className={status === 'operational' ? 'ms-good' : 'ms-warn'}>{status.replaceAll('_', ' ')}</span>
        {key !== 'api' && <span>{duration(latency)}</span>}
      </div>)}
    </section>
    <footer>
      <p>Counts reset on server restart. Retries count separately. Cancelled calls, local sessions and custom endpoints outside Codeva are excluded.</p>
      <nav aria-label="Status resources">{[['Playground', '/playground'], ['Model catalog', '/models'], ['Get help', '/help']].map(([label, path]) =>
        <Link key={path} to={path}>{label}<ArrowUpRight size={15} aria-hidden="true" /></Link>)}</nav>
    </footer>
  </div>
}
