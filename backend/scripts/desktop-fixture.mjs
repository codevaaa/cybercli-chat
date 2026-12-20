// Opt-in fixture launched in a separate process from the packaged Electron walkthrough.
import { randomBytes } from 'node:crypto'
import { mock } from 'node:test'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import express from 'express'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'

if (!process.send || !process.connected || typeof mock.module !== 'function') {
  throw new Error('Start the desktop fixture via fork with --experimental-test-module-mocks.')
}
process.env.MONGOMS_RUNTIME_DOWNLOAD = 'false'
if (!process.env.MONGOMS_SYSTEM_BINARY && process.platform === 'win32') {
  for (const base of ['../', '../../../../backend/']) {
    const file = fileURLToPath(new URL(base + 'node_modules/.cache/mongodb-memory-server/mongod-x64-win32-8.2.6.exe', import.meta.url))
    if (existsSync(file)) {
      process.env.MONGOMS_SYSTEM_BINARY = file
      break
    }
  }
}
process.env.CODEVA_CODIC_HANDOFF_KEY = randomBytes(32).toString('base64')
const sessionToken = process.env.CODIC_TEST_SESSION || 'demo-session'
// Keep the real backend refresh route, sealed credentials and device checks.
// Only the external identity service is simulated during renewal and expiry.
mock.module('@supabase/supabase-js', { exports: {
  createClient: () => ({ auth: {
    async refreshSession({ refresh_token }) {
      if (refresh_token === 'demo-refresh-next') return { error: { status: 400, code: 'session_expired' } }
      if (refresh_token !== 'demo-refresh') throw new Error('Unexpected fixture token')
      return { data: { session: {
        access_token: sessionToken, refresh_token: 'demo-refresh-next', expires_in: 3600, user: { id: 'demo-user' },
      } } }
    },
  } }),
} })
mock.module('../src/config/supabase.js', { exports: {
  default: { from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { plan: 'pro' } }) }) }) }) },
  verifyJWT: async token => token === sessionToken
    ? { user: { id: 'demo-user', email: 'demo@example.test' } } : { user: null },
} })
mock.module('../src/services/llm/keyPool.js',{exports:{
  getKey:()=> 'fixture', hasKeys:()=>true, getPoolStats:()=>({}),
}})
mock.module('@google/genai',{exports:{
  GoogleGenAI:class {
    models={generateContent:async({contents})=>{
      const audio = contents[0].parts[0].inlineData
      if (audio.mimeType !== 'audio/wav') throw new Error('WAV expected')
      return { candidates: [{ content: { parts: [{ text: 'Fixture dictation' }] } }] }
    }}
  }
}})
const roles = new Set()
mock.module('../src/services/llm/gateway.js', { exports: {
  TOOL_CAPABLE_PROVIDERS: new Set(),
  llmGateway: {
    async *complete({ messages, tools = [] }) {
      const write = tools.some(tool => tool.function.name === 'write_file')
      const parts = messages.filter(message => message.role === 'user').flatMap(({ content }) =>
        Array.isArray(content) ? content : [{ type: 'text', text: content }])
      const review = !write && parts.some(part => part.text?.includes('SAPPHIRE'))
        && parts.some(part => part.text?.includes('Selected skill (design-review)'))
        && parts.some(part => part.text?.includes('JADE'))
        && parts.some(part => part.text?.includes('49% from left, 50% from top] Increase button contrast'))
        && !parts.some(part => part.text?.includes('CEDAR'))
        && parts.some(part => part.image_url?.url?.startsWith('data:image/png;base64,'))
        && parts.some(part => part.image_url?.url?.startsWith('data:image/jpeg;base64,'))
        && parts.filter(part => part.type === 'image_url').length === 2
      const toolResult = messages.at(-1)?.role === 'tool'
      const last = messages.filter(message=>message.role==='user').at(-1)?.content
      const paired = !write && Array.isArray(last) && last.some(part=>part.text?.includes('Review the paired browser page'))
        && last.some(part=>part.image_url?.url?.startsWith('data:image/jpeg;base64,'))
      const system = messages.filter(m=>m.role==='system').map(m=>m.content).join('\n')
      const role = system.match(/"([^"]+)" sub-agent inside CyberMind CLI/)?.[1]
      const lastText = Array.isArray(last) ? last.map(part=>part.text).join(' ') : String(last)
      const stability = lastText.match(/Codic stability sample ([0-9]{1,3})$/)
      if (stability && !write) {
        yield { type: 'token', content: 'Local sample ' }
        await new Promise(resolve => setTimeout(resolve, 60))
        yield { type: 'token', content: stability[1] + ' finished' }
        yield { type: 'finish', finish_reason: 'stop' }
      } else if (!tools.length && lastText.includes('Find the field guide') && lastText.includes('native plants')
        && lastText.includes('Open field guide') && !lastText.includes('PRIVATE_NOTE') && !lastText.includes('127.0.0.1')) {
        yield {type:'token',content:JSON.stringify({answer:'The field guide covers trees and wildflowers along the valley trail.',link:1})}
        yield {type:'finish',finish_reason:'stop'}
      } else if (role && !write && !tools.some(t=>['run_command','spawn_subagents'].includes(t.function.name))) {
        roles.add(role)
        yield {type:'token',content:'Report from ['+role+']'}
        yield {type:'finish',finish_reason:'stop'}
      } else if (system.includes('You are the swarm coordinator.')) {
        if (roles.size===8 && lastText.includes('# Specialist results (8)') && [...roles].every(key=>lastText.includes('Report from ['+key+']'))) {
          yield {type:'token',content:'Eight specialists reviewed the scratchpad'}
          yield {type:'finish',finish_reason:'stop'}
        } else yield {type:'error'}
      } else if (paired) {
        yield {type:'token',content:'Paired capture received'}
        yield {type:'finish',finish_reason:'stop'}
      } else if (toolResult || review) {
        yield { type: 'token', content: toolResult ? 'Fixture draft created' : 'Fixture review complete' }
        yield { type: 'finish', finish_reason: 'stop' }
      } else if (write) {
        yield { type: 'tool_calls_delta', tool_calls: [{
          index: 0, id: 'fixture-write', type: 'function',
          function: { name: 'write_file', arguments: JSON.stringify({ path: 'review.txt', content: 'Checked by Codic' }) },
        }] }
        yield { type: 'finish', finish_reason: 'tool_calls' }
      } else {
        yield { type: 'error' }
      }
      yield { type: 'usage', usage: { prompt_tokens: 12, completion_tokens: 6 } }
      yield { type: 'done' }
    },
  },
} })

