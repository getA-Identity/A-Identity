import { useState } from 'react'
import { apiFetch } from '../../../lib/api'
import { Button } from '../../ui/button'
import { usdc } from '../money'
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
        setError('Sign in with a wallet or email link to make a real small payment (guests are read-only).')
        return
      }
      setResult(await readDemo<Result>(res))
    } catch {
      setError('Could not make the payment (our server may be waking up, try again).')
    } finally {
      setBusy(false)
    }
  }

  const settled = result?.executed && result.settle.success
  const short = (a?: string) => (a ? `${a.slice(0, 6)}...${a.slice(-4)}` : '-')

  return (
    <DemoPanel
      title="Pay a tenth of a cent, with no fee"
      says="The payer only signs. Circle sends many such payments together, so a very small one is worth making."
      more={
        <p>
          The second x402 rail: the payer signs an EIP-3009 authorization off-chain (zero gas) and Circle Gateway settles
          it in a batch, making true sub-cent USDC payments economical for high-frequency agent traffic.
        </p>
      }
    >
      <DemoRow>
        <DemoAmount label="Amount" value={amount} onChange={setAmount} step="0.001" />
        <Button type="button" variant="inverse" onClick={run} disabled={busy} size="lg">
          {busy ? 'Paying...' : 'Pay it with no fee'}
        </Button>
      </DemoRow>

      {error && <DemoError>{error}</DemoError>}
      {result && result.executed === false && (
        <DemoPrepared>
          Our server has no wallet set up for this:  {result.reason}
          
        </DemoPrepared>
      )}
      {result && result.executed && (
        <DemoLines>
          {result.deposit && <DemoLine href={result.deposit.explorerUrl}>{usdc(result.deposit.amountUsd)} was put into the balance at Circle first.</DemoLine>}
          <DemoLine>The payer signed. That cost nothing.</DemoLine>
          {/* What was signed for, not yet a payment: the last line says whether it was paid. */}
          <DemoLine state={settled ? 'done' : 'wait'}>
            {usdc(result.amountUsd)} to {short(result.payTo)}, from the balance at Circle.
          </DemoLine>
          <DemoLine
            state={settled ? 'done' : 'fail'}
            
            href={result.settle.explorerUrl}
            link="See the receipt"
          >
            {settled ? 'Paid through Circle, together with other payments. Neither side paid a fee.' : `Not paid${result.settle.errorReason ? `: ${result.settle.errorReason}` : '.'}`}
          </DemoLine>
        </DemoLines>
      )}
    </DemoPanel>
  )
}
