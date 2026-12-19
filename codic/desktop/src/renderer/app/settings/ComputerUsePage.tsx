import { useEffect, useRef, useState } from 'react'
import { proposeWindowAction, windowActions, type WindowAction, type WindowSelection } from '../../../shared/computerUse'
import { Row, Section } from './SpecialPages'
import { VoiceDraft } from '../composer/VoiceDraft'

function problem(error: unknown) {
  return error instanceof Error ? error.message.split('Error: ').at(-1) : 'Could not control the window.'
}

export function ComputerUsePage() {
  const available = window.codic.app.getPlatform() === 'win32'
  const [selection, setSelection] = useState<WindowSelection>()
  const [action, setAction] = useState<WindowAction>('minimize')
  const [command, setCommand] = useState('')
  const [recording, setRecording] = useState(false)
  const [voiceError, setVoiceError] = useState('')
  const [recent, setRecent] = useState<Array<{ time: string; summary: string }>>([])
  const invalid = !!command.trim() && !proposeWindowAction(command)
  const [stage, setStage] = useState<'off' | 'choosing' | 'review' | 'pending' | 'approving'>('off')
  const [notice, setNotice] = useState<string>()
  const [seconds, setSeconds] = useState(0)
  const generation = useRef(0)
  const active = stage !== 'off'

  function describe(text: string) {
    setVoiceError('')
    setCommand(text)
    const proposed = proposeWindowAction(text)
    if (proposed) setAction(proposed)
  }

  function record(summary: string) {
    const time = new Date().toLocaleTimeString()
    setRecent(entries => [{ time, summary }, ...entries].slice(0, 8))
  }

  useEffect(() => window.codic.computerUse.onStopped(() => {
    generation.current++
    setCommand('')
    setSelection(undefined)
    setStage('off')
    setNotice('Window access stopped. An action already sent to Windows cannot be undone.')
    record('Window access stopped')
  }), [])

  function stop(message = 'Stopped. Choose a window to start again.') {
    generation.current++
    setCommand('')
    setSelection(undefined)
    setStage('off')
    setNotice(message)
    record(message)
    void window.codic.computerUse.stop().catch(() => {})
  }

  useEffect(() => () => {
    generation.current++
    void window.codic.computerUse.stop().catch(() => {})
  }, [])

  useEffect(() => {
    if (!selection || stage === 'approving') return
    const timer = setTimeout(() => stop('Selection expired. Choose a window again.'), selection.expires - Date.now())
    return () => clearTimeout(timer)
  }, [stage, selection])

  async function choose() {
    if (active || recording || invalid) return
    const attempt = ++generation.current
    setVoiceError('')
    setAction(proposeWindowAction(command) ?? 'minimize')
    setStage('choosing')
    setNotice(undefined)
    try {
      const target = await window.codic.computerUse.choose()
      if (attempt !== generation.current) return
      setSelection(target)
      setStage('review')
    } catch (error) {
      if (attempt === generation.current) { setStage('off'); setNotice(problem(error)) }
    }
  }

  useEffect(() => {
    if (stage !== 'pending' || !selection) return
    const attempt = generation.current
    const timer = setTimeout(async () => {
      if (attempt !== generation.current) return
      if (seconds > 1) { setSeconds(seconds - 1); return }
      setStage('approving')
      try {
        const result = await window.codic.computerUse.apply(selection.id, action)
        if (attempt !== generation.current) return
        record(windowActions[action] + ' · ' + selection.app + ' · ' + result)
        setNotice(result === 'verified' ? `${selection.app} · ${windowActions[action]} confirmed by Windows.`
          : result === 'cancelled' ? 'Cancelled. No action was sent.' : 'Request sent. Check the window because Windows did not confirm its state.')
      } catch (error) {
        if (attempt === generation.current) { record(windowActions[action] + ' · ' + selection.app + ' · failed'); setNotice(problem(error)) }
      } finally {
        if (attempt === generation.current) { setSelection(undefined); setStage('off'); setCommand('') }
      }
    }, 1000)
    return () => clearTimeout(timer)
  }, [action, selection, stage, seconds])

  return <>
    <p className="cx-muted">Change the size of one app window on this computer. Codic asks for approval every time.</p>
    {available && !active && <Section title="Prepare a command">
      <Row label="Type a command" desc="Optional. Try “maximize window”, “window bada karo” or “विंडो बड़ा करो”. You can also choose an action after selecting a window.">
        <input className="cx-input" aria-label="Window command" placeholder="Maximize window" value={command}
          maxLength={100} disabled={recording} aria-invalid={invalid} onChange={event => describe(event.target.value)} />
      </Row>
      <Row label="Dictate instead" desc="The microphone records a draft. Only Transcribe with Gemini sends the recording to Codeva and Gemini. Review the text before selecting a window.">
        <VoiceDraft disabled={!!command.trim()} onActive={setRecording} onError={setVoiceError}
          onText={text => {
            if (!text.trim() || text.length > 100) setVoiceError('Record a single short command or type it instead.')
            else describe(text)
          }} />
      </Row>
      {voiceError && <p className="cx-empty" role="alert">{voiceError}</p>}
      {command.trim() && <Row label={invalid ? 'Unrecognized command' : windowActions[action]}
        desc={invalid ? 'Use one action or clear this draft to choose manually.' : 'Proposed action only. Choose a window to review it.'}>
        <button type="button" className="cx-button" onClick={() => describe('')}>Clear command</button>
      </Row>}
    </Section>}
    <Section title="Window access">
      <Row label="Selected window" desc={selection ? 'Permission expires after one minute or one action.' : 'No ongoing access. Leaving this page stops the selection.'}>
        <strong>{selection?.app ?? 'None'}</strong>
      </Row>
      <Row label="Choose a window" desc={!available ? 'Available on Windows x64 only.' : stage === 'choosing'
        ? 'Switch to the app and press Ctrl + Alt + Shift + W within 30 seconds. Then return here to review.'
        : 'Select an open window with a temporary keyboard shortcut.'}>
        {active
          ? <button type="button" className="cx-button danger" disabled={stage === 'approving'} onClick={() => stop()}>Stop</button>
          : <button type="button" className="cx-button primary" disabled={!available || recording || invalid} onClick={() => void choose()}>Choose window</button>}
      </Row>
    </Section>
    {selection && <Section title="Review action">
      <Row label="Describe an action" desc="Optional. Try “maximize window”, “window bada karo” or “विंडो बड़ा करो”. Only the action below can be approved.">
        <input className="cx-input" aria-label="Window command" placeholder="Maximize window" value={command}
          maxLength={100} disabled={stage !== 'review'} aria-invalid={invalid}
          onChange={event => describe(event.target.value)} />
      </Row>
      {invalid && <p role="alert">Choose one action. Other commands and sequences cannot run here.</p>}
      <Row label={selection.app} desc="Only the selected window will change. Other windows in this app stay as they are.">
        <select className="cx-select" aria-label="Window action" disabled={stage !== 'review'} value={action} onChange={e => { setCommand(''); setAction(e.target.value as WindowAction) }}>
          {Object.entries(windowActions).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </Row>
      <Row label={`${windowActions[action]} · ${selection.app}`} desc="Confirm in the Windows dialog. Cancel is selected by default.">
        <button className="cx-button primary" type="button" disabled={stage !== 'review' || invalid} onClick={() => { setSeconds(3); setStage('pending') }}>
          {stage === 'pending' ? `Review in ${seconds}s` : stage === 'approving' ? 'Waiting for Windows' : 'Continue'}
        </button>
      </Row>
    </Section>}
    <div role="status" className="cx-muted">{stage === 'choosing' ? 'Waiting for Ctrl + Alt + Shift + W…' : notice}</div>
    {active && <p className="cx-muted">Press <kbd>Ctrl + Alt + Shift + X</kbd> in any app to stop pending actions.</p>}
    {recent.length > 0 && <Section title="Recent actions">
      <Row label="This visit" desc="Cleared when you leave this page.">
        <button type="button" className="cx-button" onClick={() => setRecent([])}>Clear history</button>
      </Row>
      <ol aria-label="Recent window actions">{recent.map(({time, summary}, i) =>
        <li key={i}><time className="cx-muted">{time}</time> · {summary}</li>)}</ol>
    </Section>}
    <Section title="Scope">
      <Row label="Supported apps" desc="Notepad, Paint, Visual Studio Code, Chrome, Edge, Firefox, Brave, Word, Excel, PowerPoint and Notepad++.">
        <span className="cx-muted">Windows x64</span>
      </Row>
      <Row label="Window actions" desc="Codic checks the app name and window state locally. No screen contents, documents or clipboard data are sent for window control.">
        <span className="cx-muted">One approval per action</span>
      </Row>
    </Section>
  </>
}
