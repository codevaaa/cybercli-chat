import { useEffect, useState } from 'react'
import { useDesktopSettings } from '../settingsClient'
import type { ProviderStatusSummary } from '../../../shared/providerStatus'

/** Shows an explicit notice when the model gateway reports a problem. Hidden when providers look fine or status is unknown. */
export function useProviderStatus(): ProviderStatusSummary | null {
  const [status, setStatus] = useState<ProviderStatusSummary | null>(null)
  const seconds=Number(useDesktopSettings()['provider-health-seconds']??300)
  useEffect(() => {
    const bridge = window.codic?.account
    if (!bridge?.getProviderStatus) return
    let active = true
    const load = () => { bridge.getProviderStatus().then((s) => { if (active) setStatus(s) }).catch(() => undefined) }
    load()
    const timer = seconds ? setInterval(load, seconds*1000) : undefined
    return () => { active = false; clearInterval(timer) }
  }, [seconds])
  return status
}

export function ProviderStatusBanner({model}:{model?:string|null}) {
  const status = useProviderStatus()
  if (!status || (status.autoOnly && model && model !== "auto") || (status.level !== 'degraded' && status.level !== 'down')) return null
  return (
    <div className="cx-notice" role="status" data-level={status.level}>
      {status.message}{' '}
      <button type="button" className="cx-link" onClick={() => void window.codic.app.openWebsite('/status')}>Status page</button>
    </div>
  )
}
