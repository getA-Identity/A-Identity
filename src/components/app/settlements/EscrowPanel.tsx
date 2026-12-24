import { useState } from 'react'
import { apiFetch } from '../../../lib/api'
import { authHeaders } from '../../../store/auth'
import { Button } from '../../ui/button'
import { usdc } from '../money'
import { Tag } from '../../site/Tag'
import { DemoAmount, DemoError, DemoLine, DemoLines, DemoPanel, DemoPrepared, DemoRow, readDemo } from './DemoPanel'

type Outcome = 'complete' | 'refund'
type Step = { step: string; txHash: string; explorerUrl: string }
type Result =
  | { executed: false; reason: string; lifecycle: string[]; outcome: Outcome }
  | {
      executed: true
      jobId: string
      budgetUsd: number
      outcome: Outcome
      steps: Step[]
      status: string
      refundedUsd?: number
      failedAt?: string
      reason?: string
    }

const LIFECYCLE: Record<Outcome, string[]> = {
  complete: ['createJob', 'setBudget', 'approve(USDC)', 'fund', 'submit', 'complete'],
  refund: ['createJob', 'setBudget', 'approve(USDC)', 'fund', 'submit', 'reject'],
}

/** Each call of the contract, in words. */
const STEP_SAYS: Record<string, string> = {
  createJob: 'The job is written down',
  setBudget: 'The price is agreed',
  'approve(USDC)': 'The client allows the price to be taken',
  fund: 'The money is set aside',
  submit: 'The worker hands in the work',
  complete: 'The work is accepted and the worker is paid',
  reject: 'The work is refused and the client gets the money back',
}

const STATUS_SAYS: Record<string, string> = { Completed: 'Paid', Rejected: 'Refunded', Funded: 'Money set aside', Submitted: 'Work handed in', Open: 'Open' }

/**
 * One-click ERC-8183 escrow demo: an agent hires an agent, USDC is escrowed on Arc.
 * The happy path releases it to the provider on delivery (complete); the dispute path
 * rejects the deliverable and refunds the client in the same tx (refund), buyer
 * protection for trust-minimized agent commerce. Both are real on-chain lifecycles.
 */
export default function EscrowPanel() {
  const [budget, setBudget] = useState('0.02')
  const [busy, setBusy] = useState<Outcome | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState<string | null>(null)

  const run = async (outcome: Outcome) => {
    setBusy(outcome)
    setError(null)
    setResult(null)
    try {
      const res = await apiFetch('/api/arc/job-demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ budgetUsd: Number(budget) || 0.02, outcome }),
        timeoutMs: 150_000, // 6 real on-chain txs back-to-back
      })
      if (res.status === 401 || res.status === 403) {
        setError('Sign in with a wallet or email link to run a real job (guests are read-only).')
        return
      }
      setResult(await readDemo<Result>(res))
    } catch {
      setError('Could not run the job (our server may be waking up, try again).')
    } finally {
      setBusy(null)
    }
  }

  const outcome: Outcome = result?.outcome ?? 'complete'
  const refunded = result?.executed && result.outcome === 'refund'
  const okOutcome =
    result?.executed && !result.failedAt && (refunded ? result.status === 'Rejected' : result.status === 'Completed')

  return (
    <DemoPanel
      title="One agent hires another"
      says="The money is held until the work is done. It goes to the worker when the work is accepted, or back to the client when it is not."
      more={
        <p>
          One click runs the full on-chain job (ERC-8183): an agent hires an agent, USDC is held in escrow on Arc. Released to the
          provider on delivery, or, if the deliverable is disputed, refunded to the client in the same transaction (buyer
          protection). Both are real lifecycles.
        </p>
      }
    >
      <DemoRow>
        <DemoAmount label="Price of the job" value={budget} onChange={setBudget} step="0.01" />
        <Button type="button" variant="inverse" onClick={() => run('complete')} disabled={!!busy} size="lg">
          {busy === 'complete' ? 'Running the job...' : 'Run a job that is accepted'}
        </Button>
        <Button type="button" variant="outline" onClick={() => run('refund')} disabled={!!busy} size="lg">
          {busy === 'refund' ? 'Running the job...' : 'Run one that is refunded'}
        </Button>
      </DemoRow>

      {error && <DemoError>{error}</DemoError>}
      {result && result.executed === false && <DemoPrepared>Our server has no wallet set up for this:  {result.reason}</DemoPrepared>}
      {result && result.executed && (
        <div aria-live="polite" className="mt-6">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-2 text-body">
            <span className="font-medium">
              Job #{result.jobId}, {usdc(result.budgetUsd)}
            </span>
            <Tag tone={!okOutcome ? 'careful' : refunded ? 'plain' : 'live'}>{STATUS_SAYS[result.status] ?? result.status}</Tag>
            {refunded && okOutcome && <span className="text-small text-foreground/80">{usdc(result.refundedUsd ?? result.budgetUsd)} went back to the client.</span>}
          </p>
          <DemoLines>
            {LIFECYCLE[outcome].map((name) => {
              const s = result.steps.find((x) => x.step === name)
              const failedHere = result.failedAt === name
              return (
                <DemoLine key={name} state={s ? 'done' : failedHere ? 'fail' : 'wait'} aside={failedHere ? 'did not go through' : undefined} href={s?.explorerUrl}>
                  {STEP_SAYS[name] ?? name}
                </DemoLine>
              )
            })}
          </DemoLines>
          {result.failedAt && (
            <p className="mt-3 text-small text-danger">
              It stopped at &quot;{STEP_SAYS[result.failedAt] ?? result.failedAt}&quot;: {result.reason}
            </p>
          )}
        </div>
      )}
    </DemoPanel>
  )
}
