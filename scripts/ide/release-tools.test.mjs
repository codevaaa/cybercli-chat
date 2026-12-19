import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { createRequire } from 'node:module'
import { promisify } from 'node:util'
import asar from '@electron/asar'

const require = createRequire(import.meta.url)
async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'mr-ide-tools-'))
  t.after(async () => {
    assert.equal(path.dirname(root), path.resolve(os.tmpdir()))
    assert(path.basename(root).startsWith('mr-ide-tools-'))
    assert.equal(path.relative(root, await fs.realpath(root)), '')
    await fs.rm(root, { recursive: true, maxRetries: 3 })
  })
  return root
}

test('ASAR crawler preserves nested Windows paths, hidden files and bytes using the modern glob API', async t => {
  const root = await fixture(t)
  const src = path.join(root, 'workspace with spaces')
  const dest = path.join(root, 'studio.asar')
  await fs.mkdir(path.join(src, 'nested'), { recursive: true })
  await fs.writeFile(path.join(src, 'nested', 'index.js'), 'print("नमस्ते")')
  await fs.writeFile(path.join(src, '.fixture'), 'visible')
  await asar.createPackage(src, dest)
  assert.equal(asar.extractFile(dest, path.join('nested', 'index.js')).toString(), 'print("नमस्ते")')
  assert.equal(asar.extractFile(dest, '.fixture').toString(), 'visible')
})

test('callback and sync glob calls still match the legacy consumers and ignore exclusions', async t => {
  const root = await fixture(t)
  const glob = require('glob')
  const cwd = path.join(root, 'build {tree}')
  await fs.mkdir(cwd)
  await fs.writeFile(path.join(cwd, 'one.md'), 'one')
  await fs.writeFile(path.join(cwd, 'two.md'), 'two')
  const options = { cwd, ignore: [path.join(cwd, 'two.md').replaceAll('\\', '/')] }
  const matches = glob.sync('*.md', options)
  assert.deepEqual(matches, ['one.md'])
  assert.equal(glob.hasMagic('*.md'), true)
  assert.equal(glob.hasMagic('one.md'), false)
  assert.deepEqual(await promisify(glob.glob)('*.md', options), matches)
  assert.deepEqual(await new Promise((resolve, reject) => glob('*.md', options, (err, entries) => err ? reject(err) : resolve(entries))), matches)
})

test('the actual legacy temp consumer can create and clean isolated directories', async () => {
  const legacy = require('temp')
  legacy.track()
  const first = await promisify(legacy.mkdir)('mr-tool-')
  assert.equal(path.dirname(first), path.resolve(os.tmpdir()))
  assert(path.basename(first).startsWith('mr-tool-'))
  await promisify(legacy.cleanup)()
  await assert.rejects(fs.stat(first), { code: 'ENOENT' })
  const second = legacy.mkdirSync('mr-tool-')
  assert.equal(path.dirname(second), path.resolve(os.tmpdir()))
  assert(path.basename(second).startsWith('mr-tool-'))
  legacy.cleanupSync()
  await assert.rejects(fs.stat(second), { code: 'ENOENT' })
})

test('archive packages support the existing tar and ZIP round trips on local input', async t => {
  const root = await fixture(t)
  const tar = require('tar')
  const Zip = require('adm-zip')
  const target = path.join(root, 'out')
  await fs.mkdir(target)
  await fs.writeFile(path.join(root, 'fixture.txt'), 'test content')
  const file = path.join(root, 'contents.tgz')
  await tar.c({ file, gzip: true, cwd: root }, ['fixture.txt'])
  await tar.x({ file, cwd: target })
  assert.equal(await fs.readFile(path.join(target, 'fixture.txt'), 'utf8'), 'test content')
  const zip = new Zip()
  zip.addFile('zipped.txt', Buffer.from('content'))
  new Zip(zip.toBuffer()).extractAllTo(target)
  assert.equal(await fs.readFile(path.join(target, 'zipped.txt'), 'utf8'), 'content')
})
