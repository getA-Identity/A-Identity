import { useEffect, useState } from 'react'
import { ArrowUp } from 'lucide-react'
import { ride } from '../../lib/motion'

/**
 * Back to top, bottom right, one place above the feedback button.
 *
 * Appears only after real scrolling: a page you can see the top of does not need a button to
 * reach it.
 */
export default function ScrollTopButton() {
  const [show, setShow] = useState(false)

  useEffect(() => {
    const onScroll = () => setShow(window.scrollY > 700)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  if (!show) return null
  return (
    <button
      type="button"
      aria-label="Back to top"
      onClick={() => window.scrollTo({ top: 0, behavior: ride() })}
      className="fixed right-6 z-30 grid h-11 w-11 place-items-center rounded-full bg-card text-foreground/80 shadow-lg transition-colors duration-150 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring print:hidden"
      style={{ bottom: 'calc(5.5rem + env(safe-area-inset-bottom, 0px))' }}
    >
      <ArrowUp size={18} aria-hidden="true" />
    </button>
  )
}
