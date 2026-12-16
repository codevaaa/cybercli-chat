import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './Icon'
import './actionMenu.css'

export type MenuEntry = {
  label:string
  icon?:string
  glyph?:ReactNode
  hint?:string
  key?:string
  danger?:boolean
  separator?:boolean
  disabled?:boolean
  submenu?:boolean
  title?:string
  select():void
}

export function placeMenu(rect:Pick<DOMRect,'left'|'right'|'top'|'bottom'>, width:number, height:number, alignRight:boolean) {
  const x = alignRight ? rect.right - width : rect.left
  const y = rect.bottom + 5 + height > window.innerHeight && rect.top > height + 5 ? rect.top-height-5 : rect.bottom+5
  return {
    left: Math.max(6,Math.min(x,window.innerWidth-width-6)),
    top: Math.max(6,Math.min(y,window.innerHeight-height-6)),
  }
}

/** Outside the sidebar scroll container, inside the active shell's theme. */
export function ActionMenu({anchor,label,entries,close,back,alignRight=false}:{
  anchor:HTMLElement;label:string;entries:MenuEntry[];close():void;back?():void;alignRight?:boolean
}) {
  const menu = useRef<HTMLDivElement>(null)
  const dismiss = useRef(close)
  dismiss.current = close
  useLayoutEffect(()=>{
    const el = menu.current!
    const position = ()=>{
      if(!anchor.isConnected) {dismiss.current();return}
      const pos = placeMenu(anchor.getBoundingClientRect(),el.offsetWidth,el.offsetHeight,alignRight)
      el.style.left=pos.left+'px'
      el.style.top=pos.top+'px'
    }
    position()
    const buttons=Array.from(el.querySelectorAll<HTMLButtonElement>('button:enabled'))
    buttons[back ? 1 : 0]?.focus({preventScroll:true})
    const outside = (event:Event)=>{
      const target = event.target as Node
      if(!el.contains(target) && !anchor.contains(target)) dismiss.current()
    }
    const scroll = (event:Event)=>{ if(!el.contains(event.target as Node)) position() }
    const hide = ()=>dismiss.current()
    document.addEventListener('pointerdown',outside,true)
    document.addEventListener('focusin',outside,true)
    document.addEventListener('scroll',scroll,true)
    window.addEventListener('blur',hide)
    window.addEventListener('resize',position)
    window.addEventListener('hashchange',hide)
    return ()=>{
      document.removeEventListener('pointerdown',outside,true)
      document.removeEventListener('focusin',outside,true)
      document.removeEventListener('scroll',scroll,true)
      window.removeEventListener('blur',hide)
      window.removeEventListener('resize',position)
      window.removeEventListener('hashchange',hide)
    }
  },[anchor,label,alignRight])
  const keydown = (event:KeyboardEvent<HTMLDivElement>)=>{
    const {key}=event
    const el=menu.current!
    const buttons=Array.from(el.querySelectorAll<HTMLButtonElement>('button:enabled'))
    const index=buttons.findIndex(b=>b===document.activeElement)
    if(key==='Tab') {close();anchor.focus();return}
    if(key==='Enter' || key===' ') return
    if(event.ctrlKey || event.altKey || event.metaKey) return
    event.stopPropagation()
    event.preventDefault()
    if(key==='Escape' || key==='ArrowLeft'){
      if(back) back()
      else {close();anchor.focus()}
    } else if(key==='ArrowDown' || key==='ArrowUp'){
      buttons[(index+(key==='ArrowDown'?1:-1)+buttons.length)%buttons.length]?.focus()
    } else if(key==='Home') buttons[0]?.focus()
    else if(key==='End') buttons.at(-1)?.focus()
    else if(key==='ArrowRight' && buttons[index]?.hasAttribute('aria-haspopup')) buttons[index].click()
    else if(!event.repeat) buttons.find(b=>b.dataset.key===key.toLowerCase())?.click()
  }
  return createPortal(<div ref={menu} role="menu" aria-label={label} className="cx-popover cx-action-menu" onKeyDown={keydown}>
    {entries.map((entry,i)=><button type="button" key={entry.label+i} role="menuitem" tabIndex={-1}
      className={[entry.danger?'danger':'',entry.separator?'divided':''].join(' ')}
      aria-haspopup={entry.submenu?'menu':undefined} disabled={entry.disabled}
      data-key={entry.key?.toLowerCase()} title={entry.title} onClick={entry.select}>
      {entry.glyph ?? <Icon name={entry.icon ?? 'file'} size={16}/>}
      <span>{entry.label}</span>
      {(entry.key || entry.hint) && <kbd>{entry.hint ?? entry.key}</kbd>}
      {entry.submenu && <Icon name="forward" size={14}/>}
    </button>)}
  </div>,anchor.closest('.cx-shell') ?? document.body)
}
