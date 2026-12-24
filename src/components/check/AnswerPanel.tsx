import { type ReactNode, type Ref } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { cn } from '../../lib/utils'
import { Band, nth } from '../site/Band'
import { type GateState } from '../site/Gate'
import { CopyButton } from '../site/CopyButton'
import { Tag } from '../site/Tag'
import { Panel } from '../ui/panel'
import { HEADING } from './gateMotion'
import { named } from './plain'
import { TONE_ICON, WORDS_OF, type Tone } from './tones'

/**
 * The answer, in words, on a floor of its own right under the gate that shows it: the verdict
 * large on the left with what was checked, the reasons and what to do next on the right.
 *
 * The line that is read out is on the page from the start and only its words change, because a
 * screen reader does not announce a line that arrives together with its text.
 */
export function AnswerRegion({ said, busy, regionRef, children }: { /** One short sentence: what is happening, or what came out. Empty while nothing was asked. */ said: string; busy: boolean; regionRef?: Ref<HTMLDivElement>; /** The floor. Nothing while nothing was asked. */ children?: ReactNode }) {
  return (
    <>
      <p role="status" className="sr-only">
        {said}
      </p>
      <div ref={regionRef} aria-busy={busy}>
        {children && (
          <Band tone="white" size="tight" label="Answer">
            {children}
          </Band>
        )}
      </div>
    </>
  )
}

/**
 * The answer on columns 1 to 4, everything that explains it on columns 5 to 12.
 *
 * On a phone the two stand under each other, and the reason is what a visitor came for. With
 * `about` the short name of what was checked stands under the answer there, then the reasons, and
 * `under` comes last. It is in the page twice, once for each width, so that what is read out and
 * the way of the Tab key follow what is seen on both.
 */
export function AnswerFloor({ state, title, lead, about, under, children, below }: { state: GateState; title: ReactNode; /** The one sentence that belongs to the title. */ lead?: ReactNode; /** What was checked, short. */ about?: string; /** What was looked at, and what was read on the way. */ under?: ReactNode; children?: ReactNode; /** Something as wide as the page, under both. */ below?: ReactNode }) {
  const verdict = state === 'ok' || state === 'careful' || state === 'stop' || state === 'unknown'
  return (
    <>
      <div className="grid-12">
        <div className="lg:col-span-4">
          <div className="lg:sticky lg:top-[104px]">
            <h2
              id={HEADING}
              tabIndex={-1}
              className={cn(
                // It can hold the focus and cannot be pressed, so it wears no ring: a ring would say button.
                'font-semibold outline-hidden [text-wrap:balance]',
                verdict ? 'text-figure' : 'text-section lg:text-[2.5rem]',
                WORDS_OF[state],
              )}
            >
              {title}
            </h2>
            {lead && <div className="mt-4 text-lead text-foreground/85 [overflow-wrap:anywhere]">{named(lead)}</div>}
            {about && <p className="mt-2 break-all font-mono text-small text-foreground/80 lg:hidden">{about}</p>}
            {under && (about ? <div className="max-lg:hidden">{under}</div> : under)}
          </div>
        </div>
        {children && <div className="min-w-0 space-y-[var(--gap)] lg:col-span-8">{children}</div>}
        {under && about && <div className="lg:hidden">{under}</div>}
      </div>
      {below}
    </>
  )
}

/** What was looked at, short, with the full thing one press away. */
export function Checked({ lead, value, shown, explorerUrl }: { lead?: ReactNode; /** The whole address or id, for the clipboard. */ value: string; shown: string; explorerUrl?: string | null }) {
  return (
    <div className="mt-6 border-t border-border pt-5 text-body">
      <p>
        {lead && <span className="text-foreground/80">{lead} </span>}
        <span className="break-all font-mono text-base" title={value}>
          {shown}
        </span>
      </p>
      <span className="-ml-4 mt-1 flex flex-wrap">
        <CopyButton value={value} what="what was checked" />
        {explorerUrl && (
          <a
            href={explorerUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-small font-medium text-foreground/85 transition-colors duration-150 hover:bg-foreground/[0.07] hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            See the public record
            <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        )}
      </span>
    </div>
  )
}

export type AnswerReason = { tone: Tone; text: string }

/** The reasons, one plain sentence each, with a sign that says what kind it is. */
export function ReasonList({ reasons }: { reasons: readonly AnswerReason[] }) {
  return (
    <ul aria-label="Reasons" className="divide-y divide-border border-y border-border">
      {reasons.map((r, i) => {
        const t = TONE_ICON[r.tone] ?? TONE_ICON.neutral
        return (
          <li key={i} className="rise flex items-start gap-4 py-5" style={nth(i)}>
            <span className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-full', t.disc)}>
              <t.Icon size={20} className={t.cls} aria-label={t.label} role="img" />
            </span>
            {/* A reason can carry a full address, which has no break points of its own. */}
            <span className="min-w-0 max-w-[66ch] flex-1 pt-1.5 text-body text-foreground/90 [overflow-wrap:anywhere]">{named(r.text)}</span>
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
    <ul aria-label="Also read" className="mt-4 flex flex-wrap gap-2">
      {items.map((f) => (
        <li key={f} className="max-w-full">
          <Tag className="min-h-8 py-1 [overflow-wrap:anywhere]"><span>{named(f)}</span></Tag>
        </li>
      ))}
    </ul>
  )
}

/** The one thing to do with an answer. */
export function NextStep({ title = 'What to do next', children, actions, tone = 'lilac' }: { title?: string; children: ReactNode; actions?: ReactNode; tone?: 'lilac' | 'default' }) {
  return (
    <Panel tone={tone} className="rise">
      <h3 className="text-title font-semibold">{title}</h3>
      <div className="mt-3 max-w-[62ch] text-body text-foreground/85">{children}</div>
      {/* Under each other on a phone, with every line of words at the same left edge. */}
      {actions && <div className="mt-6 flex flex-wrap items-center gap-2 max-sm:flex-col max-sm:items-start max-sm:[&>[data-copy]]:-ml-4">{actions}</div>}
    </Panel>
  )
}

/** Something is being read. Bars where the reasons will stand, so the page does not jump. */
export function Reading() {
  return (
    <div aria-hidden="true" className="divide-y divide-border border-y border-border">
      {[82, 64, 73].map((w) => (
        <div key={w} className="flex items-center gap-4 py-5">
          <div className="h-10 w-10 shrink-0 animate-pulse rounded-full bg-foreground/[0.09] motion-reduce:animate-none" />
          <div className="h-4 animate-pulse rounded-full bg-foreground/[0.09] motion-reduce:animate-none" style={{ width: `${w}%` }} />
        </div>
      ))}
    </div>
  )
}
