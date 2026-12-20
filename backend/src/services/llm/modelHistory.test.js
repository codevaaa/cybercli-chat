import test from 'node:test'
import assert from 'node:assert/strict'
import { charge, readHistory, recordHistory } from './modelHistory.js'
import { verifyChatRoute } from './routeProbe.js'
import { automaticWithheld, startProviderCanaries } from './providerCanary.js'
import { browserProviders } from './browserProviders.js'

const usage = { prompt_tokens: 1200, completion_tokens: 400 }
const key = 'fixture/model'
const now = Date.UTC(2026, 1, 1)
test('aggregates hourly usage, partial cost and latency without identifiers or private routes', async () => {
  delete process.env.LLM_PRICING_USD_PER_MILLION
  assert.deepEqual(charge(key, usage), { input: 1200, output: 400, metered: 1 })
  process.env.LLM_PRICING_USD_PER_MILLION = '{'
  assert.equal(charge(key, usage).usd, undefined)
  process.env.LLM_PRICING_USD_PER_MILLION = '{"fixture/model":[1,3]}'
  assert.deepEqual(charge(key, {prompt_tokens:-1}), {})
  const rows = new Map(), indexes = []
  const db = {
    createIndex: async (...args) => indexes.push(args),
    updateOne: async ({ _id }, { $setOnInsert, $inc }) => {
      const row = rows.get(_id) ?? $setOnInsert
      for (const [k,v] of Object.entries($inc)) row[k] = (row[k] || 0) + v
      rows.set(_id,row)
    },
    find: () => ({ toArray: async () => [...rows.values()] }),
  }
  assert.ok(await recordHistory(key,true,10,usage,now,db))
  await recordHistory(key,true,20,null,now,db)
  await recordHistory(key,false,99,null,now,db)
  await recordHistory('private/route',true,5,usage,now,db)
  assert.equal(indexes.length,2)
  assert.equal(indexes[0][1].expireAfterSeconds,0)
  const catalog = [{ provider:'fixture', name:'Fixture', model:'model', id:'public' }]
  const result = await readHistory(catalog,'24h',false,now,db)
  assert.equal(result.activity.length,24)
  assert.deepEqual(result.activity.at(-1),{hour:now,completed:2,failed:1})
  assert.deepEqual(result.models,[{id:'public',model:'model',provider:'Fixture',completed:2,failed:1,latencyMs:15}])
  const admin = await readHistory(catalog,'7d',true,now,db)
  assert.equal(admin.activity.length,168)
  assert.equal(admin.models[0].usd,0.0024)
  assert.equal(admin.models[0].unpriced,2)
  assert.equal(admin.models[1].usd,null)
  assert.equal(await recordHistory(key,true,0,null,now,{}),false)
  assert.equal(await readHistory([], '24h', false,now,null),null)
})

test('requires a real structured response and gates opted-in Auto at startup', async t => {
  const model = 'dummy'
  Object.assign(process.env,{GROQ_API_KEY:'fixture',GROQ_MODEL:model,GROQ_TIER:'free',GROQ_AUTOMATIC:'true',LLM_TOOL_CANARY_ROUTES:'groq/default'})
  const route = browserProviders({forCanary:true}).find(r => r.id === 'groq/default')
  assert.ok(route.automatic && automaticWithheld(route))
  const call = { type:'function', id:'tool1', function:{name:'check_ready',arguments:'{"value":"ok"}'} }
  const client = {chat:{completions:{ create:async ({tools}) => ({model,choices:[{message:tools ? {tool_calls:[call]} : {content:'OK'}}]}) }}}
  const stop = startProviderCanaries([route],()=>({client}))
  t.after(stop)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(automaticWithheld(route),false)
  assert.equal(browserProviders().find(r => r.id === route.id).supportsTools,true)
  call.function.name = 'other'
  assert.equal((await verifyChatRoute(client,model)).tools,false)
  assert.equal((await verifyChatRoute(client,'wrong')).outcome,'invalid_reply')
  client.chat.completions.create = async () => { throw Object.assign(new Error('private'),{status:401}) }
  assert.deepEqual(await verifyChatRoute(client,model),{text:false,tools:false,outcome:'http_401'})
})
