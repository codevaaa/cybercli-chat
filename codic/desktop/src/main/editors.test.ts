import { describe, expect, it } from 'vitest'
import { isShellSafePath, probeEditors, resolveLauncher } from './editors'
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
  it('rejects shell metacharacters in paths', () => {
    expect(isShellSafePath('C:\\Users\\me\\my project')).toBe(true)
    expect(isShellSafePath('C:\\a&calc')).toBe(false)
    expect(isShellSafePath('C:\\a"b')).toBe(false)
  })
})
