// Generate a lock-only audit fixture from the actual Windows runtime archive.
// The pinned upstream source lock describes an earlier dependency set.
import asar from '@electron/asar'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('../../', import.meta.url))
const resources = path.join(root, 'editors/VSCode-win32-x64/resources/app')
const archive = path.join(resources, 'node_modules.asar')
const directory = path.join(root, 'artifacts/codeva-editor/runtime-audit')
const app = JSON.parse(await fs.readFile(path.join(resources, 'product.json'), 'utf8'))
assert.equal(app.nameLong, 'MrCodevaa')
const fixture = { name: 'mrcodevaa-runtime-inventory', private: true, version: '1.139.0', dependencies: {} }
const packages = { '': fixture }
for (const listed of asar.listPackage(archive)) {
  const key = listed.slice(1).replaceAll('\\', '/')
  if (!/^(?:(?:@[^/]+\/)?[^/]+\/node_modules\/)*(?:@[^/]+\/)?[^/]+\/package\.json$/.test(key)) continue
  const { name, version, dependencies } = JSON.parse(asar.extractFile(archive, listed.slice(1)))
  const relative = key.slice(0, -'/package.json'.length)
  if (relative === name) fixture.dependencies[name] = version
  packages['node_modules/' + relative] = { name, version, dependencies }
  const duplicated = await fs.readFile(path.join(resources, 'node_modules', key), 'utf8')
    .catch(error => { if (error.code !== 'ENOENT') throw error })
  if (duplicated) assert.equal(JSON.parse(duplicated).version, version, name + ' duplicate is out of date')
}
await fs.mkdir(directory, { recursive: true })
await fs.writeFile(path.join(directory, 'package.json'), JSON.stringify(fixture, null, 2))
await fs.writeFile(path.join(directory, 'package-lock.json'), JSON.stringify({ name: fixture.name, version: fixture.version, lockfileVersion: 3, packages }, null, 2))
console.log(`Inventoried ${Object.keys(packages).length - 1} packaged dependency manifests for ${app.commit}`)
