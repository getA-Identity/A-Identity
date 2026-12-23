import { useState } from 'react'
import { apiFetch } from '../../../lib/api'
import { authHeaders } from '../../../store/auth'
import { Button } from '../../ui/button'
import { Input } from '../../ui/input'
import { DemoAmount, DemoError, DemoLine, DemoLines, DemoPanel, DemoPrepared, DemoRow, readDemo } from './DemoPanel'

type Result =
  | { executed: false; reason: string; reverted?: boolean }
  | { executed: true; txHash: string; explorerUrl: string; count: number; totalUsd: number }

/**
 * Batched settlement via Arc's Multicall3From: settle many USDC transfers atomically in one
 * Arc tx, the EOA preserved as msg.sender for each (one Transfer per payment). Demonstrates
 * Arc-native batching for high-frequency agent payments. Hits POST /api/arc/batch-demo.
 */
export default function BatchPanel() {
  const [count, setCount] = useState('3')
  const [amount, setAmount] = useState('0.01')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState<string | null>(null)

  const run = async () => {
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      const res = await apiFetch('/api/arc/batch-demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ count: Number(count) || 3, amountUsd: Number(amount) || 0.01 }),
        timeoutMs: 120_000,
      })
      if (res.status === 401 || res.status === 403) {
        setError('Sign in with a wallet or email link to run a real batch (guests are read-only).')
        return
      }
      setResult(await readDemo<Result>(res))
    } catch {
      setError('Could not run the batch (our server may be waking up, try again).')
    } finally {
      setBusy(false)
    }
  }

  return (
    <DemoPanel
      title="Many payments in one transaction"
      says="An agent settles a whole burst at once: every payment goes through, or none does."
      more={
        <p>
          Settle many USDC payments atomically in one Arc transaction via the Multicall3From precompile. Each transfer
          keeps your wallet as the sender (one on-chain <code className="font-mono text-[15px]">Transfer</code> per payment), so an agent can pay a
          whole burst in a single transaction, all-or-nothing.
        </p>
      }
    >
      <DemoRow>
        <div>
          <label htmlFor="batch-count" className="text-[15px] font-medium">Payments</label>
          <Input id="batch-count" type="number" min="1" max="5" step="1" value={count} onChange={(e) => setCount(e.target.value)} className="mt-1.5 w-24 tabular-nums" />
        </div>
        <DemoAmount label="Each" value={amount} onChange={setAmount} step="0.01" />
        <Button type="button" variant="inverse" onClick={run} disabled={busy} className="min-h-12">
          {busy ? 'Settling on Arc...' : 'Settle them together'}
        </Button>
      </DemoRow>

      {error && <DemoError>{error}</DemoError>}
      {result && result.executed === false && (
        result.reverted ? <DemoError>The batch was reverted on chain, so none of it went through: {result.reason}</DemoError> : <DemoPrepared>No signer is configured on the server: {result.reason}</DemoPrepared>
      )}
      {result && result.executed && (
        <DemoLines>
          <DemoLine href={result.explorerUrl}>
            {result.count} payments, {result.totalUsd} USDC in all, settled in one Arc transaction with the wallet kept as the sender.
          </DemoLine>
        </DemoLines>
      )}
    </DemoPanel>
  )
}
