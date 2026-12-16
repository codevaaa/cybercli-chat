import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Dialog } from '../dialogs/Dialog'
import { Icon } from '../Icon'

type Point = { x: number; y: number }
const percent = (value: number) => Math.round(Math.max(0, Math.min(100, value)))

export function BrowserAttachment({src, onRemove, onComment}: {
  src: string
  onRemove?(): void
  onComment(text: string): void
}) {
  const [open, setOpen] = useState(false)
  const [point, setPoint] = useState<Point | null>(null)
  const [note, setNote] = useState('')
  const close = () => { setOpen(false); setPoint(null); setNote('') }
  const position = point ? `${point.x}% from left, ${point.y}% from top` : ''
  return <>
    <div className="cx-browser-attachment">
      <button type="button" className="cx-preview-button" aria-label="Review browser screenshot" onClick={()=>setOpen(true)}>
        <img alt="Browser screenshot" src={src}/>
      </button>
      <div>Browser screenshot<small>Only the captured area will be shared when you send.</small>
        <button type="button" className="cx-link" onClick={()=>setOpen(true)}>Preview and comment</button>
      </div>
      <button type="button" className="cx-link" aria-label="Remove browser screenshot" onClick={onRemove}><Icon name="close"/></button>
    </div>
    {open && createPortal(<Dialog title="Review browser screenshot" onClose={close} wide>
      <p className="cx-muted">Click a spot or use the arrow keys to place a pin. Your comment and its position will appear in the draft.</p>
      <button type="button" data-autofocus className="cx-preview-canvas" aria-label="Place comment pin"
        onClick={e=>{
          const rect = e.currentTarget.getBoundingClientRect()
          setPoint(e.detail ? { x:percent((e.clientX-rect.left)*100/rect.width), y:percent((e.clientY-rect.top)*100/rect.height) } : point ?? {x:50,y:50})
        }}
        onKeyDown={e=>{
          if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)) return
          e.preventDefault()
          e.stopPropagation()
          const step = e.shiftKey ? 10 : 1
          setPoint({
            x:percent((point?.x ?? 50) + (e.key==='ArrowLeft' ? -step : e.key==='ArrowRight' ? step : 0)),
            y:percent((point?.y ?? 50) + (e.key==='ArrowUp' ? -step : e.key==='ArrowDown' ? step : 0))
          })
        }}>
        <img src={src} alt="Captured viewport" draggable={false}/>
        {point && <span style={{left:point.x+'%',top:point.y+'%'}}/>}
      </button>
      <p role="status" className="cx-muted">{position || 'Whole screenshot'}</p>
      <textarea className="cx-input cx-preview-note" aria-label="Screenshot comment" value={note} maxLength={2000}
        placeholder="What should change here?" onChange={e=>setNote(e.target.value)}/>
      <div className="cx-actions cx-modal-actions">
        {point && <button className="cx-link" type="button" onClick={()=>setPoint(null)}>Clear pin</button>}
        <button className="cx-button" type="button" onClick={close}>Cancel</button>
        <button className="cx-button primary" type="button" disabled={!note.trim()} onClick={()=>{
          onComment(`[Browser screenshot${position ? ' · '+position : ''}] ${note.trim()}`)
          close()
        }}>Add to draft</button>
      </div>
    </Dialog>, document.body)}
  </>
}
