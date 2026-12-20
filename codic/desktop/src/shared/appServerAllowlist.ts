// Methods the renderer may send to the app-server. Everything else is rejected in main.
// Mirrors plan.md section 0.5.2 (client requests only, not server-to-client requests).

export const APP_SERVER_ALLOWED_METHODS: ReadonlySet<string> = new Set([
  'thread/start', 'thread/resume', 'thread/fork', 'thread/read', 'thread/list', 'thread/loaded/list',
  'thread/archive', 'thread/unarchive', 'thread/delete', 'thread/name/set', 'thread/compact/start',
  'thread/rollback', 'thread/shellCommand',
  'turn/start', 'turn/steer', 'turn/interrupt',
  'config/read', 'config/value/write', 'config/batchWrite',
  'model/list', 'modelProvider/list', 'permissionProfile/list', 'collaborationMode/list', 'experimentalFeature/list',
  'account/read', 'account/rateLimits/read', 'account/login/start', 'account/logout',
  'mcpServerStatus/list', 'config/mcpServer/reload', 'mcpServer/tool/call',
  'skills/list', 'skills/import', 'skills/config/write', 'hooks/list',
  'fs/readFile', 'fs/readDirectory',
  'fuzzyFileSearch/sessionStart', 'fuzzyFileSearch/sessionUpdate', 'fuzzyFileSearch/sessionStop',
  'command/exec', 'review/start', 'gitDiffToRemote',
  // Codic extensions answered by the in-process engine.
  'codic/providers/change',
  'codic/plugins/lookup',
  'codic/subagent/cancel', 'codic/checkpoint/list', 'codic/checkpoint/restore',
  'codic/thread/move',
])

export const isAllowedAppServerMethod = (method: unknown): method is string =>
  typeof method === 'string' && APP_SERVER_ALLOWED_METHODS.has(method)

/** Server-to-client requests the renderer can answer. `account/accessToken/read` is answered by main only. */
export const RENDERER_ANSWERABLE_SERVER_REQUESTS: ReadonlySet<string> = new Set([
  'item/commandExecution/requestApproval',
  'item/fileChange/requestApproval',
  'item/tool/requestUserInput',
])
