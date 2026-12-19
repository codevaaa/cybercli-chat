// Launch a disposable native QA build, with no production API or protocol registration.
import assert from 'node:assert/strict'
import { cp, mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { _electron as electron } from 'playwright'

const [binary, arch] = process.argv.slice(2)
assert.ok(binary && ['x64','arm64'].includes(arch), 'Pass the native executable and expected architecture')
assert.equal(process.arch, arch, 'Expected a native runner')
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url)))
const userData = await mkdtemp(path.join(tmpdir(), 'codic-native-'))
let app
try {
  let executablePath = path.resolve(binary)
  if (process.platform === 'win32') {
    assert.equal(path.basename(executablePath), 'Codic.exe')
    const runtime = path.join(userData, 'runtime')
    await cp(path.dirname(executablePath), runtime, {recursive:true})
    executablePath = path.join(runtime, 'Codic.exe')
  }
  app = await electron.launch({
    executablePath,
    chromiumSandbox: true,
    args: ['--user-data-dir=' + userData],
    timeout: 45000,
    env: {
      ...process.env, ELECTRON_RENDERER_URL: '', CODEVA_API_BASE_URL: 'http://127.0.0.1:1',
      CYBERCODER_HOME: path.join(userData, 'engine'),
    },
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(20000)
  const info = await app.evaluate(({app}) => ({
    packaged: app.isPackaged, arch: process.arch, platform: process.platform, version: app.getVersion(),
    profile: app.getPath('userData'), noSandbox: app.commandLine.hasSwitch('no-sandbox'),
  }))
  // macOS maps /var to /private/var. Compare the actual directories, preserving isolation checks.
  info.profile = await realpath(info.profile)
  assert.deepEqual(info, { packaged: true, arch, platform: process.platform, version, profile: await realpath(userData), noSandbox: false })
  await page.locator('#root > *').first().waitFor({state:'attached'})
  await page.evaluate(() => { location.hash = '#/login' })
  await page.getByRole('heading', { name: 'Sign in to Codic' }).waitFor()
  await page.evaluate(() => { location.hash = '#/new' })
  await page.getByRole('textbox', { name: 'Message' }).waitFor()
  assert.equal(await page.evaluate(() => typeof window.require === 'undefined' && !!window.codic?.auth), true)
  console.log('Verified packaged login and composer', process.platform, arch, version)
} finally {
  await app?.close()
  await rm(userData, {recursive:true,force:true,maxRetries:4})
}
