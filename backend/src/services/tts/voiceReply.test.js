import {test} from 'node:test'
import assert from 'node:assert/strict'
import {voiceReply} from './voiceReply.js'

function run(create,signal=new AbortController().signal) {
  const opts={signal,outputBudget:50,messages:[{role:'user',content:'Hi'},{role:'system',content:'Saraswati'}]}
  const open=()=>({client:{chat:{completions:{create}}},reportFailure(){},reportSuccess(){}})
  return Array.fromAsync(voiceReply(opts,open,async function*(){yield {type:'fallback'}}))
}
test('voice streams constrained, server-selected speech with usage',async()=>{
  const chunks=await run(async function*(params,options){
    assert.equal(params.messages[0].content,'Saraswati')
    assert.equal(params.max_tokens,50)
    assert.equal(options.maxRetries,0)
    yield {choices:[{delta:{content:'Hi'}}]}
    yield {usage:{prompt_tokens:5,completion_tokens:1}}
  })
  assert.deepEqual(chunks,[{type:'token',content:'Hi'},{type:'usage',usage:{inputTokens:5,outputTokens:1}},{type:'done'}])
})
test('only fall back on explicit rejection before any speech',async()=>{
  const error=Object.assign(new Error('busy'),{status:429})
  assert.deepEqual(await run(async()=>{throw error}),[{type:'fallback'}])
  await assert.rejects(run(async function*(){
    yield {choices:[{delta:{content:'Hi'}}]}
    throw error
  }),/busy/)
  const controller=new AbortController()
  assert.deepEqual(await run(async()=>{controller.abort();throw error},controller.signal),[])
})

test('a stalled first token yields to the fallback and cancels the slow stream',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  let cancelled=false
  const result=run((_,{signal})=>new Promise((resolve,reject)=>{
    signal.addEventListener('abort',()=>{cancelled=true;reject(signal.reason)})
  }))
  t.mock.timers.tick(1799)
  assert.equal(cancelled,false)
  t.mock.timers.tick(1)
  assert.deepEqual(await result,[{type:'fallback'}])
  assert.equal(cancelled,true)
})

test('a transport reset can fail over only before the first spoken token',async()=>{
  const reset=Object.assign(new Error('reset'),{code:'ECONNRESET'})
  assert.deepEqual(await run(async()=>{throw reset}),[{type:'fallback'}])
  await assert.rejects(run(async function*(){
    yield {choices:[{delta:{content:'First phrase'}}]}
    throw reset
  }),/reset/)
})
