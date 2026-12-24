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

/* On a phone the numbers stand two by two, so they can be compared at a glance. Of three, the first
   lies across both columns. */
const COLS: Record<number, string> = { 1: '', 2: 'grid-cols-2', 3: 'grid-cols-2 sm:grid-cols-3', 4: 'grid-cols-2 lg:grid-cols-4', 5: 'grid-cols-2 lg:grid-cols-5' }

const chars = (f: Figure) => (typeof f.value === 'string' || typeof f.value === 'number' ? String(f.value).length : 0)

/** The size of the numbers that share a row on a phone: one size for all of them, by the longest. */
const phoneSize = (longest: number) => (longest > 6 ? 'max-sm:text-title' : longest > 4 ? 'max-sm:text-section max-sm:leading-none' : '')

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
  const wideFirst = items.length === 3
  const longest = Math.max(0, ...items.slice(wideFirst ? 1 : 0).map(chars))
  // A sum in the thousands does not fit in half a phone: then every number keeps the full width.
  const pairs = items.length > 1 && longest <= 9
  return (
    <div className="relative">
      {/* The token goes by behind the blocks. Below 1024 px there is no room beside them, so only
          slices of it would show between two blocks: there the rail carries the numbers alone. */}
      {token && <Rolling from={from} className="rail-bleed absolute bottom-5 z-0 max-lg:hidden" />}
      <ul aria-label={label} className={cn('shelf', COLS[Math.min(5, items.length)], !pairs && 'max-sm:grid-cols-1', className)}>
        {items.map((f, i) => {
          const tone = f.tone ?? 'card'
          const half = pairs && !(wideFirst && i === 0)
          const inner = (
            <>
              <span className={cn('block font-semibold', size === 'sm' ? 'text-section leading-none' : 'text-figure', half && phoneSize(longest))}>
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
          const cls = cn('rise block h-full min-h-[140px] rounded-t-panel px-5 pb-6 pt-6 sm:min-h-[196px] sm:px-8 sm:pb-8 sm:pt-8', half && 'max-sm:px-4', BLOCK_TONE[tone])
          const press = 'block-hit hover:bg-row focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring'
          return (
            <li key={i} className={wideFirst && pairs ? 'max-sm:first:col-span-2' : undefined}>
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
