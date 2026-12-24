import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { apiFetch, readJson, explainError } from '../../../lib/api'
import { authHeaders } from '../../../store/auth'
import { plainNote } from '../plain'
import { Gate, type GateState } from '../../site/Gate'
import { Flood } from '../../site/Flood'
import { Rail } from '../../site/Rail'
import { Button } from '../../ui/button'
import { Input } from '../../ui/input'
import { Panel } from '../../ui/panel'

/**
 * One payment through the real rules, with the gate as the answer. The answer's colour spreads from
 * the gate's window over the whole block, as it does on a stage of the public site.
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
      setResult({ status: 'error', policyNote: 'No answer from our server. It may be waking up, try again.' })
    } finally {
      setBusy(false)
    }
  }

  const shows = result ? (SHOWS[result.status] ?? FAILED) : null
  const gate: GateState = busy ? 'looking' : (shows?.state ?? 'idle')

  return (
    <Panel tone="lilac" padding="none" className="relative isolate flex h-full flex-col overflow-hidden">
      <Flood answer={busy ? null : gate === 'ok' || gate === 'careful' || gate === 'stop' ? gate : null} at={{ x: '50%', y: '84%' }} />
      <div className="relative z-[1] px-6 pt-6 sm:px-8 sm:pt-8">
        <h2 className="text-title font-semibold">Test a payment</h2>
        <p className="mt-3 text-small text-foreground/80">
          It goes through your {unsaved ? 'saved ' : ''}rules for real. Nothing is sent from here, but it is written down in Payments, and one inside your limits counts toward today.
        </p>
        <form
          className="mt-6 grid gap-5"
          onSubmit={(e) => {
            e.preventDefault()
            void run()
          }}
        >
          <div>
            <label htmlFor={`${id}-payee`} className="text-small font-medium">Who gets it</label>
            <Input id={`${id}-payee`} value={payee} onChange={(e) => setPayee(e.target.value)} spellCheck={false} autoCapitalize="off" className="mt-2 font-mono text-small" />
          </div>
          <div className="flex items-end gap-3">
            <div className="min-w-0 flex-1">
              <label htmlFor={`${id}-amount`} className="text-small font-medium">How much, in USDC</label>
              <Input id={`${id}-amount`} type="number" min="0" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} className="mt-2 tabular-nums" />
            </div>
            <Button type="submit" disabled={busy} size="lg">
              {busy ? 'Testing...' : 'Test it'}
            </Button>
          </div>
        </form>
        <div aria-live="polite" className="mt-4 min-h-[76px] text-small leading-snug">
          {busy && result && <p className="text-foreground/80">{result.policyNote}</p>}
          {shows && !busy && (
            <>
              <p className={`text-body font-semibold ${shows.state === 'ok' ? 'text-ok' : shows.state === 'careful' ? 'text-warn' : shows.state === 'stop' ? 'text-danger' : ''}`}>{shows.title}</p>
              {result?.policyNote && <p className="mt-1 text-foreground/80">{plainNote(result.policyNote)}</p>}
              {shows.state === 'careful' && (
                <Link to="/app/settlements" className="mt-1 inline-flex min-h-9 items-center font-medium text-accent underline-offset-4 hover:underline">
                  Answer it in Payments
                </Link>
              )}
            </>
          )}
        </div>
      </div>
      <div className="relative z-[2] mt-auto flex justify-center pt-4">
        <Gate state={gate} words={busy ? undefined : (shows?.words ?? 'Who gets it?')} style={{ ['--u' as string]: '0.46px' }} />
      </div>
      <Rail height={22} className="relative z-[1]" />
    </Panel>
  )
}
