import { useEffect } from 'react'
import { driven } from '../../lib/motion'

/**
 * Things arrive once, when you reach them.
 *
 * A block, a row or a heading that carries .rise, .words or .draw-line and lies below the window is
 * told to wait, and plays its arrival in full the first time it comes into view (frame.css). It
 * is not tied to the scroll wheel: something that stops half way because you stopped reading
 * looks broken.
 *
 * The page itself is complete without this. What is in the window when a page opens is simply
 * there, and nothing waits in the saved page, without scripts, for a visitor who asked for less
 * motion, or for a machine that reads the page. One watcher serves every page and the console.
 */
const WHAT = '.rise, .words, .draw-line'

export default function Arrivals() {
  useEffect(() => {
    if (driven() || !('IntersectionObserver' in window)) return
    const still = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (still.matches) return
    const seen = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue
          const el = e.target as HTMLElement
          seen.unobserve(el)
          el.removeAttribute('data-wait')
          el.setAttribute('data-in', '')
        }
      },
      { rootMargin: '0px 0px -7% 0px' },
    )
    const take = (el: Element) => {
      if (el.hasAttribute('data-wait') || el.hasAttribute('data-in')) return
      const r = el.getBoundingClientRect()
      if (r.top < window.innerHeight * 0.94) return
      el.setAttribute('data-wait', '')
      seen.observe(el)
    }
    const look = (n: Node) => {
      if (!(n instanceof Element)) return
      if (n.matches(WHAT)) take(n)
      n.querySelectorAll(WHAT).forEach(take)
    }
    look(document.body)
    const added = new MutationObserver((records) => {
      for (const r of records) r.addedNodes.forEach(look)
    })
    added.observe(document.body, { childList: true, subtree: true })
    // Before printing everything is there.
    const all = () => document.querySelectorAll('[data-wait]').forEach((el) => el.removeAttribute('data-wait'))
    window.addEventListener('beforeprint', all)
    return () => {
      seen.disconnect()
      added.disconnect()
      window.removeEventListener('beforeprint', all)
      all()
    }
  }, [])
  return null
}
