// Keep previews out of the stable channel. Only copy verified manual downloads.
import assert from 'node:assert/strict'
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { collect, combine } from '../codic/desktop/scripts/qa-manifest.mjs'

const source = process.env.SOURCE_SHA
const run = process.env.RUN_ID
assert.match(run, /^[1-9]\d*$/)
const {version} = JSON.parse(await readFile('codic/desktop/package.json','utf8'))
assert.match(version, /^\d+\.\d+\.\d+$/)
const expected = JSON.parse(await readFile('received/codic-qa.json','utf8'))
const parts = {}
for (const platform of ['windows','macos','linux']) {
  parts[platform] = await collect('received/' + platform, platform, version, source)
}
const manifest = combine(parts, version, source)
assert.deepEqual(manifest, expected)

const sums = []
await mkdir('preview')
for (const entry of manifest.artifacts) {
  if (entry.format === 'zip') continue
  const filename = entry.filename.replaceAll(' ', '-')
  await copyFile('received/' + entry.platform + '/' + entry.filename, 'preview/' + filename)
  sums.push(entry.sha256 + '  ' + filename)
}
assert.equal(sums.length,5)
await writeFile('preview/SHA256SUMS.txt', sums.join('\n') + '\n')
await writeFile('preview-notes.md', `Codic ${version} lets you compare tabs, connect MCP tools and recover interrupted work.

- In Browser Guide, review visible text from the current tab and up to three other tabs before sending. Inspect matching quotes and approve any suggested navigation.
- In Settings → Plugins, add an HTTPS MCP server. Review its permissions and arguments before each tool call. External tools can change data.
- Use the project picker to find related imports and consumers. Compare read-only helper reports and review file changes before restoring a checkpoint.
- Optional local diagnostics include CPU and graphics process memory. Use Stop and erase to remove saved samples.
- Hosted Auto requires configured model access. You can also use a compatible custom endpoint.

Start login or signup in the desktop app. After browser sign-in, wait for **Codic is connected**. If local return is blocked, compare all eight characters on both screens before choosing **Connect this computer**. If your browser offers no code, use **Open Codic** or paste the private one-time link into the waiting app on this computer.

The public version sequence starts at 0.0.1. Older 0.2.x test builds have higher version numbers and will not automatically switch to this release. Back up your workspace and use the manual installer.

**Preview only. These builds are unsigned and the Mac images are not notarized.** Your operating system may block installation. Keep security protections enabled. If your device requires a verified publisher, wait for a signed release. Compare the file with SHA256SUMS.txt before opening. A checksum verifies the file contents, not publisher identity.

| Device | File |
| --- | --- |
| Windows x64 | Codic-Setup-${version}.exe |
| Mac with Apple silicon | Codic-${version}-arm64.dmg |
| Mac with Intel | Codic-${version}-x64.dmg |
| Linux x64 | Codic-${version}.AppImage or codic-desktop_${version}_amd64.deb |

Use a test workspace and review every proposed change. Website sign-in and model availability depend on service configuration. Hosted generation, long-duration Windows stability and signed upgrades still need production verification. This preview uses manual downloads and does not enable the automatic update feed.

[Installation and sign-in](https://www.cybermindcli.info/codic#codic-preview) · [Help center](https://www.cybermindcli.info/help)
`)
