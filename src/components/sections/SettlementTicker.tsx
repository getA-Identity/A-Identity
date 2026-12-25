import { useCallback, useState } from 'react'
import { ASP_BASE } from '../../lib/mcpBase'
import { short } from '../../lib/format'
import { OutLink, tapRow } from '../proof/parts'
import { bought } from '../proof/words'
import { Fold } from '../site/Fold'
import { Button } from '../ui/button'

/**
 * The payments the Trust Oracle took on X Layer mainnet, as rows that open their receipt: a fixed
 * record, read once, when somebody opens this line.
 *
 * Nothing here is generated: the rows are the real USD₮0 transfers that paid for tool calls. If
 * the record cannot be reached the line says so and keeps the link to the full page rather than
 * inventing rows. The first ten show and the rest open, so the record never grows the page.
 */

// Fetched through ASP_BASE (same-origin /asp proxy in prod, so ad blockers that list
// *.onrender.com cannot fake an outage); the page a person reads stays on the service's own
// origin because it is the service's own document, not ours.
const PROOF_PAGE = 'https://a-identity-asp.onrender.com/proof'

/** How many rows the closed list holds. mcp/src/repo-checks/frontend-stats.test.ts compares it with the ledger. */
const TOTAL = 120

type Settlement = { round: number; tool: string; amountUsd: number; txHash: string; txUrl: string }
type Feed = { settlements: Settlement[]; total: number; totalUsd: number; payToUrl?: string }

function Rows({ rows }: { rows: readonly Settlement[] }) {
  return (
    <ul>
      {rows.map((s, i) => (
        <li key={s.txHash + i} className="proof-row flex min-h-14 flex-wrap items-center justify-between gap-x-5 gap-y-1 py-3 text-small">
          <span className="text-foreground">
            <span className="inline-block first-letter:uppercase">{bought(s.tool)}</span> <span className="ml-2 text-foreground/75 tabular-nums">${s.amountUsd.toFixed(3)}</span>
          </span>
          <OutLink href={s.txUrl} mono={false} className={tapRow} label={`Receipt ${short(s.txHash, 6)}: ${bought(s.tool)}`}>Receipt</OutLink>
        </li>
      ))}
    </ul>
  )
}

export default function SettlementTicker() {
  const [feed, setFeed] = useState<Feed | null>(null)
  const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle')

  const load = useCallback(() => {
    setState('loading')
    fetch(`${ASP_BASE}/proof.json`, { signal: AbortSignal.timeout(30_000) })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: { realOnchainRevenue?: Record<string, unknown> }) => {
        const rev = d.realOnchainRevenue
        const list = Array.isArray(rev?.settlements) ? (rev.settlements as Settlement[]) : []
        if (list.length === 0) throw new Error('the record came back empty')
        setFeed({
          // Newest first: the seeding rounds ran in order, so the tail is the latest.
          settlements: [...list].reverse(),
          total: Number(rev?.totalSettlements ?? list.length),
          totalUsd: Number(rev?.totalUsd ?? 0),
          payToUrl: typeof rev?.payToUrl === 'string' ? rev.payToUrl : undefined,
        })
        setState('idle')
      })
      .catch(() => setState('failed'))
  }, [])

  return (
    <Fold className="[&>div]:max-w-none [&>div]:pr-0" title="Every X Layer payment, row by row" aside={`${TOTAL} payments`} onToggle={(open) => open && !feed && state !== 'loading' && load()}>
      <p>
        Real payments in USD₮0, a digital dollar, for our checks on X Layer, newest first. The list is closed: nothing is added to it. All of them came from our own buying wallet.
      </p>
      <div aria-live="polite" className="mt-4">
        {!feed && state !== 'failed' && <p>Reading the list. One moment.</p>}
        {state === 'failed' && (
          <div className="flex flex-wrap items-center gap-4">
            <p>The list did not load just now. The payments are still in the public record.</p>
            <Button variant="secondary" onClick={load}>
              Try again
            </Button>
          </div>
        )}
        {feed && (
          <>
            <Rows rows={feed.settlements.slice(0, 10)} />
            {feed.settlements.length > 10 && (
              <Fold size="sm" title={`The other ${feed.settlements.length - 10}`}>
                <Rows rows={feed.settlements.slice(10)} />
              </Fold>
            )}
            <p className="mt-4 text-small">
              {feed.total} payments, ${feed.totalUsd.toFixed(3)} in all. Every receipt opens on OKLink, a public record we do not run.
            </p>
          </>
        )}
      </div>
      <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-small">
        <OutLink href={feed?.payToUrl ?? PROOF_PAGE} mono={false}>
          The receiving wallet
        </OutLink>
        <OutLink href={PROOF_PAGE} mono={false}>
          The list on its own page
        </OutLink>
      </p>
    </Fold>
  )
}
