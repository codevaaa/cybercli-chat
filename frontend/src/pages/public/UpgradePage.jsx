import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowUpRight, Building2, Check, LoaderCircle, Minus, Plus, Users, X } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import api, { isLoggedIn } from '../../lib/api.js'
import SEOHead from '@components/seo/SEOHead'
import { CodevaWordmark } from '../../components/ui/CodevaLogo'
import { useCurrency } from '../../hooks/useCurrency.js'
import './upgrade.css'

const MAX_SEATS = 150
const seatTypes = ['standard', 'premium']
const individual = [
  { id: 'free', name: 'Free', action: 'Use Codeva for free', tagline: 'For everyday questions and ideas.',
    features: ['Chat across devices', 'Generate code, charts and images', 'Search the web in chat', 'Explore free models in API Hub'] },
  { id: 'pro', name: 'Pro', action: 'Get Pro plan', tagline: 'For daily research and development.',
    features: ['Everything in Free', 'Up to 500 messages per hour', 'Reasoning models and deep research', 'Compare answers with Council Mode', 'Memory across conversations', 'CLI, VS Code and Chrome extensions'] },
  { id: 'max', name: 'Max', action: 'Get Max plan', tagline: 'For demanding, sustained work.',
    features: ['Everything in Pro', 'Higher usage limits', 'Priority during busy hours', 'Priority image generation', 'Early access to new features'] },
]
const organizations = [
  { id: 'team', name: 'Team', icon: Users, action: 'Choose seats', tagline: 'Mix seat types in one workspace.',
    features: ['Manage members and roles', 'Assign Standard or Premium seats', 'Review usage in the organization dashboard'] },
  { id: 'enterprise', name: 'Enterprise', icon: Building2, action: 'Contact sales', tagline: 'For organizations of 20 or more.',
    features: ['Pool usage across teams', 'Set spending limits', 'Discuss deployment and data retention with sales'] },
]

function readSeats(params, key, fallback) {
  const input = params.get(key)
  return input && /^\d+$/.test(input) && Number(input) <= MAX_SEATS ? Number(input) : fallback
}

function Switch({ label, options, value, setValue, disabled }) {
  return <div className="up-switch" role="group" aria-label={label}>
    {Object.entries(options).map(([key, name]) =>
      <button key={key} type="button" disabled={disabled} aria-pressed={value === key} onClick={() => setValue(key)}>{name}</button>
    )}
  </div>
}

