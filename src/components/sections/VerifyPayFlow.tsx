import { useState } from 'react'
import { cn } from '../../lib/utils'
import GateFloor from '../product/GateFloor'
import { nth } from '../site/Band'
import { Tag } from '../site/Tag'
import { DisplayHeading } from '../ui/display'

/**
 * Seven payments and how each one ended. Press one and the gate shows it: the token rolls in, the
 * owl decides, and the floor takes the colour of the answer.
 *
 * It is an illustration with made-up data and says so next to the rows and not in a footnote:
 * nothing in it moves until somebody presses, because a list that moves reads as a feed. The
 * refused ones are in it on purpose, with the amount struck through, and so is the one that waits:
 * a list that only ever says yes has not shown what the product does.
 */
type Ending = 'ok' | 'careful' | 'stop'
const SAYS: Record<Ending, { words: string; tag: 'live' | 'careful' | 'stop' }> = {
  ok: { words: 'OK to pay', tag: 'live' },
  careful: { words: 'Be careful', tag: 'careful' },
  stop: { words: "Don't pay", tag: 'stop' },
}
const ROWS: readonly { from: string; to: string; reason: string; ends: Ending; amount: string; end: string }[] = [
  { from: 'Research agent', to: 'Data service', reason: 'Wallet proven, score 720', ends: 'ok', amount: '$0.004', end: 'Paid in USDC on Arc' },
  { from: 'Shopping agent', to: 'Flagged seller', reason: 'Wallet proof taken back after an incident', ends: 'stop', amount: '$240.00', end: 'No money moved' },
  { from: 'Research agent', to: 'Server rental', reason: 'Wallet proven, inside the daily limit', ends: 'ok', amount: '$1.20', end: 'Paid on another network' },
  { from: 'Shopping agent', to: 'New supplier', reason: 'We know nothing about it yet', ends: 'careful', amount: '$60.00', end: 'Waits for a person' },
  { from: 'Translator', to: 'Proofreader', reason: 'Work delivered, wallet proven', ends: 'ok', amount: '$2.00', end: 'Paid in USDC on Arc' },
  { from: 'Marketing agent', to: 'Review bot', reason: 'Built its score by paying itself', ends: 'stop', amount: '$18.40', end: 'No money moved' },
  { from: 'Support agent', to: 'AI model', reason: 'Wallet proven, below the amount that needs a person', ends: 'ok', amount: '$0.05', end: 'Paid in USDC on Arc' },
]

export default function VerifyPayFlow() {
  const [at, setAt] = useState<number | null>(null)
  const row = at === null ? null : ROWS[at]
  return (
    <GateFloor
      tone="lilac"
      state={row ? row.ends : 'idle'}
      words={row ? SAYS[row.ends].words : 'Press a payment'}
      head={
        <>
          <DisplayHeading>Some go through. Some wait. Some stop.</DisplayHeading>
          <p className="mt-4 max-w-[52ch] text-lead text-foreground/80">Each answer has its reason. The payment that waits needs a person.</p>
        </>
      }
    >
      <figure>
        <ul className="overflow-hidden rounded-panel bg-soft">
          {ROWS.map((r, i) => (
            <li key={`${r.from}${r.amount}`} className="rise border-b border-border last:border-b-0" style={nth(i)}>
              <button
                type="button"
                aria-pressed={at === i}
                onClick={() => setAt(i)}
                className={cn(
                  'grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1 px-6 py-3 text-left transition-colors duration-200 focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring sm:px-8',
                  at === i ? 'bg-row' : 'hover:bg-secondary/60',
                )}
              >
                <span className="text-body font-medium leading-snug">
                  {r.from} <span className="font-normal text-foreground/75">pays</span> {r.to}
                </span>
                <span className={cn('text-right text-body font-medium tabular-nums', r.ends === 'stop' && 'text-foreground/75 line-through')}>
                  {r.ends === 'stop' && <span className="sr-only">Not paid: </span>}
                  {r.amount}
                </span>
                <span className="text-small leading-snug text-foreground/75">
                  {r.reason}. {r.end}.
                </span>
                <Tag tone={SAYS[r.ends].tag} className="justify-self-end whitespace-nowrap">
                  {SAYS[r.ends].words}
                </Tag>
              </button>
            </li>
          ))}
        </ul>
        <figcaption className="mt-4 text-small text-foreground/80">Example, made-up data.</figcaption>
      </figure>
    </GateFloor>
  )
}
