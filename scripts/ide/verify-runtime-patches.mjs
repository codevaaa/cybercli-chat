// Reproduce the archive from the original package retained by the patch step.
// Uses only a temporary build tree. The current distribution is read-only.
import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { fileURLToPath, pathToFileURL } from 'node:url'

const tools = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(tools, '../..')
const out = path.join(root, 'artifacts/codeva-editor')
const original = path.resolve(process.argv[2] || '')
assert.equal(path.dirname(original), out, 'Supply the original runtime-* directory from this Windows build')
assert(/^runtime-[a-zA-Z0-9]{6}$/.test(path.basename(original)))
const scratch = await fs.mkdtemp(path.join(out, 'replay-'))
const source = path.join(root, 'editors/VSCode-win32-x64/resources/app')
const copy = path.join(scratch, 'editors/VSCode-win32-x64/resources/app')
const replayTools = path.join(scratch, 'scripts/ide')
const link = path.join(replayTools, 'node_modules')
const digest = async filename => createHash('sha256').update(await fs.readFile(filename)).digest('hex')
try {
  await fs.mkdir(replayTools, { recursive: true })
  await fs.mkdir(path.join(scratch, 'artifacts/codeva-editor'), { recursive: true })
  await fs.mkdir(copy, { recursive: true })
  await fs.symlink(path.join(tools, 'node_modules'), link, 'junction')
  for (const name of ['package-lock.json', 'patch-runtime.mjs']) await fs.copyFile(path.join(tools, name), path.join(replayTools, name))
  await fs.copyFile(path.join(source, 'product.json'), path.join(copy, 'product.json'))
  await fs.copyFile(path.join(original, 'original.asar'), path.join(copy, 'node_modules.asar'))
  await fs.cp(path.join(source, 'node_modules.asar.unpacked'), path.join(copy, 'node_modules.asar.unpacked'), { recursive: true })
  for (const [index, folder] of ['shell-quote', 'zod', '@vscode/sandbox-runtime/node_modules/zod'].entries()) {
    await fs.cp(path.join(original, 'original-' + index), path.join(copy, 'node_modules', folder), { recursive: true })
  }
  const { patchWindowsRuntime } = await import(pathToFileURL(path.join(replayTools, 'patch-runtime.mjs')))
  await patchWindowsRuntime()
  const hash = await digest(path.join(source, 'node_modules.asar'))
  assert.equal(await digest(path.join(copy, 'node_modules.asar')), hash)
  console.log(`Replayed packaged archive bytes · SHA-256 ${hash}`)
} finally {
  assert.equal(path.dirname(scratch), out)
  assert.equal(path.relative(scratch, await fs.realpath(scratch)), '')
  if ((await fs.lstat(link).catch(() => null))?.isSymbolicLink()) await fs.unlink(link)
  await fs.rm(scratch, { recursive: true, maxRetries: 5 })
}
