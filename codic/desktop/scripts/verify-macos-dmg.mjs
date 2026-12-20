import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile, mkdtemp, rm, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

function run(binary, args) {
  if (binary === 'plutil') return execFileSync(binary,args,{encoding:'utf8',timeout:10000}).trim()
  execFileSync(binary, args, {stdio:'inherit', timeout:120000})
}

// Check both the outer disk image and the copy that will actually be run.
// The designated requirement binds the signer to the configured team.
function verifySignature(file, team, isApp, command) {
  const requirement = 'anchor apple generic and certificate leaf[subject.OU] = "' + team +
    '" and certificate leaf[field.1.2.840.113635.100.6.1.13] exists' +
    (isApp ? ' and identifier "com.codeva.codic"' : '')
  command('codesign', ['--verify', '--strict', ...(isApp ? ['--deep'] : []), '-R=' + requirement, file])
  command('xcrun', ['stapler','validate', file])
  command('spctl', ['--assess', '--verbose=2', '--type', ...(isApp ? ['execute'] : ['open','--context','context:primary-signature']), file])
}

export async function verifyDmg({ image, arch, mode, team }, command = run) {
  assert.ok(['x64','arm64'].includes(arch))
  assert.ok(['qa','signed'].includes(mode))
  assert.ok(path.isAbsolute(image) && path.basename(image).endsWith('-' + arch + '.dmg'))
  if (mode === 'signed') {
    assert.match(team ?? '', /^[A-Z0-9]{10}$/)
    verifySignature(image, team, false, command)
  }
  const mount = await mkdtemp(path.join(tmpdir(),'codic-volume-'))
  const target = await mkdtemp(path.join(tmpdir(),'codic-install-'))
  const app = path.join(target,'Codic.app')
  try {
    try {
      command('hdiutil', ['attach','-readonly','-nobrowse','-mountpoint',mount,image])
      try {
        command('ditto', [path.join(mount,'Codic.app'),app])
      } finally {
        command('hdiutil', ['detach',mount])
      }
    } finally {
      // Never recursively remove a mount point, even if detaching failed.
      await rmdir(mount).catch(error => { if (error.code !== 'ENOENT') throw error })
    }
    if (mode === 'signed') {
      verifySignature(app,team,true,command)
      const { version } = JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'))
      assert.equal(command('plutil',['-extract','CFBundleShortVersionString','raw','-o','-',path.join(app,'Contents/Info.plist')]), version)
    }
    command(process.execPath, [fileURLToPath(new URL('./verify-native-package.mjs',import.meta.url)),path.join(app,'Contents/MacOS/Codic'),arch])
  } finally {
    await rm(target,{recursive:true,force:true})
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode,arch,image,...extra] = process.argv.slice(2)
  assert.equal(process.platform,'darwin')
  assert.equal(process.arch,arch)
  assert.equal(extra.length,0,'Expected exactly one DMG for this architecture')
  await verifyDmg({mode,arch,image:path.resolve(image),team:process.env.CODIC_MAC_TEAM_ID})
}
