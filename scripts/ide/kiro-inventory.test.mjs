import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const script = fileURLToPath(new URL('kiro-inventory.mjs', import.meta.url))
const run = (...args) => promisify(execFile)(process.execPath, [script, ...args], { windowsHide: true })

async function installation(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'kiro fixture-'))
  t.after(async () => {
    assert.equal(path.relative(root, await fs.realpath(root)), '')
    await fs.rm(root, { recursive: true, maxRetries: 3 })
  })
  const app = path.join(root, 'resources', 'app')
  const ext = path.join(app, 'extensions')
  for (const name of ['agent', 'other', 'empty']) await fs.mkdir(path.join(ext, name), { recursive: true })
  await fs.writeFile(path.join(app, 'package.json'), '{"name":"Kiro","version":"1.0.0"}')
  await fs.writeFile(path.join(ext, 'other', 'package.json'), '{"publisher":"other","name":"kiroAgent"}')
  return { root, file: path.join(ext, 'agent', 'package.json') }
}

test('compares declarative metadata without exposing prompts, scripts or configuration values', async t => {
  const { root, file } = await installation(t)
  const marker = 'fixture-value-must-stay-local'
  await fs.writeFile(file, JSON.stringify({
    publisher: 'kiro', name: 'kiroAgent', version: '1.2.3', scripts: { start: marker },
    contributes: {
      commands: ['kiro.spec.a', 'kiro.spec.b', '_kiro.spec.b'].map(command => ({ command, title: marker })),
      views: { one: [{ id: 'a' }], two: [{ id: 'b' }, { id: 'c' }] },
      viewsContainers: { panel: [{ id: 'one' }] },
      configuration: [{ properties: { prompt: { default: marker } } }, { properties: { mode: {} } }],
      menus: {
        commandPalette: [{ when: 'false' }, { when: 'flag' }],
        'spec/editor/navbar': [{ command: 'kiro.spec.a', when: "kiro.spec.workflowType == 'fast-task'" }]
      },
      keybindings: [{ command: 'kiro.spec.b', key: 'ctrl+enter', args: marker }]
    }
  }))
  const { stdout } = await run(path.join(root, 'Kiro.exe'))
  assert.equal(stdout, (await run(root)).stdout)
  assert.ok(!stdout.includes(marker))
  const report = JSON.parse(stdout)
  assert.equal(report.manifestCount, 2)
  assert.equal(report.kiroPackages.length, 1)
  assert.equal(report.studio.name, 'codeva-studio')
  assert.deepEqual(report.agent.commandFamilies, { spec: 3 })
  assert.equal(report.agent.viewCount, 3)
  assert.deepEqual(report.agent.settings, ['mode', 'prompt'])
  assert.equal(report.agent.hiddenPaletteEntries, 1)
  assert.equal(report.agent.specNavbar[0].variant, 'fast-task')
})

test('fails explicitly on missing or malformed input without printing JSON excerpts', async t => {
  const { root, file } = await installation(t)
  await assert.rejects(run(), /Usage/)
  await assert.rejects(run(root), /Missing agent manifest/)
  await fs.writeFile(file, 'fixture-private-value')
  await assert.rejects(run(root), error => {
    assert.match(error.stderr, /Invalid JSON/)
    assert.doesNotMatch(error.stderr, /fixture-private-value/)
    assert.equal(error.stdout, '')
    return true
  })
})

test('treats omitted contribution groups as empty and rejects ambiguous agents', async t => {
  const { root, file } = await installation(t)
  const agent = { publisher: 'kiro', name: 'kiroAgent' }
  await fs.writeFile(file, JSON.stringify(agent))
  const peer = path.join(path.dirname(file), '..', 'other', 'package.json')
  await fs.writeFile(peer, JSON.stringify({ publisher: 'kiro', name: 'kiro-remote' }))
  const report = JSON.parse((await run(root)).stdout)
  assert.equal(report.agent.commandCount, 0)
  assert.equal(report.agent.viewCount, 0)
  assert.deepEqual(report.agent.settings, [])
  assert.equal(report.kiroPackages.length, 2)
  await fs.writeFile(peer, JSON.stringify(agent))
  await assert.rejects(run(root), /Ambiguous agent manifest/)
})
