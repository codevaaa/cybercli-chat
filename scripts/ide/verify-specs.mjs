// Launch the packaged workbench with an isolated test profile and local fixture.
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs/promises'
import assert from 'node:assert/strict'
const root = fileURLToPath(new URL('../../', import.meta.url))
const { _electron: electron } = createRequire(path.join(root, 'backend/package.json'))('playwright')
const out = path.join(root, 'artifacts/codeva-editor/spec-smoke')
await fs.mkdir(out, { recursive: true })
const profile = await fs.mkdtemp(path.join(out, 'test-'))
const workspace = path.join(profile, 'bookmarks')
const localBuild = path.join(root, 'editors/VSCode-win32-x64')
// Chromium's renderer failed to start directly from the development volume
// on Windows. Exercise a fresh copy without changing the sandbox settings.
const staged = process.env.CODEVA_EDITOR_INSTALL_DIR ? null : await fs.mkdtemp(path.join(os.tmpdir(), 'mr-spec-smoke-'))
const executablePath = path.join(staged || process.env.CODEVA_EDITOR_INSTALL_DIR, 'MrCodevaa.exe')
await fs.mkdir(workspace)
await fs.mkdir(path.join(profile, 'User'))
await fs.writeFile(path.join(profile, 'User/settings.json'), JSON.stringify({
  'security.workspace.trust.enabled': false,
  'update.mode': 'none',
  'telemetry.telemetryLevel': 'off',
  'codeva.apiBaseUrl': 'http://127.0.0.1:1/api/v1',
  'extensions.autoCheckUpdates': false,
  'window.restoreWindows': 'none',
  'window.dialogStyle': 'custom',
}))
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
let app, win
try {
  if (staged) await fs.cp(localBuild, staged, { recursive: true })
  const product = JSON.parse(await fs.readFile(path.join(path.dirname(executablePath), 'resources/app/product.json'), 'utf8'))
  const release = JSON.parse(await fs.readFile(path.join(root, 'artifacts/codeva-editor/release-win32.json'), 'utf8'))
  assert.equal(product.commit, release.release_id)
  app = await electron.launch({ executablePath, args: ['--disable-gpu', '--user-data-dir', profile, '--extensions-dir', path.join(profile, 'extensions'), '--skip-welcome', '--skip-release-notes', '--new-window', workspace], cwd: profile, env, timeout: 90000 })
  win = await app.firstWindow()
  win.setDefaultTimeout(18000)
  await win.locator('.monaco-workbench').waitFor()
  const rows = win.locator('.quick-input-list .monaco-list-row')
  const input = win.locator('.quick-input-box input')
  await win.getByText('New specification', { exact: true }).first().waitFor()
  await win.keyboard.press('Control+Shift+P')
  await input.fill('>MrCodevaa: New Specification')
  await rows.filter({ hasText: 'MrCodevaa: New Specification' }).first().click()
  await rows.filter({ hasText: 'Feature' }).first().click()
  await win.getByText('Name the specification', { exact: true }).first().waitFor()
  await input.fill('saved-searches')
  await input.press('Enter')
  await win.getByText('Describe the change', { exact: true }).first().waitFor()
  await input.fill('Save a search and reuse it from the sidebar.')
  await input.press('Enter')
  await rows.filter({ hasText: 'Create a local draft' }).first().click()
  const item = label => win.locator('.monaco-list-row').filter({ hasText: label }).first()
  await item('saved-searches').waitFor()
  const specs = path.join(workspace, '.codeva/specs/saved-searches')
  assert.deepEqual((await fs.readdir(specs)).sort(), ['design.md', 'requirements.md', 'tasks.md'])
  assert.match(await fs.readFile(path.join(specs,'requirements.md'), 'utf8'), /Save a search/)
  const activePage = name => win.locator('.tab.active').filter({ hasText: name + '.md' }).first().waitFor()
  const pageButton = label => win.locator(`.action-label[aria-label*="${label} Specification Page"]`).first()
  await activePage('requirements')
  await pageButton('Next').click()
  await activePage('design')
  await win.screenshot({ path: path.join(out, 'spec-navigation.png') })
  await pageButton('Previous').click()
  await activePage('requirements')
  await win.keyboard.press('Control+Shift+P')
  await input.fill('>MrCodevaa: Go to Specification Page')
  await rows.filter({ hasText: 'MrCodevaa: Go to Specification Page' }).first().click()
  await rows.filter({ hasText: 'Tasks' }).first().click()
  await activePage('tasks')
  await pageButton('Next').waitFor({ state: 'hidden' })
  console.log('PASS packaged Studio previous, next and direct specification navigation.')
  await item('saved-searches').click()
  await item('Tasks').locator('.monaco-tl-twistie').click()
  const task = item('Agree on acceptance criteria')
  await task.hover()
  await win.screenshot({ path: path.join(out, 'specs.png') })
  await task.locator('.codicon-check').click()
  await item('1/3 complete').waitFor()
  assert.match(await fs.readFile(path.join(specs,'tasks.md'), 'utf8'), /- \[x\] Agree on acceptance criteria/)
  await win.screenshot({ path: path.join(out, 'checklist.png') })
  await item('saved-searches').hover()
  await item('saved-searches').locator('.codicon-debug-continue').click()
  const dialog = win.locator('.monaco-dialog-box')
  await dialog.waitFor()
  const prompt = await dialog.innerText()
  assert.match(prompt, /Create a Codeva project for this task/)
  assert.match(prompt, /Implement the change/)
  assert.doesNotMatch(prompt, /Agree on acceptance criteria/)
  await win.screenshot({ path: path.join(out, 'handoff.png') })
  await win.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await item('1/3 complete').waitFor()
  console.log('PASS packaged editor, persisted local checklist and reviewable next-task handoff.')

  // Exercise real editor secret storage and virtual diff documents in this disposable profile.
  const skill = path.join(workspace,'.codeva','skills','review','SKILL.md')
  await fs.mkdir(path.dirname(skill), { recursive:true })
  const revision = number => '---\nversion: ' + number + '\nlicense: MIT\n---\nReview sample ' + number + '.'
  const manage = async (action, expected) => {
    await win.keyboard.press('Control+Shift+P')
    await input.fill('>MrCodevaa: Manage Skill Versions')
    await rows.filter({hasText:'MrCodevaa: Manage Skill Versions'}).first().click()
    await rows.filter({hasText:'review'}).first().click()
    await rows.filter({hasText:action}).first().click()
    await dialog.waitFor()
    assert.ok((await dialog.innerText()).includes(expected))
    await dialog.getByRole('button',{name:action,exact:true}).click()
    await dialog.waitFor({state:'hidden'})
  }
  await fs.writeFile(skill, revision(1))
  await manage('Pin project version','Version 1')
  await win.getByText(/Pinned review · 1 ·/).first().waitFor()
  await win.keyboard.press('Control+K')
  await win.keyboard.press('W')
  await fs.writeFile(skill, revision(2))
  await manage('Replace pin','Version 2')
  await win.getByText(/Pinned review · 2 ·/).first().waitFor()
  await win.locator('.monaco-diff-editor').first().waitFor()
  await win.screenshot({ path:path.join(out,'skill-diff.png') })
  await manage('Roll back pin','Version 1')
  assert.equal(await fs.readFile(skill,'utf8'),revision(2))
  await manage('Remove pin','Remove the pin')
  await win.getByText(/Removed stored revisions/).first().waitFor()
  console.log('PASS packaged Studio pin, version diff, rollback, unchanged project file and removal.')
} catch (error) {
  if (win) {
    await win.screenshot({ path: path.join(out, 'failure.png') }).catch(() => {})
    console.error((await win.locator('body').innerText()).slice(-1300))
  }
  throw error
} finally {
  await app?.close()
  if (staged) {
    assert.equal(path.dirname(staged), path.resolve(os.tmpdir()))
    assert(path.basename(staged).startsWith('mr-spec-smoke-'))
    assert.equal(path.relative(staged, await fs.realpath(staged)), '')
    await fs.rm(staged, { recursive: true, maxRetries: 5 })
  }
}
