import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fork, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const desktopRoot = path.resolve(here, '..', '..')
const shots = path.resolve(desktopRoot, 'test-results', 'walkthrough')

// Prefers the packaged app from `npm run dist:win` (release/win-unpacked); set CODIC_E2E_EXE to override, or run from source after `npm run build`.
let packagedExe = process.env.CODIC_E2E_EXE ?? (process.platform === 'win32' && existsSync(path.join(desktopRoot, 'release', 'win-unpacked', 'Codic.exe')) ? path.join(desktopRoot, 'release', 'win-unpacked', 'Codic.exe') : undefined)

// Walks every route in the built app (run `npm run build` first) with a throwaway profile and saves a screenshot per screen.
const ROUTES: Array<[string, string]> = [
  ['first-run', '#/first-run'],
  ['login', '#/login'],
  ['select-workspace', '#/select-workspace'],
  ['new-thread', '#/new'],
  ['browser', '#/new-tab'],
  ['usage', '#/usage'],
  ['projects', '#/projects'],
  ['archive', '#/archive'],
  ['skills', '#/skills'],
  ['plugins', '#/plugins'],
  ['automations', '#/automations'],
  ['pull-requests', '#/pull-requests'],
  ...[
    'general-settings', 'appearance', 'mini-pets', 'notifications', 'agent', 'personalization', 'keyboard-shortcuts', 'mcp-settings',
    'skills-settings', 'hooks-settings', 'gateways', 'git-settings', 'worktrees', 'environments', 'archived-chats',
    'storage', 'account', 'usage', 'debug', 'about',
    'project', 'snapshots', 'integrations', 'computer-use', 'plugins-settings', 'scheduled-tasks', 'connections',
  ].map((slug): [string, string] => [`settings-${slug}`, `#/settings/${slug}`]),
]

let app: ElectronApplication
let page: Page
let profile: string
let fixture: ChildProcess | undefined
const withBackend = process.env.CODIC_STACK_TEST === '1'
let endpoint:string
const fixtureUser = { id:'demo-user', email:'demo@example.test', user_metadata:{}, app_metadata:{}, aud:'authenticated' }
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
const fixtureToken = [encode({alg:'HS256'}),encode({sub:fixtureUser.id,session_id:randomUUID(),exp:Math.floor(Date.now()/1000)+3600}),encode(randomUUID())].join('.')
const pageErrors: string[] = []

async function resizeWorkbench(width: number) {
  const win = await app.browserWindow(page)
  try {
    await win.evaluate((window, width) => window.setContentSize(width, 860), width)
  } finally { await win.dispose() }
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width)
}

test.beforeAll(async () => {
  mkdirSync(shots, { recursive: true })
  profile = mkdtempSync(path.join(tmpdir(), 'codic-e2e-'))
  const guide=path.join(profile,'engine','skills','codic-reading')
  mkdirSync(guide,{recursive:true})
  writeFileSync(path.join(guide,'SKILL.md'),'---\nname: codic-reading\ndescription: Read a project note\n---\nCheck the requested note before answering. Reading fixture 27.')
  if (packagedExe && process.platform === 'win32' && path.basename(packagedExe).toLowerCase() === 'codic.exe') {
    // Electron refuses to start from a folder whose ACL lacks ALL APPLICATION PACKAGES (seen on non-system drives), so run a copy from the temp dir.
    const copy = path.join(profile, 'app')
    cpSync(path.dirname(packagedExe), copy, { recursive: true })
    packagedExe = path.join(copy, path.basename(packagedExe))
  }
  const flags = [`--user-data-dir=${profile}`]
  endpoint = 'http://127.0.0.1:1'
  if (withBackend) {
    const backend = path.resolve(desktopRoot, '../../backend')
    fixture = fork(path.join(backend, 'scripts/desktop-fixture.mjs'), [], { cwd: backend, env: { ...process.env, CODIC_TEST_SESSION: fixtureToken }, execArgv: ['--experimental-test-module-mocks'] })
    const [ready] = await Promise.race([
      once(fixture, 'message', { signal: AbortSignal.timeout(45000) }),
      once(fixture, 'exit').then(() => { throw new Error('Local fixture exited before startup') }),
    ])
    if (!Number.isInteger(ready.port) || ready.port < 1 || ready.port > 65535) throw new Error('Invalid fixture port')
    endpoint = 'http://127.0.0.1:' + ready.port
    flags.push('--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream')
  }
  app = await electron.launch({
    ...(packagedExe ? { executablePath: packagedExe, args: flags } : { args: [desktopRoot, ...flags] }),
    cwd: desktopRoot,
    env: { ...process.env, CODEVA_API_BASE_URL: endpoint, CYBERCODER_HOME: path.join(profile, 'engine'), ELECTRON_ENABLE_LOGGING: '0' },
  })
  await app.evaluate(({shell}) => { shell.openExternal = async () => {} })
  page = await app.firstWindow()
  page.on('pageerror', (e) => pageErrors.push(e.message))
  // BrowserViews use native bounds. Emulating a wider renderer viewport clips them on smaller displays.
  await resizeWorkbench(1360)
  await page.waitForLoadState('domcontentloaded')
  await page.waitForSelector('#root > *', { state: 'attached', timeout: 30_000 })
})

test.afterAll(async () => {
  await app?.close().catch(() => undefined)
  if (fixture?.connected) fixture.disconnect()
  if (profile) rmSync(profile, { recursive: true, force: true })
})

test('first launch shows the welcome flow', async () => {
  await page.waitForTimeout(1500)
  await page.screenshot({ path: path.join(shots, '00-launch.png') })
  expect(await page.evaluate(() => window.location.hash)).toContain('first-run')
})

