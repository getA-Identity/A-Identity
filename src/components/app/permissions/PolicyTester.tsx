import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiFetch, readJson, explainError } from '../../../lib/api'
import { authHeaders } from '../../../store/auth'
import { Gate, type GateState } from '../../site/Gate'
import { Rail } from '../../site/Rail'
import { Button } from '../../ui/button'
import { Input } from '../../ui/input'
import { Panel } from '../../ui/panel'

/**
 * One payment through the real rules, with the gate as the answer.
 *
 * The gate shows only what the rules returned: the token goes through when the payment passed
 * on its own, stays in the window when it waits for a person, and goes back when it was
 * refused. An error is not an answer about the payment, so the gate says that instead.
 */
const SHOWS: Record<string, { state: GateState; words: string; title: string }> = {
  auto_approved: { state: 'ok', words: 'It may pay', title: 'Inside your limits. It does not need you.' },
  pending_approval: { state: 'careful', words: 'Waits for you', title: 'This one stops and waits for you.' },
  rejected: { state: 'stop', words: 'Refused', title: 'Refused by your rules.' },
}
const FAILED = { state: 'error' as GateState, words: 'No answer', title: 'The test did not run.' }

export default function PolicyTester({ agentId, onSpent, unsaved }: { agentId: string; onSpent: () => void; /** True while the rules on screen are not saved: the test uses the saved ones. */ unsaved?: boolean }) {
  const [amount, setAmount] = useState('10')
  const [payee, setPayee] = useState('agent://provider')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ status: string; policyNote: string } | null>(null)
  const id = useId()

  const run = async () => {
    setBusy(true)
    setResult(null)
    try {
      const res = await apiFetch('/api/instructions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ agentId, type: 'payment', amountUsd: Math.max(0, Number(amount) || 0), payee, memo: 'policy test' }),
        onWaking: () => setResult({ status: 'error', policyNote: 'Our server is waking up...' }),
      })
      const ix = await readJson<{ status?: string; policyNote?: string; error?: string }>(res)
      if (!res.ok) {
        setResult({ status: 'error', policyNote: explainError(res.status, ix.error) })
        return
      }
      setResult({ status: ix.status ?? 'error', policyNote: ix.policyNote ?? ix.error ?? '' })
      onSpent()
    } catch {
      setResult({ status: 'error', policyNote: 'Backend not reachable. It may be waking up, try again.' })
    } finally {
      setBusy(false)
    }
  }

  const shows = result ? (SHOWS[result.status] ?? FAILED) : null
  const gate: GateState = busy ? 'looking' : (shows?.state ?? 'idle')

  return (
    <Panel padding="none" className="flex flex-col overflow-hidden">
      <div className="px-5 pt-5 sm:px-7 sm:pt-7">
        <h2 className="text-[21px] font-semibold tracking-[-0.02em]">Test a payment</h2>
        <p className="mt-1.5 text-[15px] leading-snug text-foreground/75">
          It goes through your {unsaved ? 'saved ' : ''}rules for real. Nothing is sent from here, but it is written down in Payments, and one inside your limits counts toward today.
        </p>
        <form
          className="mt-5 grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            void run()
          }}
        >
          <div>
            <label htmlFor={`${id}-payee`} className="text-[15px] font-medium">Who gets it</label>
            <Input id={`${id}-payee`} value={payee} onChange={(e) => setPayee(e.target.value)} spellCheck={false} autoCapitalize="off" className="mt-1.5 font-mono text-[15px]" />
          </div>
          <div className="flex items-end gap-2.5">
            <div className="min-w-0 flex-1">
              <label htmlFor={`${id}-amount`} className="text-[15px] font-medium">How much, in USDC</label>
              <Input id={`${id}-amount`} type="number" min="0" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} className="mt-1.5 tabular-nums" />
            </div>
            <Button type="submit" disabled={busy} className="min-h-12">
              {busy ? 'Testing...' : 'Test it'}
            </Button>
          </div>
        </form>
        <div aria-live="polite" className="mt-4 min-h-[52px] text-[15px] leading-snug">
          {busy && result && <p className="text-foreground/80">{result.policyNote}</p>}
          {shows && !busy && (
            <>
              <p className={`text-[17px] font-semibold ${shows.state === 'ok' ? 'text-ok' : shows.state === 'careful' ? 'text-warn' : shows.state === 'stop' ? 'text-danger' : ''}`}>{shows.title}</p>
              {result?.policyNote && <p className="mt-1 text-foreground/80">{result.policyNote}</p>}
              {shows.state === 'careful' && (
                <Link to="/app/settlements" className="mt-1 inline-flex min-h-9 items-center font-medium text-accent underline-offset-4 hover:underline dark:text-[#b79cff]">
                  Answer it in Payments
                </Link>
              )}
            </>
          )}
        </div>
      </div>
      <div className="mt-2 flex justify-center">
        <Gate state={gate} words={busy ? undefined : (shows?.words ?? 'Who gets it?')} style={{ ['--u' as string]: '0.4px' }} />
      </div>
      <Rail height={19} />
    </Panel>
  )
}
