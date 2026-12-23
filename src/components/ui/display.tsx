import type { ElementType, ReactNode } from 'react'
import { cn } from '../../lib/utils'

/**
 * The heading scale: one family, real weights, three sizes with real distance between them.
 *
 * The sizes are fluid rather than breakpoint-stepped, so a heading is proportionate at every
 * width instead of snapping between two wrong sizes. Tracking tightens as size grows, which
 * is what large type needs and small type does not. The home page's headline has its own,
 * larger step because it is the only one that shares a screen with the scene.
 */
const SIZES = {
  /** Once per page: the page's own title. */
  display: 'text-[clamp(2.375rem,1.55rem+3.3vw,4rem)] leading-[1.02] tracking-[-0.035em]',
  /** Opens a section. */
  section: 'text-[clamp(1.875rem,1.35rem+2.1vw,3rem)] leading-[1.06] tracking-[-0.03em]',
  /** Inside a section, above a group. */
  sub: 'text-[clamp(1.25rem,1.14rem+0.5vw,1.625rem)] leading-[1.2] tracking-[-0.018em]',
} as const

export function DisplayHeading({
  children,
  size = 'section',
  as,
  className = '',
  id,
}: {
  children: ReactNode
  size?: keyof typeof SIZES
  /** Defaults to h1 for display and h2 otherwise. Set it when the outline needs something else. */
  as?: ElementType
  className?: string
  id?: string
}) {
  const Tag = (as ?? (size === 'display' ? 'h1' : size === 'section' ? 'h2' : 'h3')) as ElementType
  return (
    <Tag
      id={id}
      className={cn('font-semibold text-foreground', SIZES[size], className)}
      style={{ fontFamily: 'var(--font-heading)', textWrap: 'balance' }}
    >
      {children}
    </Tag>
  )
}

/**
 * The small label above a heading. Carries the section's category, never a sentence: if it
 * needs a verb it belongs in the heading. Plain words in the accent colour; the old version
 * was a bordered capsule in capitals, which gave every section a second button-shaped thing.
 */
export function Eyebrow({
  icon: Icon,
  children,
  className = '',
}: {
  /** A lucide icon component. Optional: a label with no natural icon stays text-only. */
  icon?: ElementType
  children: ReactNode
  className?: string
}) {
  return (
    <p className={cn('inline-flex w-fit items-center gap-2 text-[15px] font-medium text-accent dark:text-[#b79cff]', className)}>
      {Icon && <Icon size={17} strokeWidth={2} aria-hidden="true" />}
      {children}
    </p>
  )
}

/**
 * The paragraph under a heading. Capped at a readable measure rather than the container
 * width, because a lede that runs the full page is a lede nobody finishes.
 */
export function Lede({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <p className={cn('max-w-[52ch] text-[clamp(1.0625rem,1rem+0.35vw,1.25rem)] leading-[1.55] text-foreground/75 [text-wrap:pretty]', className)}>
      {children}
    </p>
  )
}
