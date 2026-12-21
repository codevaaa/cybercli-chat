import { randomBytes } from 'node:crypto'
import { WebSocket, WebSocketServer } from 'ws'
import { encode, decode } from '@msgpack/msgpack'
import { fishKeys, pauseKey } from './fish.js'

// Single-use tickets are issued through the normal authenticated, rate-limited HTTP router.
// The browser sends the ticket in the first frame, keeping credentials out of access logs.
// Fish can allow speech synthesis but require separate paid transcription.
const asrRetryAfter = new Map()
const availableForInput = key => (asrRetryAfter.get(key) || 0) <= Date.now()
const tickets = new Map()
const calls = new Set()
export function issueTicket(req, res) {
  res.set('Cache-Control','no-store')
  if (req.user.viaApiKey || !req.headers.origin) return res.sendStatus(403)
  if (!process.env.MURF_API_KEY?.trim() && !fishKeys(false).some(availableForInput)) return res.status(503).json({error:'Live input unavailable'})
  if (tickets.size >= 1000 || calls.has(req.user.id)) return res.sendStatus(429)
  const ticket = randomBytes(32).toString('base64url')
  const timer = setTimeout(() => tickets.delete(ticket), 30000)
  timer.unref()
  tickets.set(ticket, {id:req.user.id, origin:req.headers.origin, timer})
  res.json({ticket})
}

const connectFish = key => new WebSocket('wss://api.fish.audio/v1/asr/realtime', {
  headers:{ Authorization:'Bearer '+key, model:'transcribe-stream-2' },
  handshakeTimeout:6000, maxPayload:1024*1024, perMessageDeflate:false,
})

const connectFinch = () => new WebSocket('wss://in.api.murf.ai/v1/transcription/stream-input?model=finch_indic_1.0&language=auto',{
  headers:{'api-key':process.env.MURF_API_KEY.trim()},handshakeTimeout:3500,maxPayload:512*1024,perMessageDeflate:false,
})

export function installLiveVoice(server, connect = connectFish, finch = connect===connectFish ? connectFinch : null) {
  const sockets = new WebSocketServer({noServer:true, maxPayload:4096, perMessageDeflate:false})
  server.on('upgrade', (req,socket,head) => {
    if (req.url !== '/api/v1/tts/live' || !req.headers.origin || sockets.clients.size >= 256) {
      socket.destroy()
      return
    }
    sockets.handleUpgrade(req,socket,head,client => bridge(client,req.headers.origin,connect,finch))
  })
  return sockets
}

