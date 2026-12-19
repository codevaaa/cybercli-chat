import { useEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { groups } from './siteLinks'
import { ArrowUpRight, BookOpen, Code2, ShieldCheck, Boxes, Newspaper, Headphones, MonitorDown } from 'lucide-react'

import Lenis from 'lenis'
import { applyAppearanceTheme } from '@lib/theme.js'

const paths = [
  { match: /^\/(legal\/|trust|privacy-policy|terms-of-service|gdpr|cookie-policy|responsible-disclosure-policy|acceptable-use)/,
    title: 'Privacy and trust', icon: ShieldCheck, links: [
      ['Trust center','/trust','Review security practices.'],
      ['Privacy policy','/privacy-policy','See how your information is handled.'],
      ['Responsible disclosure','/responsible-disclosure-policy','Report a security concern.'],
      ['Acceptable use','/acceptable-use','Understand the rules for using Codeva.']
    ] },
  { match: /^\/(blog|research|about|company|careers|affiliate|contact)/,
    title: 'Inside Codeva', icon: Newspaper, links: [
      ['Research','/research','Explore the ideas behind our tools.'],
      ['Blog','/blog','Read product stories and guides.'],
      ['Changelog','/docs/changelog','Track changes across releases.'],
      ['Contact','/contact','Reach the team with a question.']
    ] },
  { match: /^\/(codic|chrome-extension|downloads|product|docs\/vscode-extension)/,
    title: 'Set up your tools', icon: MonitorDown, links: [
      ['Downloads','/downloads','Choose an app for your device.'],
      ['Codic desktop','/codic','Work with a project on your computer.'],
      ['Editor guide','/docs/vscode-extension','Set up the VS Code extension.'],
      ['Help center','/help','Troubleshoot installation and sign-in.']
    ] },
  { match: /^\/(docs\/|api-reference|providers)/,
    title: 'Developer resources', icon: Code2, links: [
      ['Documentation','/docs','Browse setup guides and examples.'],
      ['API reference','/api-reference','Check request and response formats.'],
      ['Playground','/playground','Try a request in your workspace.'],
      ['System status','/status','Check service availability.']
    ] },
  { match: /^\/(pricing|usage-limit-best-practices|status|help)/,
    title: 'Plans and support', icon: Headphones, links: [
      ['Usage','/usage','Check activity on your account.'],
      ['Pricing','/pricing','Compare plans and included features.'],
      ['System status','/status','Check service availability.'],
      ['Help center','/help','Find answers about your account.']
    ] },
  { match: /^\/(features\/|models|madhav|ravan|council-mode)/,
    title: 'Explore Codeva', icon: Boxes, links: [
      ['Models','/models','Compare models for your next prompt.'],
      ['Council Mode','/council-mode','See how several models work together.'],
      ['All features','/features','Browse tools for different tasks.'],
      ['Documentation','/docs','Follow a guide to get started.']
    ] }
]

function RelatedPages({ pathname }) {
  const path = pathname.replace(/\/+$/, '')
  const group = { '/features': 'Product', '/developers': 'Developers', '/docs': 'Resources' }[path]
  const section = paths.find(item => item.match.test(path))
  if (!group && !section) return null
  const Icon = section?.icon ?? BookOpen
  const canonical = { '/legal/privacy': '/privacy-policy', '/legal/aup': '/acceptable-use' }[path] ?? path
  const links = (groups[group] ?? section.links).filter(([, url]) => url !== canonical)
  return <section className="cv-related cv-wrap" aria-labelledby="cv-related-title">
    <h2 id="cv-related-title"><Icon aria-hidden size={26}/>{{Product:'Explore products',Developers:'Developer tools',Resources:'More resources'}[group] ?? section.title}</h2>
    <div className={group ? 'cv-hub-links' : 'cv-next-links'}>
      {links.map(([label,url,description]) => <Link key={url} to={url}>
        <span>{label}{description && <small>{description}</small>}</span><ArrowUpRight aria-hidden size={18}/>
      </Link>)}
    </div>
  </section>
}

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
  const { pathname, hash } = useLocation()

  // Marketing/site pages are always Codevaa dark — ignore workspace light preference
  useEffect(() => {
    applyAppearanceTheme('dark', { forceDark: true })
  }, [pathname])

  // Apply hash navigation after the route has mounted, including redirects.
  useEffect(() => {
    const frame=requestAnimationFrame(()=>{
      const section=hash && document.getElementById(hash.slice(1))
      if(section) section.scrollIntoView({block:'start',behavior:'instant'})
      else window.scrollTo({top:0,behavior:'instant'})
      lenisRef.current?.scrollTo(window.scrollY,{immediate:true})
    })
    return ()=>cancelAnimationFrame(frame)
  }, [pathname,hash])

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

  return (
    <div data-kind={pathname === '/' ? 'home' : 'page'} className="cv-public min-h-screen bg-background-primary text-foreground-primary">
      {children}
      <RelatedPages pathname={pathname}/>
    </div>
  )
}
