import { type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { cn } from '../../lib/utils'
import { StandingObject } from './ObjectPicture'
import { type ObjectName } from './objects'
import { Rolling } from './Rail'

/**
 * A shelf: blocks standing on the rail, in place of a grid of floating cards.
 *
 * The blocks of one row are equally high and equally wide, so a row reads as one thing; what
 * tells them apart is their colour and their picture. Every row stands on its own length of
 * rail, and each rail runs to both edges of the window. The token of the page rolls along
 * behind the blocks. A shelf at the foot of a floor goes into a Band with `stand`, so the rail
 * is the line between this floor and the next.
 */
const COLS = { 1: '', 2: 'md:grid-cols-2', 3: 'md:grid-cols-2 lg:grid-cols-3', 4: 'sm:grid-cols-2 lg:grid-cols-4' } as const

export function Shelf({
  children,
  cols = 3,
  className,
  label,
  from,
  token = true,
}: {
  children: ReactNode
  cols?: keyof typeof COLS
  className?: string
  label?: string
  /** The side the token comes from. */
  from?: 'left' | 'right'
  token?: boolean
}) {
  return (
    <div className="relative">
      {/* In one column the blocks fill the window and only a slice of the token would show. */}
      {token && <Rolling from={from} className="rail-bleed absolute bottom-5 z-0 max-md:hidden" />}
      <ul aria-label={label} className={cn('shelf', COLS[cols], className)}>
        {children}
      </ul>
    </div>
  )
}

/** A block stands on a ground of its own, so whatever lies in it takes the right colours by itself. */
export const BLOCK_TONE = {
  ink: 'tone tone-ink',
  card: 'bg-card text-card-foreground',
  accent: 'tone tone-violet',
  lilac: 'tone tone-lilac',
  sand: 'tone tone-sand',
} as const

const HEIGHT = { auto: '', low: 'min-h-[240px]', mid: 'min-h-[320px]', tall: 'min-h-[420px]' } as const

/** One block on a shelf. With `to` or `href` the whole block is the link. */
export function Block({
  tone = 'ink',
  height = 'mid',
  title,
  text,
  above,
  object,
  picture,
  to,
  href,
  more,
  children,
  className,
}: {
  tone?: keyof typeof BLOCK_TONE
  height?: keyof typeof HEIGHT
  title?: ReactNode
  text?: ReactNode
  /** A short line over the title. */
  above?: ReactNode
  /** One of the six object pictures, standing at the foot of the block. Ink blocks only. */
  object?: ObjectName
  /** A picture of the page's own in that place, where it is not one of the six. */
  picture?: ReactNode
  to?: string
  href?: string
  /** The words of the link, for a block that is one. */
  more?: string
  children?: ReactNode
  className?: string
}) {
  const pic = picture ?? (object && <StandingObject name={object} size={0.56} decorative sizes="(min-width: 1024px) 720px, 150vw" />)
  const quiet = tone === 'card' ? 'text-card-foreground/75' : 'opacity-85'
  const inner = (
    <>
      <div className="relative z-10 flex flex-1 flex-col px-6 pt-6 sm:px-8 sm:pt-8">
        {above && <div className={cn('mb-3 text-small', quiet)}>{above}</div>}
        {title && <h3 className="max-w-[20ch] text-title font-semibold">{title}</h3>}
        {text && <p className={cn('mt-3 max-w-[38ch] text-body leading-snug', quiet)}>{text}</p>}
        {children && <div className="mt-5">{children}</div>}
        {!pic && <div className="min-h-7 flex-1" />}
        {more && (
          <span className={cn('inline-flex items-center gap-2 text-base font-medium', pic ? 'mt-4' : 'pb-6 sm:pb-8')}>
            {more}
            {href ? <ArrowUpRight size={17} aria-hidden="true" /> : <ArrowRight size={17} aria-hidden="true" className="transition-transform duration-200 ease-[var(--ease-enter)] group-hover:translate-x-1 motion-reduce:transition-none" />}
          </span>
        )}
      </div>
      {pic && <span className="block-pic mt-auto block pt-8">{pic}</span>}
    </>
  )
  const link = Boolean(to || href)
  const cls = cn(
    'rise group flex h-full w-full flex-col overflow-hidden rounded-t-panel',
    BLOCK_TONE[tone],
    HEIGHT[height],
    link && 'block-hit focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring',
    link && 'hover:bg-row',
    className,
  )
  return (
    <li>
      {to ? (
        <Link to={to} className={cls}>
          {inner}
        </Link>
      ) : href ? (
        <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>
          {inner}
        </a>
      ) : (
        <div className={cls}>{inner}</div>
      )}
    </li>
  )
}
