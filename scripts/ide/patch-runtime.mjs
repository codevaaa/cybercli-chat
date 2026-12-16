// The editor pins upstream source. Patch the generated Windows distribution
// only, using packages from scripts/ide/package-lock.json. Never patch a
// user's installed app or the upstream checkout's dependency tree.
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Readable } from 'node:stream'
import { finished } from 'node:stream/promises'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const tools = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)
const resources = path.resolve(tools, '../../editors/VSCode-win32-x64/resources/app')
const runtime = [
  ['shell-quote', '1.10.0'], ['tar', '7.5.22'], ['undici', '7.29.0'], ['ws', '8.21.0'],
  ['chrome-remote-interface/node_modules/ws', '7.5.11', 'ws7'],
  ['axios', '1.18.1'], ['follow-redirects', '1.16.0'], ['ip-address', '10.5.0'],
  ['adm-zip', '0.5.18'], ['@anthropic-ai/sdk', '0.82.0'],
  ['katex', '0.16.22'], ['katex/node_modules/commander', '8.3.0', 'commander15'],
  ['@microsoft/dev-tunnels-connections', '1.3.56'],
  ['@microsoft/dev-tunnels-contracts', '1.3.56'],
  ['@microsoft/dev-tunnels-management', '1.3.56'],
  ['zod', '4.4.3'],
  ['@github/copilot-sdk/node_modules/zod', '4.3.6', 'zod'],
  ['@vscode/sandbox-runtime/node_modules/zod', '3.25.76', 'zod'],
  // The old tunnels client was the only consumer of the hoisted UUID 3.
  // The device ID package has its own UUID 14, which remains intact.
  ['uuid', '3.4.0', null],
]

export async function patchWindowsRuntime() {
  assert.equal(process.platform, 'win32')
  const asar = require('@electron/asar')
  const lock = require('./package-lock.json').packages
  const original = path.join(resources, 'node_modules.asar')
  const app = JSON.parse(await fs.readFile(path.join(resources, 'product.json'), 'utf8'))
  assert.equal(app.nameLong, 'MrCodevaa')
  assert.equal(path.relative(resources, await fs.realpath(resources)), '', 'Expected a local build directory')
  const entries = new Map()
  const replacements = []
  const report = {}
  for (const listed of asar.listPackage(original)) {
    const file = listed.slice(1)
    assert(!path.isAbsolute(file) && !file.split(path.sep).includes('..'))
    const entry = asar.statFile(original, file, false)
    if ('files' in entry) continue
    assert(!entry.link, 'Unexpected link in native runtime')
    entries.set(file, { unpacked: Boolean(entry.unpacked), bytes: asar.extractFile(original, file) })
  }
  const manifest = name => JSON.parse(entries.get(path.join(name, 'package.json')).bytes)
  for (const [name, expected, replacement = name] of runtime) {
    const current = manifest(name)
    assert.equal(current.version, expected, `Review the runtime patch for ${name}`)
    const prefix = path.normalize(name) + path.sep
    for (const [file, value] of entries) {
      if (file.startsWith(prefix) && !file.startsWith(prefix + 'node_modules' + path.sep)) {
        assert(!value.unpacked, 'A native dependency requires a new platform build')
        entries.delete(file)
      }
    }
    if (!replacement) {
      assert(!manifest('@microsoft/dev-tunnels-connections').dependencies.uuid)
      report[name] = { from: expected, to: null }
      continue
    }
    const source = path.join(tools, 'node_modules', replacement)
    for (const file of await fs.readdir(source, { recursive: true, withFileTypes: true })) {
      const absolute = path.join(file.parentPath, file.name)
      const relative = path.relative(source, absolute)
      if (relative.split(path.sep).includes('node_modules') || file.isDirectory()) continue
      assert(file.isFile(), 'Unexpected link in a JS package')
      entries.set(path.join(name, relative), { bytes: await fs.readFile(absolute), unpacked: false })
    }
    const pkg = manifest(name)
    assert.equal(pkg.name, current.name)
    assert.equal(pkg.version, lock['node_modules/' + replacement].version)
    report[name] = { from: expected, to: pkg.version }
    // Code-OSS also ships these regular files for its standalone subprocess.
    if (['shell-quote', 'zod', '@vscode/sandbox-runtime/node_modules/zod'].includes(name)) {
      replacements.push({ target: path.join(resources, 'node_modules', name), source })
    }
  }
  const output = path.resolve(tools, '../../artifacts/codeva-editor')
  const staging = await fs.mkdtemp(path.join(output, 'runtime-'))
  assert.equal(path.dirname(staging), output)
  assert.equal(path.relative(staging, await fs.realpath(staging)), '')
  const target = path.join(staging, 'node_modules.asar')
  const streams = Array.from(entries, ([file, { unpacked, bytes }]) => ({
    type: 'file', path: file, unpacked, stat: { mode: 0o644, size: bytes.length },
    streamGenerator: () => Readable.from([bytes]),
  }))
  await finished(await asar.createPackageFromStreams(target, streams))
  for (const [file, { bytes, unpacked }] of entries) {
    assert.equal(Boolean(asar.statFile(target, file).unpacked), unpacked)
    assert(asar.extractFile(target, file).equals(bytes), `Failed verification for ${file}`)
  }
  asar.uncache(original)
  asar.uncache(target)
  // Keep the original native files in place. The temporary unpacked copy
  // above is byte-verified, then discarded outside the application tree.
  const duplicate = target + '.unpacked'
  assert.equal(path.dirname(await fs.realpath(duplicate)), staging)
  await fs.rm(duplicate, { recursive: true })
  await fs.rename(original, path.join(staging, 'original.asar'))
  await fs.rename(target, original)
  for (const [index, { source, target: destination }] of replacements.entries()) {
    await fs.rename(destination, path.join(staging, 'original-' + index))
    await fs.cp(source, destination, { recursive: true, filter: file => path.basename(file) !== 'node_modules' })
  }
  await fs.writeFile(path.resolve(staging, '../runtime-patches.json'), JSON.stringify(report, null, 2) + '\n')
  console.log(`Verified ${entries.size} runtime files and ${runtime.length} pinned package changes`)
}
