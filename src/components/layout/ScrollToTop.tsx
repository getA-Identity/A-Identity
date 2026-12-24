import { useEffect, useLayoutEffect, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'

/** How far down each page of this visit was, by the key of its place in the browser's history. */
const places = new Map<string, number>()

/**
 * Where a page starts. A new page starts at its top, and the keyboard and a screen reader start
 * at its title. With the browser's own back and forward the visitor returns to where they were.
 * A link with an anchor is left to useHashScroll.
 */
export default function ScrollToTop() {
  const { pathname, hash, key } = useLocation()
  const how = useNavigationType()
  const shown = useRef(pathname)
  const at = useRef(key)

  // Before the new page is painted, so that it is never seen half-way down.
  useLayoutEffect(() => {
    at.current = key
    if (shown.current === pathname) return
    shown.current = pathname
    if (hash) return
    // At once: the page's smooth scrolling is for links inside a page. A new page that arrives
    // half-way down and glides up to its own title reads as a mistake.
    window.scrollTo({ top: how === 'POP' ? (places.get(key) ?? 0) : 0, left: 0, behavior: 'instant' })
    if (how === 'POP') return
    const title = document.querySelector<HTMLElement>('#page h1')
    if (!title) return
    title.tabIndex = -1
    title.focus({ preventScroll: true })
  }, [pathname, hash, key, how])

  useEffect(() => {
    const keep = () => places.set(at.current, window.scrollY)
    window.addEventListener('scroll', keep, { passive: true })
    return () => window.removeEventListener('scroll', keep)
  }, [])

  return null
}
