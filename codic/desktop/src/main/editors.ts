import { existsSync } from 'node:fs'
import path from 'node:path'
// Probe which code editors are installed by looking for their launcher on PATH. Pure apart from the injected `exists`.
export interface EditorSpec { id: string; label: string; commands: string[] }
export interface EditorInfo { id: string; label: string }
export const EDITORS: readonly EditorSpec[] = [
  { id: 'vscode', label: 'VS Code', commands: ['code'] },
  { id: 'vscode-insiders', label: 'VS Code Insiders', commands: ['code-insiders'] },
  { id: 'cursor', label: 'Cursor', commands: ['cursor'] },
  { id: 'kiro', label: 'Kiro', commands: ['kiro'] },
  { id: 'trae', label: 'Trae', commands: ['trae'] },
  { id: 'vscodium', label: 'VSCodium', commands: ['codium', 'vscodium'] },
  { id: 'zed', label: 'Zed', commands: ['zed'] },
  { id: 'antigravity', label: 'Antigravity', commands: ['antigravity'] },
  { id: 'intellij', label: 'IntelliJ IDEA', commands: ['idea'] },
  { id: 'webstorm', label: 'WebStorm', commands: ['webstorm'] },
  { id: 'pycharm', label: 'PyCharm', commands: ['pycharm'] },
]
export const FILE_MANAGER_ID = 'file-manager'
export function resolveLauncher(commands: string[], env: { PATH?: string; PATHEXT?: string }, platform: string, exists: (p: string) => boolean = existsSync): string | null {
  const dirs = (env.PATH ?? '').split(platform === 'win32' ? ';' : ':').filter(Boolean)
  const exts = platform === 'win32' ? ['', ...(env.PATHEXT ?? '.EXE;.CMD;.BAT').split(';').filter(Boolean).map((e) => e.toLowerCase())] : ['']
  for (const dir of dirs) for (const cmd of commands) for (const ext of exts) {
    const candidate = path.join(dir, `${cmd}${ext}`)
    if (ext !== '' || platform !== 'win32') { if (exists(candidate)) return candidate }
  }
  return null
}
export function probeEditors(env: { PATH?: string; PATHEXT?: string }, platform: string, exists?: (p: string) => boolean): EditorInfo[] {
  const found = EDITORS.filter((e) => resolveLauncher(e.commands, env, platform, exists)).map(({ id, label }) => ({ id, label }))
  return [...found, { id: FILE_MANAGER_ID, label: platform === 'darwin' ? 'Finder' : platform === 'win32' ? 'File Explorer' : 'File manager' }]
}
/** Paths handed to a `.cmd` launcher go through a shell on Windows, so only plain path characters are allowed. */
export const isShellSafePath = (p: string): boolean => /^[\w\s.:\\/()\-@+~]+$/.test(p)
