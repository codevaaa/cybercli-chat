import { isHtmlResponse } from '../../lib/apiResponse.js'
import { AlertCircle, Apple, ArrowRight, ArrowUpRight, Check, CheckCircle2, Copy, Download, GitBranch, LoaderCircle, MonitorDown, RefreshCw, ShieldCheck, Terminal, UserRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import SEOHead from '@components/seo/SEOHead'
import { API_BASE } from '@lib/api'
import CodicTerminal from './codic/Terminal'
import Tour from './codic/Tour'
import PublicPreview from './codic/PublicPreview'
import './codic/launch.css'

const defaultPlatforms = [
  { id: 'windows', label: 'Windows', detail: 'Windows · x64', icon: MonitorDown },
  { id: 'macos', label: 'macOS', detail: 'macOS · universal', icon: Apple },
  { id: 'linux', label: 'Linux', detail: 'Linux · x64', icon: Terminal },
]

function safeDownloadUrl(platform, artifact) {
  if (typeof artifact.url !== 'string') return null
  try {
    const apiBase = API_BASE.replace(/\/+$/, '')
    const expected = new URL(`${apiBase}/downloads/codic/${platform}`)
    const supplied = new URL(artifact.url, apiBase)
    if (supplied.username || supplied.password || supplied.origin !== expected.origin || supplied.pathname !== expected.pathname || supplied.search || supplied.hash) return null
    return supplied.href
  } catch {
    return null
  }
}

function downloadDetails(platform, artifact, catalogState) {
  if (catalogState === 'loading') {
    return { status: 'Checking release catalog', detail: 'Reading current published release information…' }
  }
  if (catalogState === 'error') {
    return { status: 'Availability not checked', detail: 'We couldn’t reach the release catalog. Downloads stay disabled until availability can be verified.' }
  }

  const rollout = platform.id === 'windows' ? artifact?.rollout : undefined
  if (rollout?.state === 'paused') {
    return { status: 'Release paused', detail: 'Windows downloads and automatic updates are paused.' }
  }
  if (artifact?.available !== true) {
    return { status: 'Coming soon', detail: `A ${platform.label} installer will appear here after it is published.` }
  }
  const isMac = platform.id.startsWith('macos')
  if (artifact.signed !== true || (isMac && artifact.notarized !== true)) {
    return {
      status: 'Verification required',
      detail: isMac
        ? 'The catalog must confirm both signing and notarization for macOS downloads.'
        : 'The catalog must confirm that this installer is signed before you can download it.',
    }
  }
  const url = safeDownloadUrl(platform.id, artifact)
  if (!url) {
    return { status: 'Download link unavailable', detail: 'The catalog lists a release but did not provide its expected Codic download path.', invalidUrl: true }
  }

  let detail
  if (rollout !== undefined) {
    const { state, percentage } = rollout ?? {}
    if (state === 'staged' && Number.isInteger(percentage) && percentage > 0 && percentage < 100) {
      detail = `Automatic updates are rolling out to ${percentage}% of Windows installations. You can download the installer manually now.`
    } else if (state === 'general' && percentage === 100) {
      detail = 'Automatic updates are available to all Windows installations.'
    } else {
      return { status: 'Rollout unconfirmed', detail: 'Refresh the catalog to check whether Windows downloads are available.' }
    }
  }
  return { status: 'Published preview', url, detail }
}

function summarizeCatalog(catalogState, cards, availableCount, splitMac) {
  if (catalogState === 'loading') return 'Checking the live release catalog…'
  if (catalogState === 'error') return 'Release availability could not be checked.'
  if (cards.some(({ release }) => release.invalidUrl)) {
    return 'A catalog entry needs a valid Codic download link before it can be offered.'
  }
  if (availableCount === 0) {
    const withheld = cards.some(({ artifact }) => artifact?.available === true || artifact?.rollout?.state === 'paused')
    return withheld ? 'No Codic installers are available for download right now.' : 'No Codic installers are currently published.'
  }
  if (splitMac) return `${availableCount} published installer${availableCount === 1 ? '' : 's'}. Choose the build for your processor.`
  return availableCount === 1 ? '1 platform currently has a published installer.' : `${availableCount} platforms currently have a published installer.`
}

function formatArtifactSize(size) {
  if (!Number.isSafeInteger(size) || size <= 0) return null
  return `${(size / 1_048_576).toFixed(1)} MB`
}

function safeArtifactLabel(value, maxLength) {
  if (typeof value !== 'string') return null
  const label = value.trim()
  if (!label || label.length > maxLength || /[\u0000-\u001f\u007f]/.test(label)) return null
  return label
}

async function copyToClipboard(text) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text)
  const field = document.createElement('textarea')
  field.value = text
  field.setAttribute('readonly', '')
  field.style.position = 'fixed'
  field.style.opacity = '0'
  document.body.append(field)
  field.select()
  const copied = document.execCommand('copy')
  field.remove()
  if (!copied) throw new Error('Clipboard is unavailable')
}

