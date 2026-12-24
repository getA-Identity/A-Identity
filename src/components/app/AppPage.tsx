import { useContext, useLayoutEffect, type ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { type Tone } from '../site/Band'
import { Rail } from '../site/Rail'
import { ConsoleTone } from './consoleTone'

/**
 * The page every console screen stands in: a coloured head with the title, standing on the
 * rail, and the blocks under it.
 *
 * The frame lives here (.console-frame in console.css), so the left edge, the right edge and the
 * rail are in the same place on every screen. The head runs up behind the top bar, and its ground
 * says what the screen is for, with the same meaning as on the public site: lilac where something
 * is checked or watched, ink for records, violet where you decide, sand for things about you.
 *
 * `width` only chooses how wide the BODY runs: 'full' for figures and lists, 'form' for reading
 * and filling in (columns 1 to 8).
 *
 * `actions` stands at the right end of the head. A thing that should stand ON the rail (the owl
 * on the overview) goes into `prop`.
 *
 * The head and the direct children of the body are the rows console.css moves when a screen
 * opens, so keep a page's blocks as direct children. The body puts one distance between them.
 */
export default function AppPage({
  title,
  description,
  actions,
  prop,
  tone = 'lilac',
  width = 'full',
  children,
}: {
  title: ReactNode
  description?: ReactNode
  /** Right-hand side of the head: a status, a primary action. */
  actions?: ReactNode
  /** One thing standing on the rail at the right end. */
  prop?: ReactNode
  tone?: Tone
  width?: 'full' | 'form'
  children: ReactNode
}) {
  // Before the first paint, so the bar never shows dark words on a dark head.
  const tell = useContext(ConsoleTone)
  useLayoutEffect(() => tell(tone), [tell, tone])

  return (
    <div className="relative w-full">
      <header className={cn('console-page-head tone', `tone-${tone}`)}>
        <div className="console-frame">
          <div className={cn('console-head-in', prop && 'console-head-has-prop')}>
            <div className="console-head-words">
              <h1 className="text-section font-semibold [text-wrap:balance]">{title}</h1>
              {description && <div className="mt-3 max-w-[62ch] text-body text-foreground/80 [text-wrap:pretty]">{description}</div>}
            </div>
            {actions && <div className="console-head-act">{actions}</div>}
            {prop && <div className="console-head-prop">{prop}</div>}
          </div>
        </div>
        <Rail height={16} className="relative z-[1]" />
      </header>

      {/* The room under the rail belongs to this page, so the first block brings none of its own. */}
      <div className={cn('console-page-body console-frame', width === 'form' && 'console-page-form')}>{children}</div>
    </div>
  )
}