for (const [name, hash] of ROUTES) {
  test(`screen ${name} renders`, async () => {
    const settings = hash.startsWith('#/settings/')
    if (settings && await page.locator('.cx-settings-nav').isVisible()) {
      const link=page.locator(`.cx-settings-nav a[href="${hash}"]`)
      if (await link.locator('xpath=ancestor::details[not(@open)]').count()) {
        await page.locator('.cx-settings-nav summary').click()
      }
      await link.click({timeout:15000})
    } else await page.evaluate((h) => { window.location.hash = h }, hash)
    await page.waitForURL(url => url.hash === hash, {timeout:15000})
    if (!settings) await page.waitForTimeout(250)
    if (hash === '#/login') await expect(page.getByRole('heading', { name: 'Sign in to Codic' })).toBeVisible()
    if (hash === '#/new') await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible()
    if (hash === '#/new-tab') await expect(page.getByRole('search')).toBeVisible()
    if (settings) {
      await expect(page.getByRole('dialog', { name: 'Settings', exact: true })).toBeVisible()
      const current=page.locator('.cx-settings-nav [aria-current="page"]')
      await expect(current).toHaveAttribute('href', hash, {timeout:15000})
      const content=page.locator('.cx-settings-content')
      await expect(content).toHaveAttribute('data-section', hash.split('/').at(-1)!)
      await expect(content.locator('h2.cx-page-title')).toHaveText((await current.innerText()).trim())
    }
    const text = (await page.locator('body').innerText()).trim()
    expect(text.length, `${name} is blank`).toBeGreaterThan(10)
    expect(text).not.toMatch(/Something went wrong|Unexpected Application Error/i)
    await page.screenshot({ path: path.join(shots, `${name}.png`) })
  })
}

test('command palette opens and closes', async () => {
  await page.evaluate(() => { window.location.hash = '#/new' })
  await page.waitForTimeout(500)
  await page.keyboard.press('Control+K')
  await expect(page.locator('.cx-palette')).toBeVisible()
  await page.screenshot({ path: path.join(shots, 'command-palette.png') })
  await page.keyboard.press('Escape')
  await expect(page.locator('.cx-palette')).toBeHidden()
})

test('signed-out send returns to the unsent draft without creating a thread', async () => {
  const message = page.getByRole('textbox', { name: 'Message' })
  await message.fill('Review the local changes before I commit.')
  await page.getByRole('button', { name: 'Submit message' }).click()
  await expect(page.getByRole('heading', { name: 'Sign in to Codic' })).toBeVisible()
  await page.getByRole('link', { name: 'Back to workspace' }).click()
  await expect(message).toHaveValue('Review the local changes before I commit.')
  await message.fill('')
})

test('first-run read only preference is applied and survives a reload in the disposable profile', async () => {
  await page.evaluate(() => { window.location.hash = '#/first-run' })
  const flow = page.locator('.cx-welcome')
  const accept = flow.getByRole('button', { name: 'Agree and continue' })
  await expect(accept).toBeDisabled()
  await flow.getByRole('checkbox').check()
  await accept.click()
  const next = flow.getByRole('button', { name: 'Continue', exact: true })
  await next.click()
  await next.click()
  await flow.getByRole('radio', { name: /Read only/ }).check()
  await flow.getByRole('button', { name: 'Start coding' }).click()
  const readOnly = page.getByRole('button', { name: 'Read only', exact: true })
  await expect(readOnly).toBeVisible()
  await page.evaluate(() => { window.location.hash = '#/' })
  await page.reload()
  await expect.poll(() => page.evaluate(() => window.location.hash)).toBe('#/new')
  await expect(readOnly).toBeVisible()
})

