import { WorkspaceQueue } from './workspaceQueue.js'
import { spawn } from 'node:child_process'
import { lstatSync, readFileSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'

const MAX_GIT_OUTPUT_BYTES = 1_500_000
const MAX_PREVIEW_FILE_BYTES = 200_000
const MAX_TERMINAL_OUTPUT_BYTES = 200_000

export interface UntrackedPreview {
  path: string
  content: string
}

export interface WorkspaceDiff {
  isGitRepository: boolean
  patch: string
  untrackedFiles: UntrackedPreview[]
  error?: string
}

export interface TerminalCommandResult {
  exitCode: number
  output: string
  truncated: boolean
  timedOut: boolean
}

export async function readWorkspaceDiff(workspacePath: string): Promise<WorkspaceDiff> {
  const root = resolveWorkspace(workspacePath)
  const current = diffs.get(root)
  if (current) return current
  const loading = workers.run(() => loadDiff(root))
  diffs.set(root, loading)
  try { return await loading }
  finally { if (diffs.get(root) === loading) diffs.delete(root) }
}

const diffs = new Map<string, Promise<WorkspaceDiff>>()

async function loadDiff(root: string): Promise<WorkspaceDiff> {
  const rootResult = await spawnLimited('git', ['rev-parse', '--show-toplevel'], root, 8_000, 16_000)
  if (rootResult.exitCode !== 0) {
    return { isGitRepository: false, patch: '', untrackedFiles: [], error: 'This folder is not a Git repository.' }
  }
  let gitRoot: string
  try {
    gitRoot = realpathSync.native(rootResult.output.trim())
  } catch {
    return { isGitRepository: false, patch: '', untrackedFiles: [], error: 'The Git repository path could not be verified.' }
  }
  const sameRoot = process.platform === 'win32'
    ? path.normalize(gitRoot).toLowerCase() === path.normalize(root).toLowerCase()
    : path.normalize(gitRoot) === path.normalize(root)
  if (!sameRoot) {
    return { isGitRepository: true, patch: '', untrackedFiles: [], error: 'Open the repository root to review its changes safely.' }
  }

  const status = await spawnLimited('git', ['status', '--porcelain=v1', '-z', '--untracked-files=all'], root, 10_000, 500_000)
  if (status.exitCode !== 0) {
    return { isGitRepository: true, patch: '', untrackedFiles: [], error: status.output.trim() || 'Git could not read the workspace status.' }
  }

  const head = await spawnLimited('git', ['rev-parse', '--verify', 'HEAD'], root, 8_000, 4_000)
  if (head.exitCode === -1 || head.timedOut) throw new Error('Git review was interrupted.')
  const diffArgs = ['-c', 'core.fsmonitor=false', 'diff', '--no-ext-diff', '--no-textconv', '--no-color', '--unified=3']
  if (head.exitCode === 0) diffArgs.push('HEAD')
  diffArgs.push('--')
  const diff = await spawnLimited('git', diffArgs, root, 15_000, MAX_GIT_OUTPUT_BYTES)
  if (diff.exitCode !== 0) {
    return { isGitRepository: true, patch: '', untrackedFiles: [], error: diff.output.trim() || 'Git could not create the workspace diff.' }
  }

  const untrackedFiles = []
  let previewBytes = 0, inspected = 0
  for (const entry of parseStatus(status.output)) {
    if (entry.status !== '??') continue
    // Binary files and files over budget must also count toward the work limit.
    if (++inspected > 100 || previewBytes >= MAX_GIT_OUTPUT_BYTES) break
    const preview = readSafeTextFile(root, entry.path)
    if (preview && previewBytes + Buffer.byteLength(preview.content, 'utf8') <= MAX_GIT_OUTPUT_BYTES) {
      untrackedFiles.push(preview)
      previewBytes += Buffer.byteLength(preview.content, 'utf8')
    }
    if (untrackedFiles.length >= 100) break
  }
  return {
    isGitRepository: true,
    patch: diff.output,
    untrackedFiles,
    ...(diff.truncated ? { error: 'The diff is large; only its first section is shown.' } : {}),
  }
}

/** Runs a command explicitly entered by the user in a fresh, project-scoped shell. */
export async function runWorkspaceCommand(workspacePath: string, command: string, owner?: number): Promise<TerminalCommandResult> {
  const root = resolveWorkspace(workspacePath)
  const trimmed = command.trim()
  if (!trimmed) throw new Error('Enter a command to run.')
  if (trimmed.length > 10_000) throw new Error('Commands must be 10,000 characters or less.')

  const windows = process.platform === 'win32'
  const shell = windows ? path.join(system32(), 'WindowsPowerShell', 'v1.0', 'powershell.exe') : '/bin/bash'
  const encodedPowerShellCommand = Buffer.from(`$ProgressPreference = 'SilentlyContinue'; ${trimmed}`, 'utf16le').toString('base64')
  const args = windows
    ? ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', encodedPowerShellCommand]
    : ['--noprofile', '--norc', '-c', trimmed]
  const result = await workers.run(() => spawnLimited(shell, args, root, 60_000, MAX_TERMINAL_OUTPUT_BYTES, owner), owner)
  return { exitCode: result.exitCode, output: result.output, truncated: result.truncated, timedOut: result.timedOut }
}

function resolveWorkspace(workspacePath: string): string {
  if (typeof workspacePath !== 'string' || !workspacePath.trim() || workspacePath.includes('\0')) {
    throw new Error('Choose a valid project folder first.')
  }
  const root = realpathSync.native(path.resolve(workspacePath))
  if (!statSync(root).isDirectory()) throw new Error('The selected project path must be a folder.')
  return root
}

function parseStatus(output: string): Array<{ status: string; path: string }> {
  return output.split('\0').filter(Boolean).flatMap((record) => {
    if (record.length < 4) return []
    const status = record.slice(0, 2)
    const filePath = record.slice(3)
    if (!filePath || filePath.includes('\n') || filePath.includes('\r')) return []
    return [{ status, path: filePath }]
  })
}

function readSafeTextFile(root: string, relativePath: string): UntrackedPreview | null {
  const absolute = path.resolve(root, relativePath)
  if (!isWithin(root, absolute)) return null
  try {
    const stats = lstatSync(absolute)
    if (!stats.isFile() || stats.size > MAX_PREVIEW_FILE_BYTES) return null
    const realPath = realpathSync.native(absolute)
    if (!isWithin(root, realPath)) return null
    const content = readFileSync(absolute)
    if (content.includes(0)) return null
    return { path: relativePath.replace(/\\/g, '/'), content: content.toString('utf8') }
  } catch {
    return null
  }
}

function isWithin(root: string, candidate: string): boolean {
  const pathFromRoot = path.relative(root, candidate)
  return pathFromRoot === '' || (!path.isAbsolute(pathFromRoot) && pathFromRoot !== '..' && !pathFromRoot.startsWith(`..${path.sep}`))
}

interface SpawnResult extends TerminalCommandResult {}

const workers = new WorkspaceQueue()
const active = new Map<() => void, number | undefined>()
let failures = 0
export const countSpawnFailure = () => { failures++ }
export const workspaceActivity = (owner?: number) => ({ ...workers.status(owner), children: active.size, failures })
export const cancelQueuedCommands = (owner: number) => workers.cancel(owner)
const system32 = () => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32')

export function stopWorkspaceProcesses(owner?: number) {
  if (owner === undefined) diffs.clear()
  workers.cancel(owner)
  for (const [stop, id] of active) if (owner === undefined || owner === id) stop()
}

function spawnLimited(executable: string, args: string[], cwd: string, timeoutMs: number, maxOutputBytes: number, owner?: number): Promise<SpawnResult> {
  return new Promise((resolve, reject) => {
    const windows = process.platform === 'win32'
    const start = () => spawn(executable, args, {
      cwd,
      env: allowedEnvironment(process.env),
      windowsHide: true,
      detached: !windows,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let child: ReturnType<typeof start>
    try { child = start() } catch (error) { countSpawnFailure(); throw error }
    const chunks: Buffer[] = []
    let size = 0
    let truncated = false
    let timedOut = false
    let settled = false
    let stopping = false
    let fallback: NodeJS.Timeout | undefined
    const stop = () => {
      if (stopping || settled) return
      stopping = true
      clearTimeout(timer)
      // A child may hold inherited pipes open after the shell exits.
      const forceClose = () => {
        if (settled) return
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
        child.stdout.destroy()
        child.stderr.destroy()
      }
      fallback = setTimeout(forceClose, 2500)
      if (!child.pid || child.exitCode !== null || child.signalCode !== null) return forceClose()
      if (!windows) {
        try { process.kill(-child.pid, 'SIGKILL') } catch { forceClose() }
        return
      }
      // Only terminate the tree rooted at our still-running child.
      const cleanup = spawn(path.join(system32(), 'taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'],
        { windowsHide: true, stdio: 'ignore', timeout: 2000 })
      cleanup.once('error', forceClose)
      cleanup.once('close', code => { if (code !== 0) forceClose() })
    }
    active.set(stop, owner)
    const finish = () => {
      settled = true
      active.delete(stop)
      clearTimeout(timer)
      clearTimeout(fallback)
    }
    const append = (chunk: Buffer) => {
      if (size >= maxOutputBytes) {
        truncated = true
        stop()
        return
      }
      const remaining = maxOutputBytes - size
      const part = chunk.byteLength > remaining ? chunk.subarray(0, remaining) : chunk
      chunks.push(part)
      size += part.byteLength
      if (part.byteLength !== chunk.byteLength) {
        truncated = true
        stop()
      }
    }
    child.stdout.on('data', append)
    child.stderr.on('data', append)
    const timer = setTimeout(() => {
      timedOut = true
      stop()
    }, timeoutMs)
    child.once('error', (error) => {
      if (settled) return
      countSpawnFailure()
      finish()
      reject(error)
    })
    child.once('close', (code) => {
      if (settled) return
      finish()
      resolve({
        exitCode: stopping ? -1 : code ?? -1,
        output: Buffer.concat(chunks).toString('utf8'),
        truncated,
        timedOut,
      })
    })
  })
}

function allowedEnvironment(source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const names = process.platform === 'win32'
    ? ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP', 'USERPROFILE', 'ComSpec']
    : ['PATH', 'HOME', 'TMPDIR', 'LANG', 'LC_ALL', 'TERM']
  const env: NodeJS.ProcessEnv = {
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_OPTIONAL_LOCKS: '0',
  }
  for (const name of names) if (source[name]) env[name] = source[name]
  return env
}
