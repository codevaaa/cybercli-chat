import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, realpathSync } from 'node:fs'
import path from 'node:path'

export interface GitStatus {
  isRepository: boolean
  branch: string | null
  upstream: string | null
  ahead: number
  behind: number
  changed: number
  remoteUrl: string | null
}

export interface GitWorktree { path: string; branch: string | null; head: string | null; isMain: boolean }

/** One entry from `git status --porcelain`: a changed path and whether it is already staged. */
export interface GitChange { path: string; status: string; staged: boolean }

export interface GitResult { ok: boolean; output: string }

const TIMEOUT_MS = 60_000
const BRANCH_PATTERN = /^(?!-)(?!.*\.\.)(?!.*[\s~^:?*[\\])(?!.*\/\/)[A-Za-z0-9._/-]{1,120}(?<![./])$/

export const isSafeBranchName = (name: unknown): name is string => typeof name === 'string' && BRANCH_PATTERN.test(name) && !name.endsWith('.lock')

/** A path is safe to pass to `git add --` when it is a plain, non-empty string that cannot be read as an option. */
const isStageablePath = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 4096 && !value.includes('\0') && !value.startsWith('-')

function run(cwd: string, args: string[], timeout = TIMEOUT_MS): Promise<GitResult> {
  return new Promise((resolve) => {
    execFile('git', args, { cwd, windowsHide: true, timeout, maxBuffer: 4 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }, (error, stdout, stderr) => {
      const output = `${stdout ?? ''}${stderr ? (stdout ? '\n' : '') + stderr : ''}`.trim()
      resolve({ ok: !error, output })
    })
  })
}

async function mustRun(cwd: string, args: string[], failure: string): Promise<string> {
  const result = await run(cwd, args)
  if (!result.ok) throw new Error(result.output ? `${failure} ${result.output.split('\n')[0]}` : failure)
  return result.output
}

/** Strips credentials from an https remote before it reaches the UI. */
export function redactRemote(url: string): string {
  return url.replace(/^(https?:\/\/)[^/@\s]+@/i, '$1')
}

/** Owner and repository of a GitHub remote, or null for other hosts. */
export function parseGitHubRemote(url: string | null): { owner: string; repo: string } | null {
  if (!url) return null
  const match = /^(?:https:\/\/(?:[^/@]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(url.trim())
  return match ? { owner: match[1], repo: match[2] } : null
}

export async function gitStatus(cwd: string): Promise<GitStatus> {
  const inside = await run(cwd, ['rev-parse', '--is-inside-work-tree'])
  if (!inside.ok || inside.output !== 'true') return { isRepository: false, branch: null, upstream: null, ahead: 0, behind: 0, changed: 0, remoteUrl: null }
  const [branch, upstream, counts, porcelain, remote] = await Promise.all([
    run(cwd, ['symbolic-ref', '--quiet', '--short', 'HEAD']),
    run(cwd, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}']),
    run(cwd, ['rev-list', '--left-right', '--count', '@{upstream}...HEAD']),
    run(cwd, ['status', '--porcelain']),
    run(cwd, ['remote', 'get-url', 'origin']),
  ])
  const [behind, ahead] = counts.ok ? counts.output.split(/\s+/).map((n) => Number(n) || 0) : [0, 0]
  return {
    isRepository: true,
    branch: branch.ok ? branch.output : null,
    upstream: upstream.ok ? upstream.output : null,
    ahead: ahead ?? 0,
    behind: behind ?? 0,
    changed: porcelain.ok && porcelain.output ? porcelain.output.split('\n').length : 0,
    remoteUrl: remote.ok ? redactRemote(remote.output) : null,
  }
}

/** The working-tree change list the commit UI reviews before staging. Empty for a plain folder. */
export async function gitChanges(cwd: string): Promise<GitChange[]> {
  const inside = await run(cwd, ['rev-parse', '--is-inside-work-tree'])
  if (!inside.ok || inside.output !== 'true') return []
  // core.quotePath=false keeps non-ASCII paths as raw UTF-8 instead of octal escapes, so the exact
  // path reported here is the one `git add --` receives back in gitCommit.
  const res = await run(cwd, ['-c', 'core.quotePath=false', 'status', '--porcelain=v1', '--untracked-files=all'])
  if (!res.ok || !res.output) return []
  const changes: GitChange[] = []
  for (const line of res.output.split('\n')) {
    if (line.length < 4) continue
    const status = line.slice(0, 2)
    let file = line.slice(3)
    const arrow = file.indexOf(' -> ') // renames list "old -> new"; stage the new path
    if (arrow >= 0) file = file.slice(arrow + 4)
    if (file.startsWith('"') && file.endsWith('"')) file = file.slice(1, -1)
    if (!file) continue
    changes.push({ path: file, status, staged: status[0] !== ' ' && status[0] !== '?' })
  }
  return changes
}

export async function gitBranches(cwd: string): Promise<string[]> {
  const out = await mustRun(cwd, ['for-each-ref', '--format=%(refname:short)', 'refs/heads'], 'Could not list branches.')
  return out.split('\n').map((line) => line.trim()).filter(Boolean)
}

export async function gitCreateBranch(cwd: string, name: string): Promise<void> {
  if (!isSafeBranchName(name)) throw new Error('Use letters, numbers, dots, dashes, underscores and slashes in the branch name.')
  await mustRun(cwd, ['checkout', '-b', name], 'Could not create the branch.')
}

export async function gitCheckout(cwd: string, name: string): Promise<void> {
  if (!isSafeBranchName(name)) throw new Error('That is not a valid branch name.')
  await mustRun(cwd, ['checkout', name], 'Could not switch branches.')
}

/**
 * Commits the explicit list of paths the user reviewed in the commit dialog. This replaces the
 * old blind `git add -A`: only the selected files are staged, so nothing unexpected is committed.
 */
export async function gitCommit(cwd: string, message: string, paths: string[]): Promise<{ committed: boolean; output: string }> {
  const text = message.trim()
  if (!text || text.length > 5000 || text.includes('\0')) throw new Error('Write a commit message of up to 5000 characters.')
  const reviewed = Array.isArray(paths) ? paths.filter(isStageablePath) : []
  if (reviewed.length) await mustRun(cwd, ['-c', 'core.quotePath=false', 'add', '--', ...reviewed], 'Could not stage the selected files.')
  const pending = await run(cwd, ['diff', '--cached', '--quiet'])
  if (pending.ok) return { committed: false, output: 'Nothing to commit. Select the changes you want to include.' }
  const output = await mustRun(cwd, ['commit', '-m', text], 'Could not commit.')
  return { committed: true, output }
}

export async function gitPush(cwd: string, options: { forceWithLease?: boolean } = {}): Promise<string> {
  const status = await gitStatus(cwd)
  if (!status.isRepository || !status.branch) throw new Error('Check out a branch before pushing.')
  const args = status.upstream
    ? ['push', ...(options.forceWithLease ? ['--force-with-lease'] : [])]
    : ['push', '--set-upstream', ...(options.forceWithLease ? ['--force-with-lease'] : []), 'origin', status.branch]
  return mustRun(cwd, args, 'Could not push.')
}

export async function listWorktrees(cwd: string): Promise<GitWorktree[]> {
  const out = await mustRun(cwd, ['worktree', 'list', '--porcelain'], 'Could not list worktrees.')
  const list: GitWorktree[] = []
  for (const block of out.split(/\r?\n\r?\n/)) {
    const lines = block.split(/\r?\n/)
    const first = lines.find((l) => l.startsWith('worktree '))
    if (!first) continue
    const branch = lines.find((l) => l.startsWith('branch '))
    const head = lines.find((l) => l.startsWith('HEAD '))
    list.push({
      path: first.slice(9).trim(),
      branch: branch ? branch.slice(7).replace(/^refs\/heads\//, '') : null,
      head: head ? head.slice(5).trim() : null,
      isMain: list.length === 0,
    })
  }
  return list
}

function sameWorktree(a:string,b:string) {
  // Git emits expanded paths even when Windows TEMP uses an 8.3 alias.
  if (path.relative(path.resolve(a),path.resolve(b)) === '') return true
  try { return path.relative(realpathSync.native(a),realpathSync.native(b)) === '' }
  catch { return false }
}

/** Creates a worktree for a new branch beside the managed root. `root` defaults to `<repo>.worktrees`. */
export async function createWorktree(cwd: string, options: { branch: string; root?: string; baseRef?: string }): Promise<GitWorktree> {
  if (!isSafeBranchName(options.branch)) throw new Error('Use letters, numbers, dots, dashes, underscores and slashes in the branch name.')
  if (options.baseRef !== undefined && !isSafeBranchName(options.baseRef)) throw new Error('That base branch is not valid.')
  const top = (await mustRun(cwd, ['rev-parse', '--show-toplevel'], 'This folder is not a Git repository.')).trim()
  const root = options.root?.trim() ? path.resolve(options.root) : `${top}.worktrees`
  const target = path.join(root, options.branch.replace(/\//g, '-'))
  if (existsSync(target)) throw new Error('A worktree folder with that name already exists.')
  mkdirSync(root, { recursive: true })
  await mustRun(top, ['worktree', 'add', '-b', options.branch, target, ...(options.baseRef ? [options.baseRef] : [])], 'Could not create the worktree.')
  const created = (await listWorktrees(top)).find((w) => sameWorktree(w.path,target))
  return created ?? { path: target, branch: options.branch, head: null, isMain: false }
}

export async function removeWorktree(cwd: string, worktreePath: string): Promise<void> {
  const known = await listWorktrees(cwd)
  const match = known.find((w) => sameWorktree(w.path,worktreePath))
  if (!match) throw new Error('That folder is not a worktree of this project.')
  if (match.isMain) throw new Error('The main working folder cannot be removed.')
  await mustRun(cwd, ['worktree', 'remove', match.path], 'Could not remove the worktree. Commit or discard its changes first.')
}
