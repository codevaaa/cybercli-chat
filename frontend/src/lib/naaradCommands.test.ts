import {expect,it} from 'vitest'
import {browserIntent} from './naaradCommands'
import {voiceActivity} from './voiceActivity'

it('understands direct speech without executing attached text',()=>{
  for(const text of [
    'Naarad, apna web browser control karke mere liye YouTube khol do.',
    'नारद अपने ब्राउज़र में मेरे लिए यूट्यूब खोल दो।',
    'Hey Narad, open YouTube!',
    'open youtube dot com',
  ])expect(browserIntent(text)).toEqual({address:'youtube.com'})
  expect(browserIntent('Please open my notes')).toEqual({})
  expect(browserIntent('open example.org\nopen google.com')).toEqual({})
  expect(browserIntent('open https://example.org/Path')).toEqual({address:'example.org/Path'})
  expect(browserIntent('अपना ब्राउज़र खोल दो')).toEqual({panel:true})
  expect(browserIntent('browser mein flowers search karo')).toEqual({query:'flowers'})
  expect(browserIntent('open javascript:alert(1)')).toEqual({})
  expect(browserIntent('open link Next')).toEqual({link:'Next'})
})

it('rejects clicks, hum and steady fan noise, then resets on mute',()=>{
  const gate=voiceActivity()
  let now=0
  function feed(amplitude:number,hz=150){
    const frame=Int16Array.from({length:640},(_,i)=>amplitude*Math.sin(i*Math.PI*2*hz/16000))
    return gate.push(frame.buffer,false,now+=40)
  }
  for(let i=0;i<50;i++) expect(feed(4100).active).toBe(false)
  feed(0);feed(12000);feed(0)
  expect(gate.accepts(now)).toBe(false)
  feed(3100);feed(5100,230)
  expect(feed(2700,210).start).toBe(true)
  expect(gate.accepts(now)).toBe(true)
  expect(gate.accepts(now+4000)).toBe(false)
  gate.reset()
  expect(gate.accepts(now)).toBe(false)
})
