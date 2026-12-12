import { useEffect, useState } from 'react'
import type { CodicDownloadCatalog } from '../../../shared/contracts'
import { downloadRows } from '../account/accountModel'
import { Dialog } from './Dialog'
export function DownloadsDialog({ onClose }: { onClose(): void }) {
  const [catalog, setCatalog] = useState<CodicDownloadCatalog | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { window.codic.account.listDownloads().then(setCatalog).catch((e) => setError(e instanceof Error ? e.message : 'The download list is unavailable.')) }, [])
  const rows = catalog ? downloadRows(catalog, window.codic.app.getPlatform()) : []
  return (
    <Dialog title="Downloads" onClose={onClose}>
      {!catalog && !error && <p className="cx-muted" role="status">Loading...</p>}
      <ul className="cx-result-list">
        {rows.map((r) => (
          <li key={r.platform} className="cx-download-row">
            <span className="cx-download-name">{r.platform}{r.current ? ' (this computer)' : ''}</span>
            <span className="cx-muted">{r.available ? `${r.version ?? ''} ${r.sizeLabel}`.trim() : 'Not published yet'}</span>
          </li>
        ))}
      </ul>
      {error && <p className="cx-error" role="alert">{error}</p>}
      <div className="cx-actions cx-modal-actions">
        <button type="button" className="cx-button" onClick={() => void window.codic.app.openWebsite('/downloads/codic')}>Open download page</button>
        <button type="button" className="cx-button" onClick={onClose}>Close</button>
      </div>
    </Dialog>
  )
}
