import { useState } from 'react'
import { apiFetch } from '../../../lib/api'
import { authHeaders } from '../../../store/auth'
import { Button } from '../../ui/button'
import { DemoAmount, DemoError, DemoLine, DemoLines, DemoPanel, DemoPrepared, DemoRow, readDemo } from './DemoPanel'

type Step = { name: string; state: string; txHash?: string; explorerUrl?: string }
type Result =
  | { executed: false; reason: string; route: string }
  | { executed: true; amountUsd: number; route: string; state: string; steps: Step[]; reason?: string }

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
        setError('Sign in with a wallet or email link to bridge real USDC (guests are read-only).')
        return
      }
      setResult(await readDemo<Result>(res))
    } catch {
      setError('Could not run the CCTP bridge (attestation can take a bit, try again).')
    } finally {
      setBusy(false)
    }
  }

  const minted = result?.executed && result.steps.some((s) => s.name.toLowerCase().includes('mint') && s.state === 'success')

  return (
    <DemoPanel
      title="Move USDC to another chain (Circle CCTP)"
      says="USDC is burned on Arc and made again on Base Sepolia. It is the real USDC on both sides, never a wrapped copy."
      more={
        <p>
          The canonical cross-chain rail: USDC is burned on Arc and minted natively on Base Sepolia, never wrapped.
          Distinct from Gateway's unified-balance forwarding; this is CCTPv2 burn-and-mint.
        </p>
      }
    >
      <DemoRow>
        <DemoAmount label="Amount, at least 1" value={amount} onChange={setAmount} min="1" step="0.5" />
        <Button type="button" variant="inverse" onClick={run} disabled={busy} className="min-h-12">
          {busy ? 'Burning and minting...' : 'Move it to Base Sepolia'}
        </Button>
      </DemoRow>
      <p className="mt-2.5 text-[15px] text-foreground/75">The least is 1 USDC, because of the CCTPv2 fee.</p>

      {error && <DemoError>{error}</DemoError>}
      {result && result.executed === false && <DemoPrepared>No signer is configured on the server: {result.reason}</DemoPrepared>}
      {result && result.executed && (
        <>
          <p className="mt-6 text-[15px] text-foreground/80">
            {result.route}, {result.amountUsd} USDC. State: {result.state}.
          </p>
          <DemoLines>
            {result.steps.length === 0 && <DemoLine state="wait">Sent. Waiting for the steps to be confirmed.</DemoLine>}
            {result.steps.map((s, i) => (
              <DemoLine key={`${s.name}-${i}`} state={s.state === 'success' ? 'done' : 'wait'} aside={s.state} href={s.explorerUrl}>
                <span className="inline-block first-letter:uppercase">{s.name}</span>
              </DemoLine>
            ))}
            {minted && <DemoLine>Minted natively on Base Sepolia. Burn and mint are complete.</DemoLine>}
          </DemoLines>
        </>
      )}
    </DemoPanel>
  )
}
