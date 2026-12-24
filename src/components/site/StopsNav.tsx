import { useEffect, useRef, useState } from 'react'
import StopsRow from './StopsRow'
import { useBarStops, type PageStop } from './barStops'
import { cn } from '../../lib/utils'

/**
 * The stops of a long page, in one row under its title. Every entry is a plain link to an id,
 * so it works before any script does.
 *
 * The row stays where it is in the page. When you scroll past it the bar at the top opens a
 * second floor with the same stops, so there is one thing at the top of the window and not two.
 *
 * Give each section the matching id. The distance the browser keeps from the top is in
 * index.css (.stops-nav), so a heading never lands under the bar.
 */
export type { PageStop }

export default function StopsNav({ stops, label = 'On this page', className }: { stops: readonly PageStop[]; label?: string; className?: string }) {
  const [active, setActive] = useState(stops[0]?.id)
  const place = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const els = stops.map((s) => document.getElementById(s.id)).filter((e): e is HTMLElement => !!e)
    let frame = 0
    const measure = () => {
      frame = 0
      if (els.length) {
        const line = window.innerHeight * 0.34
        let now = els[0].id
        for (const el of els) if (el.getBoundingClientRect().top <= line) now = el.id
        // At the very end the last stop is the one on screen, however short it is.
        if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4) now = els[els.length - 1].id
        setActive(now)
        if (useBarStops.getState().active !== now) useBarStops.setState({ active: now })
      }
      const gone = (place.current?.getBoundingClientRect().bottom ?? 1) < 62
      if (useBarStops.getState().shown !== gone) useBarStops.setState({ shown: gone })
    }
    const soon = () => {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    useBarStops.setState({ stops, label })
    measure()
    window.addEventListener('scroll', soon, { passive: true })
    window.addEventListener('resize', soon)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', soon)
      window.removeEventListener('resize', soon)
      // The bar keeps the words while its second floor closes.
      useBarStops.setState({ shown: false })
    }
  }, [stops, label])

  return (
    <div ref={place} className={cn('stops-nav print:hidden', className)}>
      <StopsRow stops={stops} label={label} active={active} className="mx-auto max-w-[calc(var(--frame)+2*var(--gutter))] px-[calc(var(--gutter)-14px)] pb-2 pt-7" />
    </div>
  )
}
