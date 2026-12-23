import { useState } from 'react'
import { apiFetch } from '../../../lib/api'
import { Button } from '../../ui/button'
import { authHeaders } from '../../../store/auth'
import { DemoAmount, DemoError, DemoLine, DemoLines, DemoPanel, DemoPrepared, DemoRow, readDemo } from './DemoPanel'

type Result =
  | { executed: false; reason: string; verifyingContract?: string }
  | {
      executed: true
      amountUsd: number
      network: string
      payTo: string
      verifyingContract: string
      gatewayBalanceBefore: number
      gatewayBalanceAfter: number
      deposit: { amountUsd: number; depositTx?: string; explorerUrl?: string } | null
      authorization: { from: string; to: string; value: string; nonce: string }
      settle: { success: boolean; errorReason?: string; transaction?: string; network?: string; payer?: string; explorerUrl?: string }
    }

/**
 * Circle Nanopayments: gas-free, sub-cent USDC over Gateway batched settlement. One
 * click makes the server signer sign an EIP-3009 authorization OFFCHAIN (zero gas) and
 * settle it through Circle Gateway on Arc. Hits POST /api/arc/nanopay-demo. This is the
 * second x402 rail alongside the on-chain self-verifying one.
 */
export default function NanopayPanel() {
  const [amount, setAmount] = useState('0.001')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState<string | null>(null)

  const run = async () => {
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      const res = await apiFetch('/api/arc/nanopay-demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ amountUsd: Number(amount) || 0.001 }),
        timeoutMs: 120_000,
      })
      if (res.status === 401 || res.status === 403) {
        setError('Sign in with a wallet or email link to run a real nanopayment (guests are read-only).')
        return
      }
      setResult(await readDemo<Result>(res))
    } catch {
      setError('Could not run the nanopayment (our server may be waking up, try again).')
    } finally {
      setBusy(false)
    }
  }

  const settled = result?.executed && result.settle.success
  const short = (a?: string) => (a ? `${a.slice(0, 6)}...${a.slice(-4)}` : '-')

  return (
    <DemoPanel
      title="Pay a tenth of a cent, without gas (Circle Nanopayments)"
      says="The payer only signs. Circle Gateway settles many such payments together, so a very small one is worth making."
      more={
        <p>
          The second x402 rail: the payer signs an EIP-3009 authorization off-chain (zero gas) and Circle Gateway settles
          it in a batch, making true sub-cent USDC payments economical for high-frequency agent traffic.
        </p>
      }
    >
      <DemoRow>
        <DemoAmount label="Amount" value={amount} onChange={setAmount} step="0.001" />
        <Button type="button" variant="inverse" onClick={run} disabled={busy} className="min-h-12">
          {busy ? 'Signing and settling...' : 'Pay it without gas'}
        </Button>
      </DemoRow>

      {error && <DemoError>{error}</DemoError>}
      {result && result.executed === false && (
        <DemoPrepared>
          No signer is configured on the server: {result.reason}
          {result.verifyingContract && <span className="mt-1 block break-all font-mono text-sm">GatewayWalletBatched: {result.verifyingContract}</span>}
        </DemoPrepared>
      )}
      {result && result.executed && (
        <DemoLines>
          {result.deposit && <DemoLine href={result.deposit.explorerUrl}>The Gateway balance was topped up with {result.deposit.amountUsd} USDC.</DemoLine>}
          <DemoLine aside={`nonce ${short(result.authorization.nonce)}`}>The payer signed, off chain, with no gas (EIP-3009).</DemoLine>
          {/* What was signed for, not yet a payment: the last line says whether it settled. */}
          <DemoLine state={settled ? 'done' : 'wait'}>
            {result.amountUsd} USDC to {short(result.payTo)}, from the Gateway balance.
          </DemoLine>
          <DemoLine
            state={settled ? 'done' : 'fail'}
            aside={settled && result.settle.transaction ? `batch ${result.settle.transaction.slice(0, 8)}...` : undefined}
            href={result.settle.explorerUrl}
            link="See the settlement"
          >
            {settled ? 'Settled through Circle Gateway, batched on chain. Neither side paid gas.' : `Not settled${result.settle.errorReason ? `: ${result.settle.errorReason}` : '.'}`}
          </DemoLine>
        </DemoLines>
      )}
    </DemoPanel>
  )
}
