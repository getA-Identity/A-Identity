import { type ReactNode } from 'react'
import { Chip } from '../proof/parts'
import { nth } from '../site/Band'
import { clock, type Read } from '../../lib/status'

/**
 * One line of /status: what was asked, the answer as a word, one sentence, and when it was read.
 * Every line of the page has this shape, so the answers stand under each other and the page can
 * be read down its right edge alone.
 */

/** That a value is live and when this page read it, or that the read failed. */
export function ReadLine({ read }: { read: Read<unknown> }) {
  if (read.state === 'loading') return <span className="text-tiny text-foreground/70">Reading live</span>
  if (read.state === 'failed') return <span className="text-tiny text-danger">Could not be read at {clock(read.at)}</span>
  return <span className="text-tiny text-foreground/70">Read live at {clock(read.at)}</span>
}

/** What stands in the place of an answer while it is asked, and when no answer came. */
export function Answer({ read, children }: { read: Read<unknown>; children: ReactNode }) {
  if (read.state === 'loading') return <Chip tone="muted">reading</Chip>
  if (read.state === 'failed') return <Chip tone="danger">could not be read</Chip>
  return <>{children}</>
}

export function StatusList({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul aria-label={label} className="border-t border-border">
      {children}
    </ul>
  )
}

export function StatusLine({ name, answer, read, i = 0, children }: { name: ReactNode; /** The answer as one or two words. */ answer: ReactNode; read: Read<unknown>; i?: number; /** One or two sentences under the name. */ children?: ReactNode }) {
  return (
    <li className="proof-row rise grid min-h-[84px] items-center gap-x-[var(--gap)] gap-y-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto]" style={nth(i)}>
      <div className="min-w-0">
        <p className="text-body font-semibold leading-snug">{name}</p>
        {children && <div className="mt-1 max-w-[60ch] text-small text-foreground/80">{children}</div>}
        <p className="mt-1">
          <ReadLine read={read} />
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:max-w-[20rem] sm:justify-end">{answer}</div>
    </li>
  )
}
