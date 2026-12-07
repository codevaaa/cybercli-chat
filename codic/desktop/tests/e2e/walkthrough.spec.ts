import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test'
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const desktopRoot = path.resolve(here, '..', '..')
const shots = path.resolve(desktopRoot, '..', '..', 'artifacts', 'codic-e2e')

// Prefers the packaged app from `npm run dist:win` (release/win-unpacked); set CODIC_E2E_EXE to override, or run from source after `npm run build`.
let packagedExe = process.env.CODIC_E2E_EXE ?? (process.platform === 'win32' && existsSync(path.join(desktopRoot, 'release', 'win-unpacked', 'Codic.exe')) ? path.join(desktopRoot, 'release', 'win-unpacked', 'Codic.exe') : undefined)

// Walks every route in the built app (run `npm run build` first) with a throwaway profile and saves a screenshot per screen.
const ROUTES: Array<[string, string]> = [
  ['first-run', '#/first-run'],
  ['login', '#/login'],
  ['select-workspace', '#/select-workspace'],
  ['new-thread', '#/new'],
  ['projects', '#/projects'],
  ['archive', '#/archive'],
  ['skills', '#/skills'],
  ['plugins', '#/plugins'],
  ['automations', '#/automations'],
  ['pull-requests', '#/pull-requests'],
  ...[
    'general-settings', 'appearance', 'notifications', 'agent', 'personalization', 'keyboard-shortcuts', 'mcp-settings',
    'skills-settings', 'hooks-settings', 'gateways', 'git-settings', 'worktrees', 'environments', 'archived-chats',
    'storage', 'account', 'usage', 'debug', 'about',
    'project', 'snapshots', 'integrations', 'plugins-settings', 'scheduled-tasks', 'connections',
  ].map((slug): [string, string] => [`settings-${slug}`, `#/settings/${slug}`]),
]

let app: ElectronApplication
let page: Page
let profile: string
const pageErrors: string[] = []

test.beforeAll(async () => {
  mkdirSync(shots, { recursive: true })
  profile = mkdtempSync(path.join(tmpdir(), 'codic-e2e-'))
  if (packagedExe && process.platform === 'win32' && !process.env.CODIC_E2E_EXE) {
    // Electron refuses to start from a folder whose ACL lacks ALL APPLICATION PACKAGES (seen on non-system drives), so run a copy from the temp dir.
    const copy = path.join(profile, 'app')
    cpSync(path.dirname(packagedExe), copy, { recursive: true })
    packagedExe = path.join(copy, path.basename(packagedExe))
  }
  app = await electron.launch({
    ...(packagedExe ? { executablePath: packagedExe, args: [`--user-data-dir=${profile}`] } : { args: [desktopRoot, `--user-data-dir=${profile}`] }),
    cwd: desktopRoot,
    env: { ...process.env, ELECTRON_ENABLE_LOGGING: '0' },
  })
  page = await app.firstWindow()
  page.on('pageerror', (e) => pageErrors.push(e.message))
  await page.setViewportSize({ width: 1360, height: 860 }).catch(() => undefined)
  await page.waitForLoadState('domcontentloaded')
  await page.waitForSelector('#root > *', { state: 'attached', timeout: 30_000 })
})

test.afterAll(async () => {
  await app?.close().catch(() => undefined)
  if (profile) rmSync(profile, { recursive: true, force: true })
})

test('first launch shows the welcome flow', async () => {
  await page.waitForTimeout(1500)
  await page.screenshot({ path: path.join(shots, '00-launch.png') })
  expect(await page.evaluate(() => window.location.hash)).toContain('first-run')
})

for (const [name, hash] of ROUTES) {
  test(`screen ${name} renders`, async () => {
    await page.evaluate((h) => { window.location.hash = h }, hash)
    await page.waitForTimeout(700)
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
  await page.waitForTimeout(500)
  await page.screenshot({ path: path.join(shots, 'command-palette.png') })
  await page.keyboard.press('Escape')
})

test('no uncaught renderer errors', () => {
  expect(pageErrors).toEqual([])
})




