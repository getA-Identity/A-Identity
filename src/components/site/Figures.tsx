import { type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { cn } from '../../lib/utils'
import { Rolling } from './Rail'
import { RollingNumber } from './RollingNumber'
import { BLOCK_TONE } from './Shelf'

/**
 * A few numbers, standing on the rail. A number is only worth this much room when it is real,
 * so every figure carries what it counts and, if there is one, the place to check it.
 *
 * All blocks of a row are equally high. `value` null means "not read yet" and shows a quiet bar;
 * a number that could not be read should say so in words ("no answer"), never turn into a zero.
 */
export type Figure = { value: ReactNode | null; label: ReactNode; note?: ReactNode; href?: string; tone?: keyof typeof BLOCK_TONE }

const COLS: Record<number, string> = { 1: '', 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3', 4: 'grid-cols-2 lg:grid-cols-4', 5: 'grid-cols-2 lg:grid-cols-5' }

export function Figures({
  items,
  className,
  label,
  size = 'default',
  from,
  token = true,
}: {
  items: readonly Figure[]
  className?: string
  label?: string
  size?: 'default' | 'sm'
  from?: 'left' | 'right'
  token?: boolean
}) {
  return (
    <div className="relative">
      {/* The token goes by behind the blocks. Below 1024 px there is no room beside them, so only
          slices of it would show between two blocks: there the rail carries the numbers alone. */}
      {token && <Rolling from={from} className="rail-bleed absolute bottom-5 z-0 max-lg:hidden" />}
      <ul aria-label={label} className={cn('shelf', COLS[Math.min(5, items.length)], className)}>
        {items.map((f, i) => {
          const tone = f.tone ?? 'card'
          const inner = (
            <>
              <span className={cn('block font-semibold', size === 'sm' ? 'text-section leading-none' : 'text-figure')}>
                {f.value === null ? (
                  <span aria-label="Loading" className="block h-[0.8em] w-[2.2ch] animate-pulse rounded-lg bg-current opacity-15 motion-reduce:animate-none" />
                ) : typeof f.value === 'string' || typeof f.value === 'number' ? (
                  <RollingNumber value={f.value} />
                ) : (
                  f.value
                )}
              </span>
              <span className="mt-4 block text-body font-medium leading-snug">{f.label}</span>
              {f.note && <span className={cn('mt-1 block text-small leading-snug', tone === 'card' ? 'text-card-foreground/70' : 'opacity-85')}>{f.note}</span>}
            </>
          )
          const cls = cn('rise block h-full min-h-[196px] rounded-t-panel px-5 pb-7 pt-6 sm:px-8 sm:pb-8 sm:pt-8', BLOCK_TONE[tone])
          const press = 'block-hit hover:bg-row focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring'
          return (
            <li key={i}>
              {f.href?.startsWith('/') ? (
                <Link to={f.href} className={cn(cls, press)}>
                  {inner}
                </Link>
              ) : f.href ? (
                <a href={f.href} {...(f.href.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})} className={cn(cls, press)}>
                  {inner}
                </a>
              ) : (
                <div className={cls}>{inner}</div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
