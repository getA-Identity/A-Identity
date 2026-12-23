import { useState } from 'react'
import { apiFetch } from '../../../lib/api'
import { Button } from '../../ui/button'
import { authHeaders } from '../../../store/auth'
import { Input } from '../../ui/input'
import { Notice } from '../../site/Notice'
import { DemoAmount, DemoError, DemoLine, DemoLines, DemoPanel, DemoPrepared, DemoRow, readDemo } from './DemoPanel'

type Decision = 'ALLOW' | 'WARN' | 'DENY'
type Result =
  | { executed: false; reason: string; tool: string; priceUsd: number }
  | {
      executed: true
      priceUsd: number
      buyer: string
      payTo: string
      payment: { rail: string; network: string; amountUsd: number; transaction?: string; explorerUrl?: string }
      riskCheck: { agentId: string; decision: Decision; risk: string; reasons: string[]; checkedAt: string }
    }

const short = (a?: string) => (a ? `${a.slice(0, 6)}...${a.slice(-4)}` : '-')

/** The verdict in the words of the paid check, and what the buying agent does with it. */
const SAID: Record<Decision, { word: string; tone: 'good' | 'careful' | 'stop'; next: string }> = {
  ALLOW: { word: 'Looks right', tone: 'good', next: 'The agent may go on and pay.' },
  WARN: { word: 'Be careful', tone: 'careful', next: 'The agent holds the payment for a person.' },
  DENY: { word: "Don't pay", tone: 'stop', next: 'The agent will not pay it.' },
}

/**
 * Trust Oracle dogfood: one of our own agents BUYS a risk_check over x402 (a gasless Arc
 * nanopayment via Circle Gateway) before it transacts, and acts on the ALLOW/WARN/DENY
 * verdict. The consumer side of the same Trust Oracle we list on Circle's Agent
 * Marketplace. Hits POST /api/arc/trust-oracle-demo.
 */
export default function TrustOraclePanel() {
  const [agentId, setAgentId] = useState('#849980')
  const [amount, setAmount] = useState('25')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState<string | null>(null)

  const run = async () => {
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      const res = await apiFetch('/api/arc/trust-oracle-demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ agentId: agentId.trim(), txContext: { amountUsd: Number(amount) || undefined, kind: 'payment' } }),
        timeoutMs: 120_000,
      })
      if (res.status === 401 || res.status === 403) {
        setError('Sign in with a wallet or email link to run a real x402 purchase (guests are read-only).')
        return
      }
      if (res.status === 400) {
        setError('Enter a counterparty agent id (platform id, ERC-8004 token id like #849980, or a 0x address).')
        return
      }
      setResult(await readDemo<Result>(res))
    } catch {
      setError('Could not run the risk check (our server may be waking up, try again).')
    } finally {
      setBusy(false)
    }
  }

  const decision = result?.executed ? result.riskCheck.decision : null

  return (
    <DemoPanel
      title="An agent buys a check before it pays"
      says="It pays 0.005 USDC, gets an answer about the other agent, and acts on it."
      more={
        <p>
          Before it pays a counterparty, a buyer agent buys a risk check from our Trust Oracle over x402 (a gasless Arc
          nanopayment via Circle Gateway) and acts on the ALLOW / WARN / DENY verdict. The same service we list on Circle's
          Agent Marketplace, used here by one of our own agents.
        </p>
      }
    >
      <DemoRow>
        <div className="w-full max-w-[220px]">
          <label htmlFor="oracle-agent" className="text-[15px] font-medium">Which agent</label>
          <Input id="oracle-agent" value={agentId} onChange={(e) => setAgentId(e.target.value)} placeholder="#849980 or 0x..." spellCheck={false} autoCapitalize="off" className="mt-1.5 font-mono text-[15px]" />
        </div>
        <DemoAmount label="About to pay" value={amount} onChange={setAmount} step="1" />
        <Button type="button" variant="inverse" onClick={run} disabled={busy} className="min-h-12">
          {busy ? 'Paying and checking...' : 'Buy a check, 0.005 USDC'}
        </Button>
      </DemoRow>

      {error && <DemoError>{error}</DemoError>}
      {result && result.executed === false && <DemoPrepared>No signer is configured on the server: {result.reason}</DemoPrepared>}
      {result && result.executed && decision && (
        <>
          <DemoLines>
            <DemoLine aside="Gateway batch">
              Paid {result.payment.amountUsd} USDC over x402, without gas, to {short(result.payTo)}.
            </DemoLine>
          </DemoLines>
          <Notice tone={SAID[decision].tone} title={SAID[decision].word} className="mt-4">
            <p>
              Agent <span className="font-mono text-[15px]">{result.riskCheck.agentId}</span>, risk {result.riskCheck.risk}. {SAID[decision].next}
            </p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-[15px] leading-snug">
              {result.riskCheck.reasons.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          </Notice>
        </>
      )}
    </DemoPanel>
  )
}
