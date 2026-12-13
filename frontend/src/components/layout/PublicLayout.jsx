import { useEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {groups} from './siteLinks'
import Lenis from 'lenis'
import { applyAppearanceTheme } from '@lib/theme.js'

/**
 * PublicLayout — wrapper for all public-facing pages.
 * - Forces Codevaa brand dark on every public page (never inherit app light theme)
 * - Initializes Lenis smooth scroll (luxury inertia feel)
 * - Scrolls to top on every route change
 * - Destroys Lenis on unmount to avoid conflicts with the app workspace
 */
export default function PublicLayout({ children }) {
  const lenisRef = useRef(null)
  const rafRef = useRef(null)
  const { pathname } = useLocation()

  // Marketing/site pages are always Codevaa dark — ignore workspace light preference
  useEffect(() => {
    applyAppearanceTheme('dark', { forceDark: true })
  }, [pathname])

  // Scroll to top on route change
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' })
    if (lenisRef.current) {
      lenisRef.current.scrollTo(0, { immediate: true })
    }
  }, [pathname])

  // Initialize Lenis
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    lenisRef.current = new Lenis({
      duration: 1.2,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      direction: 'vertical',
      smooth: true,
      smoothTouch: false,
      touchMultiplier: 2,
    })

    const raf = (time) => {
      lenisRef.current?.raf(time)
      rafRef.current = requestAnimationFrame(raf)
    }
    rafRef.current = requestAnimationFrame(raf)

    return () => {
      cancelAnimationFrame(rafRef.current)
      lenisRef.current?.destroy()
      lenisRef.current = null
    }
  }, [])

  const group = {'/features':'Product','/developers':'Developers','/docs':'Resources'}[pathname]
  return (
    <div data-kind={pathname === '/' ? 'home' : 'page'} className="cv-public min-h-screen bg-background-primary text-foreground-primary">
      {children}
      {group && <section className="cv-related cv-wrap" aria-label={group+' links'}>
        <h2>{{Product:'Explore products',Developers:'Developer tools',Resources:'More resources'}[group]}</h2>
        <div>{groups[group].filter(([,url])=>url!==pathname).map(([label,url])=>
          <Link key={url} to={url}>{label}<span aria-hidden>↗</span></Link>)}</div>
      </section>}
    </div>
  )
}
