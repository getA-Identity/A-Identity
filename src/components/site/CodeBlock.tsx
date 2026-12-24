import { type ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { CopyButton } from './CopyButton'

/**
 * A command or a piece of code on an ink block, ready to copy. It keeps its own line breaks and
 * scrolls sideways inside itself, so a long line never widens the page. On a phone a long line
 * breaks instead, because an address that is cut at the edge cannot be compared before it is pasted.
 * The copied text is the same everywhere.
 */

/** On a phone a line may break only between words: "--" on one line and "transport" on the next
 *  cannot be read. A word longer than the block breaks where it has to. */
const words = (code: string) =>
  code.split(/(\s+)/).map((w, i) =>
    i % 2 || !w ? w : (
      <span key={i} className="max-sm:inline-block max-sm:max-w-full max-sm:[overflow-wrap:anywhere]">
        {w}
      </span>
    ),
  )

export function CodeBlock({ code, title, note, copyLabel = 'Copy', stands = false, className }: { code: string; title?: ReactNode; note?: ReactNode; copyLabel?: string; /** True when it stands on a rail: only its upper corners are round. */ stands?: boolean; className?: string }) {
  return (
    <figure className={cn('tone tone-ink min-w-0 overflow-hidden', stands ? 'rounded-t-panel' : 'rounded-panel', className)}>
      <figcaption className="flex items-start justify-between gap-4 pb-1 pl-6 pr-3 pt-3 sm:pl-8">
        <span className="min-w-0 pt-2.5">
          {title && <span className="block text-body font-semibold">{title}</span>}
          {note && <span className="mt-1 block text-small leading-snug text-foreground/80">{note}</span>}
        </span>
        <CopyButton value={code} label={copyLabel} what={typeof title === 'string' ? title : 'the code'} className="shrink-0 text-foreground/90 hover:bg-foreground/10 hover:text-foreground" />
      </figcaption>
      <pre tabIndex={0} aria-label={typeof title === 'string' ? title : 'Code'} className="overflow-x-auto max-sm:whitespace-pre-wrap px-6 pb-6 pt-3 font-mono text-small leading-[1.7] text-foreground/95 [scrollbar-color:rgba(242,242,238,0.3)_transparent] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#a884ff] sm:px-8 sm:pb-8">
        <code>{words(code)}</code>
      </pre>
    </figure>
  )
}
