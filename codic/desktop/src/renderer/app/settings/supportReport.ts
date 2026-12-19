import type { AppServerConnectionState, CodicDiagnostics } from '../../../shared/contracts'

type Field = { key: string; label: string; value: string | number; selected: boolean }

// Build from primitives. Diagnostics also carries process names, PIDs and timestamps.
export function supportFields(data: CodicDiagnostics, state: AppServerConnectionState): Field[] {
  const fields: Field[] = []
  const choice = (key: string, label: string, value: string, allowed: RegExp) => {
    if (typeof value === 'string' && allowed.test(value)) fields.push({ key, label, value, selected: true })
  }
  const count = (key: string, label: string, value: number) => {
    if (Number.isSafeInteger(value) && value >= 0) fields.push({ key, label, value, selected: false })
  }
  choice('version', 'Codic version', data.version, /^\d{1,6}\.\d{1,6}\.\d{1,6}$/)
  choice('platform', 'Platform', data.platform, /^(win32|darwin|linux)$/)
  choice('agentService', 'Agent service', state, /^(unavailable|connecting|connected|disconnected|failed)$/)
  count('processCount', 'App processes', data.processCount)
  if (Number.isFinite(data.memoryMb)) count('workingSetMb', 'Working set (MB)', Math.round(data.memoryMb))
  count('activeCommands', 'Active commands', data.workspace.running)
  count('waitingCommands', 'Waiting commands', data.workspace.queued)
  count('launchErrors', 'Launch errors', data.workspace.failures)
  count('terminals', 'Open terminals', data.terminals)
  const memory = data.samples.map(row => row.privateMb).filter((mb): mb is number =>
    typeof mb === 'number' && Number.isSafeInteger(mb) && mb >= 0)
  if (memory.length) count('peakPrivateMb', 'Peak recorded private memory (MB)', Math.max(...memory))
  return fields
}

export function reportText(fields: Field[]) {
  return JSON.stringify(Object.fromEntries(fields.filter(field => field.selected).map(({key, value}) => [key, value])), null, 2)
}
