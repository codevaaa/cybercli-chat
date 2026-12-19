// Validate existing release output without running the user's installer.
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { root, output, hashes, verifyApp } from '../package-ide.mjs'

const release = JSON.parse(await fs.readFile(path.join(output, 'release-win32.json'), 'utf8'))
const installer = release.artifacts.find(a => a.filename === 'MrCodevaa-win-x64-setup.exe')
assert(installer)
const file = path.join(output, installer.filename)
assert.equal((await fs.stat(file)).size, installer.size)
assert.equal((await hashes(file)).sha256, installer.sha256)
const local = path.join(root, 'editors/VSCode-win32-x64')
await verifyApp(local, 'win32', release.release_id)
const studio = path.join(local, 'resources/app/extensions/codeva-studio')
const sources = path.join(root, 'editors/studio-client')
const input = (await fs.readdir(sources)).filter(name => !name.endsWith('.test.cjs')).sort()
assert.deepEqual((await fs.readdir(studio)).sort(), input)
for (const name of input) {
  const packed = await fs.readFile(path.join(studio, name))
  const original = await fs.readFile(path.join(sources, name))
  if (name === 'package.json') {
    const saved = JSON.parse(packed), source = JSON.parse(original)
    source.contributes.configuration.properties['codeva.apiBaseUrl'].default = saved.contributes.configuration.properties['codeva.apiBaseUrl'].default
    assert.deepEqual(saved, source)
  } else assert(packed.equals(original), name + ' differs from the canonical extension')
}
const stage = await fs.mkdtemp(path.join(os.tmpdir(), 'mr-studio-check-'))
try {
  await fs.cp(local, stage, { recursive: true })
  const env = { ...process.env, CODEVA_EDITOR_INSTALL_DIR: stage }
  for (const test of ['verify-specs.mjs', 'verify-installed-ide.mjs', 'verify-native-chat.mjs']) {
    execFileSync(process.execPath, [path.join(root, 'scripts/ide', test)], { cwd: root, windowsHide: true, env, stdio: 'inherit' })
  }
  const report = {
    release: release.version, sha256: installer.sha256, signed: installer.signed,
    scope: 'Installer checksum and corresponding unpacked app in a temporary profile. Installer was not executed.',
    source_files: input.length, local_task_flow: true, skill_pin_rollback: true, workbench: true, signed_out_chat: true, live_account: false,
  }
  await fs.writeFile(path.join(output, 'packaged-studio.json'), JSON.stringify(report, null, 2) + '\n')
  console.log(report)
} finally {
  assert.equal(path.dirname(stage), path.resolve(os.tmpdir()))
  assert(path.basename(stage).startsWith('mr-studio-check-'))
  assert.equal(path.relative(stage, await fs.realpath(stage)), '')
  await fs.rm(stage, { recursive: true, maxRetries: 5 })
}
