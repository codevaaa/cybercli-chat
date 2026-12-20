import type { PetLibrary } from './pets.js'
export type CompanionState = { enabled:boolean; activity:CompanionActivity; library:PetLibrary; shortcut:string | null }
export type BrowserSource = { id:string; title:string; url:string }
export type BrowserReading = { text:string; links:string[]; sources?:(BrowserSource & { text:string })[] }
export type BrowserSuggestion = { answer:string; link?:number; destination?:string; citations?:{source:number;quote:string}[] }
export type BrowserGuideCommand = {type:'cancel'|'sources'} | {type:'read'; sources?:BrowserSource[]} | {type:'ask'; model?:string; question:string; reading:BrowserReading} | {type:'follow'; destination:string}
export type BrowserGuideResult = {reading?: BrowserReading; suggestion?: BrowserSuggestion; choices?: BrowserSource[]}
export type BrowserCommand =
  | { type: 'navigate'; url: string; private: boolean; profile?:string }
  | { type: 'bounds'; rect: [number, number, number, number] | null; zoom: number }
  | { type: 'back' | 'forward' | 'reload' | 'external' | 'stop' | 'close' | 'capture' }
export interface BrowserState {
  profile?: string
  id: string; title: string; url: string; loading: boolean; back: boolean; forward: boolean; error: string
}

export type ApiMethod = 'GET' | 'POST'

export type CompanionActivity = 'idle' | 'thinking' | 'working' | 'approval' | 'completed' | 'error' | 'cancelled'

export interface ModelOption {
  id: string
  name: string
  provider?: string
  available?: boolean
  locked?: boolean
}

export interface CodicUsageLimit {
  limit: number | null
  used: number
  remaining: number | null
  resetsAt: string | null
}

export interface CodicLimits {
  requestsPerHour: number
  monthlyTokens: CodicUsageLimit
}

export interface CodicCheckpointSummary {
  seq: number
  label: string
  createdAt: number
  files: string[]
}

export interface WorkspaceDiff {
  isGitRepository: boolean
  patch: string
  untrackedFiles: Array<{ path: string; content: string }>
  error?: string
}

export interface ReviewComment {
  id: string
  projectId: string
  filePath: string
  lineNumber: number
  side: 'old' | 'new'
  body: string
  createdAt: string
}

export interface TerminalCommandResult {
  exitCode: number
  output: string
  truncated: boolean
  timedOut: boolean
}

export type CodicTerminalEvent =
  | { type: 'data'; sessionId: string; data: string }
  | { type: 'exit'; sessionId: string; exitCode: number; signal?: number | null }

export interface CodicModelCatalog {
  models: ModelOption[]
  plan?: string
  limits?: CodicLimits
}

export interface CodicUpdateCheck {
  currentVersion: string
  latestVersion: string | null
  available: boolean
  downloadPath: string | null
  message: string
  phase: 'idle' | 'checking' | 'available' | 'manual' | 'downloading' | 'downloaded' | 'not-available' | 'error' | 'unsupported'
  checkedAt?: number
  canAutoUpdate?: boolean
  percent: number | null
  transferredBytes: number | null
  totalBytes: number | null
  bytesPerSecond: number | null
}

export interface ResourceSample {
  time: number
  processes: number
  privateMb: number | null
  cpuPercent?: number | null
  gpuCpuPercent?: number | null
  gpuWorkingMb?: number | null
  gpuExits?: number | null
  children: number
  terminals: number
  queued: number
  failures: number
}

export interface CodicDiagnostics {
  workspace: { running: number; slots: number; queued: number; positions: number[]; children: number; failures: number }
  terminals: number
  recording: boolean
  samples: ResourceSample[]
  version: string
  platform: string
  processCount: number
  memoryMb: number
  processes: Array<{ name: string; type: string; pid: number; cpuPercent: number; memoryMb: number }>
}

export type EditAction = 'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'delete' | 'select-all'

export type RuntimeCoreEvent =
  | { type: 'text'; text: string }
  | { type: 'tool_call'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; id: string; name: string; output: string; ok: boolean }
  | { type: 'usage'; inputTokens: number; outputTokens: number; estimated?: boolean }
  | { type: 'iteration'; index: number; max: number }
  | { type: 'context'; note: string; tokens: number }
  | { type: 'subagent_progress'; agentId: string; skill: string; status: 'started' | 'working' | 'completed' | 'failed' | 'cancelled'; message?: string }
  | { type: 'done'; reason: 'end_turn' | 'max_iterations' | 'error'; error?: string }

