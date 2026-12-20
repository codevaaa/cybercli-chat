import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { X } from 'lucide-react'
import './cookieConsent.css'

const essential = { analytics: false, marketing: false }

export default function CookieConsent() {
  const [visible, show] = useState(false)
  const [open, expand] = useState(false)
  const [choices, select] = useState(essential)

  useEffect(() => {
    try {
      if (localStorage.getItem('cookie-consent')) return
    } catch { /* Private windows may block storage. */ }
    const timer = setTimeout(() => show(true), 1000)
    return () => clearTimeout(timer)
  }, [])

  function save(options) {
    try {
      localStorage.setItem('cookie-consent', JSON.stringify({essential:true, ...options, timestamp:Date.now()}))
    } catch { /* The notice will return on the next visit. */ }
    show(false)
  }

  if (!visible) return null
  return <aside className="cv-consent" aria-label="Cookie choices">
    <button aria-label="Close and use essential cookies only" className="cv-dismiss" onClick={() => save(essential)}><X size={17}/></button>
    <strong>Cookie choices</strong>
    <p>Essential cookies keep the site working. Choose whether to allow analytics and marketing. <Link to="/cookie-policy">Learn more</Link></p>
    {open && <div id="cv-consent-options">
      {Object.entries({analytics:'Analytics', marketing:'Marketing'}).map(([key,label]) =>
        <label key={key}>{label}
          <input type="checkbox" checked={choices[key]} onChange={event => select({...choices,[key]:event.target.checked})}/>
        </label>)}
      <button onClick={() => save(choices)}>Save choices</button>
    </div>}
    <div className="cv-consent-actions">
      <button onClick={() => save(essential)}>Essential only</button>
      <button onClick={() => save({analytics:true,marketing:true})}>Accept all</button>
      <button aria-expanded={open} aria-controls="cv-consent-options" onClick={() => expand(!open)}>Preferences</button>
    </div>
  </aside>
}
