import type { ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { Rail } from '../site/Rail'

/**
 * The page every console screen stands in: its title on the rail, its blocks under it.
 *
 * The measure lives here, so the frame never shifts from one screen to the next. `width` only
 * chooses how wide the BODY runs: 'full' for figures and lists, 'form' for reading and filling in.
 *
 * `actions` stands at the right end of the title. A thing that should stand ON the rail (the owl
 * on the overview) goes there too, with the negative margin `-mb-6 sm:-mb-7`.
 *
 * The head and the direct children of the body are the rows console.css moves when a screen
 * opens, so keep a page's blocks as direct children.
 */
export default function AppPage({
  title,
  description,
  actions,
  width = 'full',
  children,
}: {
  title: ReactNode
  description?: ReactNode
  /** Right-hand side of the header row: a status pill, a primary action. */
  actions?: ReactNode
  width?: 'full' | 'form'
  /** Has no effect any more: it asked for a dotted background that is gone. Leave it out. */
  ambient?: boolean
  children: ReactNode
}) {
  return (
    <div className="relative mx-auto w-full max-w-[1080px]">
      <header className="console-page-head relative">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div className="min-w-0 max-w-[60ch]">
            <h1 className="text-[clamp(1.75rem,1.4rem+1.4vw,2.5rem)] font-semibold leading-[1.06] tracking-[-0.032em]">{title}</h1>
            {description && <p className="mt-2.5 text-[17px] leading-relaxed text-foreground/75">{description}</p>}
          </div>
          {actions && <div className="shrink-0">{actions}</div>}
        </div>
        <div className="console-head-rail mt-6 sm:mt-7">
          <Rail height={12} className="w-auto" />
        </div>
      </header>

      {/* The gap under the rail belongs to this page, so the first block brings none of its own. */}
      <div
        className={cn(
          'console-page-body relative mt-10 [&>*:first-child]:mt-0',
          width === 'form' && 'max-w-3xl',
        )}
      >
        {children}
      </div>
    </div>
  )
}