export type CodicRuntimeEvent =
  | { type: 'run_started'; runId: string }
  | { type: 'agent_event'; runId: string; event: RuntimeCoreEvent }
  | { type: 'subagent_progress'; runId: string; agentId: string; label: string; skill: 'research' | 'plan' | 'code-review' | 'architecture' | 'testing' | 'accessibility' | 'performance' | 'integration'; status: 'running' | 'done' | 'error' | 'cancelled'; model: string; summary?: string; durationMs?: number; toolCalls?: number; inputTokens?: number; outputTokens?: number; error?: string }
  | { type: 'approval_required'; runId: string; approvalId: string; toolName: string; input: Record<string, unknown>; summary: string; unsandboxed: boolean }
  | { type: 'tool_blocked'; runId: string; toolName: string; reason: string }
  | { type: 'checkpoint_created'; runId: string; checkpoint: CodicCheckpointSummary }
  | { type: 'run_finished'; runId: string; reason: 'end_turn' | 'max_iterations' | 'error' | 'cancelled'; error?: string }

export interface CodicRuntimeEventEnvelope { taskId: string; event: CodicRuntimeEvent }

export interface WorkspaceInfo {
  path: string
  name: string
}

export interface ContextAttachmentSummary {
  id: string
  name: string
  size: number
}

export interface ContextAttachmentSelection {
  attachments: ContextAttachmentSummary[]
  skippedFiles: number
}

export interface ThreadSummary {
  id: string
  title: string
  updatedAt: string
  lastTaskId: string | null
  lastTaskState: 'running' | 'completed' | 'cancelled' | 'failed' | 'interrupted' | null
  pinned: boolean
  archived: boolean
  parentThreadId: string | null
}

export interface ScheduledTask {
  id: string
  projectId: string
  sourceThreadId: string | null
  title: string
  prompt: string
  model: string
  reasoningEffort: 'low' | 'medium' | 'high'
  recurrence: 'once' | 'daily' | 'weekly' | 'interval'
  intervalMinutes: number | null
  nextRunAt: string
  enabled: boolean
  lastRunAt: string | null
  createdAt: string
}

export interface ThreadHistory {
  thread: { id: string; projectId: string; title: string; createdAt: string; updatedAt: string }
  messages: Array<{ id: string; role: 'user' | 'assistant'; content: string }>
  lastTaskId: string | null
  lastTaskState: 'running' | 'completed' | 'cancelled' | 'failed' | 'interrupted' | null
  truncated: boolean
}

export interface AccountPrivacy { shareUsage: boolean; improveModels: boolean; saveHistory: boolean }
export interface RegisteredDevice { device_id: string; platform: string; display_name: string; app_version: string; last_seen_at: string; current: boolean }

