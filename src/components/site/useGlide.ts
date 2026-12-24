import { useCallback, useEffect, useRef, type FocusEvent, type PointerEvent } from 'react'

/**
 * One highlight for a row of links, instead of one per link.
 *
 * It lies under the link you point at or have reached with the keyboard, and goes back to the
 * page you are on when you leave, so the eye follows a single thing. Coming from nothing it
 * appears in place; it only slides when it was already somewhere.
 *
 * `home` is anything that changes when the marked link does. The highlight is written straight
 * to the element: it follows the pointer, and React has nothing to decide about it.
 */
export function useGlide<T extends HTMLElement>(home: unknown) {
  const row = useRef<T>(null)
  const light = useRef<HTMLSpanElement>(null)

  const to = useCallback((el: Element | null | undefined) => {
    const l = light.current
    if (!l) return
    if (!(el instanceof HTMLElement)) {
      l.style.opacity = '0'
      return
    }
    const fresh = l.style.opacity !== '1'
    l.style.transitionProperty = fresh ? 'opacity' : ''
    l.style.width = `${el.offsetWidth}px`
    l.style.height = `${el.offsetHeight}px`
    l.style.transform = `translate(${el.offsetLeft}px, ${el.offsetTop}px)`
    if (fresh) void l.offsetWidth
    l.style.opacity = '1'
  }, [])

  const rest = useCallback(() => to(row.current?.querySelector('[aria-current]')), [to])

  useEffect(() => {
    rest()
    // The words change width when the real font arrives.
    let live = true
    void document.fonts?.ready.then(() => live && rest())
    window.addEventListener('resize', rest)
    return () => {
      live = false
      window.removeEventListener('resize', rest)
    }
  }, [home, rest])

  const link = (t: EventTarget) => (t instanceof Element ? t.closest('[data-glide]') : null)
  return {
    row,
    light,
    follow: {
      onPointerOver: (e: PointerEvent) => {
        if (e.pointerType !== 'touch') to(link(e.target) ?? row.current?.querySelector('[aria-current]'))
      },
      onPointerLeave: rest,
      onFocus: (e: FocusEvent) => {
        if (e.target.matches(':focus-visible')) to(link(e.target))
      },
      onBlur: rest,
    },
  }
}
