import { useEffect, useSyncExternalStore, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { FIRST, SECOND, draw, moodOf, readMood, readNext, settle, subscribe, wear, type Mood, type Point } from '../lib/moods'
import { driven } from '../lib/motion'
import { canMove, move } from '../lib/travel'

/**
 * The colours of the site, for the few parts that have to know them (the logo, the button that
 * changes them). Everything else is painted by styles/moods.css and never asks.
 */
export function useTheme() {
  const mood = useSyncExternalStore(subscribe, readMood, () => FIRST)
  const next = useSyncExternalStore(subscribe, readNext, () => SECOND)
  return { mood, next, theme: moodOf(mood).dark ? ('dark' as const) : ('light' as const) }
}

/**
 * Puts another mood on. With a point the new colour opens from there over the whole page, like
 * the gate's window; without one, with reduced motion, or where the browser cannot do it, the
 * page simply has the new colour.
 */
export function putMood(mood: Mood, from?: Point) {
  if (mood === readMood()) return
  if (!from || !canMove()) {
    wear(mood)
    return
  }
  const root = document.documentElement
  const reach = Math.hypot(Math.max(from.x, window.innerWidth - from.x), Math.max(from.y, window.innerHeight - from.y))
  root.style.setProperty('--mx', `${from.x}px`)
  root.style.setProperty('--my', `${from.y}px`)
  root.style.setProperty('--mr', `${Math.ceil(reach)}px`)
  move('mood', () => wear(mood, flushSync))
}

/** The middle of the thing that was pressed. */
export const middleOf = (el: Element): Point => {
  const r = el.getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const { mood } = useTheme()

  // The first offer is drawn after the page is here: the saved page shows a fixed one.
  useEffect(() => {
    settle()
    if (!driven()) draw()
  }, [])

  // The browser's own bar takes the colour of the page. On the public pages it takes the colour the
  // page starts with (site/useStrip.ts).
  useEffect(() => {
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', moodOf(mood).paper)
  }, [mood])

  return children
}
