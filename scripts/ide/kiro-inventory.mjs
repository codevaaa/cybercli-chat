// Read installed manifests only. Never import package entrypoints or print settings values.
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

async function manifest(filename) {
  const info = await fs.lstat(filename)
  if (!info.isFile()) throw new Error('Expected a regular package manifest')
  const bytes = await fs.readFile(filename)
  return {
    pkg: JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, '')),
    sha256: createHash('sha256').update(bytes).digest('hex')
  }
}

function contributions({ pkg, sha256 }) {
  const c = pkg.contributes ?? {}
  const commands = (c.commands ?? []).map(row => row.command).sort()
  const families = new Map()
  for (const id of commands) {
    const family = id.split('.')[1] ?? '(no namespace)'
    families.set(family, (families.get(family) ?? 0) + 1)
  }
  const views = Object.entries(c.views ?? {}).map(([container, rows]) => [
    container, rows.map(row => row.id)
  ])
  const menus = Object.entries(c.menus ?? {}).map(([name, rows]) => [name, rows.length])
  const settings = [c.configuration ?? []].flat().flatMap(group => Object.keys(group.properties ?? {})).sort()
  return {
    name: pkg.name, version: pkg.version, license: pkg.license, engine: pkg.engines?.vscode, sha256,
    commandCount: commands.length, uniqueCommandCount: new Set(commands).size,
    commandFamilies: Object.fromEntries([...families].sort(([a], [b]) => a.localeCompare(b, 'en'))),
    commands,
    viewCount: views.reduce((n, [, ids]) => n + ids.length, 0),
    views: Object.fromEntries(views),
    containers: Object.fromEntries(Object.entries(c.viewsContainers ?? {}).map(([area, rows]) => [
      area, rows.map(row => row.id)
    ])),
    menuEntries: Object.fromEntries(menus),
    hiddenPaletteEntries: (c.menus?.commandPalette ?? []).filter(row => row.when === 'false').length,
    specNavbar: (c.menus?.['spec/editor/navbar'] ?? []).map(({ command, when }) => ({
      command, variant: when?.match(/kiro\.spec\.(?:workflowType|specType)\s*==\s*'([^']+)'/)?.[1] ?? null
    })),
    keybindings: (c.keybindings ?? []).map(({ command, key }) => ({ command, key })),
    chatParticipants: (c.chatParticipants ?? []).map(row => ({
      id: row.id, commands: (row.commands ?? []).map(command => command.name)
    })),
    settings
  }
}

async function inventory(target) {
  const root = path.resolve(path.basename(target).toLowerCase() === 'kiro.exe' ? path.dirname(target) : target)
  const resources = path.join(root, 'resources')
  const app = path.join(resources, 'app')
  const extensions = path.join(app, 'extensions')
  for (const dir of [root, resources, app, extensions]) {
    if (!(await fs.lstat(dir)).isDirectory()) throw new Error('Expected an unpacked installation')
  }
  const { pkg, sha256 } = await manifest(path.join(app, 'package.json'))
  if (pkg.name !== 'Kiro') throw new Error('Unexpected application')
  const packages = []
  let agent, manifestCount = 0
  for (const entry of await fs.readdir(extensions, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const data = await manifest(path.join(extensions, entry.name, 'package.json')).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    if (!data) continue
    manifestCount++
    const { publisher, name, version, contributes } = data.pkg
    if (publisher !== 'kiro') continue
    packages.push({ directory: entry.name, name, version, commandCount: contributes?.commands?.length ?? 0 })
    if (name === 'kiroAgent') {
      if (agent) throw new Error('Ambiguous agent manifest')
      agent = contributions(data)
    }
  }
  if (!agent) throw new Error('Missing agent manifest')
  const studio = fileURLToPath(new URL('../../editors/studio-client/package.json', import.meta.url))
  return {
    app: { name: pkg.name, version: pkg.version, license: pkg.license, sha256 },
    manifestCount, kiroPackages: packages.sort((a, b) => a.directory.localeCompare(b.directory, 'en')),
    agent, studio: contributions(await manifest(studio))
  }
}

if (process.argv.length !== 3) {
  console.error('Usage: node scripts/ide/kiro-inventory.mjs <Kiro.exe or installation directory>')
  process.exitCode = 1
} else {
  try {
    console.log(JSON.stringify(await inventory(process.argv[2]), null, 2))
  } catch (error) {
    // Syntax errors can include excerpts of the input file.
    const reason = error instanceof SyntaxError ? 'Invalid JSON'
      : error instanceof TypeError ? 'Unexpected manifest format' : error.code ?? error.message
    console.error('Cannot inventory the installed manifests. ' + reason)
    process.exitCode = 1
  }
}
