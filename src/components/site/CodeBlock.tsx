import { type ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { CopyButton } from './CopyButton'

/**
 * A command or a piece of code on an ink block, ready to copy. It keeps its own line breaks and
 * scrolls sideways inside itself, so a long line never widens the page.
 */
export function CodeBlock({ code, title, note, copyLabel = 'Copy', stands = false, className }: { code: string; title?: ReactNode; note?: ReactNode; copyLabel?: string; /** True when it stands on a rail: only its upper corners are round. */ stands?: boolean; className?: string }) {
  return (
    <figure className={cn('min-w-0 overflow-hidden bg-ink text-cream', stands ? 'rounded-t-[28px]' : 'rounded-[28px]', className)}>
      <figcaption className="flex items-start justify-between gap-4 pb-1 pl-6 pr-3 pt-3 sm:pl-7">
        <span className="min-w-0 pt-2.5">
          {title && <span className="block text-[17px] font-semibold tracking-[-0.012em]">{title}</span>}
          {note && <span className="mt-1 block text-[15px] leading-snug text-cream/80">{note}</span>}
        </span>
        <CopyButton value={code} label={copyLabel} what={typeof title === 'string' ? title : 'the code'} className="shrink-0 text-cream/90 hover:bg-white/10 hover:text-cream" />
      </figcaption>
      <pre tabIndex={0} aria-label={typeof title === 'string' ? title : 'Code'} className="overflow-x-auto px-6 pb-6 pt-3 font-mono text-[14px] leading-[1.7] text-cream/95 [scrollbar-color:rgba(242,242,238,0.3)_transparent] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#a884ff] sm:px-7">
        <code>{code}</code>
      </pre>
    </figure>
  )
}
