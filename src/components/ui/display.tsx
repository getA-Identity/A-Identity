import { Fragment, type CSSProperties, type ElementType, type ReactNode } from 'react'
import { cn } from '../../lib/utils'

/**
 * The heading scale: one family, real weights, and steps with real distance between them. The
 * sizes, their line heights and their tracking are the site's type tokens (@theme in index.css);
 * this file only says which heading takes which.
 */
const SIZES = {
  /** The page's own title, once per page. */
  display: 'text-display',
  /** Opens a floor. */
  section: 'text-section',
  /** Names a block or a group. */
  title: 'text-title',
  /** Names a row or a small part. */
  sub: 'text-sub',
} as const

/** A heading whose words stand up one after another when you reach it (site/Arrivals, frame.css). */
export function Words({ text }: { text: string }) {
  return (
    <>
      {text.split(' ').map((w, i) => (
        <Fragment key={i}>
          {i > 0 && ' '}
          <span>
            <span style={{ '--w': i } as CSSProperties}>{w}</span>
          </span>
        </Fragment>
      ))}
    </>
  )
}

export function DisplayHeading({
  children,
  size = 'section',
  as,
  className = '',
  id,
}: {
  children: ReactNode
  size?: keyof typeof SIZES
  /** Defaults to h1 for display and h2 for a floor, h3 below that. */
  as?: ElementType
  className?: string
  id?: string
}) {
  const Tag = (as ?? (size === 'display' ? 'h1' : size === 'section' ? 'h2' : 'h3')) as ElementType
  const rising = size === 'section' && typeof children === 'string'
  return (
    <Tag id={id} className={cn('font-semibold text-foreground [text-wrap:balance]', SIZES[size], rising && 'words', className)}>
      {rising ? <Words text={children} /> : children}
    </Tag>
  )
}

/** The small line above a heading: its category, never a sentence. */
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
    <p className={cn('inline-flex w-fit items-center gap-2 text-small font-medium text-accent', className)}>
      {Icon && <Icon size={17} strokeWidth={2} aria-hidden="true" />}
      {children}
    </p>
  )
}

/** The paragraph under a heading. Capped at a readable measure rather than the frame's width. */
export function Lede({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <p className={cn('max-w-[52ch] text-lead text-foreground/75 [text-wrap:pretty]', className)}>{children}</p>
}
