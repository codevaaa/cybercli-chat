import { API_BASE,getFreshToken } from './api.js'

export async function requestSpeech(text,voice_id,provider,signal) {
  const token=await getFreshToken()
  signal.throwIfAborted()
  if (!token) throw new Error('Sign in to use speech')
  const response=await fetch(API_BASE+'/tts/stream',{
    method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
    body:JSON.stringify({text,voice_id,provider}),signal,
  })
  if (!response.ok || !response.headers.get('content-type')?.startsWith('audio/pcm')) {
    await response.body?.cancel()
    // Only retry on the old WAV endpoint if the server predates streaming.
    if (response.status===404) return null
    throw new Error('No speech stream')
  }
  return response
}

// Schedule contiguous 24 kHz audio on the audio clock. Network chunks may split an int16.
export async function playStream(ctx,response,speed,signal,onStart) {
  const reader=response.body.getReader()
  const sources=new Set()
  let next=0, carry=null, playing=false, last
  const stop=()=>{
    void reader.cancel().catch(()=>{})
    for (const source of sources) source.stop()
  }
  signal.addEventListener('abort',stop,{once:true})
  try {
    signal.throwIfAborted()
    while (true) {
      const {value,done}=await reader.read()
      signal.throwIfAborted()
      if (done) break
      if (!value.length) continue
      const length=Math.floor((value.length+Number(carry!==null))/2)
      if (!length) {carry=value[0];continue}
      const buffer=ctx.createBuffer(1,length,24000)
      const data=buffer.getChannelData(0)
      let i=0,j=0
      if (carry!==null) data[j++]=(carry | value[i++]<<8)<<16>>16
      for (;j<length;j++,i+=2) data[j]=(value[i] | value[i+1]<<8)<<16>>16
      for (let k=0;k<length;k++) data[k]/=32768
      carry=i<value.length ? value[i] : null
      const source=ctx.createBufferSource()
      source.buffer=buffer
      source.playbackRate.value=speed
      source.connect(ctx.destination)
      sources.add(source)
      last=new Promise(resolve=>{source.onended=()=>{sources.delete(source);resolve()}})
      next=Math.max(next,ctx.currentTime+0.025)
      source.start(next)
      next+=buffer.duration/speed
      if (!playing) {playing=true;onStart()}
    }
    if (carry!==null || !playing) throw new Error('Incomplete speech')
    await last
  } catch(error) {
    stop()
    throw error
  } finally {
    signal.removeEventListener('abort',stop)
    reader.releaseLock()
  }
}
