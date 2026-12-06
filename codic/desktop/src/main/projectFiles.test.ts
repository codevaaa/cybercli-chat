// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { listProjectFiles, resolveInsideProject, searchProject } from './projectFiles'
let root: string
beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'codic-pf-'))
  mkdirSync(path.join(root, 'src'))
  mkdirSync(path.join(root, 'node_modules'))
  writeFileSync(path.join(root, 'src', 'a.ts'), 'const Alpha = 1\nconst beta = 2\n')
  writeFileSync(path.join(root, 'README.md'), 'hello alpha\n')
  writeFileSync(path.join(root, 'node_modules', 'x.js'), 'alpha')
  writeFileSync(path.join(root, 'bin.dat'), Buffer.from([0, 1, 2, 97, 108, 112, 104, 97]))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))
describe('projectFiles', () => {
  it('lists files with posix paths and skips dependency folders', () => {
    expect(listProjectFiles(root).sort()).toEqual(['README.md', 'bin.dat', 'src/a.ts'])
    expect(listProjectFiles(root, 1)).toHaveLength(1)
  })
  it('searches case-insensitively, skips binary files and caps results', () => {
    const hits = searchProject(root, 'ALPHA')
    expect(hits.map((h) => `${h.file}:${h.line}`).sort()).toEqual(['README.md:1', 'src/a.ts:1'])
    expect(searchProject(root, 'alpha', 1)).toHaveLength(1)
    expect(searchProject(root, '  ')).toEqual([])
  })
  it('rejects paths that escape the project', () => {
    expect(resolveInsideProject(root, 'src/a.ts')).toBe(path.join(root, 'src', 'a.ts'))
    expect(resolveInsideProject(root, '../secret')).toBeNull()
    expect(resolveInsideProject(root, '')).toBeNull()
  })
})
