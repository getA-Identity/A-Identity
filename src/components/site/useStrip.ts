import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { moodOf } from '../../lib/moods'
import { useTheme } from '../ThemeProvider'

const paint = (colour: string) => document.querySelector('meta[name="theme-color"]')?.setAttribute('content', colour)

/** The first floor of the page: a ground that starts at its very top and is as wide as the glass. */
const firstFloor = () =>
  [...document.querySelectorAll<HTMLElement>('#page .tone')].find(
    (e) => e.getBoundingClientRect().top + window.scrollY < 8 && e.offsetWidth >= document.documentElement.clientWidth,
  )

/**
 * The strip a phone draws above a page, with the clock in it, takes the colour the page starts with,
 * so its first floor reaches the top edge of the glass. A page that starts on paper keeps the paper.
 *
 * The colour is read from the page and not written down here, so it is right in every mood. It is
 * read twice: a page whose file was still on its way stands a moment later.
 */
export function useStrip() {
  const { pathname } = useLocation()
  const { mood } = useTheme()
  useEffect(() => {
    const paper = moodOf(mood).paper
    const read = () => {
      const floor = firstFloor()
      paint(floor ? getComputedStyle(floor).backgroundColor : paper)
    }
    const soon = requestAnimationFrame(read)
    const later = window.setTimeout(read, 600)
    return () => {
      cancelAnimationFrame(soon)
      window.clearTimeout(later)
      paint(paper)
    }
  }, [pathname, mood])
}
