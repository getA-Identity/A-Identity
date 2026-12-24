import { useEffect, useRef, type RefObject } from 'react'

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([tabindex="-1"]), textarea:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'

/**
 * Keeps the keyboard inside a window while it is open.
 *
 * On opening, the focus goes to `first` (or to the first thing in the panel that can take it),
 * Tab and Shift+Tab go round inside the panel, Escape calls `onClose`, and on closing the focus
 * goes back to what had it before. The page behind does not scroll meanwhile.
 *
 * `back` takes the focus on closing instead of what had it before: Safari gives a pressed button
 * no focus, so there the opener has to be named. `free` lets Tab go for as long as another
 * window, a wallet's own, lies over this one.
 *
 *   const panel = useRef<HTMLDivElement>(null)
 *   useFocusTrap(open, panel, { onClose })
 *   <div ref={panel} role="dialog" aria-modal="true" tabIndex={-1}>
 */
export function useFocusTrap(
  open: boolean,
  panel: RefObject<HTMLElement | null>,
  {
    onClose,
    first,
    back,
    free = false,
    lockScroll = true,
  }: {
    onClose?: () => void
    /** What takes the focus on opening. */
    first?: RefObject<HTMLElement | null>
    /** What takes it on closing. */
    back?: RefObject<HTMLElement | null>
    free?: boolean
    lockScroll?: boolean
  } = {},
) {
  // Read through a ref, so a new onClose on every render does not close and open the trap again
  // and send the focus to the page behind.
  const close = useRef(onClose)
  const loose = useRef(free)
  useEffect(() => {
    close.current = onClose
    loose.current = free
  }, [onClose, free])

  useEffect(() => {
    if (!open) return
    const before = back?.current ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
    const stops = () => [...(panel.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])].filter((n) => n.offsetParent !== null || n === document.activeElement)
    ;(first?.current ?? stops()[0] ?? panel.current)?.focus({ preventScroll: true })

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return
        close.current?.()
        return
      }
      if (e.key !== 'Tab' || loose.current || !panel.current) return
      const all = stops()
      if (all.length === 0) {
        e.preventDefault()
        return
      }
      const at = document.activeElement
      const outside = !panel.current.contains(at) || at === panel.current
      const end = e.shiftKey ? all[0] : all[all.length - 1]
      if (outside || at === end) {
        e.preventDefault()
        ;(e.shiftKey ? all[all.length - 1] : all[0]).focus()
      }
    }
    document.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    if (lockScroll) document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      if (lockScroll) document.body.style.overflow = overflow
      if (before?.isConnected) before.focus({ preventScroll: true })
    }
    // `panel`, `first` and `back` are refs: they stay the same object for the life of the window.
  }, [open, panel, first, back, lockScroll])
}
