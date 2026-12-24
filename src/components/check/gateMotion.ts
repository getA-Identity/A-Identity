import { useEffect, type RefObject } from 'react'

const HEADER = 67
const lessMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Waits until the token has reached the window, about a second after the check began. Most checks
 * take longer than that, so most of the time this waits for nothing; it only keeps a very quick
 * answer from being on the gate before the thing it is about.
 */
export async function tokenIsIn(startedAt: number): Promise<void> {
  if (lessMotion()) return
  const left = 1100 - (performance.now() - startedAt)
  if (left > 0) await new Promise((r) => window.setTimeout(r, left))
}

/**
 * Keeps the thing to look at on screen: the gate while a check runs, then the first lines of the
 * answer. It scrolls only when they are out of sight, and never while nothing was asked.
 */
export function useKeepInView(phase: 'idle' | 'running' | 'answered', stage: RefObject<HTMLElement | null>, answer: RefObject<HTMLElement | null>, run: number, /** How much of the answer has to be on screen, in pixels: the floor's own air and one line of large words. */ lines = 150) {
  useEffect(() => {
    if (phase === 'idle') return
    const id = requestAnimationFrame(() => {
      const behavior = lessMotion() ? 'instant' : 'smooth'
      if (phase === 'running') {
        const g = stage.current?.querySelector('.gate')?.getBoundingClientRect()
        if (g && (g.top < HEADER || g.bottom > window.innerHeight)) {
          // Where the gate stands on the first screen anyway, the page goes back to its very top.
          const to = window.scrollY + g.top - HEADER - 12
          window.scrollTo({ top: to < 60 ? 0 : to, behavior })
        }
        return
      }
      const a = answer.current?.getBoundingClientRect()
      if (!a) return
      const under = a.top + Math.min(a.height, lines) - window.innerHeight
      if (under > 0) window.scrollBy({ top: under, behavior })
      else if (a.top < HEADER) window.scrollBy({ top: a.top - HEADER - 24, behavior })
    })
    return () => cancelAnimationFrame(id)
  }, [phase, run, stage, answer, lines])
}

/** The id of the large words of an answer. */
export const HEADING = 'the-answer'

/**
 * When the answer arrives and the keyboard has no place on the page, it gets one: the answer. A
 * visitor who is still in the field or on an example stays there, and one who came by a link to
 * an answer has not touched the page yet, so nothing is moved for them.
 */
export function useAnswerFocus(answered: boolean, run: number) {
  useEffect(() => {
    if (!answered || navigator.userActivation?.hasBeenActive === false) return
    const at = document.activeElement
    if (!at || at === document.body) document.getElementById(HEADING)?.focus({ preventScroll: true })
  }, [answered, run])
}

/** Closes the keyboard of a phone, so the gate is not behind it. With a real keyboard the field keeps the focus. */
export function closeKeyboard(id: string) {
  if (window.matchMedia('(pointer: coarse)').matches) document.getElementById(id)?.blur()
}
