import { receiptChain, settlementOpen } from '../../../lib/payment-words'
import { nth } from '../../site/Band'
import { Rail } from '../../site/Rail'
import { RollingNumber } from '../../site/RollingNumber'
import { cn } from '../../../lib/utils'
import { amount, digits } from '../money'
import { DisplayHeading } from '../../ui/display'
import { Panel } from '../../ui/panel'
import { Skeleton } from '../../ui/skeleton'
import TextLink from '../TextLink'

/**
 * What this agent has done with money in the last week: one block per day, coming up from the rail
 * it stands on. It is a record, so it stands on ink.
 *
 * Everything here is worked out from payments the console has already read. No new request, no
 * estimate, no projection. A day with no payment is a real zero and is an empty place on the
 * rail, because the gaps are part of the shape.
 */
export type Ix = { status: string; amountUsd: number; count: number; createdAt: string; explorerUrl?: string; unconfirmedTx?: string; unconfirmedCircleTx?: string; circleIdempotencyKey?: string }

const DAY = 86_400_000

/** What the settled money was. A row whose receipt we cannot place is taken for the wallet's own network. */
function moneyWord(rows: Ix[], usdc: string): string {
  const kinds = new Set(rows.map((ix) => receiptChain(ix.explorerUrl)?.testnet ?? usdc !== 'USDC'))
  return kinds.size === 2 ? 'USDC, test and real money together' : kinds.has(true) ? 'test USDC' : kinds.has(false) ? 'USDC' : usdc
}

export default function SpendSummary({ instructions, loading, usdc, className }: { instructions: Ix[] | null; loading?: boolean; /** What USDC is called on the wallet's network. */ usdc: string; className?: string }) {
  if (loading || !instructions) {
    return (
      <Panel tone="ink" className={cn('h-full min-h-[420px]', className)}>
        <DisplayHeading size="title" as="h2">
          Last 7 days
        </DisplayHeading>
        {loading ? (
          <>
            <Skeleton className="mt-5 h-12 w-40" />
            <Skeleton className="mt-8 h-56 w-full rounded-card" />
          </>
        ) : (
          <p className="mt-4 text-body text-foreground/80">No answer from the payment list. Reload the page to try again.</p>
        )}
      </Panel>
    )
  }

  // Only money that actually moved counts as spend. Waiting and refused are intent, not outcome.
  // A simulated run moved nothing: it is said on its own line, because dropping it would
  // understate what the agent DID and adding it would overstate what it SPENT.
  const onchainOnly = (status: string) => status === 'executed_onchain'
  const simulatedOnly = (status: string) => status === 'executed_simulated'
  const now = Date.now()
  const startOfToday = new Date(new Date(now).setHours(0, 0, 0, 0)).getTime()

  const days = Array.from({ length: 7 }, (_, i) => {
    const from = startOfToday - (6 - i) * DAY
    const to = from + DAY
    const inWindow = (ix: { createdAt: string }) => {
      const t = new Date(ix.createdAt).getTime()
      return t >= from && t < to
    }
    const sum = (rows: typeof instructions) => rows.reduce((s, ix) => s + ix.amountUsd * ix.count, 0)
    const total = sum(instructions.filter((ix) => onchainOnly(ix.status)).filter(inWindow))
    return { from, total, label: i === 6 ? 'Today' : new Date(from).toLocaleDateString('en', { weekday: 'short' }) }
  })

  const weekFrom = startOfToday - 6 * DAY
  const simulatedWeek = instructions
    .filter((ix) => simulatedOnly(ix.status))
    .filter((ix) => new Date(ix.createdAt).getTime() >= weekFrom)
    .reduce((s, ix) => s + ix.amountUsd * ix.count, 0)

  const peak = Math.max(...days.map((d) => d.total))
  const weekTotal = days.reduce((s, d) => s + d.total, 0)
  const settledWeek = instructions.filter((ix) => onchainOnly(ix.status) && new Date(ix.createdAt).getTime() >= weekFrom)
  const word = moneyWord(settledWeek, usdc)
  // Paid and refused belong to the week the block is about. What waits is counted whole: an old
  // payment that still needs a yes is not over because its week is.
  const thisWeek = (ix: Ix) => new Date(ix.createdAt).getTime() >= weekFrom
  const counts = [
    { k: 'Paid', v: settledWeek.length },
    { k: 'Waiting now', v: instructions.filter((ix) => ix.status === 'pending_approval' && !settlementOpen(ix)).length },
    { k: 'Refused', v: instructions.filter((ix) => ix.status === 'rejected' && thisWeek(ix)).length },
  ]

  return (
    <Panel tone="ink" className={cn('rise flex h-full flex-col', className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <DisplayHeading size="title" as="h2">
          Last 7 days
        </DisplayHeading>
        <TextLink to="/app/settlements">All payments</TextLink>
      </div>

      <p className="mt-4 flex flex-wrap items-baseline gap-x-3 text-body text-foreground/80">
        <span className="text-section font-semibold text-foreground tabular-nums">
          <RollingNumber value={digits(weekTotal)} />
        </span>
        {word} paid
      </p>
      {simulatedWeek > 0 && (
        <p className="mt-1.5 text-small text-foreground/80">
          Plus {amount(simulatedWeek, 'USDC')} in practice runs, which moved no money.
        </p>
      )}

      <div
        className="mt-8 flex flex-1 flex-col"
        role="img"
        aria-label={`Paid per day over the last seven days, ${amount(weekTotal, word)} in total. ${days
          .filter((d) => d.total > 0)
          .map((d) => `${d.label} ${digits(d.total)}`)
          .join(', ')}`}
      >
        <div className="flex min-h-[180px] flex-1 items-stretch gap-2 px-1 sm:gap-4 sm:px-3">
          {days.map((d, i) => (
            <div key={d.from} className="flex flex-1 flex-col justify-end" title={`${new Date(d.from).toLocaleDateString()}: ${amount(d.total, 'USDC')}`}>
              {d.total > 0 && peak > 0 && (
                <>
                  <span className="mb-1.5 text-center text-tiny font-medium tabular-nums">{digits(d.total < 0.01 ? d.total : Math.round(d.total * 100) / 100)}</span>
                  {/* The tallest day leaves room for its own number over it. */}
                  <span className={cn('console-bar block w-full rounded-t-card forced-colors:bg-[CanvasText]', i === 6 ? 'bg-ring' : 'bg-foreground')} style={{ ...nth(i), height: `${Math.max(6, (d.total / peak) * 86)}%` }} />
                </>
              )}
            </div>
          ))}
        </div>
        <Rail height={12} className="rounded-[3px]" />
        <div className="mt-3 flex gap-2 px-1 text-center text-tiny text-foreground/80 sm:gap-4 sm:px-3">
          {days.map((d, i) => (
            <span key={d.from} className={cn('flex-1', i === 6 && 'font-semibold text-foreground')}>
              {d.label}
            </span>
          ))}
        </div>
      </div>

      <dl className="mt-6 flex flex-wrap gap-x-8 gap-y-1 max-sm:gap-x-4 border-t border-border pt-5 text-body">
        {counts.map(({ k, v }) => (
          <div key={k} className="flex items-baseline gap-2">
            <dt className="text-foreground/80">{k}</dt>
            <dd className="font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  )
}