function PlatformDownloadCard({ platform, catalogState, artifact, release }) {
  const Icon = platform.icon
  const [checksumCopied, setChecksumCopied] = useState(false)
  const { status, detail, url } = release
  const sha256 = typeof artifact?.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(artifact.sha256)
    ? artifact.sha256.toLowerCase()
    : null
  const available = Boolean(url)
  const loading = catalogState === 'loading'
  const failed = catalogState === 'error'
  const version = safeArtifactLabel(artifact?.version, 48)
  const architecture = safeArtifactLabel(artifact?.arch, 64)

  const copyChecksum = async () => {
    if (!sha256) return
    try {
      await copyToClipboard(sha256)
      setChecksumCopied(true)
    } catch {
      setChecksumCopied(false)
    }
  }

  return (
    <article aria-labelledby={`codic-${platform.id}-title`} className={`group relative flex min-h-[242px] flex-col overflow-hidden rounded-2xl border p-5 transition-colors sm:p-6 ${available ? 'border-[#d99575]/35 bg-[#241f1b]' : 'border-white/[0.09] bg-[#1d1e1b]'}`}>
      <div aria-hidden="true" className={`pointer-events-none absolute -right-12 -top-14 h-36 w-36 rounded-full blur-3xl transition-opacity ${available ? 'bg-[#d99575]/[0.12] opacity-100' : 'bg-white/[0.025] opacity-60'}`} />
      <div className="relative flex items-start justify-between gap-3">
        <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl border ${available ? 'border-[#d99575]/25 bg-[#d99575]/[0.1] text-[#e5a184]' : 'border-white/[0.08] bg-white/[0.035] text-[#a9aa9f]'}`}>
          <Icon size={19} aria-hidden="true" />
        </span>
        <span className={`inline-flex min-h-7 items-center gap-1.5 rounded-full border px-2.5 text-[10px] font-medium tracking-[.02em] ${available ? 'border-[#90c4a0]/20 bg-[#90c4a0]/[0.08] text-[#a8d5b4]' : 'border-white/[0.09] bg-white/[0.025] text-[#a0a197]'}`}>
          {loading ? <LoaderCircle size={12} className="animate-spin" aria-hidden="true" /> : available ? <CheckCircle2 size={12} aria-hidden="true" /> : failed || artifact?.available === true ? <AlertCircle size={12} aria-hidden="true" /> : null}
          {status}
        </span>
      </div>
      <div className="relative mt-5">
        <h3 id={`codic-${platform.id}-title`} className="text-lg font-semibold tracking-[-.02em] text-[#f2f0e9]">{platform.label}</h3>
        <p className="mt-1 text-xs text-[#8e9087]">{platform.detail}</p>
        {available && (
          <p className="mt-3 flex flex-wrap gap-x-2 gap-y-1 text-[11px] leading-5 text-[#a9aaa0]">
            {version && <span>Version {version}</span>}
            {architecture && <span>{architecture}</span>}
            {formatArtifactSize(artifact.size) && <span>{formatArtifactSize(artifact.size)}</span>}
            <span>Signed installer</span>
            {platform.id.startsWith('macos') && <span>Notarized</span>}
          </p>
        )}
        {detail && <p id={`codic-${platform.id}-detail`} className="mt-3 max-w-[34ch] text-xs leading-5 text-[#a9aaa0]">{detail}</p>}
      </div>
      {available && sha256 && <div className="relative mt-3 flex min-w-0 items-center gap-2 rounded-lg border border-white/[0.07] bg-black/15 px-2.5 py-2">
        <code className="min-w-0 flex-1 break-all font-mono text-[9px] leading-4 text-[#b5b6ad]" title={sha256}>SHA-256&nbsp; {sha256}</code>
        <button type="button" onClick={() => void copyChecksum()} className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-md px-2 text-[10px] font-medium text-[#d8d7cf] transition-colors hover:bg-white/[0.07] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#f3c1a7]" aria-label={`Copy SHA-256 checksum for ${platform.label}`} title={checksumCopied ? 'Checksum copied' : 'Copy checksum'}>
          {checksumCopied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
          {checksumCopied ? 'Copied' : 'Copy'}
        </button>
      </div>}
      <div className="relative mt-auto pt-5">
        {available ? (
          <a href={url} download aria-describedby={detail ? `codic-${platform.id}-detail` : undefined} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#d99575] px-4 text-sm font-semibold text-[#201814] transition-colors hover:bg-[#e5a184] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f3c1a7]">
            <Download size={15} aria-hidden="true" />Download for {platform.label}<ArrowRight size={14} aria-hidden="true" />
          </a>
        ) : (
          <button type="button" disabled className="inline-flex min-h-11 w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.025] px-4 text-sm font-medium text-[#777a71]">
            {failed ? 'Availability unavailable' : 'Not available yet'}
          </button>
        )}
      </div>
    </article>
  )
}

const tasks = [
  ['Understand a project','Map the entry points, data flow and tests. Cite the files you read.'],
  ['Plan a change','Trace the affected components and propose the smallest change. List assumptions and open questions.'],
  ['Review a diff','Review the current diff for behavior changes. Suggest regression tests and explain what remains unverified.']
]

function FirstTask(){
  const [choice,choose]=useState(0)
  const [parallel,toggle]=useState(false)
  const [status,notify]=useState('')
  const prompt=(parallel?'/swarm ':'')+tasks[choice][1]+' Do not edit files.'
  return <section className="codic-first" aria-labelledby="first-task">
    <div><small>Getting started</small><h2 id="first-task">Your first project</h2>
    <p>Sign in from Codic, open a folder and select read-only permissions. Choose a task to draft a message for the desktop composer.</p>
    <Link to="/docs/codic-sign-in">Desktop sign-in guide ↗</Link>
    <Link to="/docs/codic-updates">Updates and versions ↗</Link></div>
    <div className="codic-draft">
      <div>{tasks.map(([label],i)=><button type="button" key={label} aria-pressed={choice===i} onClick={()=>{choose(i);notify('')}}>{label}</button>)}</div>
      <p key={prompt}>{prompt}</p>
      <label><input type="checkbox" checked={parallel} onChange={e=>{toggle(e.target.checked);notify('')}}/> Use parallel helpers</label>
      <small>{parallel?'Enable helpers in Providers first. Each helper can use additional model tokens.':'Only a preview. Copy the text and send it in Codic to run the task.'}</small>
      <button type="button" onClick={async()=>{try{await copyToClipboard(prompt);notify('Copied')}catch{notify('Select the prompt above to copy it manually.')}}}>Copy prompt</button> <span role="status">{status}</span>
    </div>
  </section>
}

export default function DownloadCodicPage() {
  const { search, hash } = useLocation()
  useEffect(() => {
    if (['#codic-downloads', '#codic-tour', '#codic-preview'].includes(hash)) {
      document.getElementById(hash.slice(1))?.scrollIntoView?.({ block:'start' })
    }
  }, [hash, search])
  const [catalog, setCatalog] = useState(null)
  const [catalogState, setCatalogState] = useState('loading')
  const [catalogNotice, setCatalogNotice] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setCatalog(null)
    setCatalogNotice('')
    setCatalogState('loading')
    fetch(`${API_BASE}/downloads/codic`, { signal: controller.signal, credentials: 'omit', cache: 'no-store' })
      .then(async (response) => {
        if (controller.signal.aborted) return
        if (isHtmlResponse(response.headers?.get('content-type'))) {
          setCatalogNotice('The download service returned a web page instead of the release list. Refresh status in a moment or contact support.')
          setCatalogState('error')
          return
        }
        if (!response.ok) throw new Error('The Codic release catalog is unavailable.')
        const value = await response.json()
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('The Codic release catalog response is invalid.')
        if (controller.signal.aborted) return
        setCatalog(value)
        setCatalogState('ready')
      })
      .catch(() => {
        if (controller.signal.aborted) return
        setCatalog(null)
        setCatalogState('error')
      })
    return () => controller.abort()
  }, [refreshKey])

  const splitMac = catalog?.['macos-arm64']?.available === true || catalog?.['macos-x64']?.available === true
  const downloadPlatforms = splitMac ? [
    defaultPlatforms[0],
    { id: 'macos-arm64', label: 'Mac · Apple silicon', detail: 'macOS · arm64', icon: Apple },
    { id: 'macos-x64', label: 'Mac · Intel', detail: 'macOS · x64', icon: Apple },
    ...(catalog.macos?.available === true ? [defaultPlatforms[1]] : []),
    defaultPlatforms[2],
  ] : defaultPlatforms
  const cards = downloadPlatforms.map(platform => {
    const artifact = catalog?.[platform.id]
    return { platform, artifact, release: downloadDetails(platform, artifact, catalogState) }
  })
  const availableCount = cards.filter(({ release }) => release.url).length
  const catalogSummary = summarizeCatalog(catalogState, cards, availableCount, splitMac)

  return (
    <div className="codic-launch">
      <SEOHead title="Codic — AI coding workspace for desktop" path="/codic" description="Explore a local project with parallel AI agents, review code edits, browse beside chat and check Codic desktop downloads for Windows, macOS and Linux." />
      <div className="codic-wrap">
        <section className="codic-hero" aria-labelledby="codic-title">
          <div className="codic-hero-body">
            <div className="codic-lockup"><img src="/codic/logo.svg" width="42" height="42" alt="" />Codic<span>Desktop preview</span></div>
            <h1 id="codic-title">Your AI coding <em>workspace.</em></h1>
            <p>Explore your project with parallel AI agents. Open a browser beside chat and review every edit before it lands.</p>
            <div className="codic-actions">
              <a href="#codic-preview"><Download size={17} />Downloads</a>
              <a href="#codic-tour">Explore Codic <ArrowRight size={17} /></a>
            </div>
            <Link to="/codic/account" className="codic-account">Profile and usage <ArrowUpRight size={14}/></Link>
          </div>
          <CodicTerminal />
        </section>
        <Tour />
        <FirstTask />
        <section className="codic-workflow" aria-label="Working with local projects">
          <article><ShieldCheck size={23}/><h3>Choose the permissions</h3><p>Start in read-only mode or review edits as you go. Selected context, including attachments, can go to your model provider.</p></article>
          <article><GitBranch size={23}/><h3>Check your work</h3><p>See diffs, run commands in the project terminal and restore a saved checkpoint. Separate worktrees for parallel edits are in development.</p></article>
          <article><UserRound size={23}/><h3>Use your Codeva account</h3><p>Sign in through the website to use your available models. Manage your profile and check usage from the web.</p><Link to="/codic/account">Go to account <ArrowUpRight size={14}/></Link></article>
        </section>
        <PublicPreview key={search} platform={new URLSearchParams(search).get('platform')} paused={catalog?.windows?.rollout?.state === 'paused'} />
        <details className="mb-6 rounded-2xl border border-white/10 px-5 py-4" open={availableCount > 0 || hash === '#codic-downloads'}>
          <summary className="cursor-pointer text-sm font-medium text-[#d8d6ce]">Signed releases · {availableCount ? 'View downloads' : 'Check availability'}</summary>
        <section id="codic-downloads" className="scroll-mt-28 border-t border-white/[0.08] py-12 sm:py-16" aria-labelledby="codic-download-title">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="mb-3 text-[10px] font-semibold uppercase tracking-[.2em] text-[#d99575]">Choose your platform</p>
              <h2 id="codic-download-title" className="font-serif text-3xl font-normal tracking-[-.03em] sm:text-4xl">Signed Codic downloads</h2>
              <p className="mt-2 text-sm leading-6 text-[#a5a69e]">Choose your platform and check the signing details before installing.</p>
            </div>
            <button type="button" onClick={() => setRefreshKey((value) => value + 1)} disabled={catalogState === 'loading'} className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 self-start rounded-lg border border-white/[0.11] bg-white/[0.025] px-3 text-xs font-medium text-[#d3d3ca] transition-colors hover:bg-white/[0.07] disabled:cursor-wait disabled:opacity-60 sm:self-auto" aria-label="Refresh Codic release availability">
              <RefreshCw size={13} className={catalogState === 'loading' ? 'animate-spin' : ''} aria-hidden="true" />Refresh status
            </button>
          </div>
          <p className="mt-5 flex min-h-5 items-center gap-2 text-xs text-[#92948a]" role="status" aria-live="polite">
            {catalogState === 'error' ? <AlertCircle size={14} className="text-[#d99575]" aria-hidden="true" /> : catalogState === 'ready' && availableCount > 0 ? <CheckCircle2 size={14} className="text-[#a8d5b4]" aria-hidden="true" /> : null}
            {catalogSummary}
          </p>
          {catalogState === 'error' && <p className="mt-1 text-xs text-[#d0a18a]" role="alert">{catalogNotice || 'Downloads are disabled until the catalog responds.'}</p>}
          <div className={'mt-6 grid gap-3 sm:grid-cols-2 sm:gap-4 ' + (splitMac ? 'xl:grid-cols-4' : 'lg:grid-cols-3')}>
            {cards.map(card => <PlatformDownloadCard key={card.platform.id + refreshKey} {...card} catalogState={catalogState} />)}
          </div>
        </section>

        </details>
        <aside aria-label="Release verification" className="mt-6 rounded-2xl border border-white/10 p-5 text-sm text-[#d3d3ca] sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="flex items-center gap-2 font-medium text-white"><ShieldCheck className="text-[#d99575]" size={18}/> Verify your download</h3>
            <a className="inline-flex items-center gap-1 text-[#f3bd9e] hover:underline" href="https://github.com/codevaaa/cybercli-chat/blob/main/docs/codic/releases.md" target="_blank" rel="noreferrer">Build records and known issues <ArrowUpRight size={15}/></a>
          </div>
          <p className="mt-3 max-w-3xl leading-relaxed">Choose your processor, compare the SHA-256 checksum and check the publisher in your operating system. The unsigned public preview above is separate from this signed release channel.</p>
          <details className="mt-4 border-t border-white/10 pt-3">
            <summary className="cursor-pointer font-medium">What if an update fails?</summary>
            <p className="mt-2 max-w-3xl leading-relaxed">Keep the working installation and your local data. If the publisher or checksum differs, discard the download. <Link to="/help" className="text-[#f3bd9e] underline">Get help</Link> with the version and operating system.</p>
          </details>
        </aside>
        <Link to="/downloads" className="codic-account">All Codeva downloads <ArrowRight size={14}/></Link>
      </div>
    </div>
  )
}
