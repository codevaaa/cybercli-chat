import { execFileSync } from 'node:child_process'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createWorktree, gitBranches, gitChanges, gitCommit, gitCreateBranch, gitStatus, isSafeBranchName, listWorktrees, parseGitHubRemote, redactRemote, removeWorktree } from './gitOps.js'

const dirs: string[] = []
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }) })

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' })
function makeRepo(): string {
  const base = mkdtempSync(path.join(os.tmpdir(), 'codic-git-'))
  dirs.push(base)
  const repo = path.join(base, 'repo')
  execFileSync('git', ['init', '-b', 'main', repo])
  git(repo, 'config', 'user.email', 'test@example.com')
  git(repo, 'config', 'user.name', 'Test')
  git(repo, 'config', 'commit.gpgsign', 'false')
  writeFileSync(path.join(repo, 'a.txt'), 'one\n')
  git(repo, 'add', '-A')
  git(repo, 'commit', '-m', 'init')
  return realpathSync(repo)
}

describe('branch names and remotes', () => {
  it('validates branch names', () => {
    expect(isSafeBranchName('feature/login-2')).toBe(true)
    for (const bad of ['', '-x', 'a..b', 'a b', 'a~b', 'x.lock', 'a//b', 'end/', '--force', 5]) expect(isSafeBranchName(bad)).toBe(false)
  })
  it('parses GitHub remotes and strips credentials', () => {
    expect(parseGitHubRemote('https://github.com/acme/app.git')).toEqual({ owner: 'acme', repo: 'app' })
    expect(parseGitHubRemote('git@github.com:acme/app.git')).toEqual({ owner: 'acme', repo: 'app' })
    expect(parseGitHubRemote('https://gitlab.com/acme/app')).toBeNull()
    expect(redactRemote('https://user:secret@github.com/acme/app.git')).toBe('https://github.com/acme/app.git')
  })
})

describe('git operations', () => {
  it('reports status for a repository and a plain folder', async () => {
    const repo = makeRepo()
    expect(await gitStatus(repo)).toMatchObject({ isRepository: true, branch: 'main', changed: 0 })
    writeFileSync(path.join(repo, 'b.txt'), 'two\n')
    expect((await gitStatus(repo)).changed).toBe(1)
    const plain = mkdtempSync(path.join(os.tmpdir(), 'codic-plain-'))
    dirs.push(plain)
    expect((await gitStatus(plain)).isRepository).toBe(false)
  })

  it('creates branches, commits a reviewed list and rejects unsafe input', async () => {
    const repo = makeRepo()
    await gitCreateBranch(repo, 'feature/x')
    expect(await gitBranches(repo)).toContain('feature/x')
    await expect(gitCreateBranch(repo, '--bad')).rejects.toThrow()
    expect(await gitCommit(repo, 'nothing', [])).toMatchObject({ committed: false })
    writeFileSync(path.join(repo, 'c.txt'), 'three\n')
    expect((await gitCommit(repo, 'add c', ['c.txt'])).committed).toBe(true)
    await expect(gitCommit(repo, '   ', ['c.txt'])).rejects.toThrow()
  })

  it('lists working-tree changes and stages only the reviewed paths', async () => {
    const repo = makeRepo()
    expect(await gitChanges(repo)).toEqual([])
    writeFileSync(path.join(repo, 'keep.txt'), 'keep\n')
    writeFileSync(path.join(repo, 'skip.txt'), 'skip\n')
    const changes = await gitChanges(repo)
    expect(changes.map((c) => c.path).sort()).toEqual(['keep.txt', 'skip.txt'])
    expect(changes.every((c) => c.staged === false)).toBe(true)
    // Committing only keep.txt must leave skip.txt untracked afterwards (no blind add -A).
    expect((await gitCommit(repo, 'add keep only', ['keep.txt'])).committed).toBe(true)
    expect((await gitChanges(repo)).map((c) => c.path)).toEqual(['skip.txt'])
    // A plain folder reports no changes.
    const plain = mkdtempSync(path.join(os.tmpdir(), 'codic-plain-changes-'))
    dirs.push(plain)
    expect(await gitChanges(plain)).toEqual([])
  })

  it('creates and removes a worktree', async () => {
    const repo = makeRepo()
    const root = path.join(path.dirname(repo), 'wt')
    const created = await createWorktree(repo, { branch: 'feature/wt', root })
    expect(created.branch).toBe('feature/wt')
    expect((await listWorktrees(repo)).map((w) => w.branch)).toContain('feature/wt')
    await expect(createWorktree(repo, { branch: 'feature/wt', root })).rejects.toThrow()
    await expect(removeWorktree(repo, repo)).rejects.toThrow('main working folder')
    await removeWorktree(repo, created.path)
    expect((await listWorktrees(repo)).length).toBe(1)
  })
})