test('packaged workbench sends voice and selected project context, reviews and approves an edit', async () => {
  test.skip(!withBackend, 'Enable the isolated MongoDB stack with CODIC_STACK_TEST=1')
  expect(path.resolve(await app.evaluate(({ app }) => app.getPath('userData')))).toBe(path.resolve(profile))
  await page.context().route(/^https?:/, route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/auth/v1/user')) return route.fulfill({ json:fixtureUser, headers:{ 'access-control-allow-origin':'*', 'access-control-allow-headers':'*' } })
    return url.hostname === '127.0.0.1' ? route.continue() : route.abort()
  })
  const encrypted = await app.evaluate(({safeStorage}, {token,user}) => {
    return [...safeStorage.encryptString(JSON.stringify({
      access_token: token, refresh_token: 'offline-fixture', expires_at: Math.floor(Date.now() / 1000) + 3600,
      token_type: 'bearer', user,
    }))]
  }, {token:fixtureToken,user:fixtureUser})
  writeFileSync(path.join(profile,'auth-store.bin'), Buffer.from(encrypted))
  await page.evaluate(async () => {
    await window.codic.appServer.request('config/value/write', { keyPath: 'sandbox_mode', value: 'read-only' })
    window.location.hash = '#/new'
    window.dispatchEvent(new Event('codic-config-changed'))
    window.dispatchEvent(new Event('codic-session-ready'))
  })
  await expect(page.locator('.cx-home-auth')).toBeHidden()
  const shortcuts=page.locator('.cx-shortcuts')
  await expect(shortcuts.locator('button')).toHaveText(['Naarad','Space','Code Review','Plugins','More'])
  await shortcuts.getByRole('button',{name:'More'}).click()
  await expect(page.getByRole('button',{name:'Search commands',exact:true})).toBeVisible()
  await shortcuts.getByRole('button',{name:'More'}).click()
  await page.evaluate(()=>{ location.hash='#/settings/debug' })
  await page.getByRole('button',{name:'Start recording'}).click()
  await expect(page.getByRole('button',{name:'Stop and erase'})).toBeEnabled()
  await page.getByRole('button',{name:'Preview report'}).click()
  const report = page.locator('.cx-report')
  const preview = report.locator('pre')
  await expect(preview).toContainText('"version"')
  await expect(preview).not.toContainText('processCount')
  await report.getByLabel('Codic version').uncheck()
  await report.getByLabel('App processes').check()
  await expect(preview).not.toContainText('"version"')
  await expect(preview).toContainText('processCount')
  await app.evaluate(({clipboard}) => {
    const original = clipboard.writeText
    clipboard.writeText = text => { (globalThis as any).reportPreview = text; clipboard.writeText = original }
  })
  await report.getByRole('button',{name:'Copy preview'}).click()
  await expect(report.getByRole('status')).toHaveText('Preview copied to clipboard.')
  expect(await app.evaluate(() => (globalThis as any).reportPreview)).toBe(await preview.textContent())
  await page.screenshot({path:path.join(shots,'report-preview.png')})
  await page.getByRole('button',{name:'Stop and erase'}).click()
  await expect(report).toHaveCount(0)
  await expect(page.getByRole('button',{name:'Start recording'})).toBeEnabled()
  await page.getByRole('button',{name:'Back to app'}).click()
  const site = createServer((req,res) => {
    res.writeHead(200, {'content-type':'text/html'})
    if(req.url==='/profile-test'){
      res.end('<!doctype html><script>document.title=localStorage.getItem("demo") || "Fresh profile";localStorage.setItem("demo","Shared profile")</script>')
      return
    }
    res.end(`<!doctype html><title>Preview ${req.url === '/next' ? 'two' : 'one'}</title>
      <style>
        body{font:16px system-ui;color:#142b23;background:#faf9f4;margin:32px}
        header{padding-bottom:16px;border-bottom:1px solid #254c36}
        h1{font:42px Georgia;margin-top:72px}p{line-height:1.6}
        a{display:inline-block;text-decoration:none;border-radius:32px;background:#254c36;color:white;padding:14px 22px;font:inherit}
      </style>
      <header>Field notes &nbsp; / &nbsp; Issue 04</header>
      <h1>A pocket guide to native plants</h1>
      <p>Explore the trees and wildflowers along the valley trail.</p>
      <a href="/next">Open field guide</a><form><input type="hidden" value="PRIVATE_NOTE"><span hidden>PRIVATE_NOTE</span></form>`)
  })
  site.listen(0, '127.0.0.1')
  await once(site, 'listening')
  try {
    const location = site.address()
    if (!location || typeof location === 'string') throw new Error('No preview endpoint')
    const address = page.getByRole('textbox', { name: 'Address' })
    const url = 'http://127.0.0.1:' + location.port
    const opener = page.getByRole('button', {name:'New tab', exact:true})
    const visibleViews = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().flatMap(w => w.contentView.children.filter(v => v.getVisible() && v.getBounds().width > 0).map(v => v.getBounds().width)))
    await opener.click()
    await address.fill(url)
    await address.press('Enter')
    await expect(page.locator('.cx-tab.active')).toContainText('Preview one')
    await expect.poll(visibleViews).toHaveLength(1)
    await page.getByRole('button',{name:'Ask about this page'}).click()
    const guide = page.getByRole('region',{name:'Browser guide'})
    await guide.getByRole('button',{name:'Preview text'}).click()
    await expect(guide).toContainText('native plants')
    await expect(guide).not.toContainText('PRIVATE_NOTE')
    await guide.getByRole('textbox').fill('Find the field guide')
    await guide.getByRole('button',{name:'Send'}).click()
    await expect(guide.getByRole('status')).toContainText('wildflowers',{timeout:15000})
    await expect(address).toHaveValue(url+'/')
    await expect(guide).toContainText(url+'/next')
    await page.screenshot({path:path.join(shots,'browser-guide.png')})
    await guide.getByRole('button',{name:'Open suggested link'}).click()
    await expect(page.locator('.cx-tab.active')).toContainText('Preview two')
    await expect(guide.getByRole('status')).toHaveCount(0)
    await guide.getByRole('button',{name:'Close browser guide'}).click()
    await page.getByRole('search').getByRole('button', {name:'Back'}).click()
    await expect(page.locator('.cx-tab.active')).toContainText('Preview one')
    await opener.click()
    await expect(address).toHaveValue('')
    await expect.poll(visibleViews).toHaveLength(0)
    await page.locator('.cx-tab.active .cx-tab-close').click()
    await expect(address).toHaveValue(url + '/')
    await page.evaluate(()=>{ window.location.hash='#/settings/integrations' })
    await expect.poll(visibleViews).toHaveLength(0)
    await page.getByRole('combobox',{name:'Default browser viewport'}).selectOption('phone')
    await page.getByRole('combobox',{name:'Default browser zoom'}).selectOption('125')
    const profileName=page.getByRole('textbox',{name:'Browser profile name'})
    await page.getByRole('button',{name:'Add profile'}).click()
    await profileName.fill('Studio')
    await page.getByRole('button',{name:'Create profile'}).click()
    await page.getByRole('button',{name:'Rename Studio'}).click()
    await profileName.fill('Design')
    await page.getByRole('button',{name:'Save name'}).click()
    const browserDefault=page.getByRole('combobox',{name:'Browser profile',exact:true})
    await expect(browserDefault.locator('option:checked')).toHaveText('Design')
    await page.screenshot({path:path.join(shots,'browser-profiles.png')})
    await page.getByRole('button',{name:'Back to app'}).click()
    await expect.poll(visibleViews).toEqual([390])
    const previewZoom=()=>app.evaluate(({webContents},previewUrl)=>
      webContents.getAllWebContents().find(w=>w.getURL()===previewUrl)?.getZoomFactor(),url+'/')
    await expect.poll(previewZoom).toBeCloseTo(1.25)
    for(const [label,title] of [['Design','Fresh profile'],['Design','Shared profile'],['Default','Fresh profile'],['Private','Fresh profile'],['Private','Fresh profile']]){
      await opener.click()
      const picker=page.getByRole('combobox',{name:'Profile for this tab'})
      await expect(picker.locator('option:checked')).toHaveText('Design')
      if(label!=='Design') await picker.selectOption({label})
      await address.fill(url+'/profile-test')
      await address.press('Enter')
      await expect(page.locator('.cx-tab.active')).toContainText(title)
      if(label!=='Default') await expect(page.getByRole('button',{name:'Browser profile '+label})).toBeVisible()
      await page.locator('.cx-tab.active .cx-tab-close').click()
      await expect(address).toHaveValue(url+'/')
    }
    await page.evaluate(()=>{ window.location.hash='#/settings/integrations' })
    await page.getByRole('button',{name:'Remove Design'}).click()
    await page.getByRole('button',{name:'Confirm removal'}).click()
    await expect(browserDefault).toHaveValue('default')
    await page.getByRole('combobox',{name:'Default browser zoom'}).selectOption('100')
    await page.getByRole('button',{name:'Back to app'}).click()
    await expect.poll(previewZoom).toBeCloseTo(1)
    await expect.poll(visibleViews).toEqual([390])
    await expect.poll(visibleViews).toHaveLength(1)
    await page.getByRole('button',{ name:'Attach view to chat' }).click()
    await expect.poll(visibleViews).toHaveLength(0)
    const image = page.getByRole('img',{name:'Browser screenshot'})
    await expect(image).toBeVisible()
    await expect.poll(()=>image.evaluate(el=>(el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
    await page.screenshot({path:path.join(shots,'browser-draft.png')})
    const draft = page.getByRole('textbox', {name:'Message'})
    await draft.fill('First capture')
    await page.getByRole('button', {name:'Preview one', exact:true}).click()
    await page.getByRole('button',{name:'Attach view to chat'}).click()
    await expect(image).toBeVisible()
    await expect(draft).toHaveValue('')
    await draft.fill('Second capture')
    await page.getByRole('button',{name:'Remove browser screenshot'}).click()
    await expect(image).toHaveCount(0)
    await page.locator('.cx-tab.active .cx-tab-close').click()
    await expect(draft).toHaveValue('First capture')
    await draft.fill('')
    await page.getByRole('button',{name:'Close Preview one'}).click()
    await expect(image).toBeVisible()
  } finally { site.closeAllConnections(); site.close() }
  await page.getByRole('button', { name: 'start without a project' }).click()
  const scratch = path.join(profile, 'scratchpad')
  await expect.poll(() => existsSync(scratch)).toBe(true)
  writeFileSync(path.join(scratch, 'notes.md'), 'Project codeword SAPPHIRE')
  mkdirSync(path.join(scratch,'docs'), {recursive:true})
  writeFileSync(path.join(scratch,'docs','notes.md'), 'Folder codeword JADE')
  writeFileSync(path.join(scratch,'docs','other.md'), 'Excluded codeword CEDAR')
  writeFileSync(path.join(scratch, 'sample.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'))
  const composer = page.locator('.cx-composer')
  const message = composer.getByRole('textbox', { name: 'Message' })
  await expect(page.getByRole('combobox', { name: 'Project', exact: true })).toHaveValue(/scratchpad$/i)
  const scan = await page.evaluate(async root => {
    const first = window.codic.project.search(root, 'codeword')
    const second = window.codic.project.search(root, 'JADE')
    return await Promise.all([first, second])
  }, scratch)
  expect(scan).toEqual([[], [{file:'docs/notes.md',line:1,text:'Folder codeword JADE'}]])
  await page.keyboard.press('Control+Alt+Shift+F')
  const query = page.getByRole('searchbox',{name:'Search text'})
  await query.fill('JADE')
  const results = page.getByRole('list',{name:'Results'})
  await expect(results).toContainText('docs/notes.md:1')
  await query.clear()
  await expect(results).toBeEmpty()
  await page.keyboard.press('Escape')
  await expect(query).toHaveCount(0)
  await page.screenshot({path:path.join(shots,'home-signed-in.png')})
  const account = page.locator('.cx-sidebar .cx-account-chip')
  await account.click()
  await page.getByRole('menuitem',{name:'Edit profile'}).click()
  const profileDialog = page.getByRole('dialog',{name:'Set up your profile'})
  await profileDialog.getByRole('textbox',{name:'Name',exact:true}).fill('Avery Cole')
  await profileDialog.getByRole('textbox',{name:'Username',exact:true}).fill('avery_c')
  await expect(profileDialog.getByRole('switch',{name:'Make profile public'})).not.toBeChecked()
  await page.screenshot({path:path.join(shots,'profile-edit.png')})
  await profileDialog.getByRole('button',{name:'Finish'}).click()
  await expect(account).toContainText('Avery Cole')
  await account.click()
  await page.getByRole('menuitem',{name:'Edit profile'}).click()
  const edited = page.getByRole('dialog',{name:'Edit your profile'})
  await expect(edited.getByRole('textbox',{name:'Username',exact:true})).toHaveValue('avery_c')
  await edited.getByRole('button',{name:'Close profile'}).click()
  await composer.getByRole('button',{name:'Attach',exact:true}).click()
  await page.screenshot({path:path.join(shots,'attach-menu.png')})
  await composer.getByRole('menuitem',{name:/Goal/}).click()
  await page.getByRole('textbox',{name:'Goal',exact:true}).fill('Review the project')
  await page.getByRole('spinbutton',{name:'Credit cap'}).fill('15')
  await composer.getByRole('button',{name:'Attach',exact:true}).click()
  await composer.getByRole('menuitem',{name:/skill:design-review/}).click()
  await expect(composer.getByRole('button',{name:'Remove skill design-review'})).toBeVisible()
  await composer.getByRole('button', { name: 'Dictate' }).click()
  await composer.getByRole('button', { name: /Stop · [1-9]/ }).click()
  await composer.getByRole('button', { name: 'Transcribe with Gemini' }).click()
  await expect(message).toHaveValue('Fixture dictation', { timeout: 10000 })
  await composer.getByRole('button',{name:'Review browser screenshot'}).click()
  const pin = page.getByRole('button',{name:'Place comment pin'})
  await pin.click()
  await pin.press('ArrowLeft')
  await page.getByRole('textbox',{name:'Screenshot comment'}).fill('Increase button contrast')
  await page.screenshot({path:path.join(shots,'browser-comment.png')})
  await page.getByRole('button',{name:'Add to draft'}).click()
  await expect(message).toHaveValue(/Fixture dictation\n\[Browser screenshot · 49% from left, 50% from top\] Increase button contrast/)
  for (const [label, file] of [['Files and folders', 'notes.md'], ['Attach project image', 'sample.png']]) {
    await composer.getByRole('button', { name: 'Attach', exact: true }).click()
    await composer.getByRole('menuitem', { name: new RegExp(label) }).click()
    await page.getByRole('option', { name: file, exact: true }).click()
  }
  await composer.getByRole('button', {name:'Attach', exact:true}).click()
  await composer.getByRole('menuitem', {name:'Files and folders'}).click()
  await page.getByRole('button',{name:'Folders',exact:true}).click()
  await page.getByRole('combobox',{name:'Project folder'}).selectOption('docs/')
  await page.getByRole('button',{name:'Select folder'}).click()
  await page.getByRole('checkbox',{name:'docs/other.md'}).uncheck()
  await page.screenshot({path:path.join(shots,'folder-selection.png')})
  await page.getByRole('button',{name:'Attach selected files (1)'}).click()
  await expect(composer.getByRole('button',{name:'Remove docs/notes.md'})).toBeVisible()
  await expect(composer.getByRole('button', { name: 'Read only' })).toBeVisible()
  await page.screenshot({ path: path.join(shots, 'scratch-context.png') })
  await page.getByRole('button',{name:'Remove goal'}).click({trial:true})
  await page.getByRole('button',{name:'New tab',exact:true}).click()
  await expect(page.getByRole('textbox',{name:'Address'})).toBeVisible()
  await page.locator('.cx-tab.active .cx-tab-close').click()
  await expect(page.getByRole('textbox',{name:'Goal',exact:true})).toHaveValue('Review the project')
  await expect(page.getByRole('spinbutton',{name:'Credit cap'})).toHaveValue('15')
  await expect(composer.getByRole('button',{name:'Remove docs/notes.md'})).toBeVisible()
  await expect(composer.getByRole('button',{name:'Remove image'})).toBeVisible()
  await composer.getByRole('button', { name: 'Submit message' }).click()
  const chat = page.locator('.cx-thread')
  await expect(chat.getByText('Fixture review complete', { exact: true })).toBeVisible({ timeout: 15000 })
  const savedThread = await page.evaluate(() => window.codic.appServer.request('thread/read',{threadId:window.location.hash.split('/').at(-1),includeTurns:true}))
  expect(JSON.stringify(savedThread)).not.toContain('data:image/')
  await expect(chat.locator('.cx-working')).toBeHidden()
  expect(existsSync(path.join(scratch, 'review.txt'))).toBe(false)
  await expect(chat.locator('.cx-goal-banner')).toContainText('15 credits cap')
  await chat.getByRole('button', { name: 'Goal', exact: true }).click()
  await chat.getByPlaceholder('What should this chat accomplish?').fill('Review the project')
  await chat.getByPlaceholder('Optional cap').fill('10')
  await chat.getByRole('button', { name: 'Save goal' }).click()
  await expect(chat.locator('.cx-goal-banner')).toContainText('10 credits cap')
  const conversation = await page.evaluate(()=>location.hash)
  await message.fill('Review the paired browser page')
  site.listen(0,'127.0.0.1')
  await once(site,'listening')
  try {
    const address = site.address()
    if (!address || typeof address === 'string') throw new Error('Missing test site')
    await page.getByRole('button',{name:'Browse beside chat'}).click()
    const omnibox = page.getByRole('textbox',{name:'Address'})
    await expect(omnibox).toBeVisible()
    await expect(message).toHaveValue('Review the paired browser page')
    await page.screenshot({path:path.join(shots,'browser-split.png')})
    await omnibox.fill('http://127.0.0.1:'+address.port+'/next')
    await omnibox.press('Enter')
    await expect(page.locator('.cx-tab.active')).toContainText('Preview two')
    const capture = page.getByRole('button',{name:'Attach view to paired chat'})
    await capture.click()
    await expect(chat.getByRole('img',{name:'Browser screenshot'})).toBeVisible()
    await expect(capture).toBeDisabled()
    await expect.poll(()=>page.evaluate(()=>location.hash)).toBe(conversation)
    await expect(message).toHaveValue('Review the paired browser page')
    await chat.getByRole('button',{name:'Review browser screenshot'}).click()
    const visibleViews = () => app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().flatMap(win=>win.contentView.children.filter(c=>c.getVisible()).map(c=>c.getBounds().width)))
    await expect.poll(visibleViews).toHaveLength(0)
    await page.getByRole('button',{name:'Cancel',exact:true}).click()
    await expect.poll(visibleViews).toEqual([390])
    await resizeWorkbench(1000)
    const panes = page.locator('.cx-split-pane')
    await expect.poll(() => panes.evaluateAll(els => els[1].getBoundingClientRect().top >= els[0].getBoundingClientRect().bottom - 1)).toBe(true)
    await expect.poll(visibleViews).toEqual([390])
    await resizeWorkbench(1360)
    await expect.poll(() => panes.evaluateAll(els => els[1].getBoundingClientRect().left >= els[0].getBoundingClientRect().right - 1)).toBe(true)
    await expect.poll(visibleViews).toEqual([390])
    await composer.getByRole('button',{name:'Submit message'}).click()
    await expect(chat.getByText('Paired capture received',{exact:true})).toBeVisible({timeout:10000})
    await expect(capture).toBeEnabled()
    await expect(chat.getByRole('img',{name:'Browser screenshot'})).toHaveCount(0)
    await page.getByRole('button',{name:'Exit split view'}).click()
    await expect(omnibox).toBeHidden()
    await page.getByRole('button',{name:'Close Preview two'}).click()
    await expect.poll(()=>page.evaluate(()=>location.hash)).toBe(conversation)
  } finally { site.closeAllConnections(); site.close() }
  await composer.getByRole('button', { name: 'Read only' }).click()
  await composer.getByRole('option', { name: 'Review edits', exact: true }).click()
  await message.fill('Write review.txt after approval.')
  await composer.getByRole('button', { name: 'Submit message' }).click()
  const approval = chat.getByRole('alertdialog', { name: 'Approve file changes' })
  await expect(approval).toContainText('review.txt', { timeout: 15000 })
  expect(existsSync(path.join(scratch, 'review.txt'))).toBe(false)
  await page.screenshot({ path: path.join(shots, 'edit-approval.png') })
  await approval.getByRole('button', { name: /Approve Enter/ }).click()
  await expect(chat.getByText('Fixture draft created', { exact: true })).toBeVisible({ timeout: 15000 })
  expect(readFileSync(path.join(scratch, 'review.txt'), 'utf8')).toBe('Checked by Codic')
  await page.screenshot({ path: path.join(shots, 'review-complete.png') })
  expect(await page.evaluate(()=>window.codic.snapshots.list())).toHaveLength(0)
  await chat.getByRole('button',{name:'Snapshot',exact:true}).click()
  await expect.poll(async () => page.evaluate(()=>window.codic.snapshots.list())).toHaveLength(1)
  const [saved] = await page.evaluate(()=>window.codic.snapshots.list())
  expect(readFileSync(path.join(profile,'snapshots',saved)).subarray(1,4).toString()).toBe('PNG')
  await page.evaluate(()=>{window.location.hash='#/settings/gateways'})
  await expect(page.getByRole('searchbox',{name:'Filter models'})).toBeVisible()
  await page.screenshot({ path: path.join(shots, 'providers-signed-in.png') })
  await page.getByRole('combobox',{name:'Parallel helpers'}).selectOption('8')
  await expect.poll(()=>page.evaluate(async()=> (await window.codic.appServer.request('config/read',{}) as any).config.parallel_helpers)).toBe('8')
  await page.getByRole('switch',{name:'Show Auto',exact:true}).click()
  await expect(page.getByRole('switch',{name:'Show Auto',exact:true})).not.toBeChecked()
  await page.getByRole('button',{name:'Back to app'}).click()
  await expect(page.getByRole('dialog',{name:'Settings',exact:true})).toBeHidden()
  await expect(composer.getByRole('button',{name:/Abhimanyu/})).toBeVisible()
  await message.fill('Review this scratchpad')
  await composer.getByRole('button',{name:'Attach',exact:true}).click()
  await composer.getByRole('menuitem',{name:/swarm.*8 parallel/}).click()
  await expect(message).toHaveValue('/swarm Review this scratchpad')
  await composer.getByRole('button',{name:'Submit message'}).click()
  await expect(chat.getByText('Eight specialists reviewed the scratchpad',{exact:true})).toBeVisible({timeout:20000})
  await page.screenshot({path:path.join(shots,'swarm.png')})
  const details=page.getByRole('button',{name:'Project details',exact:true})
  if(await details.getAttribute('aria-pressed')!=='true') await details.click()
  await page.getByRole('button',{name:'Choose editor'}).click({timeout:5000})
  await expect(page.getByRole('menuitem',{name:/File Explorer/})).toBeVisible()
  await page.screenshot({path:path.join(shots,'editor-picker.png')})
  await page.keyboard.press('Escape')
  await details.click()
  const row=page.locator('.cx-thread-row.active').first()
  await row.click({button:'right'})
  const menu=page.getByRole('menu',{name:'Chat actions'})
  await expect(menu).toHaveCount(1)
  await page.screenshot({path:path.join(shots,'chat-actions.png')})
  await menu.getByRole('menuitem',{name:'Move to section'}).click()
  await page.getByRole('menuitem',{name:'New section…'}).click()
  await page.getByRole('dialog').locator('input').fill('Reading list')
  await page.getByRole('dialog').getByRole('button',{name:'Move to section'}).click()
  await expect(page.locator('.cx-group-title',{hasText:'Reading list'})).toHaveCount(1)
  await page.locator('.cx-turn-ticks button').last().hover()
  await expect(page.locator('.cx-turn-preview')).toBeVisible()
  await page.screenshot({path:path.join(shots,'timeline.png')})
  page.setDefaultTimeout(7000)
  let guideRequests = 0
  let partialRequests = 0
  const local=createServer(async(req,res)=>{
    if(req.url==='/article'){
      res.writeHead(200,{'Content-Type':'text/html'})
      res.end('<!doctype html><title>Local article</title><main>Ferns need indirect light.</main>')
      return
    }
    if(req.headers.authorization!=='Bearer local-fixture') {res.writeHead(401);res.end();return}
    if(req.url==='/v1/models'){res.end(JSON.stringify({data:[{id:'fixture-model',context_length:65536}]}));return}
    let body=''
    for await(const part of req) body+=part
    const request=JSON.parse(body)
    if(req.url!=='/v1/chat/completions'||request.model!=='fixture-model'){res.writeHead(400);res.end();return}
    if (JSON.stringify(request.messages).includes('Ferns need indirect light.') && !request.tools) {
      guideRequests++
      res.writeHead(200,{'Content-Type':'text/event-stream'})
      res.end('data: '+JSON.stringify({choices:[{delta:{content:'Indirect light'},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n')
      return
    }
    if (JSON.stringify(request.messages).includes('Exercise interrupted stream')) {
      partialRequests++
      res.writeHead(200,{'Content-Type':'text/event-stream'})
      res.end('data: '+JSON.stringify({choices:[{delta:{content:'First fragment only'}}]})+'\n\n')
      return
    }
    if(!JSON.stringify(request.messages).includes('Reading fixture 27.')){res.writeHead(422);res.end();return}
    const result=request.messages.find((m:any)=>m.tool_call_id==='read-demo')
    const choice=result?{delta:{content:result.content.includes('Checked by Codic')?'Local provider read review.txt':'Unexpected file'},finish_reason:'stop'}:
      {delta:{tool_calls:[{index:0,id:'read-demo',type:'function',function:{name:'read_file',arguments:JSON.stringify({path:'review.txt'})}}]},finish_reason:'tool_calls'}
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    res.end('data: '+JSON.stringify({choices:[choice],usage:request.stream_options?.include_usage?{prompt_tokens:12,completion_tokens:4}:undefined})+'\n\ndata: [DONE]\n\n')
  })
  local.listen(0,'127.0.0.1')
  await once(local,'listening')
  try{
    const address=local.address()
    if(!address || typeof address==='string') throw new Error('No test endpoint')
    await page.evaluate(()=>{location.hash='#/settings/gateways'})
    await page.getByRole('button',{name:'Add provider',exact:true}).click()
    const wizard=page.getByRole('dialog',{name:'Add provider'})
    await wizard.getByRole('button',{name:'Custom API Endpoint'}).click()
    await page.screenshot({path:path.join(shots,'add-provider.png')})
    await wizard.getByRole('button',{name:'Next'}).click()
    await wizard.getByLabel('Label',{exact:true}).fill('Workbench')
    const instance=wizard.getByLabel('Instance ID',{exact:true})
    await instance.fill('invalid space')
    await instance.press('Enter')
    await expect(instance).toHaveAttribute('aria-invalid','true')
    await expect(instance).toBeFocused()
    await wizard.getByLabel('Instance ID',{exact:true}).fill('local')
    await page.screenshot({path:path.join(shots,'provider-identity.png')})
    await wizard.getByRole('button',{name:'Next'}).click()
    const baseInput=wizard.getByLabel('Base URL',{exact:true})
    await baseInput.fill('http://example.test/v1')
    await baseInput.press('Enter')
    await expect(baseInput).toHaveAttribute('aria-invalid','true')
    await expect(baseInput).toBeFocused()
    await expect(wizard.getByRole('alert')).toContainText('HTTPS')
    await baseInput.fill('http://127.0.0.1:'+address.port+'/v1/v1/')
    await expect(wizard.getByText('GET http://127.0.0.1:'+address.port+'/v1/models',{exact:true})).toBeVisible()
    await expect(wizard.getByText('POST http://127.0.0.1:'+address.port+'/v1/chat/completions',{exact:true})).toBeVisible()
    await expect(wizard.getByRole('alert')).toHaveCount(0)
    const modelList=wizard.getByLabel('Models',{exact:true})
    await modelList.fill('duplicated,duplicated')
    await wizard.getByRole('button',{name:'Add instance'}).click()
    await expect(modelList).toBeFocused()
    await expect(modelList).toHaveAttribute('aria-invalid','true')
    await page.screenshot({path:path.join(shots,'provider-validation.png')})
    await modelList.fill('')
    const sync=wizard.getByLabel('Sync usage to Codeva')
    await expect(sync).not.toBeChecked()
    await sync.check()
    await wizard.getByLabel('API key',{exact:true}).fill('local-fixture')
    await page.screenshot({path:path.join(shots,'provider-config.png')})
    await wizard.getByRole('button',{name:'Add instance'}).click()
    await expect(page.getByRole('switch',{name:/Show Workbench/})).toBeVisible()
    await page.getByRole('button',{name:'Test connection'}).click()
    await expect(page.getByText('Model list reached successfully.')).toBeVisible()
    await page.getByRole('button',{name:/Add custom model/}).click()
    await page.getByLabel('Model ID',{exact:true}).fill('manual=180000')
    await page.getByRole('button',{name:'Add model',exact:true}).click()
    await expect(page.getByRole('switch',{name:/Show Workbench.*manual/})).toBeChecked()
    const panel=page.locator('.cx-endpoint-detail')
    const defaults=panel.getByLabel('Default model for new chats')
    await defaults.selectOption('endpoint:local:manual')
    await panel.getByRole('button',{name:'Make default'}).click()
    await expect(panel.getByRole('button',{name:'Default for new chats'})).toBeDisabled()
    await panel.getByRole('button',{name:/Favorite Workbench.*manual/}).click()
    await panel.getByRole('button',{name:/Favorite Workbench.*fixture-model/}).click()
    await panel.getByRole('button',{name:/Move up Workbench.*fixture-model/}).click()
    await expect(defaults.locator('option').first()).toHaveAttribute('value','endpoint:local:fixture-model')
    await page.screenshot({path:path.join(shots,'provider-favorites.png')})
    const searchModels=panel.getByLabel('Filter models')
    await searchModels.fill('manual')
    await panel.getByRole('button',{name:'Disable matches'}).click()
    await expect(panel.getByText(/saved default is unavailable/)).toBeVisible()
    await expect(defaults).toHaveValue('endpoint:local:fixture-model')
    await panel.getByRole('button',{name:'Make default'}).click()
    await expect(panel.getByText(/saved default is unavailable/)).toHaveCount(0)
    await searchModels.fill('')
    await expect(panel.getByRole('switch',{name:/Show Workbench.*fixture-model/})).toBeChecked()
    await expect(page.getByRole('switch',{name:/Show Workbench.*manual/})).not.toBeChecked()
    await page.screenshot({path:path.join(shots,'custom-provider.png')})
    await page.getByRole('button',{name:'Back to app'}).click()
    await composer.locator('button[aria-haspopup="dialog"]').first().click()
    await expect(page.getByRole('option',{name:/Workbench.*manual/})).toHaveCount(0)
    await expect(page.getByRole('listbox',{name:'Model',exact:true}).getByRole('option').first()).toContainText('fixture-model')
    await page.getByRole('option',{name:/Workbench.*fixture-model/}).click()
    await message.fill('/skill:codic-')
    await expect(page.getByRole('option',{name:/codic-reading/})).toBeVisible()
    await page.screenshot({path:path.join(shots,'skill-picker.png')})
    await page.getByRole('option',{name:/codic-reading/}).click()
    await message.fill('Read review.txt from the workspace.')
    await composer.getByRole('button',{name:'Submit message'}).click()
    await expect(chat.getByText('Local provider read review.txt',{exact:true})).toBeVisible({timeout:15000})
    await expect.poll(async()=>{
      const response=await fetch(endpoint+'/api/v1/codic/direct-usage?days=1',{headers:{Authorization:'Bearer '+fixtureToken}})
      return (await response.json()).totals
    }).toEqual({requests:2,inputTokens:24,outputTokens:8})
    await page.screenshot({path:path.join(shots,'endpoint-chat.png')})
    await expect(composer.locator('.cx-notice[data-level]')).toHaveCount(0)
    // Confirm the original destination, then navigate the same tab to our local fixture.
    await message.fill('could you plz open the web insdie you and serch for example.invalid')
    await composer.getByRole('button',{name:'Submit message'}).click()
    const pageGuide=page.getByRole('region',{name:'Browser guide'})
    await expect(pageGuide).toContainText('fixture-model')
    await expect(page.locator('.cx-tab.active')).toContainText('example.invalid')
    const guideAddress=page.getByRole('textbox',{name:'Address'})
    await guideAddress.fill('http://127.0.0.1:'+address.port+'/article')
    await guideAddress.press('Enter')
    await expect(page.locator('.cx-tab.active')).toContainText('Local article')
    await pageGuide.getByRole('button',{name:'Preview text'}).click()
    await expect(pageGuide).toContainText('Ferns need indirect light.')
    expect(guideRequests).toBe(0)
    await pageGuide.getByLabel('Browser question').fill('How much light?')
    await pageGuide.getByRole('button',{name:'Send'}).click()
    await expect(pageGuide.getByRole('status')).toContainText('Indirect light')
    expect(guideRequests).toBe(1)
    await page.getByRole('button',{name:'Close Local article'}).click()
    await expect(message).toBeVisible()
    expect(await page.evaluate(()=>window.codic.snapshots.list())).toHaveLength(1)
    await message.fill('Exercise interrupted stream')
    await composer.getByRole('button',{name:'Submit message'}).click()
    await expect(chat.getByRole('alert').filter({hasText:'partial reply'})).toBeVisible()
    await expect(chat.getByText('First fragment only',{exact:true})).toHaveCount(1)
    await chat.getByRole('button',{name:'Draft a follow-up'}).click()
    await expect(message).toHaveValue(/Continue from the last complete point/)
    expect(partialRequests).toBe(1)
    await message.fill('')
  } finally {page.setDefaultTimeout(0);local.closeAllConnections();local.close()}
  await page.locator('.cx-sidebar .cx-account-chip').click()
  await page.screenshot({ path: path.join(shots, 'profile-menu.png') })
  await page.getByRole('menuitem', {name:'Usage'}).click()
  await expect(page.getByText('Daily processed tokens')).toBeVisible()
  await page.screenshot({ path: path.join(shots, 'usage-signed-in.png') })
  await page.getByRole('button', {name:'Limits', exact:true}).click()
  await expect(page.getByText('See plans')).toBeVisible()
  if (process.platform === 'win32' && process.arch === 'x64') {
    await page.evaluate(() => { location.hash = '#/settings/computer-use' })
    const button = page.getByRole('button', {name:'Choose window', exact:true})
    const settings = page.getByRole('dialog',{name:'Settings',exact:true})
    const command = settings.getByRole('textbox',{name:'Window command'})
    await settings.getByRole('button',{name:'Dictate'}).click()
    await expect(button).toBeDisabled()
    await settings.getByRole('button',{name:/Stop · [1-9]/}).click()
    await expect(command).toHaveValue('')
    await settings.getByRole('button',{name:'Transcribe with Gemini'}).click()
    await expect(command).toHaveValue('Fixture dictation',{timeout:10000})
    await expect(button).toBeDisabled()
    await expect(settings.getByText('Unrecognized command')).toBeVisible()
    await command.fill('window bada karo')
    await expect(settings.getByText('Maximize',{exact:true})).toBeVisible()
    await page.screenshot({path:path.join(shots,'computer-use-draft.png')})
    await button.click()
    const keys = () => app.evaluate(({globalShortcut}) => ['W','X'].map(k => globalShortcut.isRegistered('Control+Alt+Shift+' + k)))
    await expect.poll(keys).toEqual([true,true])
    await app.evaluate(({powerMonitor}) => { powerMonitor.emit('suspend') })
    await expect.poll(keys).toEqual([false,false])
    await expect(button).toBeVisible()
    await expect(command).toHaveValue('')
    await expect(page.getByText(/Window access stopped\./)).toBeVisible()
    await page.getByRole('button',{name:'Back to app'}).click()
  }
  await page.evaluate(() => window.codic.auth.removeItem('codic-auth'))
  await expect(page.getByRole('heading', { name: 'Sign in to Codic' })).toBeVisible()
})

test('Mini and pets creates a 3D pet, restores its preferences and opens a separate unsent draft', async()=>{
  await page.evaluate(()=>{location.hash='#/new'})
  const draft = page.getByRole('textbox',{name:'Message'})
  await draft.fill('Keep this draft')
  await page.evaluate(()=>{location.hash='#/settings/mini-pets'})
  const settings = page.getByRole('dialog',{name:'Settings',exact:true})
  const models = settings.locator('.companion-model-canvas')
  await expect(models).toHaveCount(4)
  const painted = () => models.evaluateAll(nodes=>nodes.every(node=>{
    const canvas = node as HTMLCanvasElement
    return canvas.getContext('2d')!.getImageData(0,0,canvas.width,canvas.height).data.some(n=>n!==0)
  }))
  await expect.poll(painted,{timeout:10000}).toBe(true)
  await settings.getByRole('button',{name:'Choose Inky'}).click()
  await expect(settings.getByRole('button',{name:'Choose Inky'})).toHaveAttribute('aria-pressed','true')
  await page.screenshot({path:path.join(shots,'pets-gallery.png')})
  await settings.getByRole('button',{name:'Create pet'}).click()
  const create = page.getByRole('dialog',{name:'Create pet'})
  await create.getByRole('textbox',{name:'Name'}).fill('Indigo')
  await create.getByLabel('Character').selectOption('octopus')
  await create.getByLabel('Color').fill('#966aff')
  await page.screenshot({path:path.join(shots,'pet-create.png')})
  await create.getByRole('button',{name:'Save and select'}).click()
  await expect(settings.getByRole('button',{name:'Choose Indigo'})).toHaveAttribute('aria-pressed','true')
  const saved = JSON.parse(readFileSync(path.join(profile,'companion-window.json'),'utf8'))
  expect(saved.library.custom[0]).toMatchObject({name:'Indigo',variant:'octopus',color:'#966aff'})
  await settings.getByRole('button',{name:'Back to app'}).click()
  await page.locator('.cx-sidebar .cx-account-chip').click()
  const opened = app.waitForEvent('window')
  await page.getByRole('menuitem',{name:/Show pet/i}).click()
  const mini = await opened
  await expect(mini.getByRole('status')).toContainText('Indigo')
  const model = mini.locator('canvas')
  await expect(model).toBeVisible()
  await expect(mini.locator('.companion-actions')).toBeHidden()
  await expect(mini.locator('.companion-prompt')).toBeHidden()
  await expect(mini.getByRole('status')).toContainText('Here with you')
  const frame = () => model.evaluate(el=>{
    const canvas = document.createElement('canvas')
    canvas.width=el.width
    canvas.height=el.height
    return el.toDataURL()===canvas.toDataURL() ? '' : el.toDataURL()
  })
  await expect.poll(frame).not.toBe('')
  const before = await frame()
  await expect.poll(async()=>{ const current=await frame(); return !!current && before!==current }).toBe(true)
  await mini.screenshot({path:path.join(shots,'mini.png'),omitBackground:true})
  await mini.getByRole('button',{name:'New draft'}).click()
  await mini.getByRole('textbox',{name:'Draft a message for Codic'}).fill('Review the latest changes')
  await mini.screenshot({path:path.join(shots,'mini-draft.png'),omitBackground:true})
  await mini.getByRole('button',{name:'Place draft in Codic composer'}).click()
  await expect(mini.locator('.companion-prompt')).toBeHidden()
  await expect(draft).toHaveValue('Review the latest changes')
  await page.locator('.cx-tab.active .cx-tab-close').click()
  await expect(draft).toHaveValue('Keep this draft')
  await mini.getByRole('button',{name:'Mini controls'}).click()
  await mini.getByRole('button',{name:'Hide Indigo'}).click()
  await expect.poll(()=>page.evaluate(async()=>(await window.codic.companion.getState()).enabled)).toBe(false)
})

test('no uncaught renderer errors', () => {
  expect(pageErrors).toEqual([])
})
