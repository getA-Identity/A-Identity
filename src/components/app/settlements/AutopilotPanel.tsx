import { useEffect, useState } from 'react'
import { apiFetch } from '../../../lib/api'
import { Button } from '../../ui/button'
import { authHeaders } from '../../../store/auth'
import { Notice } from '../../site/Notice'
import { Rail } from '../../site/Rail'
import { RollingToken } from './RollingToken'
import { DemoAmount, DemoError, DemoLine, DemoLines, DemoPanel, DemoPrepared, DemoRow, readDemo } from './DemoPanel'

type Payment = { n: number; amountUsd: number; cumulativeUsd: number; ok: boolean; transaction?: string; reason?: string }
type Result =
  | { executed: false; reason: string }
  | {
      executed: true
      service: string
      treasury: string
      feeBps: number
      budgetUsd: number
      amountUsd: number
      payments: Payment[]
      settledCount: number
      volumeUsd: number
      stoppedReason: 'budget-reached' | 'max-calls' | 'settlement-error'
      pausedForHuman: boolean
      protocolFee: { accruedUsd: number; settled: boolean; transaction?: string; note?: string }
    }

/**
 * Autonomous agent run. A human sets a budget once; the agent then pays a service on
 * its OWN, a burst of real gasless nanopayments (pay-per-inference / streaming),
 * and stops itself when the next payment would breach the budget (bounded authority,
 * live). Each settlement accrues a protocol fee routed to the treasury. Hits
 * POST /api/arc/agent-run.
 *
 * The payments settle server-side in one batch; we then reveal them one-by-one on
 * screen so the run reads as a live sequence of real transactions, played back in
 * order, ending on the self-stop moment. Respects prefers-reduced-motion.
 */
export default function AutopilotPanel() {
  const [budget, setBudget] = useState('0.02')
  const [amount, setAmount] = useState('0.005')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [revealed, setRevealed] = useState(0)

  // Reveal the (real, already-settled) payments one at a time so the run is filmable
  // as a live sequence. The self-stop banner + fee unlock only after the last payment.
  useEffect(() => {
    if (!result || result.executed !== true) {
      setRevealed(0)
      return
    }
    const n = result.payments.length
    const reduce =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
    if (reduce || n === 0) {
      setRevealed(n)
      return
    }
    let i = 0
    setRevealed(0)
    const id = window.setInterval(() => {
      i += 1
      setRevealed(i)
      if (i >= n) window.clearInterval(id)
    }, 800)
    return () => window.clearInterval(id)
  }, [result])

  const run = async () => {
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      const res = await apiFetch('/api/arc/agent-run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ amountUsd: Number(amount) || 0.005, budgetUsd: Number(budget) || 0.02, maxCalls: 6 }),
        timeoutMs: 180_000, // a burst of gasless nanopayments
      })
      if (res.status === 401 || res.status === 403) {
        setError('Sign in with a wallet or email link to run the agent (guests are read-only).')
        return
      }
      setResult(await readDemo<Result>(res))
    } catch {
      setError('Could not run the agent (our server may be waking up, try again).')
    } finally {
      setBusy(false)
    }
  }

  const short = (a?: string) => (a ? `${a.slice(0, 6)}...${a.slice(-4)}` : '-')

  const executed = result?.executed === true ? result : null
  const revealing = executed ? revealed < executed.payments.length : false
  const allRevealed = executed ? revealed >= executed.payments.length : false
  // Cumulative spend through the payments revealed so far, and its share of the budget,
  // so the token rolls a little further with each payment and stands at the end when it stops.
  const revealedPayments = executed ? executed.payments.slice(0, revealed) : []
  const spent = revealedPayments.length ? revealedPayments[revealedPayments.length - 1].cumulativeUsd : 0
  const share = executed && executed.budgetUsd > 0 ? spent / executed.budgetUsd : 0

  return (
    <DemoPanel
      title="An agent pays on its own"
      says="You give it a budget once. It pays a service again and again, and stops itself before the next payment would go past the budget."
      more={
        <>
          <p>
            Set a budget once, then the agent runs on its own: a burst of real gasless nanopayments to a service
            (pay-per-inference), stopping itself the moment the next payment would breach your budget. A protocol fee is
            routed to the treasury on each run.
          </p>
          <p className="mt-3">The payments settle on the server in one batch. The page then shows them one after the other, in order.</p>
        </>
      }
    >
      <DemoRow>
        <DemoAmount label="Budget" value={budget} onChange={setBudget} step="0.005" />
        <DemoAmount label="Each payment" value={amount} onChange={setAmount} step="0.001" />
        <Button type="button" variant="inverse" onClick={run} disabled={busy} className="min-h-12">
          {busy ? 'The agent is paying...' : 'Let it run'}
        </Button>
      </DemoRow>

      {busy && <p role="status" className="mt-4 text-[15px] text-foreground/80">The agent is paying on its own on Arc. The payments settle together, without gas.</p>}
      {error && <DemoError>{error}</DemoError>}
      {result && result.executed === false && <DemoPrepared>No signer is configured on the server: {result.reason}</DemoPrepared>}

      {executed && (
        <div className="mt-7">
          <div className="relative h-[52px]">
            <RollingToken
              at={share}
              size={52}
              beside={
                <span className="block leading-tight">
                  <span className="block text-[17px] font-semibold tabular-nums">{spent.toFixed(3)}</span>
                  <span className="block text-sm text-foreground/75">spent</span>
                </span>
              }
            />
          </div>
          <Rail height={14} className="rounded-[3px]" />
          <p className="mt-3 flex flex-wrap justify-between gap-x-6 gap-y-1 text-[15px] text-foreground/80">
            <span>
              {revealing
                ? `Paying ${short(executed.service)}, ${revealed} of ${executed.payments.length}`
                : `Paid ${short(executed.service)} ${executed.settledCount} times, ${executed.volumeUsd} USDC in all`}
            </span>
            <span className="tabular-nums">Budget: {executed.budgetUsd.toFixed(3)} USDC</span>
          </p>

          <DemoLines>
            {revealedPayments.map((p) => (
              <DemoLine key={p.n} state={p.ok ? 'done' : 'fail'} aside={p.transaction ? `batch ${p.transaction.slice(0, 8)}...` : undefined}>
                Payment {p.n}: {p.amountUsd.toFixed(3)} USDC, {p.cumulativeUsd.toFixed(3)} so far.
                {p.reason && <span className="block text-danger">{p.reason}</span>}
              </DemoLine>
            ))}
            {revealing && <DemoLine state="wait">The agent looks whether the next one still fits the budget.</DemoLine>}
            {allRevealed && (
              <DemoLine
                state={executed.protocolFee.settled ? 'done' : 'wait'}
                aside={executed.protocolFee.settled && executed.protocolFee.transaction ? `batch ${executed.protocolFee.transaction.slice(0, 8)}...` : undefined}
              >
                Protocol fee of {executed.protocolFee.accruedUsd} USDC ({executed.feeBps} bps) to {short(executed.treasury)}
                {executed.protocolFee.settled ? ', settled.' : executed.protocolFee.note ? `: ${executed.protocolFee.note}` : ', not settled.'}
              </DemoLine>
            )}
          </DemoLines>

          {allRevealed && executed.pausedForHuman && (
            <Notice tone="careful" title="It stopped itself." className="mt-4">
              The next payment would have gone past your {executed.budgetUsd} USDC budget. Spending more now needs a person.
            </Notice>
          )}
        </div>
      )}
    </DemoPanel>
  )
}
