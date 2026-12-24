import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

/**
 * Scrolls to the top whenever the path changes, so navigating to a new page
 * (e.g. from a footer link) does not land mid-scroll. Hash links are left
 * alone so in-page anchors still work.
 */
export default function ScrollToTop() {
  const { pathname, hash } = useLocation()

  useEffect(() => {
    if (hash) return
    // At once: the page's smooth scrolling is for links inside a page. A new page that arrives
    // half-way down and glides up to its own title reads as a mistake.
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
  }, [pathname, hash])

  return null
}
