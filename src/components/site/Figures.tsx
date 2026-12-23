import { type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { cn } from '../../lib/utils'

/**
 * A few numbers, standing on the rail. A number is only worth this much room when it is real,
 * so every figure carries what it counts and, if there is one, the place to check it.
 *
 * `value` null means "not read yet" and shows a quiet bar; a number that could not be read
 * should say so in words ("no answer"), never turn into a zero.
 */
export type Figure = { value: ReactNode | null; label: ReactNode; note?: ReactNode; href?: string; tone?: 'card' | 'ink' | 'accent' }

const COLS: Record<number, string> = { 1: '', 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3', 4: 'grid-cols-2 lg:grid-cols-4', 5: 'grid-cols-2 lg:grid-cols-5' }
const TONE = { card: 'bg-card text-foreground', ink: 'bg-ink text-cream', accent: 'bg-accent text-white' } as const

export function Figures({ items, className, label, size = 'default' }: { items: readonly Figure[]; className?: string; label?: string; size?: 'default' | 'sm' }) {
  return (
    <ul aria-label={label} className={cn('shelf', COLS[Math.min(5, items.length)], className)}>
      {items.map((f, i) => {
        const tone = f.tone ?? 'card'
        const inner = (
          <>
            <span className={cn('block font-semibold leading-none tracking-[-0.04em]', size === 'sm' ? 'text-[clamp(1.75rem,1.4rem+1.2vw,2.5rem)]' : 'text-[clamp(2.25rem,1.5rem+2.8vw,3.75rem)]')}>
              {f.value === null ? <span aria-label="Loading" className="block h-[0.8em] w-[2.2ch] animate-pulse rounded-lg bg-current opacity-15 motion-reduce:animate-none" /> : f.value}
            </span>
            <span className="mt-3 block text-[17px] font-medium leading-snug">{f.label}</span>
            {f.note && <span className={cn('mt-1 block text-[15px] leading-snug', tone === 'card' ? 'text-foreground/70' : 'opacity-80')}>{f.note}</span>}
          </>
        )
        const cls = cn('block h-full rounded-t-[24px] px-5 pb-6 pt-6 sm:px-7 sm:pb-7 sm:pt-7', TONE[tone])
        const press = 'transition-[filter] duration-150 hover:brightness-[0.97] focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring'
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
  )
}
