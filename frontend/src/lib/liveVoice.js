import { API_BASE, getFreshToken } from './api.js'
import { transcribeTurn } from './voiceInput.js'
import micProcessor from './voiceMic.worklet.js?url&no-inline'

export const supportsLive = () => !!(navigator.mediaDevices?.getUserMedia && window.AudioContext && window.AudioWorkletNode)

function wav(frames) {
  const header = new DataView(new ArrayBuffer(44))
  const bytes = frames.reduce((n,frame)=>n+frame.byteLength,0)
  header.setUint32(0,0x52494646)
  header.setUint32(4,36+bytes,true)
  header.setUint32(8,0x57415645)
  header.setUint32(12,0x666d7420)
  header.setUint32(16,16,true)
  header.setUint16(20,1,true)
  header.setUint16(22,1,true)
  header.setUint32(24,16000,true)
  header.setUint32(28,32000,true)
  header.setUint16(32,2,true)
  header.setUint16(34,16,true)
  header.setUint32(36,0x64617461)
  header.setUint32(40,bytes,true)
  return new Blob([header,...frames],{type:'audio/wav'})
}

// Each frame is 40 ms. Keep a short lead-in so soft initial syllables survive endpointing.
export function detectTurns(onSpeech,onTurn) {
  let frames=[], active=false, loud=0, quiet=0, noise=0.003
  function reset() { frames=[]; active=false; loud=0; quiet=0 }
  function push(frame) {
    const samples = new Int16Array(frame)
    let power=0
    for (const sample of samples) power += sample*sample
    const rms = Math.sqrt(power/samples.length)/32768
    const voiced = rms > Math.max(0.012, noise*3.2)
    if (!active && !voiced) noise = noise*0.95 + rms*0.05
    frames.push(frame)
    if (!active) {
      if (frames.length>8) frames.shift()
      loud = voiced ? loud+1 : 0
      if (loud<3) return
      active=true
      onSpeech()
    }
    quiet=voiced ? 0 : quiet+1
    if (quiet>=(frames.length >= 24 ? 8 : 10) || frames.length>=1125) {
      const clip=wav(frames)
      reset()
      onTurn(clip)
    }
  }
  return {push,reset}
}