const stopped = new Promise(resolve => {
  for (const event of ['disconnect', 'SIGTERM', 'SIGINT']) process.once(event, resolve)
})
let mongo, server
try {
  mongo = await MongoMemoryServer.create({ instance: { ip: '127.0.0.1', dbName: 'desktop_fixture' } })
  await mongoose.connect(mongo.getUri())
  const app = express()
  app.use(express.json({ limit: '10mb' }))
  app.use((await import('../src/middleware/auth.js')).optionalAuth)
  app.use('/api/v1/auth', (await import('../src/routes/auth.routes.js')).default)
  app.use('/api/v1/codic', (await import('../src/routes/codic.routes.js')).default)
  const coder = (await import('../src/routes/coder.routes.js')).default
  app.use('/api/v1/coder', (req, res, next) => {
    if (['/account', '/privacy', '/usage', '/models', '/profile'].includes(req.path) || req.path.startsWith('/profiles/')) return coder(req, res, next)
    return res.sendStatus(404)
  })
  app.use('/api/v1/tts', (await import('../src/routes/tts.routes.js')).default)
  app.get('/health', (_req, res) => res.json({ status: 'ok' }))
  server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  if (process.connected) process.send({ port: server.address().port })
  await stopped
} finally {
  if (server) {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  }
  await mongoose.disconnect()
  await mongo?.stop()
  if (process.connected) process.disconnect()
}
