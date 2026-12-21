import test from 'node:test'
import assert from 'node:assert/strict'
import { configuredAlias } from './codevaRoutes.js'

test('fast selection only replaces eligible free routes with available providers',()=>{
  process.env.GROQ_API_KEY1 = 'fixture'
  process.env.CODEVA_ABHIMANYU_ROUTE = process.env.CODEVA_ARJUN_ROUTE = 'crowllm/default'
  process.env.CODEVA_RAVAN_ROUTE = 'crowllm/default'
  process.env.CODEVA_FAST_FREE = 'true'
  const routes=[{id:'crowllm/default',provider:'crowllm',configured:true,tier:'free'}]
  assert.equal(configuredAlias('codeva/arjun',routes),'groq/llama-3.1-8b')
  assert.equal(configuredAlias('codeva/abhimanyu',routes),'groq/llama-3.3-70b')
  routes.push({id:'seek100/default',provider:'seek100',configured:true,tier:'free',automatic:true})
  assert.equal(configuredAlias('codeva/abhimanyu',routes),'seek100/default')
  assert.equal(configuredAlias('codeva/ravan',routes),'crowllm/default')
  process.env.CODEVA_FAST_FREE='false'
  assert.equal(configuredAlias('codeva/arjun',routes),'crowllm/default')
})
