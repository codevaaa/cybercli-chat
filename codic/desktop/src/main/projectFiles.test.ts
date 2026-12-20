// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, linkSync } from 'node:fs'
import { relatedFiles } from './relatedFiles'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cancelProjectScans, scanForWindow, listProjectFiles, resolveInsideProject, searchProject } from './projectFiles'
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
  it('indexes relative imports in both directions and resolves TS and directory entries', async () => {
    mkdirSync(path.join(root,'ui'))
    writeFileSync(path.join(root,'ui/index.tsx'),"import {a} from '../src/a.js'")
    writeFileSync(path.join(root,'src/a.ts'),"export * from './widget'; require('./widget'); import('./style.css'); import 'outside'")
    writeFileSync(path.join(root,'src/widget.tsx'),'')
    writeFileSync(path.join(root,'src/style.css'),'')
    writeFileSync(path.join(root,'entry.mjs'),"import './ui'")
    expect(await relatedFiles(root,['src/a.ts'])).toEqual([
      { source:'src/a.ts', direction:'imports', file:'src/widget.tsx' },
      { source:'src/a.ts', direction:'imports', file:'src/style.css' },
      { source:'src/a.ts', direction:'imported by', file:'ui/index.tsx' },
    ])
    expect(await relatedFiles(root,['entry.mjs'])).toEqual([{source:'entry.mjs',direction:'imports',file:'ui/index.tsx'}])
  })
  it('refuses unlisted and sensitive paths and ignores unreadable, linked and oversized sources', async () => {
    const source = "import './src/a'"
    for (const f of ['.hidden.ts','private-key.ts','node_modules/lib.js','link.ts']) writeFileSync(path.join(root,f),source)
    linkSync(path.join(root,'link.ts'),path.join(root,'linked.ts'))
    writeFileSync(path.join(root,'large.js'),source+' '.repeat(65536))
    writeFileSync(path.join(root,'binary.js'),source+'\0')
    expect(await relatedFiles(root,['src/a.ts'])).toEqual([])
    for (const files of [['../src/a.ts'],['.hidden.ts'],['node_modules/lib.js'],['private-key.ts'],[2],[],Array(9).fill('src/a.ts')]) {
      await expect(relatedFiles(root,files)).rejects.toThrow('Choose')
    }
    expect(await relatedFiles(root,['src/a.ts'],AbortSignal.abort())).toEqual([])
    expect(await listProjectFiles(root,8000,undefined,0)).toEqual([])
  })
  it('lists files with posix paths and skips dependency folders', async () => {
    expect((await listProjectFiles(root)).sort()).toEqual(['README.md', 'bin.dat', 'src/a.ts'])
    expect(await listProjectFiles(root, 1)).toHaveLength(1)
  })
  it('searches case-insensitively, skips binary files and caps results', async () => {
    const hits = await searchProject(root, 'ALPHA')
    expect(hits.map((h) => `${h.file}:${h.line}`).sort()).toEqual(['README.md:1', 'src/a.ts:1'])
    expect(await searchProject(root, 'alpha', 1)).toHaveLength(1)
    expect(await searchProject(root, '  ')).toEqual([])
  })
  it('skips oversized files and handles many lines without blocking cancellation', async () => {
    writeFileSync(path.join(root,'large.txt'), 'alpha'.repeat(200001))
    writeFileSync(path.join(root,'lines.txt'), '\n'.repeat(9000) + 'alpha\r\n')
    expect((await searchProject(root,'ALPHA')).map(hit=>hit.line).sort()).toEqual([1,1,9001])
    expect(await listProjectFiles(root,0)).toEqual([])
    expect(await searchProject(root,'alpha',0)).toEqual([])
    const cancel = new AbortController()
    const active = searchProject(root,'alpha',200,cancel.signal)
    cancel.abort()
    expect(await active).toEqual([])
    expect(await listProjectFiles(root,8000,cancel.signal)).toEqual([])
  })
  it('only returns the latest search per window and never lets an old cleanup cancel a new search', async () => {
    let release!: () => void
    const wait = new Promise<void>(resolve => { release = resolve })
    const first = scanForWindow(1, async () => ['stale'])
    const second = scanForWindow(1, async () => { await wait; return ['second'] })
    const other = scanForWindow(2, async () => { await wait; return ['other'] })
    expect(await first).toEqual([])
    cancelProjectScans(1)
    release()
    expect(await second).toEqual([])
    expect(await other).toEqual(['other'])
    const one = scanForWindow(1, async () => [1])
    const two = scanForWindow(2, async () => [2])
    cancelProjectScans()
    expect(await Promise.all([one,two])).toEqual([[],[]])
  })
  it('rejects paths that escape the project', () => {
    expect(resolveInsideProject(root, 'src/a.ts')).toBe(path.join(root, 'src', 'a.ts'))
    expect(resolveInsideProject(root, '../secret')).toBeNull()
    expect(resolveInsideProject(root, '')).toBeNull()
  })
})
