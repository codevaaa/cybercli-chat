// Verify automatic and explicit checks against the real public release service
// from an unsigned QA build. Never download, install or override the OS protocol.
import { _electron as electron } from 'playwright'
import assert from 'node:assert/strict'
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

const unpacked = path.resolve(process.env.CODIC_RELEASE_DIRECTORY || 'release', 'win-unpacked')
const settings = await readFile(path.join(unpacked, 'resources', 'app-update.yml'), 'utf8')
assert.doesNotMatch(settings, /publisherName/, 'This smoke test requires an unsigned QA build.')
const profile = await mkdtemp(path.join(tmpdir(), 'codic-check-updates-'))
let app
try {
  const runtime = path.join(profile, 'runtime')
  await cp(unpacked, runtime, { recursive: true })
  app = await electron.launch({
    executablePath: path.join(runtime, 'Codic.exe'),
    args: ['--user-data-dir=' + profile],
    env: {
      ...process.env, ELECTRON_RENDERER_URL: '', CYBERCODER_HOME: path.join(profile, 'engine'),
      CODEVA_API_BASE_URL: 'https://cybercli-api.onrender.com',
    },
  })
  const page = await app.firstWindow()
  const deadline = Date.now() + 42000
  while (Date.now() < deadline) {
    const state = await page.evaluate(() => window.codic?.app?.getUpdateState())
    if (state?.checkedAt && !['idle', 'checking'].includes(state.phase)) break
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  for (const automatic of [true, false]) {
    const state = await page.evaluate(auto => auto
      ? window.codic.app.getUpdateState()
      : window.codic.app.checkForUpdates(), automatic)
    console.log(automatic ? 'Startup' : 'Manual', state.currentVersion, state.phase, state.latestVersion, state.canAutoUpdate)
    assert.equal(state.canAutoUpdate, false)
    assert.ok(['manual', 'not-available'].includes(state.phase), 'Update catalog check failed')
    assert.equal(state.available, state.phase === 'manual')
  }
  await assert.rejects(page.evaluate(() => window.codic.app.downloadUpdate()), /signed Windows update/)
  console.log('Unsigned installation blocked automatic download as expected')
} finally {
  await app?.close()
  if (path.dirname(profile) === path.resolve(tmpdir()) && /^codic-check-updates-[a-zA-Z0-9]{6}$/.test(path.basename(profile)))
    await rm(profile, { recursive: true, force: true, maxRetries: 4 })
}
