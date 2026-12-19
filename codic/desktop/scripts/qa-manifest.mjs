import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const targets = {
  windows: ['x64.exe'],
  linux: ['x64.AppImage', 'x64.deb'],
  macos: ['x64.dmg', 'arm64.dmg', 'x64.zip', 'arm64.zip'],
}
const origin = 'codic-qa'
const metadata = (version, commit) => {
  if (!/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(version) || !/^[0-9a-f]{40}$/.test(commit)) throw Error('Invalid build identity')
  return { product: 'Codic', channel: origin, signed: false, version, commit }
}
function target(platform, filename, version) {
  if (!/^[\w. +()-]+$/.test(filename) || !filename.toLowerCase().startsWith('codic') ||
      !path.parse(filename).name.split(/[ _]/).some(part => part === version || part.includes('-' + version + '-') || part.endsWith('-' + version))) {
    throw Error('Expected a Codic artifact for the current version')
  }
  const format = path.extname(filename).slice(1)
  const arch = platform === 'macos' ? filename.match(/-(arm64|x64)\.(dmg|zip)$/)?.[1] : 'x64'
  if (!targets[platform]?.includes(arch + '.' + format) || (platform !== 'macos' && /arm64|ia32|i386/i.test(filename))) throw Error('Unexpected build target')
  return { platform, arch, format, filename }
}

function validate(platform, artifacts, version) {
  const expected = new Set(targets[platform])
  for (const row of artifacts) {
    const info = target(platform, row.filename, version)
    if (!expected.delete(info.arch + '.' + info.format) ||
        Object.keys(info).some(k => info[k] !== row[k]) ||
        !Number.isSafeInteger(row.size) || row.size <= 0 ||
        !/^[0-9a-f]{64}$/.test(row.sha256) || !/^[a-zA-Z0-9+/]{86}==$/.test(row.sha512)) {
      throw Error('Duplicate or invalid QA artifact')
    }
  }
  if (expected.size) throw Error('Missing QA artifacts for ' + platform)
}

export async function collect(directory, platform, version, commit) {
  const info = metadata(version, commit)
  if (!Object.hasOwn(targets, platform)) throw Error('Unknown build platform')
  const artifacts = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!/\.(?:exe|AppImage|deb|dmg|zip)$/.test(entry.name)) continue
    if (!entry.isFile()) throw Error('Expected a regular artifact file')
    const row = target(platform, entry.name, version)
    const a = createHash('sha256'), b = createHash('sha512')
    let size = 0
    for await (const chunk of createReadStream(path.join(directory, entry.name))) {
      size += chunk.length
      a.update(chunk)
      b.update(chunk)
    }
    artifacts.push({ ...row, size, sha256: a.digest('hex'), sha512: b.digest('base64') })
  }
  validate(platform, artifacts, version)
  return { ...info, artifacts }
}

export function combine(parts, version, commit) {
  const info = metadata(version, commit)
  const artifacts = []
  for (const platform of Object.keys(targets)) {
    const part = parts[platform]
    if (!part || Object.keys(info).some(k => info[k] !== part[k])) throw Error('Mixed or missing build identity')
    validate(platform, part.artifacts, version)
    artifacts.push(...part.artifacts)
  }
  return { ...info, artifacts: artifacts.sort((a,b) => a.filename.localeCompare(b.filename, 'en')) }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url)))
  const [mode, folder = 'release'] = process.argv.slice(2)
  const commit = process.env.GITHUB_SHA
  let manifest
  if (mode === 'combine') {
    const parts = {}
    for (const platform of Object.keys(targets)) parts[platform] = JSON.parse(await readFile(path.join(folder, platform + '.json')))
    manifest = combine(parts, version, commit)
  } else {
    manifest = await collect(folder, mode, version, commit)
  }
  await writeFile(mode === 'combine' ? 'codic-qa.json' : mode + '.json', JSON.stringify(manifest, null, 2) + '\n')
}
