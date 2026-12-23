import { type ReactNode, type Ref } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { cn } from '../../lib/utils'
import { type GateState } from '../site/Gate'
import { CopyButton } from '../site/CopyButton'
import { Tag } from '../site/Tag'
import { TONE_ICON, WORDS_OF, type Tone } from './tones'

/**
 * The answer, in words, right under the gate that shows it: the verdict large, what was checked,
 * the reasons one by one, and what to do next. The region that is read out is on the page from the
 * start and only its words change, because a screen reader does not announce a region that arrives
 * together with its text.
 */
export function AnswerRegion({ children, busy, regionRef }: { children?: ReactNode; busy: boolean; regionRef?: Ref<HTMLElement> }) {
  return (
    <section ref={regionRef} aria-label="Answer" aria-busy={busy} className="w-full bg-background px-5 text-foreground sm:px-8">
      <div className="mx-auto max-w-[1160px]">{children}</div>
    </section>
  )
}

/** The words that are announced: the verdict, or what is happening, or what went wrong. */
export function AnswerWords({ state, title, children }: { state: GateState; title?: ReactNode; children?: ReactNode }) {
  return (
    <div aria-live="polite" className={cn(title && 'pt-6 sm:pt-8')}>
      {title && (
        <>
          <h2 className={cn('max-w-[18ch] text-[clamp(2.375rem,1.6rem+3vw,3.75rem)] font-semibold leading-[1.02] tracking-[-0.036em] [text-wrap:balance]', WORDS_OF[state])}>{title}</h2>
          {children && <div className="mt-3 max-w-[56ch] text-[clamp(1.125rem,1.05rem+0.4vw,1.375rem)] leading-snug text-foreground/85">{children}</div>}
        </>
      )}
    </div>
  )
}

/** What was looked at, short, with the full thing one press away. */
export function Checked({ lead, value, shown, explorerUrl }: { lead?: ReactNode; /** The whole address or id, for the clipboard. */ value: string; shown: string; explorerUrl?: string | null }) {
  return (
    <div className="mt-4 flex flex-col text-[17px] sm:flex-row sm:flex-wrap sm:items-center">
      <p className="mr-2">
        {lead && <span className="text-foreground/75">{lead} </span>}
        <span className="break-all font-mono text-base" title={value}>
          {shown}
        </span>
      </p>
      <span className="-ml-4 flex flex-wrap sm:ml-0">
        <CopyButton value={value} what="what was checked" />
        {explorerUrl && (
          <a
            href={explorerUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-[15px] font-medium text-foreground/85 transition-colors duration-150 hover:bg-foreground/[0.07] hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            Open in the explorer
            <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        )}
      </span>
    </div>
  )
}

export type AnswerReason = { tone: Tone; text: string; code?: string | null }

/** The reasons, one plain sentence each. The code at the end is for the agents that match on it. */
export function ReasonList({ reasons, className }: { reasons: readonly AnswerReason[]; className?: string }) {
  return (
    <ul className={cn('divide-y divide-foreground/15', className)}>
      {reasons.map((r, i) => {
        const t = TONE_ICON[r.tone] ?? TONE_ICON.neutral
        return (
          <li key={i} className="flex gap-3.5 py-4 text-[17px] leading-snug">
            <t.Icon size={21} className={cn('mt-px shrink-0', t.cls)} aria-label={t.label} role="img" />
            {/* A reason can carry a full address, which has no break points of its own. */}
            <div className="flex min-w-0 flex-1 flex-col gap-x-8 gap-y-1.5 xl:flex-row xl:justify-between">
              <span className="min-w-0 max-w-[62ch] text-foreground/90 [overflow-wrap:anywhere]">{r.text}</span>
              {r.code && <code className="shrink-0 pt-0.5 font-mono text-[13px] text-foreground/70">{r.code}</code>}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

/** Small facts the check read on the way. A fact that could not be read is left out, never a zero. */
export function Facts({ items }: { items: readonly string[] }) {
  if (items.length === 0) return null
  return (
    <ul aria-label="Also read" className="mt-5 flex flex-wrap gap-2">
      {items.map((f) => (
        <li key={f}>
          <Tag className="min-h-8 text-[15px]">{f}</Tag>
        </li>
      ))}
    </ul>
  )
}

/** The one thing to do with an answer. */
export function NextStep({ title = 'What to do next', children, actions }: { title?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <div className="rounded-[28px] bg-card px-6 py-6 sm:px-7 sm:py-7">
      <h3 className="text-[clamp(1.25rem,1.14rem+0.5vw,1.5rem)] font-semibold leading-tight tracking-[-0.018em]">{title}</h3>
      <div className="mt-2.5 text-[17px] leading-relaxed text-foreground/80">{children}</div>
      {actions && <div className="mt-5 flex flex-wrap items-center gap-x-1 gap-y-2">{actions}</div>}
    </div>
  )
}

/** Something is being read. Bars where the reasons will stand, so the page does not jump. */
export function Reading() {
  return (
    <div aria-hidden="true" className="mt-7 max-w-[620px] space-y-4 pb-10">
      {[82, 64, 73].map((w) => (
        <div key={w} className="h-4 animate-pulse rounded-full bg-foreground/[0.09] motion-reduce:animate-none" style={{ width: `${w}%` }} />
      ))}
    </div>
  )
}
