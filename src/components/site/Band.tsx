import { type CSSProperties, type ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { DisplayHeading, Lede } from '../ui/display'

/**
 * One floor of a page.
 *
 * A page is a stack of floors: each has one ground colour, the same room above and below, and
 * its content on the same twelve columns as every other floor of every other page. The ground is
 * chosen for what the floor does and not for variety: cream and white are for reading, lilac is
 * where something is checked, ink is where the records are, violet is where something is built or
 * decided, sand is the company and its ideas. Everything inside takes its colours from the
 * ground (styles/frame.css), so a button is right on all of them.
 */
export type Tone = 'cream' | 'white' | 'lilac' | 'sand' | 'violet' | 'ink'

export function Band({
  children,
  tone = 'cream',
  id,
  label,
  size = 'default',
  stand = false,
  as: Tag = 'section',
  className,
  innerClassName,
}: {
  children: ReactNode
  tone?: Tone
  id?: string
  /** Names the floor for a screen reader when its heading is not inside it. */
  label?: string
  size?: 'default' | 'tight' | 'flush'
  /** The floor ends in a row of blocks (Shelf, Figures) that stand on the rail at its foot. */
  stand?: boolean
  as?: 'section' | 'div' | 'article'
  className?: string
  innerClassName?: string
}) {
  return (
    <Tag
      id={id}
      aria-label={label}
      className={cn('band tone', `tone-${tone}`, size === 'tight' && 'band-tight', size === 'flush' && 'band-flush', stand && 'band-stand', className)}
    >
      <div className={cn('frame relative', innerClassName)}>{children}</div>
    </Tag>
  )
}

/** The heading of a floor: title and one sentence on the left, something small at the right edge. */
export function BandHead({
  title,
  lede,
  aside,
  size = 'section',
  as,
  id,
  className,
}: {
  title: ReactNode
  lede?: ReactNode
  /** A switch, a link or a tag that belongs to the whole floor. */
  aside?: ReactNode
  size?: 'section' | 'title'
  as?: 'h2' | 'h3'
  id?: string
  className?: string
}) {
  return (
    <div className={cn('band-head grid-12 items-end !gap-y-6', className)}>
      <div className={aside ? 'lg:col-span-8' : 'lg:col-span-9'}>
        <DisplayHeading size={size} as={as} id={id}>
          {title}
        </DisplayHeading>
        {lede && <Lede className="mt-4">{lede}</Lede>}
      </div>
      {aside && <div className="lg:col-span-4 lg:justify-self-end">{aside}</div>}
    </div>
  )
}

/**
 * Heading on columns 1 to 4, content on columns 5 to 12. The one two-column layout for things
 * that are read: questions, lists, records, terms. The heading stays in view while its list
 * goes by.
 */
export function Split({
  title,
  lede,
  aside,
  children,
  as,
  id,
  still = false,
  className,
}: {
  title?: ReactNode
  lede?: ReactNode
  aside?: ReactNode
  children: ReactNode
  as?: 'h2' | 'h3'
  id?: string
  /** The heading scrolls away with its content instead of staying in view. */
  still?: boolean
  className?: string
}) {
  return (
    <div className={cn('grid-12', className)}>
      <div className="lg:col-span-4">
        <div className={cn(!still && 'split-stay')}>
          {title && (
            <DisplayHeading as={as} id={id} className="lg:text-[2.5rem]">
              {title}
            </DisplayHeading>
          )}
          {lede && <p className="mt-4 max-w-[34ch] text-body text-foreground/75">{lede}</p>}
          {aside && <div className="mt-6">{aside}</div>}
        </div>
      </div>
      <div className="min-w-0 lg:col-span-8">{children}</div>
    </div>
  )
}

/** Gives a list item its place in the order of arrival. */
export const nth = (i: number): CSSProperties => ({ ['--i' as string]: i })
