// Fast unsigned Studio-only rebuild on a verified, previously packaged
// Windows distribution. Keep the full CI path in scripts/package-ide.mjs.
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { root, output, identity, hashes, verifyApp, publishManifest } from '../package-ide.mjs'
import { IDE_BASE_COMMIT, IDE_BASE_TAG, IDE_PRODUCT_NAME } from '../../shared/editor-release.mjs'

assert.equal(process.platform, 'win32')
const editor = path.join(root, 'editors')
const repo = await fs.realpath(path.join(editor, 'code-oss'))
const app = path.join(editor, 'VSCode-win32-x64')
const resources = path.join(app, 'resources/app')
const studio = path.join(resources, 'extensions/codeva-studio')
const old = JSON.parse(await fs.readFile(path.join(output, 'release-win32.json'), 'utf8'))
const exe = 'MrCodevaa-win-x64-setup.exe'
const productFile = path.join(resources, 'product.json')
const p = JSON.parse(await fs.readFile(productFile, 'utf8'))
assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim(), IDE_BASE_COMMIT)
assert.equal(p.nameLong, IDE_PRODUCT_NAME)
assert.equal(p.commit, old.release_id)
assert.equal(old.base_commit, IDE_BASE_COMMIT)
assert.equal(old.artifacts[0].signed, false, 'Do not replace a signed release with a local candidate')
assert.equal((await hashes(path.join(output, exe))).sha256, old.artifacts[0].sha256)
assert.equal(path.relative(app, await fs.realpath(app)), '')
assert.equal(path.relative(studio, await fs.realpath(studio)), '')
const release = identity(String(Date.now()))
const stage = path.join(output, 'inno-' + release.build_number)
const fallback = path.join(stage, 'previous')
await fs.mkdir(fallback, { recursive: true })
await fs.cp(studio, path.join(fallback, 'studio'), { recursive: true })
await fs.copyFile(productFile, path.join(fallback, 'product.json'))
for (const file of [exe, 'release-win32.json']) await fs.copyFile(path.join(output, file), path.join(fallback, file))
const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'mr-inno-'))
const source = path.join(temp, 'a')
await fs.symlink(app, source, 'junction')
try {
  await fs.cp(path.join(editor, 'studio-client'), studio, { recursive: true, filter: name => !name.endsWith('.test.cjs') })
  p.commit = release.release_id
  p.date = new Date().toISOString()
  await fs.writeFile(productFile, JSON.stringify(p, null, '\t') + '\n')
  await verifyApp(app, 'win32', p.commit)
  execFileSync(process.execPath, [path.join(editor, 'verify.mjs'), '--packaged'], { cwd: root, windowsHide: true, stdio: 'inherit' })
  const productJson = path.join(stage, 'product.json')
  await fs.writeFile(productJson, JSON.stringify({ ...p, target: 'user' }, null, '\t'))
  const definitions = {
    NameLong: p.nameLong, NameShort: p.nameShort, DirName: p.win32DirName, Version: IDE_BASE_TAG,
    RawVersion: IDE_BASE_TAG, Commit: p.commit, NameVersion: p.win32NameVersion + ' (User)',
    ExeBasename: p.nameShort, RegValueName: p.win32RegValueName, ShellNameShort: p.win32ShellNameShort,
    AppMutex: p.win32MutexName, TunnelMutex: p.win32TunnelMutex, TunnelServiceMutex: p.win32TunnelServiceMutex,
    TunnelApplicationName: p.tunnelApplicationName, ApplicationName: p.applicationName, Arch: 'x64',
    AppId: p.win32x64UserAppId, IncompatibleTargetAppId: p.win32x64AppId, AppUserId: p.win32AppUserModelId,
    ArchitecturesAllowed: 'x64', ArchitecturesInstallIn64BitMode: 'x64', SourceDir: source, RepoDir: repo,
    OutputDir: stage, InstallTarget: 'user', ProductJsonRelativePath: path.join('resources/app/product.json'),
    ProductJsonPath: productJson, VersionedResourcesFolder: '', Quality: p.quality,
  }
  const flags = Object.entries(definitions).map(([name, value]) => {
    assert.equal(typeof value, 'string', name)
    return '/d' + name + '=' + value
  })
  execFileSync(path.join(repo, 'node_modules/innosetup/bin/ISCC.exe'), ['/Qp', path.join(repo, 'build/win32/code.iss'), ...flags], { windowsHide: true, cwd: stage, stdio: 'inherit' })
  await fs.rename(path.join(stage, 'VSCodeSetup.exe'), path.join(output, exe))
  console.log(await publishManifest('win32', release, false))
} catch (error) {
  // Only files under this script's own release and staging directories.
  await fs.cp(path.join(fallback, 'studio'), studio, { recursive: true })
  await fs.copyFile(path.join(fallback, 'product.json'), productFile)
  for (const file of [exe, 'release-win32.json']) await fs.copyFile(path.join(fallback, file), path.join(output, file))
  throw error
} finally {
  assert.equal(path.dirname(temp), path.resolve(os.tmpdir()))
  assert.equal(path.relative(app, await fs.realpath(source)), '')
  await fs.unlink(source)
  await fs.rmdir(temp)
}
