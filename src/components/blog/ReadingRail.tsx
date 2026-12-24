import { useEffect, useRef, useState } from 'react'
import { cn } from '../../lib/utils'
import { Coin } from '../site/Rail'
import { useReducedMotion } from '../../lib/motion'

/**
 * The headings of an article as stops on an upright rail beside it. The token rests at the stop
 * you are reading and rolls on to the next one as its heading comes up the page.
 *
 * It is moved by the reader's own scrolling and by nothing else. Every stop is a plain link, so
 * the list works before the script does. For someone who asked for less motion the token goes
 * from stop to stop without rolling.
 */
export type Stop = { id: string; label: string }

export function ReadingRail({ stops, label, className }: { stops: readonly Stop[]; label: string; className?: string }) {
  const list = useRef<HTMLOListElement>(null)
  const token = useRef<HTMLSpanElement>(null)
  const reduced = useReducedMotion() ?? false
  const [active, setActive] = useState(0)

  useEffect(() => {
    let frame = 0
    const place = () => {
      frame = 0
      const ol = list.current
      const t = token.current
      if (!ol || !t || !ol.offsetParent) return
      const top = ol.getBoundingClientRect().top
      const dots = Array.from(ol.querySelectorAll<HTMLElement>('[data-dot]')).map((d) => {
        const b = d.getBoundingClientRect()
        return b.top + b.height / 2 - top
      })
      const line = window.innerHeight * 0.3
      const tops = stops.map((s) => (document.getElementById(s.id)?.getBoundingClientRect().top ?? Infinity) - line)
      let now = 0
      tops.forEach((y, i) => {
        if (y <= 0) now = i
      })
      // The token rests at a stop while you read it and rolls on just before the next heading.
      const left = tops[now + 1]
      const run = Math.min(left - tops[now], window.innerHeight * 0.35)
      const part = !reduced && tops[now] <= 0 && Number.isFinite(run) && run > 0 ? Math.min(1, Math.max(0, 1 - left / run)) : 0
      const y = dots[now] + ((dots[now + 1] ?? dots[now]) - dots[now]) * part
      const r = t.offsetHeight / 2
      t.style.transform = `translate3d(0,${(y - r).toFixed(1)}px,0)`
      ;(t.firstElementChild as HTMLElement).style.transform = reduced ? '' : `rotate(${((y - dots[0]) / r).toFixed(3)}rad)`
      setActive(part > 0.5 ? now + 1 : now)
    }
    const soon = () => {
      if (!frame) frame = requestAnimationFrame(place)
    }
    place()
    window.addEventListener('scroll', soon, { passive: true })
    window.addEventListener('resize', soon)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', soon)
      window.removeEventListener('resize', soon)
    }
  }, [stops, reduced])

  return (
    <nav aria-label={label} className={className}>
      <ol ref={list} className="reading-rail">
        {stops.map((s, i) => (
          <li key={s.id} className="relative">
            <a
              href={`#${s.id}`}
              aria-current={i === active ? 'location' : undefined}
              className={cn(
                'flex min-h-11 items-center rounded-lg py-2 pl-[52px] pr-2 text-small leading-snug transition-colors duration-150 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
                i === active ? 'font-medium text-foreground' : 'text-foreground/75',
              )}
            >
              <span aria-hidden="true" data-dot className="reading-rail-dot" />
              {s.label}
            </a>
          </li>
        ))}
        <li aria-hidden="true" role="presentation" className="pointer-events-none">
          <span ref={token} className="reading-rail-token">
            <span className="block h-full w-full">
              <Coin size={40} eager className="h-full w-full" />
            </span>
          </span>
        </li>
      </ol>
    </nav>
  )
}
