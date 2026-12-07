import { describe, expect, it } from 'vitest'
import { buildTopMenu, gitChangesLabel } from './topMenuModel'
import type { GitStatusInfo } from '../../../shared/contracts'

const repo = (over: Partial<GitStatusInfo> = {}): GitStatusInfo => ({ isRepository: true, branch: 'main', upstream: 'origin/main', ahead: 0, behind: 0, changed: 0, remoteUrl: 'https://github.com/x/y', ...over })

describe('topMenuModel', () => {
  it('summarizes the working tree with +/- counts', () => {
    expect(gitChangesLabel({ changed: 0, ahead: 0, behind: 0 })).toBe('0 changes \u00b7 +0 / -0')
    expect(gitChangesLabel({ changed: 1, ahead: 2, behind: 3 })).toBe('1 change \u00b7 +2 / -3')
  })
  it('offers only new thread, environment and the open-a-project hint without a project', () => {
    const ids = buildTopMenu({ cwd: null, editors: [], scripts: [], git: null }).map((e) => e.id)
    expect(ids).toEqual(['newThread', 'label:environment', 'env:this-machine', 'label:open-in-editor', 'note:no-project'])
  })
  it('lists editors, project scripts and a git section for a repository', () => {
    const entries = buildTopMenu({
      cwd: '/repo',
      editors: [{ id: 'vscode', label: 'VS Code' }],
      scripts: [{ id: 's1', name: 'Test', command: 'npm test' }],
      git: repo({ branch: 'work', changed: 2, ahead: 1, behind: 0 }),
    })
    const ids = entries.map((e) => e.id)
    expect(ids).toEqual([
      'newThread', 'label:environment', 'env:this-machine', 'label:open-in-editor', 'editor:vscode',
      'label:scripts', 'script:s1', 'addScript', 'schedule', 'icon',
      'label:git', 'git:branch', 'commit', 'branch', 'push', 'publish', 'git:changes',
    ])
    expect(entries.find((e) => e.id === 'commit')?.label).toBe('Commit changes\u2026')
    expect(entries.find((e) => e.id === 'branch')?.label).toBe('Branches\u2026')
    expect(entries.find((e) => e.id === 'push')?.label).toBe('Push')
    expect(entries.find((e) => e.id === 'publish')?.label).toBe('Publish repository')
    expect(entries.find((e) => e.id === 'git:branch')?.label).toBe('Branch: work')
    expect(entries.find((e) => e.id === 'git:changes')?.label).toBe('2 changes \u00b7 +1 / -0')
    // Codic's own wording: the editor item never names the reference app.
    expect(entries.find((e) => e.id === 'label:open-in-editor')?.label).toBe('Open in editor')
    expect(entries.some((e) => /trae/i.test(e.label))).toBe(false)
  })
  it('offers Initialize Git when the folder is not a repository', () => {
    const ids = buildTopMenu({ cwd: '/repo', editors: [], scripts: [], git: repo({ isRepository: false, branch: null, upstream: null, remoteUrl: null }) }).map((e) => e.id)
    expect(ids).toContain('initGit')
    expect(ids).not.toContain('publish')
    expect(ids).not.toContain('commit')
  })
})
