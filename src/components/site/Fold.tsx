import { type ReactNode } from 'react'
import { cn } from '../../lib/utils'

/**
 * A line that opens. For questions, for the long version of something, for a list only a few
 * readers want.
 *
 * It is the browser's own <details>, so the words are in the page before anyone opens it (for
 * a search, a printer, a machine reading the page), a link to an id inside it can open it, and
 * it works without scripts. Where the browser can, it opens smoothly (index.css, .fold).
 */
export function Folds({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('border-t border-border', className)}>{children}</div>
}

export function Fold({
  title,
  aside,
  children,
  id,
  open,
  onToggle,
  size = 'default',
  className,
}: {
  title: ReactNode
  /** A short fact at the end of the line: a count, a date, a price. */
  aside?: ReactNode
  children: ReactNode
  id?: string
  open?: boolean
  onToggle?: (open: boolean) => void
  size?: 'default' | 'sm'
  className?: string
}) {
  return (
    <details id={id} open={open} onToggle={onToggle ? (e) => onToggle(e.currentTarget.open) : undefined} className={cn('fold border-b border-border', className)}>
      <summary className={cn('group/line flex cursor-pointer list-none items-center gap-4 rounded-lg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&::-webkit-details-marker]:hidden', size === 'sm' ? 'min-h-[60px] py-3' : 'min-h-[84px] py-5')}>
        <span className={cn('min-w-0 flex-1 font-medium leading-snug', size === 'sm' ? 'text-body' : 'text-sub')}>{title}</span>
        {aside && <span className="shrink-0 text-small text-foreground/70">{aside}</span>}
        <span aria-hidden="true" className={cn('relative grid shrink-0 place-items-center rounded-full bg-row transition-colors duration-200 group-hover/line:bg-accent group-hover/line:text-white', size === 'sm' ? 'h-9 w-9' : 'h-11 w-11')}>
          <span className="absolute h-[2px] w-3.5 rounded bg-current" />
          <span className="fold-bar absolute h-3.5 w-[2px] rounded bg-current transition-[rotate] duration-300 ease-[var(--ease-enter)] motion-reduce:transition-none" />
        </span>
      </summary>
      <div className={cn('max-w-[68ch] pr-10 text-body text-foreground/80', size === 'sm' ? 'pb-6 pt-1' : 'pb-8 pt-1')}>{children}</div>
    </details>
  )
}
