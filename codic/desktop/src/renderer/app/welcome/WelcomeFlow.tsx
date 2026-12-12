import { useEffect, useState } from 'react'
import { callAppServer } from '../appServerClient'
import { useProjects } from '../screens/Screens'
import { settingsClient } from '../settingsClient'
import { gatewayState, LEGAL_VERSION, nextStep, prevStep, toggleSelected, WELCOME_STEPS, type GatewayState, type WelcomeStep } from './welcomeLogic'
import { BrandMark } from '../BrandMark'
import { WebsiteSignIn } from '../account/WebsiteSignIn'
const TITLES: Record<WelcomeStep, string> = { legal: 'Before you get started', agents: 'Connect your agent', projects: 'Choose your projects', ready: 'Ready to code' }
export function WelcomeFlow() {
  const [step, setStep] = useState<WelcomeStep>('legal')
  const [agreed, setAgreed] = useState(false)
  const [gateway, setGateway] = useState<GatewayState>({ state: 'checking' })
  const { projects, reload } = useProjects()
  const [selected, setSelected] = useState<string[] | null>(null)
  const [mode, setMode] = useState<'default' | 'read-only'>('default')
  const [err, setErr] = useState('')
  useEffect(() => {
    const ready = () => { checkGateway(); reload() }
    window.addEventListener('codic-session-ready', ready)
    return () => window.removeEventListener('codic-session-ready', ready)
  })
  const chosen = selected ?? projects.map((p) => p.path)
  const checkGateway = () => {
    setGateway({ state: 'checking' })
    window.codic.api.getModels().then((r) => setGateway(gatewayState(r as { models?: unknown[] }, null))).catch((e) => setGateway(gatewayState(null, e instanceof Error ? e.message : String(e))))
  }
  useEffect(() => { if (step === 'agents') checkGateway() }, [step])
  const finish = async () => {
    try {
      await callAppServer('config/batchWrite', { edits: [
        { keyPath: 'approval_policy', value: 'on-request', mergeStrategy: 'replace' },
        { keyPath: 'sandbox_mode', value: mode === 'read-only' ? 'read-only' : 'workspace-write', mergeStrategy: 'replace' },
      ] })
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); return }
    window.localStorage.setItem('codic-first-run-complete', '1')
    const ok = await settingsClient.set({ 'welcome-completed': true, 'legal-accepted-version': LEGAL_VERSION, 'active-project-path': chosen[0] ?? '', 'archived-project-paths': projects.filter(p => !chosen.includes(p.path)).map(p => p.path) })
    if (!ok) { setErr(settingsClient.lastError ?? 'Could not save setup.'); return }
    window.location.hash = '#/new'
  }
  const index = WELCOME_STEPS.indexOf(step)
  return (
    <div className="cx-welcome">
      <div className="cx-welcome-card">
        <div className="cx-welcome-brand"><BrandMark size="large" decorative /><span className="cx-welcome-brand-name">Codic</span></div>
        <ol className="cx-welcome-steps" aria-label="Setup progress">{WELCOME_STEPS.map((s, i) => <li key={s} aria-current={i === index ? 'step' : undefined} className={i <= index ? 'done' : ''}>{i + 1}</li>)}</ol>
        <h1 className="cx-page-title">{TITLES[step]}</h1>
        {step === 'legal' && (
          <div className="cx-form">
            <p>Welcome to Codic. Codic reads and edits files in the projects you open and sends the context for each prompt to the Codeva service.</p>
            <p><button type="button" className="cx-link" onClick={() => void window.codic.app.openWebsite('/terms-of-service')}>Terms of Service</button>{' and '}<button type="button" className="cx-link" onClick={() => void window.codic.app.openWebsite('/privacy-policy')}>Privacy Policy</button></p>
            <label><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} /> I have read and accept the Terms of Service and Privacy Policy.</label>
            <div className="cx-actions"><button type="button" className="cx-button primary" disabled={!agreed} onClick={() => { void settingsClient.set({ 'legal-accepted-version': LEGAL_VERSION }); setStep(nextStep(step)) }}>Agree and continue</button></div>
          </div>
        )}
        {step === 'agents' && (
          <div className="cx-form">
            <div className="cx-row"><div className="cx-row-text"><span className="cx-row-label">Codic agent</span><span className="cx-row-desc">Runs on the Codeva gateway with your Codic account.</span></div>
              <div className="cx-row-control" role="status">{gateway.state === 'checking' ? 'Checking...' : gateway.state === 'ready' ? `Connected, ${gateway.models} models` : gateway.state === 'signed-out' ? 'Sign in required' : `Unavailable: ${gateway.message}`}</div></div>
            <div className="cx-actions">
              {gateway.state === 'signed-out' && <WebsiteSignIn label="Sign in"/>}
              <button type="button" className="cx-button" onClick={checkGateway}>Check again</button>
            </div>
            <p className="cx-muted">You can finish setup now and sign in when you’re ready to start a chat.</p>
          </div>
        )}
        {step === 'projects' && (
          <div className="cx-form">
            <p>Pick the folders Codic should list in the sidebar. You can add more at any time.</p>
            <ul className="cx-result-list" aria-label="Projects">
              {projects.map((p) => <li key={p.path}><label><input type="checkbox" checked={chosen.includes(p.path)} onChange={() => setSelected(toggleSelected(chosen, p.path))} /> {p.name} <span className="cx-muted">{p.path}</span></label></li>)}
              {!projects.length && <li className="cx-empty">No projects yet.</li>}
            </ul>
            <div className="cx-actions"><button type="button" className="cx-button" onClick={() => void window.codic.workspace.choose().then((w) => { if (w) { setSelected([...new Set([...chosen, w.path])]); reload() } }).catch(() => setErr('Sign in to add a project.'))}>Add folder...</button></div>
          </div>
        )}
        {step === 'ready' && (
          <div className="cx-form">
            <p>How careful should Codic be by default? You can change this later in Settings.</p>
            <label><input type="radio" name="mode" checked={mode === 'default'} onChange={() => setMode('default')} /> Edit files in the project, ask before other commands</label>
            <label><input type="radio" name="mode" checked={mode === 'read-only'} onChange={() => setMode('read-only')} /> Read only, disable edits and shell commands</label>
            <p className="cx-muted">The sandbox is enforced by policy. There is no OS-level isolation in this build.</p>
            <div className="cx-actions"><button type="button" className="cx-button primary" onClick={() => void finish()}>Start coding</button></div>
          </div>
        )}
        {err && <p className="cx-error" role="alert">{err}</p>}
        {step !== 'legal' && <div className="cx-actions"><button type="button" className="cx-link" onClick={() => setStep(prevStep(step))}>Back</button>{step !== 'ready' && <button type="button" className="cx-button primary" onClick={() => setStep(nextStep(step))}>Continue</button>}</div>}
      </div>
    </div>
  )
}
