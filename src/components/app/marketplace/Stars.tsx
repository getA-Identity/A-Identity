import { Star } from 'lucide-react'
import { cn } from '../../../lib/utils'

/**
 * What the people who hired this agent said. Five stars filled to the average, with the
 * number, its scale and how many it rests on. Ratings of an agent run to 10; the reviews of one
 * hired service run to 5. An agent nobody rated shows words and no
 * stars: a row of empty ones reads as a bad mark.
 */
export function Stars({ avg, count, outOf = 10, size = 15, className }: { avg: number | null; count: number; outOf?: 5 | 10; size?: number; className?: string }) {
  if (avg == null) return <span className={cn('text-[15px]', className)}>No ratings yet</span>
  const five = Array.from({ length: 5 }, (_, i) => <Star key={i} size={size} fill="currentColor" strokeWidth={0} className="shrink-0" />)
  return (
    <span role="img" aria-label={`Rated ${avg.toFixed(1)} out of ${outOf} from ${count} rating${count === 1 ? '' : 's'}`} className={cn('inline-flex items-center gap-2 text-[15px]', className)}>
      <span aria-hidden="true" className="relative inline-flex shrink-0">
        <span className="flex gap-0.5 opacity-25">{five}</span>
        <span className="absolute inset-y-0 left-0 overflow-hidden" style={{ width: `${Math.max(0, Math.min(1, avg / outOf)) * 100}%` }}>
          <span className="flex w-max gap-0.5">{five}</span>
        </span>
      </span>
      <span aria-hidden="true" className="tabular-nums">
        {avg.toFixed(1)} of {outOf} ({count})
      </span>
    </span>
  )
}
