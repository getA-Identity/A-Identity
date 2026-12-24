import { Link } from 'react-router-dom'
import { ArrowRight, TriangleAlert } from 'lucide-react'
import { REAL_MONEY_ACK, REAL_MONEY_HOLD, REAL_MONEY_POINTS, REAL_MONEY_TITLE } from '../../lib/stellar/passkey-readiness'
import { cn } from '../../lib/utils'

/**
 * The real-money statement and its box, said before the first step of the real-money side.
 *
 * On that side the first thing the page does is send something to the real network, so the box
 * stands before that button and not after it. It reads like the box of step 2 (RecoveryState),
 * because it asks the same kind of thing. The tick lives in the page and is
 * not stored: a new visit reads this again. The words are in lib/stellar/passkey-readiness.ts.
 */

/** Where a button that waits for the box sends the visitor. */
const REAL_MONEY_ID = 'real-money'

const LINK = 'rounded-md font-medium underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring'

export function RealMoneyNotice({ accepted, onAccept, disabled, className }: { accepted: boolean; onAccept: (v: boolean) => void; disabled?: boolean; className?: string }) {
  return (
    <section id={REAL_MONEY_ID} aria-labelledby="stellar-real-money" className={cn('flex min-w-0 flex-col rounded-panel bg-card p-6 sm:p-8', className)}>
      <h3 id="stellar-real-money" className="flex gap-3 text-body font-semibold text-foreground">
        <TriangleAlert size={20} aria-hidden="true" className="mt-[3px] shrink-0 text-warn" />
        {REAL_MONEY_TITLE}
      </h3>
      <ul className="mt-3 divide-y divide-border text-body text-foreground/80 [&>li]:py-3">
        {REAL_MONEY_POINTS.map((p) => (
          <li key={p.key}>{p.says}</li>
        ))}
      </ul>
      <p className="mb-3 mt-1 text-small">
        <Link to="/terms" className={cn('inline-flex min-h-11 items-center gap-1.5 text-accent', LINK)}>
          The full terms and the risks <ArrowRight size={15} aria-hidden="true" />
        </Link>
      </p>
      {/* On a reading ground the card and the quiet ground are one colour, so the box takes a tint of the words. */}
      <label className="mt-auto flex cursor-pointer items-start gap-4 rounded-card bg-foreground/[0.06] p-4 text-body font-medium text-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring sm:p-5">
        <input type="checkbox" checked={accepted} disabled={disabled} onChange={(e) => onAccept(e.target.checked)} className="h-6 w-6 shrink-0 accent-accent" />
        <span>{REAL_MONEY_ACK}</span>
      </label>
    </section>
  )
}

/** The line beside a button that waits for the box. It leads back to the box. */
export function RealMoneyHold({ className }: { className?: string }) {
  return (
    <a href={`#${REAL_MONEY_ID}`} className={cn('inline-flex min-h-11 items-center text-small text-warn underline', LINK, className)}>
      {REAL_MONEY_HOLD}
    </a>
  )
}
