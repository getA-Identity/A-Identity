import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

/**
 * Brings the element named in the address (/faq#what-does-it-cost, /privacy#terms) into view.
 * A full page load does this by itself. A navigation inside the app does not, and ScrollToTop
 * leaves every address with a hash alone, so a page that is linked by section calls this.
 */
export function useHashScroll() {
  const { hash } = useLocation()

  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView()
  }, [hash])
}
