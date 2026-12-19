import { useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import './popup.css'

const items = (popup: HTMLElement) => Array.from(popup.querySelectorAll<HTMLElement>(
  ':is([role=menuitem],[role=option]):not([aria-disabled=true])',
))

/** A trigger and its sibling popup share a focus boundary, including in split panes. */
export function usePopup(open: boolean, close: () => void, placement: 'above' | 'above-end' | 'below-end') {
  const ref = useRef<HTMLDivElement>(null)
  const dismiss = useRef(close)
  dismiss.current = close
  const last = useRef(false)

  useLayoutEffect(() => {
    if (!open) return
    const root = ref.current!
    const trigger = root.querySelector<HTMLButtonElement>(':scope > button[aria-haspopup]')!
    const popup = root.querySelector<HTMLElement>(':scope > .cx-popover')!
    popup.classList.add('cx-anchored-popup')
    // Keep the theme and DOM order while escaping scrolling/overflow containers.
    if (popup.showPopover) {
      popup.popover = 'manual'
      popup.showPopover()
    }
    function position() {
      const rect = trigger.getBoundingClientRect()
      const above = rect.top - 14
      const below = window.innerHeight - rect.bottom - 14
      const height = Math.min(popup.scrollHeight + 2, 440)
      const up = placement === 'below-end'
        ? below < height && above > below
        : above >= height || above >= below
      popup.style.setProperty('--popup-room', Math.max(0, up ? above : below) + 'px')
      const left = placement === 'above' ? rect.left : rect.right - popup.offsetWidth
      popup.style.left = Math.max(8, Math.min(left, window.innerWidth - popup.offsetWidth - 8)) + 'px'
      popup.style.top = (up ? rect.top - popup.offsetHeight - 6 : rect.bottom + 6) + 'px'
    }
    position()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(position) : null
    observer?.observe(popup)
    observer?.observe(trigger)
    const choices = items(popup)
    const start = last.current ? choices.at(-1) : choices.find(el => el.getAttribute('aria-selected') === 'true')
    last.current = false
    const initial = popup.querySelector('input') ?? start ?? choices[0]
    initial?.focus({ preventScroll: true })
    initial?.scrollIntoView?.({ block: 'nearest' })
    const outside = (event: Event) => {
      if (!root.contains(event.target as Node)) dismiss.current()
    }
    const scroll = (event: Event) => {
      if (!popup.contains(event.target as Node)) position()
    }
    const hide = () => dismiss.current()
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    document.addEventListener('scroll', scroll, true)
    window.addEventListener('resize', position)
    window.addEventListener('blur', hide)
    window.addEventListener('hashchange', hide)
    return () => {
      observer?.disconnect()
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
      document.removeEventListener('scroll', scroll, true)
      window.removeEventListener('resize', position)
      window.removeEventListener('blur', hide)
      window.removeEventListener('hashchange', hide)
      if (popup.popover && popup.isConnected) popup.hidePopover()
    }
  }, [open, placement])

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return
    const trigger = event.currentTarget.querySelector<HTMLButtonElement>(':scope > button[aria-haspopup]')!
    const target = event.target as HTMLElement
    const key = event.key
    const arrow = key === 'ArrowDown' || key === 'ArrowUp'
    if (!open) {
      if (arrow && target === trigger) {
        event.preventDefault()
        last.current = key === 'ArrowUp'
        trigger.click()
      }
      return
    }
    if (key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
      trigger.focus({ preventScroll: true })
      return
    }
    if (target.matches('input,textarea,[role=radio]')) return
    const popup = event.currentTarget.querySelector<HTMLElement>(':scope > .cx-popover')!
    const choices = items(popup)
    const current = choices.indexOf(target)
    if (current >= 0 && (key === 'Enter' || key === ' ')) {
      event.preventDefault()
      target.click()
    } else if (arrow || key === 'Home' || key === 'End') {
      event.preventDefault()
      const index = key === 'Home' ? 0 : key === 'End' ? -1 :
        key === 'ArrowDown' ? (current + 1) % choices.length : Math.max(current, 0) - 1
      choices.at(index)?.focus()
    }
  }
  return { ref, onKeyDown }
}
