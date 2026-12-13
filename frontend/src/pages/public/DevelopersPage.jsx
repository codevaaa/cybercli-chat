import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ArrowUpRight, Copy, Terminal } from 'lucide-react'
import SEOHead from '@components/seo/SEOHead'
import './explore.css'

const guides = [
  ['Authentication', 'Set up a bearer key for your server and learn when to replace it.', '/docs/authentication-api-keys'],
  ['Chat completions', 'Format your messages and read the assistant’s reply from the response.', '/docs/chat-completions-endpoint'],
  ['Streaming', 'Handle partial events and detect the end of a response.', '/docs/streaming-sse-responses'],
  ['Usage and limits', 'Check your balance and decide when to retry a request.', '/docs/rate-limits-quotas'],
]

function RequestExample() {
  const [stream, setStream] = useState(false)
  const [status, setStatus] = useState('')
  const command = `curl${stream ? ' -N' : ''} "$CODEVA_ORIGIN/v1/chat/completions" \\
  -H "Authorization: Bearer $CODEVA_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "stream": ${stream},
    "messages": [{
      "role": "user",
      "content": "Explain a queue in one line."
    }]
  }'`

  async function copy() {
    try {
      await navigator.clipboard.writeText(command)
      setStatus('Copied')
    } catch {
      setStatus('Select the code to copy it manually.')
    }
  }

  return (
    <div className="cx-console">
      <div className="cx-tools">
        <span><Terminal size={18} aria-hidden="true" /> cURL</span>
        <div role="group" aria-label="Response mode">
          {['Complete', 'Stream'].map((label, index) => (
            <button key={label} aria-pressed={stream === Boolean(index)}
              onClick={() => { setStream(Boolean(index)); setStatus('') }}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <pre><code>{command}</code></pre>
      <div className="cx-tools">
        <span role="status">{status || (stream ? 'text/event-stream' : 'application/json')}</span>
        <button onClick={copy}><Copy size={16} aria-hidden="true" /> Copy request</button>
      </div>
    </div>
  )
}

export default function DevelopersPage() {
  return (
    <div className="cx-explore">
      <SEOHead title="Codeva for developers" path="/developers" description="Make your first Codeva chat request, switch to streaming and find API setup guides." />
      <div className="cv-wrap cx-hero">
        <div>
          <span className="cx-label">Codeva for developers</span>
          <h1>Chat in <br /><em>your app.</em></h1>
          <p>Get a complete reply in one request or stream the answer as it arrives.</p>
          <div className="cx-links">
            <Link to="/api-keys">Get an API key <ArrowRight size={17} /></Link>
            <Link to="/api-reference">API reference <ArrowUpRight size={17} /></Link>
          </div>
        </div>
        <div>
          <RequestExample />
          <p className="cx-note">In your server shell, set <code>CODEVA_ORIGIN</code> to the API host without a trailing slash and <code>CODEVA_API_KEY</code> to your key. Keep the key out of browser code.</p>
        </div>
      </div>
      <section className="cx-directory">
        <div className="cv-wrap">
          <h2>Integration guides</h2>
          {guides.map(([title, detail, path], i) => (
            <Link className="cx-entry" key={path} to={path}>
              <span className="cx-label">0{i + 1}</span>
              <h3>{title}</h3>
              <p>{detail}</p>
              <ArrowUpRight aria-hidden="true" />
            </Link>
          ))}
        </div>
      </section>
    </div>
  )
}
