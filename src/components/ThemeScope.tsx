import type { ReactNode } from 'react'

/**
 * The ground a whole page stands on. The colours themselves are set on <html> (lib/moods.ts), so
 * this only says that the page is painted with them: without it a page inherits the fixed ink of
 * `body`, which cannot be read in a dark mood.
 */
export default function ThemeScope({
  children,
  className = '',
  surface = 'background',
  as: Tag = 'div',
  style,
}: {
  children: ReactNode
  /** Extra classes for the wrapper, e.g. layout. */
  className?: string
  /**
   * Which base surface this page sits on. `background` is the page tint (cream -> near
   * black); `card` is the raised white sheet the long-form pages use, which stays a step
   * lighter than the page in dark mode too.
   */
  surface?: 'background' | 'card'
  /** Element to render, for pages whose root is a `<main>`. */
  as?: 'div' | 'main'
  style?: React.CSSProperties
}) {
  const bg = surface === 'card' ? 'bg-card' : 'bg-background'
  return (
    <Tag className={`${bg} text-foreground ${className}`} style={style}>
      {children}
    </Tag>
  )
}
