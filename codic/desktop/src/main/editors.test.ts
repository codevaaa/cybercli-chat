import { describe, expect, it } from 'vitest'
import { EDITORS, editorLauncher, isShellSafePath, probeEditors, resolveLauncher } from './editors'
describe('editors', () => {
  const have = new Set(['C:\\bin\\code.cmd', 'C:\\bin\\zed.exe'])
  const env = { PATH: 'C:\\x;C:\\bin', PATHEXT: '.EXE;.CMD' }
  it('finds launchers through PATHEXT on Windows', () => {
    expect(resolveLauncher(['code'], env, 'win32', (p) => have.has(p))).toBe('C:\\bin\\code.cmd')
    expect(resolveLauncher(['cursor'], env, 'win32', (p) => have.has(p))).toBeNull()
  })
  it('always offers the file manager and lists only installed editors', () => {
    const list = probeEditors(env, 'win32', (p) => have.has(p))
    expect(list.map((e) => e.id)).toEqual(['vscode', 'zed', 'file-manager'])
    expect(list[2].label).toBe('File Explorer')
  })
  it('prefers installed executables to command shims and finds GUI installs outside PATH',()=>{
    const configured = {...env,LOCALAPPDATA:'C:\\User', ProgramFiles:'D:\\Programs'}
    const native = 'C:\\User\\Programs\\Microsoft VS Code\\Code.exe'
    const files = new Set([...have, native,'C:\\User\\Programs\\Trae\\Trae.exe','D:\\Programs\\Antigravity IDE\\Antigravity IDE.exe'])
    expect(editorLauncher(EDITORS[0],configured,'win32',f=>files.has(f))).toBe(native)
    expect(probeEditors(configured,'win32',f=>files.has(f)).map(e=>e.label)).toEqual(['VS Code','Trae','Zed','Antigravity','File Explorer'])
    expect(resolveLauncher(['code'], {PATH:'.;bin'}, 'win32',()=>true)).toBeNull()
    expect(resolveLauncher(['code'], {PATH:'"/usr/local/bin":.'}, 'linux',()=>true)).toBe('/usr/local/bin/code')
  })
  it('rejects shell metacharacters in paths', () => {
    expect(isShellSafePath('C:\\one\ntwo')).toBe(false)
    expect(isShellSafePath('C:\\Users\\me\\my project')).toBe(true)
    expect(isShellSafePath('C:\\a&calc')).toBe(false)
    expect(isShellSafePath('C:\\a"b')).toBe(false)
  })
})
