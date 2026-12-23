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
export function useKeepInView(phase: 'idle' | 'running' | 'answered', gate: RefObject<HTMLElement | null>, answer: RefObject<HTMLElement | null>, run: number, /** How much of the answer has to be on screen, in pixels. */ lines = 220) {
  useEffect(() => {
    if (phase === 'idle') return
    const id = requestAnimationFrame(() => {
      const behavior = lessMotion() ? 'instant' : 'smooth'
      if (phase === 'running') {
        const g = gate.current?.getBoundingClientRect()
        if (g && (g.top < HEADER || g.bottom > window.innerHeight)) window.scrollBy({ top: g.top - HEADER - 12, behavior })
        return
      }
      const a = answer.current?.getBoundingClientRect()
      if (!a) return
      const under = a.top + Math.min(a.height, lines) - window.innerHeight
      if (under > 0) window.scrollBy({ top: under, behavior })
      else if (a.top < HEADER) window.scrollBy({ top: a.top - HEADER - 24, behavior })
    })
    return () => cancelAnimationFrame(id)
  }, [phase, run, gate, answer, lines])
}
