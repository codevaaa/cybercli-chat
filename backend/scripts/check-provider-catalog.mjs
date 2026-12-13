// Read-only availability check. No chat prompts, paid generation or key output.
// Use only public discovery endpoints except Seek100, which requires a token.
import { browserProviders } from '../src/services/llm/browserProviders.js'
import { APINEX_MODELS } from '../src/services/llm/apinex.js'
import { getKey } from '../src/services/llm/keyPool.js'

const endpoints = {
  apinex: 'https://apinex.bond/api/public/models',
  freemodel: 'https://freemodel.in/v1/models',
  seek100: 'https://100milionseek.top/v1/models',
  crowllm: 'https://crowllm.com/v1/models',
  cantrustai: 'https://api.cantrustai.xyz/v1/agent/models',
  bazaarlink: 'https://api.bazaarlink.ai/v1/models',
}
const routes = browserProviders()
for (const [provider, url] of Object.entries(endpoints)) {
  const selected = routes.filter(r => r.provider === provider && r.configured)
  const expected = new Set(selected.map(r => r.model))
  if (provider === 'apinex') for (const id of APINEX_MODELS) expected.add(id)
  const credential = provider === 'seek100' ? getKey(provider) : null
  if (provider === 'seek100' && !credential) {
    console.log('seek100 | skipped, requires a server credential')
    continue
  }
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(10000), redirect: 'error',
      headers: credential ? { authorization: 'Bearer ' + credential } : {},
    })
    if (!response.ok) {
      await response.body?.cancel()
      console.log(provider, '| HTTP', response.status)
      process.exitCode = 1
      continue
    }
    const body = await response.json()
    const models = body.data ?? body.models ?? body
    const ids = new Set(models.map(m => m.id).filter(id => typeof id === 'string'))
    if (!ids.size) throw new Error()
    const missing = [...expected].filter(id => !ids.has(id))
    console.log(provider, '| listed', ids.size, '| configured', selected.length, '| missing', missing.length)
    if (missing.length) process.exitCode = 1
  } catch {
    console.log(provider, '| catalog unavailable or invalid')
    process.exitCode = 1
  }
}
