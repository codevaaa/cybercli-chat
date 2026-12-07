// Seam for the home screen's "Start without a project" option. The scratch working directory is
// resolved in main (window.codic.workspace.startScratch); swap this module to change that source.
import type { WorkspaceInfo } from '../../../shared/contracts'

export async function startWithoutProject(): Promise<WorkspaceInfo> {
  return window.codic.workspace.startScratch()
}

/** A scratch workspace is recognised by this reserved name, used to label the home subtitle. */
export const SCRATCH_PROJECT_NAME = 'Scratchpad'
export const isScratchWorkspace = (info: { name: string } | null | undefined): boolean => info?.name === SCRATCH_PROJECT_NAME