export interface CodicProfile {
  name: string
  username: string
  avatar: string
  isPublic: boolean
  revision: number
}
export interface CodicAccountSummary {
  user: { id: string; email?: string; plan: string; viaApiKey: boolean }
  limits: {
    requestsPerHour: number | null
    credits?: { label: string; total: number | null; used: number; remaining: number | null }
    monthlyTokens?: { limit: number | null; used: number; remaining: number | null; resetsAt: string | null }
  }
}
export interface CodicDownloadItem { platform: string; arch?: string; available: boolean; version?: string; filename?: string; size?: number | null; signed?: boolean; url?: string }
export type CodicDownloadCatalog = Record<string, CodicDownloadItem>
export interface CodicUsageReport {
  days: number
  totals: { requests: number; inputTokens: number; outputTokens: number }
  daily: Array<{ date: string; requests: number; inputTokens: number; outputTokens: number }>
  providerDays?: Array<{ date: string; provider: string; requests: number; tokens: number }>
  byModel: Array<{ model: string; provider: string; requests: number; tokens: number }>
  period?: unknown
}
export type { ProviderStatusSummary } from './providerStatus.js'
export interface GitStatusInfo { isRepository: boolean; branch: string | null; upstream: string | null; ahead: number; behind: number; changed: number; remoteUrl: string | null }
export interface GitChangeInfo { path: string; status: string; staged: boolean }
export interface GitWorktreeInfo { path: string; branch: string | null; head: string | null; isMain: boolean }
export interface GithubConnectionInfo { connected: boolean; login: string | null }
export interface GithubPullSummary { number: number; title: string; state: 'open' | 'closed' | 'merged'; draft: boolean; author: string; updatedAt: string; url: string; headRef: string; baseRef: string }
export interface GithubPullFile { filename: string; status: string; additions: number; deletions: number; patch: string | null }
export interface GithubPullDetail extends GithubPullSummary { body: string; additions: number; deletions: number; changedFiles: number; mergeable: boolean | null; files: GithubPullFile[] }
export interface CodicEditorInfo { id: string; label: string; icon?: string }
export interface CodicSearchHit { file: string; line: number; text: string }
export interface ProjectRelation { file: string; source: string; direction: 'imports' | 'imported by' }
export type CodicWebsitePage = '/help' | '/status' | '/contact' | '/codic' | '/codic/account' | '/community' | '/downloads/codic' | '/pricing' | '/privacy-policy' | '/terms-of-service'
export interface CodicBridge {
  computerUse: import('./computerUse').ComputerUse
  companion: {
    getState(): Promise<CompanionState>
    configure(library: PetLibrary): Promise<CompanionState>
    passthrough(ignore: boolean): void
    getActivity(): Promise<CompanionActivity>
    toggle(): Promise<{ enabled: boolean }>
    focusApp(): Promise<void>
    hide(): Promise<void>
    submitPrompt(prompt: string): Promise<void>
    onStateChange(callback: (state: CompanionState) => void): () => void
    onActivityChange(callback: (activity: CompanionActivity) => void): () => void
    onPrompt(callback: (prompt: string) => void): () => void
  }
  app: {
    getVersion(): Promise<string>
    getPlatform(): string
    quit(): Promise<void>
    openWebsite(path: CodicWebsitePage): Promise<void>
    checkForUpdates(): Promise<CodicUpdateCheck>
    downloadUpdate(): Promise<void>
    installUpdate(): Promise<void>
    getUpdateState(): Promise<CodicUpdateCheck>
    onUpdateState(callback: (state: CodicUpdateCheck) => void): () => void
    configureDiagnostics(action: 'start' | 'erase' | 'cancel-queued'): Promise<void>
    getTaskManagerData(): Promise<CodicDiagnostics>
    startPerformanceTrace(): Promise<void>
    stopPerformanceTrace(): Promise<string | null>
  }
  workspace: {
    choose(): Promise<WorkspaceInfo | null>
    chooseNewProject(): Promise<WorkspaceInfo | null>
    /** "Start without a project": resolves a scratch working directory and registers it as a project. */
    startScratch(): Promise<WorkspaceInfo>
    chooseContextFiles(): Promise<ContextAttachmentSelection>
    chooseContextFolder(): Promise<ContextAttachmentSelection>
    removeContextAttachment(attachmentId: string): Promise<void>
    listProjects(): Promise<WorkspaceInfo[]>
    selectSaved(workspacePath: string): Promise<WorkspaceInfo>
    getDiff(workspacePath: string): Promise<WorkspaceDiff>
  }
  history: {
    listThreads(workspacePath: string): Promise<ThreadSummary[]>
    listArchivedThreads(workspacePath: string): Promise<ThreadSummary[]>
    loadThread(workspacePath: string, threadId: string): Promise<ThreadHistory>
    renameThread(request: { workspacePath: string; threadId: string; title: string }): Promise<ThreadSummary>
    setThreadPinned(request: { workspacePath: string; threadId: string; pinned: boolean }): Promise<ThreadSummary>
    setThreadArchived(request: { workspacePath: string; threadId: string; archived: boolean }): Promise<ThreadSummary>
    forkThread(request: { workspacePath: string; threadId: string; mode: 'fork' | 'side-chat' }): Promise<ThreadSummary>
    getProfileStats(): Promise<{ taskCount: number; completedRuns: number; totalTokens: number; tokensEstimated: boolean; longestTaskSeconds: number; activity: Array<{ date: string; count: number }> }>
    exportMarkdown(request: { workspacePath: string; threadId: string }): Promise<string | null>
    copyText(text: string): Promise<void>
  }
  schedules: {
    list(workspacePath: string): Promise<ScheduledTask[]>
    create(request: { workspacePath: string; sourceThreadId: string | null; title: string; prompt: string; model: string; reasoningEffort: 'low' | 'medium' | 'high'; recurrence: 'once' | 'daily' | 'weekly' | 'interval'; intervalMinutes?: number | null; nextRunAt: string }): Promise<ScheduledTask>
    setEnabled(request: { workspacePath: string; scheduleId: string; enabled: boolean }): Promise<ScheduledTask>
    delete(request: { workspacePath: string; scheduleId: string }): Promise<void>
  }
  terminal: {
    run(workspacePath: string, command: string): Promise<TerminalCommandResult>
    open(workspacePath: string): Promise<{ sessionId: string; shell: string }>
    write(sessionId: string, data: string): Promise<void>
    resize(sessionId: string, cols: number, rows: number): Promise<void>
    close(sessionId: string): Promise<void>
    onEvent(callback: (event: CodicTerminalEvent) => void): () => void
  }
  review: {
    listComments(workspacePath: string): Promise<ReviewComment[]>
    addComment(comment: { workspacePath: string; filePath: string; lineNumber: number; side: 'old' | 'new'; body: string }): Promise<ReviewComment>
  }
  auth: {
    draftRecovery(action: 'available' | 'restore' | 'discard'): Promise<string | true | null>
    isSignedIn(): Promise<boolean>
    getLocalPreviewStatus(): Promise<{ available: boolean; enabled: boolean }>
    continueLocally(): Promise<void>
    getItem(key: string): Promise<string | null>
    finishHandoff(ticket: string, value: string): Promise<boolean>
    removeItem(key: string): Promise<void>
    beginCodevaSignIn(intent?: 'login' | 'signup'): Promise<void>
    pendingSignInDetails(): Promise<{intent:'login'|'signup'; expiresAt:number; code?:string} | null>
    hasPendingSignIn(): Promise<boolean>
    cancelSignIn(): Promise<void>
    pasteSignInLink(): Promise<void>
    redeemHandoff(ticket: string): Promise<{ access_token: string; refresh_token: string }>
    onCallback(callback: (url: string) => void): () => void
    onSignedOut(callback: () => void): () => void
  }
  api: {
    transcribe(audio: Uint8Array): Promise<string>
    getModels(): Promise<CodicModelCatalog>
    syncAccount(): Promise<{ banned?: boolean; plan?: string; status?: string }>
    registerDevice(): Promise<void>
    revokeDevice(): Promise<void>
  }
  runtime: {
    startTask(request: {
      workspacePath: string
      prompt: string
      model: string
      reasoningEffort: 'low' | 'medium' | 'high'
      approvalPolicy: 'ask' | 'safe-reads' | 'full-access'
      subagentsEnabled: boolean
      maxParallelSubagents: number
      temporary?: boolean
      conversationId?: string
      messages?: Array<{ role: 'user' | 'assistant'; content: string }>
      contextAttachmentIds?: string[]
    }): Promise<{ taskId: string }>
    cancelTask(taskId: string): void
    cancelSubagent(taskId: string, agentId: string): Promise<boolean>
    resolveApproval(request: { taskId: string; approvalId: string; decision: 'allow' | 'deny' }): Promise<boolean>
    getCheckpoints(taskId: string): Promise<CodicCheckpointSummary[]>
    restoreCheckpoint(request: { taskId: string; seq: number }): Promise<{ restored: number; deleted: number }>
    onEvent(callback: (event: CodicRuntimeEvent, taskId: string) => void): () => void
  }
  window: {
    getState(): Promise<{ maximized: boolean }>
    onStateChange(callback: (state: { maximized: boolean }) => void): () => void
    minimize(): void
    toggleMaximize(): void
    close(): void
    setZoomFactor(zoom: number): void
    toggleFullScreen(): void
    openBlank(): Promise<void>
    editAction(action: EditAction): Promise<void>
    openThread(workspacePath: string, threadId: string): Promise<void>
    chatAction(threadId:string,action:'open'|'save'):Promise<boolean>
    mcp(command:import('./mcp').McpCommand): Promise<import('./mcp').McpResult>
    browserTab(id: string, command: BrowserCommand): Promise<string | void>
    browserGuide(id: string, command: BrowserGuideCommand): Promise<BrowserGuideResult>
    onBrowserState(callback: (state: BrowserState) => void): () => void
    onBrowserKey(callback: (id: string, key: string) => void): () => void
    openBrowser(url?: string): Promise<void>
    browserAction(action: 'back' | 'forward' | 'reload' | 'external' | 'close'): Promise<void>
  }
  settings: {
    getAll(): Promise<Record<string, unknown>>
    /** Validates every key in main; rejects the whole patch when one value is invalid. */
    set(patch: Record<string, unknown>): Promise<Record<string, unknown>>
    reset(keys?: string[]): Promise<Record<string, unknown>>
    onChange(callback: (event: { changed: Record<string, unknown>; all: Record<string, unknown> }) => void): () => void
  }
  appServer: {
    request<T = unknown>(method: string, params?: unknown): Promise<T>
    respond(id: number | string, method: string, result: unknown): Promise<boolean>
    status(): Promise<{ state: AppServerConnectionState; home: string }>
    restart(): Promise<void>
    onMessage(callback: (message: AppServerMessage) => void): () => void
    onConnectionChange(callback: (state: AppServerConnectionState) => void): () => void
  }
  commands: {
    /** Fires when the application menu, tray or a global accelerator runs a registry command. */
    onCommand(callback: (commandId: string) => void): () => void
    run(commandId: string): Promise<void>
  }
  project: {
    cancelScan(): Promise<void>
    listFiles(workspacePath: string): Promise<string[]>
    relatedFiles(workspacePath: string, files: string[]): Promise<ProjectRelation[]>
    search(workspacePath: string, query: string): Promise<CodicSearchHit[]>
    probeEditors(): Promise<CodicEditorInfo[]>
    openInEditor(request: { workspacePath: string; editorId: string; file?: string }): Promise<void>
    initGit(workspacePath: string): Promise<{ initialized: boolean }>
  }
  account: {
    getSummary(): Promise<CodicAccountSummary>
    profile(update?: CodicProfile): Promise<CodicProfile>
    devices(): Promise<RegisteredDevice[]>
    removeDevice(id: string): Promise<void>
    privacy(patch?: Partial<AccountPrivacy>): Promise<AccountPrivacy>
    listDownloads(): Promise<CodicDownloadCatalog>
    getUsage(days: number): Promise<CodicUsageReport>
    getProviderStatus(): Promise<import('./providerStatus.js').ProviderStatusSummary>
  }
  git: {
    status(workspacePath: string): Promise<GitStatusInfo>
    changes(workspacePath: string): Promise<GitChangeInfo[]>
    branches(workspacePath: string): Promise<string[]>
    createBranch(request: { workspacePath: string; name: string }): Promise<void>
    checkout(request: { workspacePath: string; name: string }): Promise<void>
    commit(request: { workspacePath: string; message: string; paths: string[] }): Promise<{ committed: boolean; output: string }>
    push(request: { workspacePath: string; forceWithLease?: boolean }): Promise<string>
    listWorktrees(workspacePath: string): Promise<GitWorktreeInfo[]>
    createWorktree(request: { workspacePath: string; branch: string; baseRef?: string }): Promise<GitWorktreeInfo>
    removeWorktree(request: { workspacePath: string; worktreePath: string }): Promise<void>
  }
  github: {
    getConnection(): Promise<GithubConnectionInfo>
    connect(token: string): Promise<GithubConnectionInfo>
    disconnect(): Promise<void>
    listPulls(request: { workspacePath: string; state?: 'open' | 'closed' | 'all' }): Promise<{ repo: { owner: string; repo: string } | null; pulls: GithubPullSummary[] }>
    getPull(request: { workspacePath: string; number: number }): Promise<GithubPullDetail>
  }
  snapshots: {
    capture(rect: {x:number; y:number; width:number; height:number}, markdown:string): Promise<string>
    list(): Promise<string[]>
    show(name?:string): Promise<void>
  }
  shell: {
    open(target: 'config-toml' | 'agents-md' | 'cybercoder-home' | 'skills' | 'logs' | 'user-data'): Promise<string | null>
    setKeepAwake(running: boolean): Promise<void>
  }
}

export type AppServerConnectionState = 'unavailable' | 'connecting' | 'connected' | 'disconnected' | 'failed'

export interface AppServerMessage {
  kind: 'notification' | 'request'
  method: string
  /** Present for server-to-client requests (approvals); answer with appServer.respond. */
  id?: number | string
  params: unknown
}
