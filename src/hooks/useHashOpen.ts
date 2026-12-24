import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

/**
 * Like useHashScroll, for a page whose rows stand inside lines that open (Fold): the element
 * named in the address is brought into view, and every closed line around it is opened first,
 * so a link from a report to one row lands on that row and not on a closed line above it.
 *
 * The line opens over about a third of a second where the browser can do that smoothly, and
 * the row is only in its place when that is over. So the page goes there twice: at once, and
 * once more when the line has opened.
 */
export function useHashOpen() {
  const { hash } = useLocation()

  useEffect(() => {
    if (!hash) return
    const target = document.getElementById(decodeURIComponent(hash.slice(1)))
    if (!target) return
    let inLine = false
    for (let el: Element | null = target; el; el = el.parentElement) {
      if (el instanceof HTMLDetailsElement) {
        el.open = true
        inLine = true
      }
    }
    target.scrollIntoView()
    if (!inLine) return
    const id = window.setTimeout(() => target.scrollIntoView(), 380)
    return () => window.clearTimeout(id)
  }, [hash])
}
