import { useEffect, useState } from 'react'

/** The room the corner button takes, measured up from the bottom edge of the window. */
const CORNER_PX = 96

/**
 * Whether the bottom-right corner of the window is free for the feedback button right now.
 *
 * Some parts of a page need their whole width: the scene on the home page's first screen, and
 * the six stops that travel across the window under it. A section says so with
 * data-keeps-corner, and while it covers that corner the button is not there. Everything else
 * on every page leaves it in place.
 *
 * The home page starts with such a section, so there the button starts hidden and an effect
 * brings it in: the first render is the same in the saved page and in the browser.
 */
export function useCornerStack(pathname: string): boolean {
  const [free, setFree] = useState(pathname !== '/')

  useEffect(() => {
    let frame = 0
    const measure = () => {
      frame = 0
      const kept = [...document.querySelectorAll<HTMLElement>('[data-keeps-corner]')].some((el) => {
        const r = el.getBoundingClientRect()
        return r.top < window.innerHeight && r.bottom > window.innerHeight - CORNER_PX
      })
      setFree(!kept)
    }
    const soon = () => {
      if (!frame) frame = window.requestAnimationFrame(measure)
    }
    // Once the page behind this address has drawn itself; a route can arrive after this effect.
    const first = window.setTimeout(measure, 60)
    window.addEventListener('scroll', soon, { passive: true })
    window.addEventListener('resize', soon)
    return () => {
      window.clearTimeout(first)
      if (frame) window.cancelAnimationFrame(frame)
      window.removeEventListener('scroll', soon)
      window.removeEventListener('resize', soon)
    }
  }, [pathname])

  return free
}
