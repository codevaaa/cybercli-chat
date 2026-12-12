// Text and behaviour for confirmation dialogs. Kept as data so the copy is reviewed in one place and unit-tested.
export type ConfirmId = 'deleteThread' | 'deleteWorktree' | 'stopAndArchive' | 'unpinThread' | 'restoreDefaults' | 'fullAccess' | 'summarize' | 'closeTerminal' | 'removeProject'
export interface ConfirmSpec { title: string; body: string; confirmLabel: string; cancelLabel: string; danger: boolean }
export const CONFIRM_SPECS: Record<ConfirmId, ConfirmSpec> = {
  deleteThread: { title: 'Delete this chat?', body: 'The chat and its history are removed from this device. This cannot be undone.', confirmLabel: 'Delete chat', cancelLabel: 'Cancel', danger: true },
  deleteWorktree: { title: 'Delete the worktree too?', body: 'This chat runs in its own Git worktree. Delete the worktree folder as well, or keep the files on disk.', confirmLabel: 'Delete worktree', cancelLabel: 'Keep worktree', danger: true },
  stopAndArchive: { title: 'Stop and archive?', body: 'Codic is still working in this chat. Stopping interrupts the current turn before the chat is archived.', confirmLabel: 'Stop and archive', cancelLabel: 'Keep working', danger: false },
  unpinThread: { title: 'Unpin this chat?', body: 'The chat returns to its project list and loses its place at the top.', confirmLabel: 'Unpin', cancelLabel: 'Cancel', danger: false },
  restoreDefaults: { title: 'Restore default settings?', body: 'Every setting on this page returns to its default value. Your chats and projects are not affected.', confirmLabel: 'Restore defaults', cancelLabel: 'Cancel', danger: true },
  fullAccess: { title: 'Confirm full access', body: 'Codic will be able to change any file, run any terminal command and reach the internet without asking first. Only use this in projects you trust.', confirmLabel: 'Confirm full access', cancelLabel: 'Cancel', danger: true },
  summarize: { title: 'Summarize into a new chat?', body: 'Codic starts a new chat in the same project and asks the agent to continue from a short summary of this one. It uses your credits like any other message.', confirmLabel: 'Summarize', cancelLabel: 'Cancel', danger: false },
  closeTerminal: { title: 'Close this terminal?', body: 'A command is still running. Closing the terminal ends it.', confirmLabel: 'Close terminal', cancelLabel: 'Keep open', danger: true },
  removeProject: { title: 'Remove this project?', body: 'Codic removes this project from your Projects list. The folder and its files stay on your computer, and you can open it again anytime.', confirmLabel: 'Remove project', cancelLabel: 'Cancel', danger: true },
}
