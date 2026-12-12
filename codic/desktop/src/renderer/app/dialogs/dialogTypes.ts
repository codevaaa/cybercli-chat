import type { ProjectAction } from './dialogLogic'
export type DialogRequest =
  | { type: 'deleteThread'; threadId: string }
  | { type: 'unpinThread'; threadId: string }
  | { type: 'stopAndArchive'; threadId: string }
  | { type: 'summarize'; threadId: string }
  | { type: 'linkPr'; threadId: string }
  | { type: 'filePicker' }
  | { type: 'projectSearch' }
  | { type: 'downloads' }
  | { type: 'action'; cwd: string; editing?: ProjectAction | null }
  | { type: 'icon'; cwd: string }
  | { type: 'schedule'; cwd: string }
  | { type: 'gitCommit'; cwd: string }
  | { type: 'gitBranch'; cwd: string }
