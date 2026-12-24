import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { cn } from '../../lib/utils'

/**
 * A link that goes on from here: to another screen, or out to an explorer in a new tab. The
 * pressable area is as tall as a finger; the line it stands on stays as it is.
 */
export default function TextLink({ to, href, children, className, title }: { to?: string; href?: string; children: ReactNode; className?: string; title?: string }) {
  const cls = cn(
    'group/link relative inline-flex min-h-8 items-center gap-1.5 rounded-md after:absolute after:inset-x-0 after:-inset-y-1.5 text-small font-medium text-accent underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
    className,
  )
  if (href)
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={cls} title={title}>
        {children}
        <ArrowUpRight size={16} aria-hidden="true" className="shrink-0 transition-transform duration-200 ease-[var(--ease-enter)] group-hover/link:-translate-y-0.5 group-hover/link:translate-x-0.5 motion-reduce:transition-none" />
      </a>
    )
  return (
    <Link to={to ?? '/app'} className={cls} title={title}>
      {children}
      <ArrowRight size={16} aria-hidden="true" className="shrink-0 transition-transform duration-200 ease-[var(--ease-enter)] group-hover/link:translate-x-[3px] motion-reduce:transition-none" />
    </Link>
  )
}
