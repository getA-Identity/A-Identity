import { useEffect } from 'react'
import { type PageStop } from './barStops'
import { useGlide } from './useGlide'
import { ride } from '../../lib/motion'
import { cn } from '../../lib/utils'

/**
 * The stops of a long page in one row, with one highlight that slides to the stop you are at.
 * It is drawn twice, by the page under its title and by the bar once that row has scrolled away;
 * only one of the two is ever on screen.
 */
export default function StopsRow({ stops, label, active, className }: { stops: readonly PageStop[]; label: string; active?: string; className?: string }) {
  const { row, light, follow } = useGlide<HTMLUListElement, HTMLLIElement>(active)

  // Keep the marked stop in sight when the row itself is wider than its place.
  useEffect(() => {
    const r = row.current
    const a = r?.querySelector<HTMLElement>('[aria-current]')
    if (r && a && r.scrollWidth > r.clientWidth) r.scrollTo({ left: a.offsetLeft - r.clientWidth / 2 + a.offsetWidth / 2, behavior: ride() })
  }, [active, row])

  return (
    <nav aria-label={label}>
      <ul ref={row} className={cn('stops-row no-scrollbar relative flex overflow-x-auto', className)} {...follow}>
        <li ref={light} aria-hidden="true" className="glide" />
        {stops.map((s) => (
          <li key={s.id} className="shrink-0">
            <a
              href={`#${s.id}`}
              data-glide
              aria-current={active === s.id ? 'location' : undefined}
              className={cn(
                'relative inline-flex min-h-[38px] items-center rounded-full pointer-coarse:min-h-11 px-3.5 text-small transition-colors duration-150 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                active === s.id ? 'text-foreground' : 'text-foreground/70',
              )}
            >
              {s.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}
