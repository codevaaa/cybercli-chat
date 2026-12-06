import { describe, expect, it } from 'vitest'
import { CONFIRM_SPECS } from './confirmSpecs'
import { parseActions, parsePullRequestUrl, projectIconColor, rankFiles, removeAction, serializeActions, upsertAction, validateAction } from './dialogLogic'
describe('confirm specs', () => {
  it('has complete copy and no foreign product names', () => {
    for (const spec of Object.values(CONFIRM_SPECS)) {
      expect(spec.title && spec.body && spec.confirmLabel && spec.cancelLabel).toBeTruthy()
      expect(JSON.stringify(spec)).not.toMatch(/deepai|theos|luna/i)
    }
    expect(CONFIRM_SPECS.fullAccess.confirmLabel).toBe('Confirm full access')
  })
})
describe('project actions', () => {
  it('round-trips, upserts and removes', () => {
    let list = upsertAction([], { id: 'a', name: 'Test', command: 'npm test' })
    list = upsertAction(list, { id: 'a', name: 'Test all', command: 'npm test' })
    expect(parseActions(serializeActions(list))).toEqual([{ id: 'a', name: 'Test all', command: 'npm test' }])
    expect(removeAction(list, 'a')).toEqual([])
    expect(parseActions('not json')).toEqual([])
  })
  it('validates input', () => {
    expect(validateAction('', 'x')).toMatch(/name/)
    expect(validateAction('a', ' ')).toMatch(/command/)
    expect(validateAction('a', 'ls')).toBeNull()
  })
})
describe('pull request links', () => {
  it('accepts github, gitlab and bitbucket style urls', () => {
    expect(parsePullRequestUrl('https://github.com/acme/app/pull/42/files')).toMatchObject({ label: 'acme/app #42', url: 'https://github.com/acme/app/pull/42' })
    expect(parsePullRequestUrl('https://gitlab.com/g/p/-/merge_requests/7')?.label).toBe('g/p #7')
    expect(parsePullRequestUrl('https://bitbucket.org/w/r/pull-requests/3')?.label).toBe('w/r #3')
  })
  it('rejects other input', () => {
    expect(parsePullRequestUrl('http://github.com/a/b/pull/1')).toBeNull()
    expect(parsePullRequestUrl('https://github.com/a/b')).toBeNull()
    expect(parsePullRequestUrl('javascript:alert(1)')).toBeNull()
    expect(parsePullRequestUrl('https://u:p@github.com/a/b/pull/1')).toBeNull()
  })
})
describe('file ranking and icons', () => {
  const files = ['src/app/Shell.tsx', 'src/shared/commands.ts', 'README.md', 'docs/shell-notes.md']
  it('ranks basename matches first and supports subsequence queries', () => {
    expect(rankFiles(files, 'shell')[0]).toBe('src/app/Shell.tsx')
    expect(rankFiles(files, 'scmd')).toContain('src/shared/commands.ts')
    expect(rankFiles(files, 'zzz')).toEqual([])
    expect(rankFiles(files, '')).toHaveLength(4)
  })
  it('falls back to a neutral icon colour', () => {
    expect(projectIconColor('ember')).toBe('#e5603a')
    expect(projectIconColor(undefined)).toBe('#6b7683')
  })
})
