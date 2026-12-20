// The API ships as native ESM. Resolve the same dependency graph as production
// and exercise its HTTP boundary without contacting databases or providers.
import assert from 'node:assert/strict'
import { once } from 'node:events'

process.env.CHROME_EXTENSION_IDS = 'a'.repeat(32)
const { default: app } = await import('../src/server.js')
const server = app.listen(0, '127.0.0.1')
await once(server, 'listening')
try {
  const base = `http://127.0.0.1:${server.address().port}`
  for (const [path, expected, method = 'GET', origin] of [
    ['/health', 200],
    ['/api/v1/writing/health', 200],
    ['/api/v1/coder/health', 200],
    ['/api/v1/codic/models', 401],
    ['/api/v1/codic/devices', 401],
    ['/api/v1/tts/stt', 401, 'POST'],
    ['/api/v1/tts/live-ticket', 401, 'POST'],
    ['/api/v1/tts/stream', 401, 'POST'],
    ['/api/v1/coder/spec', 401, 'POST'],
    ['/api/v1/writing/check', 401, 'POST'],
    ['/api/v1/studio/projects', 401],
    ['/api/v1/agents', 200, 'GET', 'chrome-extension://' + 'a'.repeat(32)],
    ['/api/v1/agents', 403, 'GET', 'chrome-extension://' + 'b'.repeat(32)],
    ['/api/v1/agents', 403, 'GET', 'https://unexpected.example'],
    ['/api/v1/agents', 200, 'GET', 'https://cybermindcli.info'],
  ]) {
    const response = await fetch(base + path, {
      method, headers: origin ? { origin } : {}, signal: AbortSignal.timeout(5_000),
    })
    assert.equal(response.status, expected, `${method} ${path}`)
    if (origin && expected === 200) assert.equal(response.headers.get('access-control-allow-origin'), origin)
    await response.body?.cancel()
  }
  console.log('Native API loaded. Health, authentication and CORS checks passed.')
} finally {
  server.closeAllConnections()
  await new Promise(resolve => server.close(resolve))
}
