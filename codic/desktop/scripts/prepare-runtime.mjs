// Keep Codic runtime edits reproducible against the pinned cybercoder
// checkout. A changed upstream hunk must be reconciled instead of overwritten.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'

const cwd = fileURLToPath(new URL('../../../cybercoder/', import.meta.url))
const patch = fileURLToPath(new URL('./runtime.patch', import.meta.url))
const git = (...args) => spawnSync('git', ['apply', ...args, patch], {cwd, encoding:'utf8', windowsHide:true})
if (!existsSync(new URL('../../../cybercoder/packages/codic-runtime/src/runtime.ts', import.meta.url))) {
  throw new Error('Initialize the pinned cybercoder submodule before building Codic.')
}
if (git('--reverse','--check').status !== 0) {
  const check = git('--check')
  if (check.status !== 0) throw new Error('Codic runtime patch conflicts with this checkout. ' + (check.stderr || check.error))
  const result = git()
  if (result.status !== 0) throw new Error(result.stderr || String(result.error))
}
