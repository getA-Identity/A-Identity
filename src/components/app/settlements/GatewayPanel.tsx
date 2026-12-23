import { useState } from 'react'
import { apiFetch } from '../../../lib/api'
import { Button } from '../../ui/button'
import { authHeaders } from '../../../store/auth'
import { DemoAmount, DemoError, DemoLine, DemoLines, DemoPanel, DemoPrepared, DemoRow, readDemo } from './DemoPanel'

type Result =
  | { executed: false; reason: string; gatewayWallet: string }
  | {
      executed: true
      recipient: string
      amountUsd: number
      unifiedBalanceUsd: number
      deposit: { amountUsd: number; depositTx?: string; explorerUrl?: string } | null
      transfer: { transferId?: string; maxFeeUsd?: number; forwardingFee?: string; destination?: string; error?: string }
      baseMint: { minted: boolean; beforeUsd: number | null; afterUsd: number | null; explorerUrl: string } | null
    }

/**
 * Circle Gateway: a chain-abstracted USDC balance. One click deposits (if needed) and
 * moves USDC from Arc to Base Sepolia via the Forwarding Service, minted on Base in
 * <500 ms, gaslessly (no wallet or gas needed there). Hits POST /api/arc/gateway-demo.
 */
export default function GatewayPanel() {
  const [amount, setAmount] = useState('0.1')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState<string | null>(null)

  const run = async () => {
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      const res = await apiFetch('/api/arc/gateway-demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ amountUsd: Number(amount) || 0.1 }),
        timeoutMs: 120_000,
      })
      if (res.status === 401 || res.status === 403) {
        setError('Sign in with a wallet or email link to move real USDC (guests are read-only).')
        return
      }
      setResult(await readDemo<Result>(res))
    } catch {
      setError('Could not run the Gateway transfer (our server may be waking up, try again).')
    } finally {
      setBusy(false)
    }
  }

  const minted = result?.executed && result.baseMint?.minted

  return (
    <DemoPanel
      title="One balance, spent on another chain (Circle Gateway)"
      says="The agent keeps its USDC on Arc and pays out on Base Sepolia. It needs no wallet and no gas there."
      more={
        <p>
          Your agent's USDC isn't stuck on one chain. One click moves it from Arc to Base Sepolia via Circle Gateway,
          minted on Base in under 500 ms, gaslessly (no wallet or gas there).
        </p>
      }
    >
      <DemoRow>
        <DemoAmount label="Amount" value={amount} onChange={setAmount} step="0.01" />
        <Button type="button" variant="inverse" onClick={run} disabled={busy} className="min-h-12">
          {busy ? 'Moving from Arc to Base...' : 'Send it to Base Sepolia'}
        </Button>
      </DemoRow>

      {error && <DemoError>{error}</DemoError>}
      {result && result.executed === false && <DemoPrepared>No signer is configured on the server: {result.reason}</DemoPrepared>}
      {result && result.executed && (
        <DemoLines>
          <DemoLine aside={`${result.unifiedBalanceUsd.toFixed(4)} USDC`}>The balance on Arc was read.</DemoLine>
          {result.deposit && <DemoLine href={result.deposit.explorerUrl}>{result.deposit.amountUsd} USDC was put into Gateway.</DemoLine>}
          {result.transfer.error ? (
            <DemoLine state="fail">The transfer failed: {result.transfer.error}</DemoLine>
          ) : (
            <DemoLine
              aside={[result.transfer.forwardingFee && `fee ~${result.transfer.forwardingFee} USDC`, result.transfer.transferId && `id ${result.transfer.transferId.slice(0, 8)}...`].filter(Boolean).join(', ') || undefined}
            >
              {result.amountUsd} USDC was forwarded to {result.transfer.destination}.
            </DemoLine>
          )}
          {result.baseMint && (
            <DemoLine state={minted ? 'done' : 'wait'} href={result.baseMint.explorerUrl} link="See it on Basescan">
              {minted ? `Minted on Base Sepolia without gas. The balance there went from ${result.baseMint.beforeUsd} to ${result.baseMint.afterUsd} USDC.` : 'The transfer is sent. Base is still minting it.'}
            </DemoLine>
          )}
        </DemoLines>
      )}
    </DemoPanel>
  )
}