function bridge(client,origin,connect,finch) {
  let streaming=false, keepAlive=0
  let id, upstream, ready=false, closed=false, muted=false
  let bytes=0, frames=0, started=0, lastTurn=-1, openTurn=-1
  const timeout = setTimeout(()=>finish(1008,'Authentication timeout'),5000)
  let expiry, startup, idle, finchTimer
  function finish(code=1000, reason='') {
    if (closed) return
    closed = true
    clearTimeout(timeout)
    clearTimeout(finchTimer)
    clearTimeout(expiry)
    clearTimeout(startup)
    clearTimeout(idle)
    if (id) calls.delete(id)
    upstream?.terminate()
    client.close(code,reason)
  }
  function refreshIdle() {
    clearTimeout(idle)
    idle = setTimeout(()=>finish(1000,'Microphone inactive'),15000)
  }
  function send(message) {
    if (client.bufferedAmount > 64000) return finish(1013,'Connection slow')
    if (!closed && client.readyState===WebSocket.OPEN) client.send(JSON.stringify(message))
  }
  client.on('error',()=>finish(1011))
  client.on('close',()=>finish())
  client.on('message',(data,binary)=>{
    if (closed) return
    if (!id) {
      const ticket = binary ? null : data.toString()
      const grant = tickets.get(ticket)
      if (!grant || origin !== grant.origin || calls.has(grant.id)) return finish(1008,'Invalid session')
      clearTimeout(grant.timer)
      tickets.delete(ticket)
      clearTimeout(timeout)
      id = grant.id
      calls.add(id)
      expiry = setTimeout(()=>finish(1000,'Session ended'),40*60000)
      startup = setTimeout(()=>finish(1013,'Live input unavailable'),10000)
      const keys = fishKeys().filter(availableForInput)
      function start() {
        const key = keys.shift()
        if (!key) return finish(1013,'Live input unavailable')
        const ws = upstream = connect(key)
        ws.on('error',()=>{if (ws===upstream) finish(1011,'Live input unavailable')})
        ws.on('close',()=>{if (ws===upstream) finish(1011,'Live input disconnected')})
        ws.on('unexpected-response',(_,response)=>{
          response.resume()
          if (closed || ws!==upstream) return
          pauseKey(key,response.statusCode)
          if (response.statusCode === 402) asrRetryAfter.set(key,Date.now()+300000)
          upstream = null
          ws.terminate()
          if ([401,402,403].includes(response.statusCode) && keys.length) return start()
          finish(1013,response.statusCode===402?'Fish Audio credit required':'Live input unavailable')
        })
        ws.on('open',()=>ws.send(encode({
          type:'config',audio:{format:'pcm_s16le',sample_rate:16000,channels:1},
          turn_detection:{mode:'auto'},results:{drafts:true,ignore_timestamps:true},
        })))
        ws.on('message',frame=>{
          if (closed || ws!==upstream) return
          try {
            const msg = decode(frame)
            if (msg.type==='error' || msg.type==='session_done') return finish(1011,'Live input ended')
            if (msg.type==='session_started' && !ready) {
              ready=true
              started=Date.now()
              clearTimeout(startup)
              refreshIdle()
              send({type:'ready'})
              return
            }
            if (!ready || !Number.isInteger(msg.turn_index) || msg.turn_index<=lastTurn) return
            openTurn=msg.turn_index
            if (muted) {
              lastTurn=openTurn
              return
            }
            if (msg.type==='user_turn_taken') send({type:'interrupt'})
            if (msg.type==='draft') send({type:'draft',text:String(msg.text || '').slice(0,4000)})
            if (msg.type==='committed') {
              lastTurn=msg.turn_index
              send({type:'final',text:msg.user_turn===false ? '' : String(msg.text || '').trim().slice(0,4000)})
            }
          } catch { finish(1011,'Invalid transcript') }
        })
      }
      function begin() {
        if (!finch || !process.env.MURF_API_KEY?.trim()) return start()
        let ws
        try { ws = upstream = finch() } catch { return start() }
        streaming=true
        const disconnect = () => {
          if (closed || upstream!==ws) return
          clearTimeout(finchTimer)
          if (ready) return finish(1011,'Live input disconnected')
          upstream=null
          ws.terminate()
          streaming=false
          try { start() } catch { finish(1011,'Live input unavailable') }
        }
        finchTimer = setTimeout(disconnect, 2500)
        ws.on('error',disconnect)
        ws.on('close',disconnect)
        ws.on('message',frame=>{
          if (closed || upstream!==ws) return
          try {
            const msg=JSON.parse(frame.toString())
            if (msg.type==='Error') return disconnect()
            if (!ready && msg.type==='SessionStarted') {
              clearTimeout(finchTimer)
              ws.send(JSON.stringify({type:'AudioConfig',codec:'pcm_s16le',sample_rate:16000,channels:1}))
              ready=true
              started=Date.now()
              clearTimeout(startup)
              refreshIdle()
              return send({type:'ready'})
            }
            if (!ready || !['partial','final'].includes(msg.type)) return
            const turn=msg.rawEvent?.turn_index
            if (!Number.isSafeInteger(turn) || turn<=lastTurn) return
            const text=String(msg.transcript || '').trim().slice(0,1600)
            if (muted) { lastTurn=turn; return }
            if (text && turn!==openTurn) {
              openTurn=turn
              send({type:'interrupt'})
            }
            if (msg.type==='final') lastTurn=turn
            send({type:msg.type==='final'?'final':'draft',text})
          } catch { finish(1011,'Invalid transcript') }
        })
      }
      try { begin() } catch { finish(1011,'Live input unavailable') }
      return
    }
    if (!ready || upstream?.readyState!==WebSocket.OPEN) return finish(1008)
    const elapsed = Date.now()-started
    if (++frames > 120 + elapsed/10 || upstream.bufferedAmount > 64000) return finish(1013,'Connection slow')
    if (!binary) {
      const control = data.toString()
      if (control==='mute') {
        muted=true
        // Drop delayed transcripts for the turn that was interrupted by mute.
        lastTurn=Math.max(lastTurn,openTurn)
      }
      else if (control==='unmute') muted=false
      else if (streaming && (control==='speaking' || control==='quiet')) return
      else if (control==='speaking' || control==='quiet') upstream.send(encode({type:'agent_speaking',speaking:control==='speaking'}))
      else return finish(1008)
      return
    }
    if (data.length!==1280 || (bytes+=data.length)>64000+elapsed*32) return finish(1008,'Invalid audio')
    refreshIdle()
    if (streaming) {
      if (!muted) upstream.send(data)
      else if (Date.now()-keepAlive>4000) {
        upstream.send(JSON.stringify({type:'KeepAlive'}))
        keepAlive=Date.now()
      }
      return
    }
    upstream.send(encode({type:'audio',data:muted ? Buffer.alloc(1280) : data}))
  })
}
