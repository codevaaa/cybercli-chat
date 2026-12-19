import { describe, it, expect } from 'vitest'
import { reportText, supportFields } from './supportReport'
import type { CodicDiagnostics } from '../../../shared/contracts'

const privateText = 'secret-token-1234 C:/Users/private/work'
const data: CodicDiagnostics = {
  version: '0.2.9', platform: 'win32', processes: [{ name: privateText, pid: 51234, type:'Tab', cpuPercent:0, memoryMb:20 }],
  processCount: 3, memoryMb: 20.7, terminals: 1, recording: true,
  workspace: { running: 1, queued:2, slots:6, positions:[2], children:1, failures:0 },
  samples: [null, 30, 40, 32].map(privateMb => ({time: 1255678, processes:1, privateMb, children:1, terminals:0, queued:0, failures:0})),
}

describe('support report', () => {
  it('only selects basic service fields initially and supports removing all', () => {
    const fields = supportFields(data, 'connected')
    expect(JSON.parse(reportText(fields))).toEqual({version:'0.2.9', platform:'win32', agentService:'connected'})
    expect(reportText(fields.map(field => ({...field, selected:false})))).toBe('{}')
  })
  it('keeps paths, process ids and timestamps out even with every option selected', () => {
    const text = reportText(supportFields(data,'failed').map(field => ({...field, selected:true})))
    expect(JSON.parse(text)).toEqual({ version:'0.2.9', platform:'win32', agentService:'failed', processCount:3, workingSetMb:21,
      activeCommands:1, waitingCommands:2, launchErrors:0, terminals:1, peakPrivateMb:40 })
  })
  it('drops injected text and invalid measurements instead of stringifying them', () => {
    const broken = { ...data, version:privateText, platform:privateText, terminals:-1, memoryMb:NaN,
      workspace:{...data.workspace, running:privateText as unknown as number}, samples:[] }
    expect(supportFields(broken, privateText as 'failed').map(f => f.key)).toEqual(['processCount','waitingCommands','launchErrors'])
  })
})
