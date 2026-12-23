import { cn } from '../../lib/utils'
import { Tag } from '../site/Tag'

/**
 * Six payments and how each one ended, as a plain list.
 *
 * It is an illustration with made-up data and says so in its own caption, next to the rows and
 * not in a footnote: nothing in it moves or blinks, because a list that moves reads as a feed.
 * The refused ones are in it on purpose, with the amount struck through. A list that only ever
 * says yes has not shown what the product does.
 */
const ROWS: readonly { from: string; to: string; reason: string; ok: boolean; amount: string; end: string }[] = [
  { from: 'Research agent', to: 'Data API', reason: 'Wallet proven, score 720', ok: true, amount: '$0.004', end: 'Settled in USDC on Arc' },
  { from: 'Flagged agent', to: 'Your agent', reason: 'Wallet proof taken back after an incident', ok: false, amount: '$240.00', end: 'Refused, no money moved' },
  { from: 'Your agent', to: 'Compute vendor', reason: 'Inside the daily cap', ok: true, amount: '$1.20', end: 'Settled on another chain, through Gateway and CCTP' },
  { from: 'Translator', to: 'Verifier agent', reason: 'Escrow released on delivery', ok: true, amount: '$2.00', end: 'Settled in USDC on Arc' },
  { from: 'Scraper bot', to: 'Your agent', reason: 'Built its score by paying itself', ok: false, amount: '$18.40', end: 'Refused, no money moved' },
  { from: 'Your agent', to: 'Inference API', reason: 'Under your $5 approval line', ok: true, amount: '$0.05', end: 'Settled in USDC on Arc' },
]

export default function VerifyPayFlow({ className }: { className?: string }) {
  return (
    <figure className={className}>
      <ul className="border-t border-foreground/15">
        {ROWS.map((r) => (
          <li key={`${r.from}${r.amount}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-6 gap-y-2 border-b border-foreground/15 py-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_120px_88px] lg:items-center">
            <p className="text-[17px] font-medium leading-snug">
              {r.from} <span className="font-normal text-foreground/70">pays</span> {r.to}
            </p>
            <p className={cn('text-right text-[17px] font-medium tabular-nums lg:order-4', !r.ok && 'text-foreground/70 line-through')}>
              {!r.ok && <span className="sr-only">Not paid: </span>}
              {r.amount}
            </p>
            <p className="text-[15px] leading-snug text-foreground/75 lg:order-2">
              {r.reason}
              <span className="block">{r.end}</span>
            </p>
            <p className="justify-self-end lg:order-3 lg:justify-self-start">
              <Tag tone={r.ok ? 'live' : 'stop'}>{r.ok ? 'OK to pay' : "Don't pay"}</Tag>
            </p>
          </li>
        ))}
      </ul>
      <figcaption className="mt-4 text-[15px] text-foreground/75">Example, made-up data.</figcaption>
    </figure>
  )
}
