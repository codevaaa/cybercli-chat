import { statSync } from 'node:fs'
import path from 'node:path'
type EditorEnvironment = { PATH?: string; PATHEXT?: string; LOCALAPPDATA?: string; ProgramFiles?: string; 'ProgramFiles(x86)'?:string }
const isFile = (file:string) => { try { return statSync(file).isFile() } catch { return false } }
// Windows GUI installers often skip the optional PATH checkbox.
const windowsEditors:Record<string,string[]> = {
  vscode: ['Microsoft VS Code/Code.exe'],
  'vscode-insiders': ['Microsoft VS Code Insiders/Code - Insiders.exe'],
  mrcodevaa: ['MrCodevaa/MrCodevaa.exe'],
  cursor: ['Cursor/Cursor.exe'],
  kiro: ['Kiro/Kiro.exe'],
  trae: ['Trae/Trae.exe'],
  antigravity: ['Antigravity IDE/Antigravity IDE.exe', 'Antigravity/Antigravity.exe'],
  vscodium: ['VSCodium/VSCodium.exe'],
  zed: ['Zed/Zed.exe'],
}
export interface EditorSpec { id: string; label: string; commands: string[] }
export interface EditorInfo { id: string; label: string }
export const EDITORS: readonly EditorSpec[] = [
  { id: 'vscode', label: 'VS Code', commands: ['code'] },
  { id: 'vscode-insiders', label: 'VS Code Insiders', commands: ['code-insiders'] },
  { id: 'mrcodevaa', label: 'MrCodevaa', commands: ['mrcodevaa'] },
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
export function resolveLauncher(commands: string[], env: EditorEnvironment, platform: string, exists: (p: string) => boolean = isFile): string | null {
  const paths = platform === 'win32' ? path.win32 : path.posix
  const dirs = (env.PATH ?? '').split(paths.delimiter).map(dir=>dir.replace(/^"(.*)"$/,'$1')).filter(dir=>paths.isAbsolute(dir))
  const exts = platform === 'win32' ? (env.PATHEXT ?? '.EXE;.CMD;.BAT').split(';').filter(e=>/^\.(exe|cmd|bat)$/i.test(e)).map(e=>e.toLowerCase()) : ['']
  for (const dir of dirs) for (const cmd of commands) for (const ext of exts) {
    const candidate = paths.join(dir, cmd + ext)
    if (exists(candidate)) return candidate
  }
  return null
}
export function editorLauncher(editor:EditorSpec, env:EditorEnvironment, platform:string, exists:(file:string)=>boolean=isFile) {
  if(platform==='win32') {
    const roots = [env.LOCALAPPDATA && path.win32.join(env.LOCALAPPDATA,'Programs'),env.ProgramFiles,env['ProgramFiles(x86)']]
    for(const root of roots) {
      if(!root || !path.win32.isAbsolute(root)) continue
      for(const relative of windowsEditors[editor.id] ?? []) {
        const file = path.win32.join(root,relative)
        if(exists(file)) return file
      }
    }
  }
  return resolveLauncher(editor.commands,env,platform,exists)
}
export function probeEditors(env: EditorEnvironment, platform: string, exists?: (p: string) => boolean): EditorInfo[] {
  const found = EDITORS.filter((e) => editorLauncher(e, env, platform, exists)).map(({ id, label }) => ({ id, label }))
  return [...found, { id: FILE_MANAGER_ID, label: platform === 'darwin' ? 'Finder' : platform === 'win32' ? 'File Explorer' : 'File manager' }]
}
/** Paths handed to a `.cmd` launcher go through a shell on Windows, so only plain path characters are allowed. */
export const isShellSafePath = (p: string): boolean => /^[\w .:\\/()\-@+~]+$/.test(p)
