import { Rail } from '../../site/Rail'
import { DisplayHeading } from '../../ui/display'
import { Panel } from '../../ui/panel'
import { Skeleton } from '../../ui/skeleton'
import TextLink from '../TextLink'

/**
 * What this agent has done with money in the last week: one block per day, standing on the rail.
 *
 * Everything here is worked out from payments the console has already read. No new request, no
 * estimate, no projection. A day with no payment is a real zero and is an empty place on the
 * rail, because the gaps are part of the shape.
 */
export type Ix = { status: string; amountUsd: number; count: number; createdAt: string }

const DAY = 86_400_000

export default function SpendSummary({ instructions, loading }: { instructions: Ix[] | null; loading?: boolean }) {
  if (loading || !instructions) {
    return (
      <Panel className="h-full">
        <DisplayHeading size="sub" as="h2">
          Last 7 days
        </DisplayHeading>
        {loading ? (
          <>
            <Skeleton className="mt-5 h-9 w-40" />
            <Skeleton className="mt-6 h-28 w-full" />
          </>
        ) : (
          <p className="mt-4 text-base text-foreground/75">No answer from the payment list. Reload the page to try again.</p>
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
  const counts = [
    { k: 'Settled', v: instructions.filter((ix) => ix.status === 'executed_onchain').length },
    { k: 'Waiting', v: instructions.filter((ix) => ix.status === 'pending_approval').length },
    { k: 'Refused', v: instructions.filter((ix) => ix.status === 'rejected').length },
  ]

  return (
    <Panel className="flex h-full flex-col">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <DisplayHeading size="sub" as="h2">
          Last 7 days
        </DisplayHeading>
        <TextLink to="/app/settlements">All payments</TextLink>
      </div>

      <p className="mt-3 text-[17px] text-foreground/75">
        <span className="mr-2 text-[32px] font-semibold leading-none tracking-[-0.03em] text-foreground tabular-nums">
          {weekTotal.toFixed(weekTotal > 0 && weekTotal < 1 ? 4 : 2)}
        </span>
        USDC settled
      </p>
      {simulatedWeek > 0 && (
        <p className="mt-1.5 text-[15px] text-foreground/75">
          Plus {simulatedWeek.toFixed(simulatedWeek < 1 ? 4 : 2)} USDC executed in simulation, which moved no money.
        </p>
      )}

      <div className="mt-7 flex flex-1 flex-col" role="img" aria-label={`Settled per day over the last seven days, ${weekTotal.toFixed(2)} USDC in total. ${days.filter((d) => d.total > 0).map((d) => `${d.label} ${d.total.toFixed(2)}`).join(', ')}`}>
        <div className="flex min-h-[92px] flex-1 items-stretch gap-2 px-2 sm:gap-3 sm:px-3">
          {days.map((d) => (
            <div key={d.from} className="flex flex-1 items-end" title={`${new Date(d.from).toLocaleDateString()}: ${d.total.toFixed(2)} USDC`}>
              {d.total > 0 && peak > 0 && (
                <div className="w-full rounded-t-[8px] bg-ink dark:bg-[#8494a5]" style={{ height: `${Math.max(8, (d.total / peak) * 100)}%` }} />
              )}
            </div>
          ))}
        </div>
        <Rail height={9} className="rounded-[2px]" />
        <div className="mt-3 flex gap-2 px-2 text-center text-sm text-foreground/75 sm:gap-3 sm:px-3">
          {days.map((d) => (
            <span key={d.from} className="flex-1">
              {d.label}
            </span>
          ))}
        </div>
      </div>

      <dl className="mt-5 flex flex-wrap gap-x-8 gap-y-1 text-base">
        {counts.map(({ k, v }) => (
          <div key={k} className="flex items-baseline gap-2">
            <dt className="text-foreground/75">{k}</dt>
            <dd className="font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  )
}
