import { type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { cn } from '../../lib/utils'
import { ObjectPicture } from './ObjectPicture'
import { type ObjectName } from './objects'

/**
 * A shelf: blocks standing on the rail, in place of a grid of floating cards.
 *
 * The blocks are aligned at their feet, so different heights read as a skyline and not as a
 * mistake. Every row of the grid stands on its own length of rail, and each rail runs to both
 * edges of the window. The section around it must clip sideways overflow (SectionShell and
 * PageStage do; elsewhere add overflow-x-clip).
 */
const COLS = { 1: '', 2: 'md:grid-cols-2', 3: 'md:grid-cols-2 lg:grid-cols-3', 4: 'sm:grid-cols-2 lg:grid-cols-4' } as const

export function Shelf({ children, cols = 3, className, label }: { children: ReactNode; cols?: keyof typeof COLS; className?: string; label?: string }) {
  return (
    <ul aria-label={label} className={cn('shelf', COLS[cols], className)}>
      {children}
    </ul>
  )
}

const TONE = {
  ink: 'bg-ink text-cream',
  card: 'bg-card text-foreground',
  accent: 'bg-accent text-white',
  sand: 'bg-sand text-ink',
} as const

const HEIGHT = { auto: '', low: 'min-h-[260px]', mid: 'min-h-[330px]', tall: 'min-h-[400px]' } as const

/** One block on a shelf. With `to` or `href` the whole block is the link. */
export function Block({
  tone = 'ink',
  height = 'mid',
  title,
  text,
  above,
  object,
  to,
  href,
  more,
  children,
  className,
}: {
  tone?: keyof typeof TONE
  height?: keyof typeof HEIGHT
  title?: ReactNode
  text?: ReactNode
  /** A short line over the title. */
  above?: ReactNode
  /** One of the six object pictures, standing at the foot of the block. Ink blocks only. */
  object?: ObjectName
  to?: string
  href?: string
  /** The words of the link, for a block that is one. */
  more?: string
  children?: ReactNode
  className?: string
}) {
  // A sand block keeps its pale ground in the dark theme, so its text cannot follow the theme.
  const quiet = tone === 'ink' || tone === 'accent' ? 'opacity-80' : tone === 'sand' ? 'text-ink/80' : 'text-foreground/75'
  const inner = (
    <>
      <div className="relative z-10 flex flex-1 flex-col px-7 pt-7 sm:px-8 sm:pt-8">
        {above && <div className={cn('mb-3 text-[15px]', quiet)}>{above}</div>}
        {title && <h3 className="max-w-[20ch] text-[clamp(1.375rem,1.2rem+0.6vw,1.75rem)] font-semibold leading-[1.12] tracking-[-0.024em]">{title}</h3>}
        {text && <p className={cn('mt-3 max-w-[38ch] text-[17px] leading-snug', quiet)}>{text}</p>}
        {children && <div className="mt-5">{children}</div>}
        {!object && <div className="min-h-7 flex-1" />}
        {more && (
          <span className={cn('inline-flex items-center gap-2 text-base font-medium', object ? 'mt-4' : 'pb-7 sm:pb-8')}>
            {more}
            {href ? <ArrowUpRight size={17} aria-hidden="true" /> : <ArrowRight size={17} aria-hidden="true" className="transition-transform duration-200 ease-[var(--ease-enter)] group-hover:translate-x-1 motion-reduce:transition-none" />}
          </span>
        )}
      </div>
      {object && <ObjectPicture name={object} decorative sizes="(min-width: 1024px) 420px, 92vw" className="mx-[-13%] mb-[-9%] mt-[-6%] w-[126%] max-w-none" />}
    </>
  )
  const cls = cn('group flex h-full w-full flex-col overflow-hidden rounded-t-[30px]', TONE[tone], HEIGHT[height], (to || href) && 'transition-[background-color] duration-150 focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring', (to || href) && tone === 'ink' && 'hover:bg-[#213549]', className)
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