export default function UpgradePage() {
  const navigate = useNavigate()
  const [query] = useSearchParams()
  const { currency, formatPrice } = useCurrency()
  const selected = query.get('plan')
  const team = selected === 'team'
  const [tab, setTab] = useState(team ? 'team' : 'individual')
  const [billing, setBilling] = useState(query.get('billing') === 'monthly' ? 'monthly' : 'yearly')
  const [seats, setSeats] = useState(() => ({
    standard: readSeats(query, 'standard', 1),
    premium: readSeats(query, 'premium', 0),
  }))
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')
  const dialog = useRef(null)
  const signedIn = isLoggedIn()
  const yearly = billing === 'yearly'
  const prices = { free: 0, pro: yearly ? 15 : 18, max: 90, standard: yearly ? 20 : 25, premium: yearly ? 100 : 125 }
  const count = Number(seats.standard) + Number(seats.premium)
  const valid = seatTypes.every(key => Number.isInteger(seats[key]) && seats[key] >= 0) && count > 0 && count <= MAX_SEATS
  // Regional prices include per-seat rounding. Apply quantity only after local pricing.
  const unit = price => Number(formatPrice(price).replace(/[^\d.]/g, ''))
  const money = amount => currency.symbol + amount.toLocaleString(currency.code === 'INR' ? 'en-IN' : 'en-US')
  const monthly = seatTypes.reduce((total, key) => total + unit(prices[key]) * seats[key], 0)
  const busy = Boolean(pending)
  const billingSwitch = <Switch label="Billing period" options={{ monthly: 'Monthly', yearly: 'Yearly' }} value={billing} disabled={busy} setValue={value => { setBilling(value); setError('') }} />

  useEffect(() => {
    // Returning from sign-up restores the quote for review. Only a click initiates payment.
    if (team && query.has('standard') && signedIn) dialog.current?.showModal()
    if (signedIn && (selected === 'max' || selected === 'pro')) {
      document.getElementById('up-plan-' + selected)?.focus()
    }
  }, [team, query, selected, signedIn])

  function changeSeat(key, value) {
    setError('')
    setSeats(current => ({ ...current, [key]: value === '' ? '' : Number(value) }))
  }

  async function checkout(plan) {
    if (busy || (plan === 'team' && !valid)) return
    const period = plan === 'max' ? 'monthly' : billing
    const selection = { plan, billing: period }
    if (!signedIn) {
      const params = new URLSearchParams({ ...selection, ...(plan === 'team' ? seats : {}) })
      navigate('/auth/signup?next=' + encodeURIComponent('/upgrade?' + params))
      return
    }
    setError('')
    setPending(plan)
    try {
      if (plan === 'team') selection.seats = seats
      const { data } = await api.post('/stripe/checkout', selection)
      if (!data?.url) throw new Error('Missing checkout URL')
      window.location.assign(data.url)
    } catch (err) {
      const message = err.response?.data?.error
      setError(typeof message === 'string' && message ? message : 'Checkout is unavailable. Please try again.')
    } finally {
      setPending('')
    }
  }

  function choose(id) {
    setError('')
    if (id === 'team') return dialog.current.showModal()
    if (id === 'free') return navigate(signedIn ? '/chat' : '/auth/signup')
    if (id === 'enterprise') return navigate('/contact')
    checkout(id)
  }

  return <div className="up-page">
    <SEOHead title="Upgrade your plan" description="Compare Codeva Free, Pro and Max, or estimate the cost of a Team workspace." path="/upgrade" />
    <header>
      <Link to="/"><CodevaWordmark size={32} /></Link>
      <Link to={signedIn ? '/chat' : '/pricing'}><ArrowLeft size={16} />{signedIn ? 'Back to chat' : 'Pricing'}</Link>
    </header>
    <main>
      <div className="up-heading">
        <div className="up-orbits" aria-hidden="true"><i /><i /><i /></div>
        <h1>Choose your plan</h1>
        <p>Compare individual limits or build a plan for your team.</p>
      </div>
      <div className="up-controls">
        <Switch label="Plan type" options={{ individual: 'Individual', team: 'Team & Enterprise' }} value={tab} disabled={busy} setValue={value => { setTab(value); setError('') }} />
        {billingSwitch}
      </div>
      {error && tab === 'individual' && <p role="alert">{error}</p>}
      <div className={'up-plans up-' + tab}>
        {(tab === 'individual' ? individual : organizations).map(({ id, name, tagline, icon: Icon, features, action }) =>
          <article key={id} className={id === (selected === 'max' ? 'max' : 'pro') || id === 'team' ? 'up-featured' : ''}>
            <h2>{Icon && <Icon size={21} />}{name}{id === 'pro' && yearly && <small>Save {money((unit(18) - unit(prices.pro)) * 12)}/year</small>}</h2>
            <p>{tagline}</p>
            <div className="up-prices">
              {id === 'team' ? seatTypes.map(key => <div className="up-price-row" key={key}><span>{key} seat</span><strong>{formatPrice(prices[key])}</strong> /mo</div>) :
                id === 'enterprise' ? <div><strong>{formatPrice(20)}</strong> / seat + tax</div> :
                <>{id === 'max' && 'From '}<strong>{formatPrice(prices[id])}</strong> / month</>}
              <p>{id === 'team' ? (yearly ? 'Billed annually per seat' : 'Billed monthly per seat') :
                id === 'enterprise' ? 'Plus usage at API rates' :
                id === 'free' ? 'No subscription required' :
                id === 'pro' && yearly ? money(unit(prices.pro) * 12) + ' billed annually' : 'Billed monthly'}</p>
            </div>
            <button id={'up-plan-' + id} className="up-action" disabled={busy} onClick={() => choose(id)}>
              {pending === id && id !== 'team' ? <><LoaderCircle className="animate-spin" size={16} />Opening checkout…</> : <>{action}<ArrowUpRight size={16} /></>}
            </button>
            <ul>{features.map(feature => <li key={feature}><Check size={16} />{feature}</li>)}</ul>
          </article>
        )}
      </div>
      <footer>
        <span>Estimates in {currency.code}. Confirm final prices and taxes at checkout.</span>
        <Link to="/pricing">Compare all features <ArrowUpRight size={14} /></Link>
      </footer>
    </main>
    <dialog ref={dialog} aria-labelledby="up-seat-title" onCancel={event => { if (busy) event.preventDefault() }} onClose={() => setError('')}>
      <form onSubmit={event => { event.preventDefault(); checkout('team') }}>
        <div className="up-row"><h2 id="up-seat-title">Choose team seats</h2><button type="button" disabled={busy} aria-label="Close" onClick={() => dialog.current.close()}><X size={20} /></button></div>
        <p>Include your own seat in the total. Select 1–{MAX_SEATS} seats.</p>
        {billingSwitch}
        {seatTypes.map(key => <div key={key} className="up-row up-seat">
          <div><label htmlFor={'up-' + key}>{key} seats</label><p>{formatPrice(prices[key])} per seat / month</p></div>
          <div className="up-stepper">
            <button type="button" aria-label={'Remove ' + key + ' seat'} disabled={busy || seats[key] <= 0} onClick={() => changeSeat(key, seats[key] - 1)}><Minus size={16} /></button>
            <input id={'up-' + key} type="number" required inputMode="numeric" min={0} max={MAX_SEATS} disabled={busy} value={seats[key]} onChange={event => changeSeat(key, event.target.value)} />
            <button type="button" aria-label={'Add ' + key + ' seat'} disabled={busy || count >= MAX_SEATS} onClick={() => changeSeat(key, Number(seats[key]) + 1)}><Plus size={16} /></button>
          </div>
        </div>)}
        <div className="up-total" aria-live="polite">
          {valid ? <>
            <div className="up-row"><span>{count} {count === 1 ? 'seat' : 'seats'} · {currency.code}</span><strong>{money(monthly)} / month</strong></div>
            <p>{money(monthly * (yearly ? 12 : 1))} billed {yearly ? 'annually' : 'monthly'} before taxes.</p>
          </> : <p>Enter whole seat counts totaling 1–{MAX_SEATS}.</p>}
        </div>
        {error && tab === 'team' && <p role="alert">{error}</p>}
        <button type="submit" className="up-action" disabled={!valid || busy}>{busy ? 'Opening checkout…' : signedIn ? 'Continue to checkout' : 'Sign up to continue'}<ArrowUpRight size={16} /></button>
      </form>
    </dialog>
  </div>
}
