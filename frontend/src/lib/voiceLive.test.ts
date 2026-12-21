import {expect,it,vi} from 'vitest'
import {detectTurns} from './liveVoice'
import {playStream,requestSpeech} from './streamSpeech'
vi.mock('./api',()=>({API_BASE:'/api/v1',getFreshToken:async()=>'fixture'}))

it('only requests legacy WAV fallback for a server without a stream route',async()=>{
  const fetch=vi.fn()
  vi.stubGlobal('fetch',fetch)
  const speech=()=>requestSpeech('hello','gemini_female','fish',new AbortController().signal)
  try {
    for (const status of [401,429,503]) {
      fetch.mockResolvedValueOnce(new Response(null,{status}))
      await expect(speech()).rejects.toThrow('No speech stream')
    }
    fetch.mockResolvedValueOnce(new Response(null,{status:404}))
    await expect(speech()).resolves.toBeNull()
  } finally {
    vi.unstubAllGlobals()
  }
})

it('automatically ends a spoken turn, retains the lead-in and drops muted speech',()=>{
  const start=vi.fn(),finish=vi.fn()
  const detector=detectTurns(start,finish)
  const push=(n:number,amplitude:number)=>{
    for(let i=0;i<n;i++) detector.push(new Int16Array(640).fill(amplitude).buffer)
  }
  push(8,0)
  push(2,2500)
  expect(start).not.toHaveBeenCalled()
  push(1,2500)
  expect(start).toHaveBeenCalledOnce()
  push(9,0)
  expect(finish).not.toHaveBeenCalled()
  push(1,0)
  const wav=finish.mock.calls[0][0]
  expect(wav.type).toBe('audio/wav')
  expect(wav.size).toBe(44+18*1280)
  push(7,4000)
  detector.reset()
  push(20,0)
  expect(finish).toHaveBeenCalledOnce()
})

function context(){
  const samples:number[]=[],times:number[]=[]
  const stop=vi.fn()
  return {samples,times,stop,
    currentTime:0,destination:{},
    createBuffer(_:number,size:number,rate:number){
      const data=new Float32Array(size)
      return {duration:size/rate,getChannelData:()=>data}
    },
    createBufferSource(){
      return {buffer:null as any,playbackRate:{value:1},connect(){},onended:()=>{},stop,
        start(time:number){times.push(time);samples.push(...this.buffer.getChannelData());queueMicrotask(()=>this.onended())}}
    }}
}

it('plays signed PCM across split samples before the stream finishes',async()=>{
  const ctx=context()
  const stream=new TransformStream()
  const writer=stream.writable.getWriter()
  const started=vi.fn()
  const playing=playStream(ctx,new Response(stream.readable),1,new AbortController().signal,started)
  await writer.write(Uint8Array.of(0))
  await writer.write(Uint8Array.of(128,0,64,0))
  await vi.waitFor(()=>expect(started).toHaveBeenCalledOnce())
  expect(ctx.samples).toEqual([-1,0.5])
  await writer.write(Uint8Array.of(192))
  await writer.close()
  await playing
  expect(ctx.samples).toEqual([-1,0.5,-0.5])
  expect(ctx.times[1]-ctx.times[0]).toBeCloseTo(2/24000,8)
})

it('interrupt cancels an open audio stream',async()=>{
  const cancel=vi.fn()
  const controller=new AbortController()
  const response=new Response(new ReadableStream({cancel}))
  const pending=playStream(context(),response,1,controller.signal,vi.fn())
  controller.abort()
  await expect(pending).rejects.toMatchObject({name:'AbortError'})
  expect(cancel).toHaveBeenCalledOnce()
})

it('keeps brief pauses in a sentence and dispatches a full turn after 320ms silence',()=>{
  const finish=vi.fn()
  const detector=detectTurns(vi.fn(),finish)
  const push=(n:number,value:number)=>{
    for(let i=0;i<n;i++) detector.push(new Int16Array(640).fill(value).buffer)
  }
  push(30,2500)
  push(7,0)
  push(4,2500)
  push(7,0)
  expect(finish).not.toHaveBeenCalled()
  push(1,0)
  expect(finish).toHaveBeenCalledOnce()
})

it('cuts bounded digital silence before the first spoken PCM chunk',async()=>{
  const ctx=context()
  const start=vi.fn()
  const data=new Int16Array(5000)
  data[3000]=1600
  const source=ctx.createBufferSource()
  const capture=vi.spyOn(source,'start')
  ctx.createBufferSource=()=>source
  await playStream(ctx,new Response(data.buffer),1,new AbortController().signal,start)
  expect(capture).toHaveBeenCalledWith(.015,(3000-192)/24000)
  expect(start).toHaveBeenCalledWith(15)
})
