import { realpathSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { contextForTask, imagesForTask, listLocalSkills } from './taskContext'
import { LocalEngine, type EngineRuntime } from './localEngine'

let root: string
let project: string
let skill: string
const input = [{ type: 'text', text: 'Review my change' }]
function fixture() {
  const starts: Parameters<EngineRuntime['startTask']>[0][] = []
  const engine = new LocalEngine({
    runtime: {
      startTask: request => { starts.push(request); return { taskId: request.taskId! } },
      cancelTask: vi.fn(), resolveApproval: () => false, listCheckpoints: () => [],
      restoreCheckpoint: () => ({ restored: 0, deleted: 0 }),
    },
    skillsRoot: root, stateFile: path.join(root, 'engine-state.json'), isAllowedPath: p => p === project,
    emit: vi.fn(), loadAccount: async () => ({}), loadModels: async () => ({ models: [] }),
  })
  return { engine, starts }
}

beforeEach(() => {
  root = mkdtempSync(path.join(realpathSync.native(os.tmpdir()), 'codic-ctx-'))
  project = path.join(root, 'project')
  mkdirSync(project)
  mkdirSync(path.join(root, 'explain'))
  skill = path.join(root, 'explain', 'SKILL.md')
  writeFileSync(skill, '---\ndescription: Explain a project\n---\nSummarize architecture.')
  writeFileSync(path.join(project, 'sample.ts'), 'export const example = 42')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('selected task context', () => {
  it('offers all bundled skills, validates selection, and persists disabled choices',async()=>{
    const { engine,starts } = fixture()
    const {data} = await engine.request('skills/list', {}) as any
    const builtins = data.filter((item:any)=>item.scope==='built-in')
    expect(builtins).toHaveLength(12)
    expect(new Set(builtins.map((s:any)=>s.path)).size).toBe(12)
    for(const entry of builtins) {
      const context = contextForTask(project,[{type:'skill',path:entry.path}],data)
      expect(context).toContain('Selected skill ('+entry.name+')')
      expect(context.length).toBeGreaterThan(150)
    }
    const path = 'builtin:trace-bug'
    const { thread } = await engine.request('thread/start', { cwd: project }) as any
    await engine.request('turn/start',{threadId:thread.id,input:[...input,{type:'skill',path}]})
    expect(starts[0].messages?.at(-1)?.content).toContain('smallest failing example')
    await engine.request('skills/config/write',{path,enabled:false})
    const restored = await fixture().engine.request('skills/list',{}) as any
    expect(()=>contextForTask(project,[{type:'skill',path}],restored.data)).toThrow('disabled')
  })
  it('includes selected file and skill only in the active prompt and remembers disabled skills', async () => {
    const { engine, starts } = fixture()
    const skills = listLocalSkills(root, [])
    expect(skills).toEqual([{ name: 'explain', path: skill, description: 'Explain a project', enabled: true, scope: 'user' }])
    const { thread } = await engine.request('thread/start', { cwd: project }) as any
    await engine.request('turn/start', { threadId: thread.id, input: [...input, { type: 'skill', path: skill }, { type: 'mention', path: 'sample.ts' }] })
    expect(starts[0].messages?.at(-1)?.content).toContain('Summarize architecture.')
    expect(starts[0].messages?.at(-1)?.content).toContain('example = 42')
    expect(readFileSync(path.join(root, 'engine-state.json'), 'utf8')).not.toMatch(/Summarize architecture|example = 42/)
    await engine.request('skills/config/write', { path: skill, enabled: false })
    const saved = await fixture().engine.request('skills/list', {}) as any
    expect(saved.data[0].enabled).toBe(false)
    await expect(engine.request('skills/config/write', { path: project, enabled: true })).rejects.toThrow('installed skill')
    expect(() => contextForTask(project, [{ type: 'skill', path: skill }], saved.data)).toThrow('disabled')
    expect(() => contextForTask(project, [{ type: 'skill' }, { type: 'skill' }], [])).toThrow('one skill')
  })

  it('refuses out-of-project attachments, links, oversized sets and private files', () => {
    const attach = (file: unknown) => contextForTask(project, [{ type: 'mention', path: file }], [])
    writeFileSync(path.join(project, '.env.local'), 'test fixture')
    expect(() => attach('.env.local')).toThrow('private')
    expect(() => attach(skill)).toThrow('inside this project')
    expect(() => attach(42)).toThrow('Invalid file')
    expect(() => contextForTask(project, Array(9).fill({ type: 'mention', path: 'sample.ts' }), [])).toThrow('eight')
    symlinkSync(path.dirname(skill), path.join(project, 'link'), 'junction')
    expect(() => attach('link/SKILL.md')).toThrow('inside this project')
  })

  it('reads only bounded PNG, JPEG and WebP attachments', () => {
    const image = { type: 'localImage', path: 'logo.png' }
    const png = readFileSync(path.join(process.cwd(), 'assets', 'brand', 'codic-icon.png'))
    writeFileSync(path.join(project, 'logo.png'), png)
    expect(imagesForTask(project, [image])).toEqual(['data:image/png;base64,' + png.toString('base64')])
    expect(() => imagesForTask(project, Array(4).fill(image))).toThrow('three')
    expect(() => imagesForTask(project, [{ type: 'image' }])).toThrow('local')
    expect(() => imagesForTask(project, [{type:'image',url:'https://example.test/photo.jpg'}])).toThrow('local')
    expect(() => imagesForTask(project, [{type:'image',url:'data:image/jpeg;base64,invalid'}])).toThrow('Invalid')
    const url = 'data:image/jpeg;base64,' + Buffer.from('ffd8ffe000104a46494600ffd9','hex').toString('base64')
    expect(imagesForTask(project, [{type:'image',url}])).toEqual([url])
    expect(()=>imagesForTask(project,[image,image,image,{type:'image',url}])).toThrow('three')
    expect(() => imagesForTask(project, [{ ...image, path: 'sample.ts' }])).toThrow('PNG')
    writeFileSync(path.join(project, 'logo.png'), Buffer.alloc(2 * 1024 * 1024 + 1))
    expect(() => imagesForTask(project, [image])).toThrow('2 MB')
  })

  it('reviews a real Git change, with read-only tools and no patch in history', async () => {
    const git = (...args: string[]) => execFileSync('git', args, { cwd: project, windowsHide: true })
    git('init', '--quiet')
    git('add', 'sample.ts')
    git('-c', 'user.email=test@example.invalid', '-c', 'user.name=Fixture', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'initial')
    const { engine, starts } = fixture()
    const { thread } = await engine.request('thread/start', { cwd: project }) as any
    const review = () => engine.request('review/start', { threadId: thread.id, target: { type: 'uncommittedChanges' } })
    await expect(review()).rejects.toThrow('No tracked changes')
    writeFileSync(path.join(project, 'sample.ts'), 'export const example = 123')
    await review()
    expect(starts[0].readOnly).toBe(true)
    expect(starts[0].messages?.at(-1)?.content).toContain('+export const example = 123')
    expect(readFileSync(path.join(root, 'engine-state.json'), 'utf8')).not.toContain('example = 123')
    await expect(review()).rejects.toThrow('active turn')
  })
})
