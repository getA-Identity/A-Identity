import { useEffect, useRef, useState } from 'react'
import { cn } from '../../lib/utils'

/**
 * The stops of a long page, in one row under the header. It stays while you read and marks the
 * stop you are at. Every entry is a plain link to an id, so it works before any script does.
 *
 * Give each section the matching id. The distance the browser keeps from the top is in
 * index.css (.stops-nav), so a heading never lands under the two bars.
 */
export type PageStop = { id: string; label: string }

export default function StopsNav({ stops, label = 'On this page', className }: { stops: readonly PageStop[]; label?: string; className?: string }) {
  const [active, setActive] = useState(stops[0]?.id)
  const row = useRef<HTMLUListElement>(null)

  useEffect(() => {
    const els = stops.map((s) => document.getElementById(s.id)).filter((e): e is HTMLElement => !!e)
    if (!els.length) return
    let frame = 0
    const measure = () => {
      frame = 0
      const line = window.innerHeight * 0.34
      let now = els[0].id
      for (const el of els) if (el.getBoundingClientRect().top <= line) now = el.id
      // At the very end the last stop is the one on screen, however short it is.
      if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4) now = els[els.length - 1].id
      setActive(now)
    }
    const soon = () => {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    measure()
    window.addEventListener('scroll', soon, { passive: true })
    window.addEventListener('resize', soon)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', soon)
      window.removeEventListener('resize', soon)
    }
  }, [stops])

  // Keep the marked stop in sight when the row itself is wider than the window.
  useEffect(() => {
    const r = row.current
    const a = r?.querySelector<HTMLElement>('[aria-current]')
    if (r && a && r.scrollWidth > r.clientWidth) r.scrollTo({ left: a.offsetLeft - r.clientWidth / 2 + a.offsetWidth / 2, behavior: 'smooth' })
  }, [active])

  return (
    <nav aria-label={label} className={cn('stops-nav sticky top-[67px] z-40 border-b border-foreground/10 bg-background/90 backdrop-blur-xl print:hidden', className)}>
      <ul ref={row} className="no-scrollbar relative mx-auto flex max-w-[1224px] gap-1 overflow-x-auto px-3 sm:px-6">
        {stops.map((s) => (
          <li key={s.id} className="shrink-0">
            <a
              href={`#${s.id}`}
              aria-current={active === s.id ? 'location' : undefined}
              className={cn(
                'inline-flex min-h-[52px] items-center gap-2.5 rounded-lg px-3 text-[15px] transition-colors duration-150 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                active === s.id ? 'font-medium text-foreground' : 'text-foreground/70',
              )}
            >
              <span
                aria-hidden="true"
                className={cn('h-2.5 w-2.5 rounded-full border-2 transition-colors duration-150', active === s.id ? 'border-accent bg-accent dark:border-[#a884ff] dark:bg-[#a884ff]' : 'border-foreground/35')}
              />
              {s.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}
