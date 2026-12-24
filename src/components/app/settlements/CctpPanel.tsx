import { useState } from 'react'
import { apiFetch } from '../../../lib/api'
import { authHeaders } from '../../../store/auth'
import { Button } from '../../ui/button'
import { usdc } from '../money'
import { DemoAmount, DemoError, DemoLine, DemoLines, DemoPanel, DemoPrepared, DemoRow, readDemo } from './DemoPanel'

type Step = { name: string; state: string; txHash?: string; explorerUrl?: string }
type Result =
  | { executed: false; reason: string; route: string }
  | { executed: true; amountUsd: number; route: string; state: string; steps: Step[]; reason?: string }

/** Each step of the move, in words. A step we have no words for keeps its own name. */
function stepWords(name: string): string {
  const n = name.toLowerCase()
  if (n.includes('approve')) return 'The wallet allows the move'
  if (n.includes('burn')) return 'Taken off Arc'
  if (n.includes('attest')) return 'Circle confirms it'
  if (n.includes('mint')) return 'Given out on Base'
  return name
}

/**
 * Circle CCTP: native USDC cross-chain via burn-and-mint (Bridge Kit / CCTPv2). One
 * click burns USDC on Arc and mints it natively on Base Sepolia, never wrapped. This
 * is the canonical bridge, distinct from Gateway's unified-balance Forwarding Service.
 * Hits POST /api/arc/cctp-demo.
 */
export default function CctpPanel() {
  const [amount, setAmount] = useState('1')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState<string | null>(null)

  const run = async () => {
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      const res = await apiFetch('/api/arc/cctp-demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ amountUsd: Number(amount) || 1 }),
        timeoutMs: 180_000,
      })
      if (res.status === 401 || res.status === 403) {
        setError('Sign in with a wallet or email link to move real USDC (guests are read-only).')
        return
      }
      setResult(await readDemo<Result>(res))
    } catch {
      setError('Could not move the money. It can take a while, try again.')
    } finally {
      setBusy(false)
    }
  }

  const minted = result?.executed && result.steps.some((s) => s.name.toLowerCase().includes('mint') && s.state === 'success')

  return (
    <DemoPanel
      title="Move USDC to another network"
      says="Circle takes the USDC off Arc and gives the same amount out on Base. It is Circle's own USDC on both sides, never a copy."
      more={
        <p>
          The canonical cross-chain rail: USDC is burned on Arc and minted natively on Base Sepolia, never wrapped.
          Distinct from Gateway's unified-balance forwarding; this is CCTPv2 burn-and-mint.
        </p>
      }
    >
      <DemoRow>
        <DemoAmount label="Amount, at least 1" value={amount} onChange={setAmount} min="1" step="0.5" />
        <Button type="button" variant="inverse" onClick={run} disabled={busy} size="lg">
          {busy ? 'Moving...' : 'Move it to Base'}
        </Button>
      </DemoRow>
      <p className="mt-2.5 text-small text-foreground/75">The least is 1 USDC, because of Circle's fee.</p>

      {error && <DemoError>{error}</DemoError>}
      {result && result.executed === false && <DemoPrepared>Our server has no wallet set up for this:  {result.reason}</DemoPrepared>}
      {result && result.executed && (
        <>
          <p className="mt-6 text-small text-foreground/80">
            {usdc(result.amountUsd)}, from Arc to Base. {result.state === 'success' ? 'Done.' : 'Not finished yet.'}
          </p>
          <DemoLines>
            {result.steps.length === 0 && <DemoLine state="wait">Sent. Waiting for the steps to be confirmed.</DemoLine>}
            {result.steps.map((s, i) => (
              <DemoLine key={`${s.name}-${i}`} state={s.state === 'success' ? 'done' : 'wait'} href={s.explorerUrl}>
                {stepWords(s.name)}
              </DemoLine>
            ))}
            {minted && <DemoLine>It arrived on Base.</DemoLine>}
          </DemoLines>
        </>
      )}
    </DemoPanel>
  )
}
