import type { ReactNode } from 'react'
import { DUR, EASE_ENTER } from '../../lib/motion'
import { cn } from '../../lib/utils'

/**
 * Vertical rhythm, in one place.
 *
 * Every landing section had been choosing its own padding and its own max-width, which is
 * why the page read as a list rather than as a document: sections that are equally spaced
 * and equally wide are sections with no relationship to each other. Space is the cheapest
 * hierarchy there is, and it only works if something owns it.
 *
 * `size` is the whole point. A section that carries the page gets `lg` and the room to
 * breathe; a section that supports one gets `default`. Two values, deliberately, because a
 * scale with five steps is a scale nobody uses consistently.
 */
const PAD = {
  default: 'py-16 sm:py-24',
  lg: 'py-20 sm:py-32',
  /** For a section that sits directly under another with no surface change. */
  tight: 'py-10 sm:py-16',
} as const

const WIDTH = {
  default: 'max-w-[1160px]',
  /** Long-form reading measure. */
  prose: 'max-w-[760px]',
  wide: 'max-w-[1280px]',
} as const

export const reveal = {
  initial: { opacity: 0, y: 24 },
  whileInView: { opacity: 1, y: 0 },
  viewport: { once: true, margin: '-80px' },
  transition: { duration: DUR.block, ease: EASE_ENTER },
}

/** Staggered version, for a heading block whose parts should arrive in order. */
export const revealAt = (i: number) => ({
  ...reveal,
  transition: { ...reveal.transition, delay: i * 0.08 },
})

export function SectionShell({
  children,
  id,
  size = 'default',
  width = 'default',
  surface = 'background',
  className = '',
  innerClassName = '',
}: {
  children: ReactNode
  id?: string
  size?: keyof typeof PAD
  width?: keyof typeof WIDTH
  /** `card` lifts a section off the page, which is how a run of sections gets punctuated. */
  surface?: 'background' | 'card'
  className?: string
  innerClassName?: string
}) {
  return (
    <section
      id={id}
      className={cn(
        'relative w-full overflow-hidden px-5 text-foreground sm:px-8',
        surface === 'card' ? 'bg-card' : 'bg-background',
        PAD[size],
        className,
      )}
    >
      <div className={cn('relative mx-auto', WIDTH[width], innerClassName)}>{children}</div>
    </section>
  )
}