export async function openLiveVoice({signal,onMode,onDraft,onTurn,onInterrupt,onError,onSending,onActivity=()=>{},onMic=()=>{}}) {
  const ctx = new AudioContext({sampleRate:16000})
  const leadIn=[]
  let loudFrames=0,onset=null,earlySpeech=false,micReady=false
  // Local speech onset cuts off playback before the server can return partial text.
  // Do not discard these frames. STT still needs the first syllable.
  function monitor(frame){
    const samples=new Int16Array(frame)
    let sum=0
    for(const s of samples)sum+=s*s
    const threshold=speaking?0.032:0.018
    loudFrames=sum>samples.length*(32768*threshold)**2 ? loudFrames+1 : 0
    if(loudFrames===1)onset=performance.now()-40
    if(!loudFrames)onset=null
    if(loudFrames>=3){
      onActivity()
      if(mode==='connecting')earlySpeech=true
    }
    if(loudFrames===3 && mode!=='gemini')onInterrupt(onset)
  }
  let mic, node, socket, timer, muted=false, mode='connecting', pending, speaking=false
  const close=()=>{
    clearTimeout(timer)
    socket?.close()
    pending?.abort()
    node?.disconnect()
    if (node) node.port.onmessage=null
    mic?.getTracks().forEach(track=>track.stop())
    if (ctx.state!=='closed') void ctx.close().catch(()=>{})
  }
  signal.addEventListener('abort',close,{once:true})
  const detector=detectTurns(()=>{
    pending?.abort()
    onInterrupt(onset)
  }, async clip=>{
    pending?.abort()
    const request=pending=new AbortController()
    onSending(true)
    try {
      const text=await transcribeTurn(clip,request.signal)
      if (!request.signal.aborted && !muted) onTurn(text)
    } catch(e) {
      if (!request.signal.aborted) onError(e.message)
    } finally {
      if (pending===request && !signal.aborted) onSending(false)
    }
  })
  const control = type=>{
    if (mode==='fish' && socket?.readyState===1) socket.send(type)
  }
  function fallback() {
    if (signal.aborted || mode==='gemini') return
    clearTimeout(timer)
    mode='gemini'
    if (!muted) for (const frame of leadIn) detector.push(frame)
    leadIn.length=0
    socket?.close()
    onDraft('')
    onMode(mode)
  }
  try {
    // Overlap ticket issuance with microphone setup, without opening a socket before consent.
    const ticketRequest = (async()=>{
      const token=await getFreshToken()
      if (!token) throw new Error('Sign in to use voice chat.')
      return fetch(API_BASE+'/tts/live-ticket',{
        method:'POST',headers:{Authorization:'Bearer '+token},signal:AbortSignal.any([signal,AbortSignal.timeout(2600)])
      })
    })()
    ticketRequest.catch(()=>{}) // Permission prompts can outlast the request.
    await ctx.resume()
    await ctx.audioWorklet.addModule(micProcessor)
    signal.throwIfAborted()
    mic=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1}})
    signal.throwIfAborted()
    mic.getAudioTracks()[0].onended=()=>{ if (!signal.aborted) onError('Microphone disconnected. Start a new session.',true) }
    node=new AudioWorkletNode(ctx,'codeva-microphone')
    node.port.onmessage=({data})=>{
      if (signal.aborted) return
      if (!muted) {
        if(!micReady){micReady=true;onMic()}
        monitor(data)
      }
      if (mode==='fish') {
        if (socket.readyState!==1 || socket.bufferedAmount>60000) return fallback()
        socket.send(muted ? new ArrayBuffer(1280) : data)
      } else if (!muted && mode==='connecting') {
        leadIn.push(data)
        // The live bridge permits a 64 kB initial burst. Keep 320 ms of
        // silence and preserve the whole utterance via HTTP if setup is slow.
        if(!earlySpeech && leadIn.length>8)leadIn.shift()
        if(leadIn.length>=40 && socket?.readyState===1)fallback()
        if(leadIn.length>140)leadIn.shift()
      } else if (mode==='gemini' && !muted) detector.push(data)
    }
    ctx.createMediaStreamSource(mic).connect(node).connect(ctx.destination)
    // Mic capture is already armed. Play the greeting and allow hangup while
    // the ticket and WebSocket settle. The lead-in preserves early replies.
    async function connect(){
      const response=await ticketRequest.catch(err=>{
        if (err.name==='TimeoutError'||err.name==='TypeError') return null
        throw err
      })
      signal.throwIfAborted()
      if (!response || response.status===404 || response.status>=500) fallback()
      else {
        if (!response.ok) throw new Error('Could not open live input. Check your sign-in or try again later.')
        const {ticket}=await response.json()
        signal.throwIfAborted()
        const url=new URL(API_BASE+'/tts/live',window.location.href)
        url.protocol=url.protocol==='https:'?'wss:':'ws:'
        socket=new WebSocket(url)
        timer=setTimeout(fallback,2900)
        socket.onopen=()=>{if (!signal.aborted && mode==='connecting') socket.send(ticket)}
        socket.onclose=fallback
        socket.onmessage=({data})=>{
          if (signal.aborted || mode==='gemini') return
          const msg=JSON.parse(data)
          if (msg.type==='ready') {
            if(leadIn.length>=40)return fallback()
            clearTimeout(timer)
            mode='fish'
            if (!muted) for (const frame of leadIn) socket.send(frame)
            leadIn.length=0
            if (muted) control('mute')
            if (speaking) control('speaking')
            onMode(mode)
          } else if (!muted) {
            if (msg.type==='interrupt') onInterrupt()
            if (msg.type==='draft') onDraft(msg.text)
            if (msg.type==='final') { onDraft(''); if (msg.text) onTurn(msg.text) }
          }
        }
      }
    }
    void connect().catch(()=>{
      if(!signal.aborted)onError('Live input could not connect. Check your sign-in and try again.',true)
    })
    return {
      mute(value) {
        loudFrames=0
        earlySpeech=false
        muted=value
        leadIn.length=0
        mic.getTracks().forEach(track=>{track.enabled=!value})
        detector.reset()
        pending?.abort()
        control(value?'mute':'unmute')
      },
      speaking(value) {speaking=value; control(value?'speaking':'quiet')},
    }
  } catch(err) {
    signal.removeEventListener('abort',close)
    close()
    throw err
  }
}
