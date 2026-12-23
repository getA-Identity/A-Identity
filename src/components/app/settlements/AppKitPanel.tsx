import { useEffect, useState } from 'react'
import { apiFetch } from '../../../lib/api'
import { authHeaders } from '../../../store/auth'
import { Button } from '../../ui/button'
import { DemoAmount, DemoError, DemoLine, DemoLines, DemoPanel, DemoPrepared, DemoRow, readDemo } from './DemoPanel'

type Capability = { name: string; supported: boolean; note?: string }
type Caps = {
  chain: string
  chainId: number
  capabilities: Capability[]
  tokens: { usdc?: string | null; eurc?: string | null }
  swapTestnetsSupported: string[]
  explorerUrl?: string
}
type SwapResult = {
  executed: boolean
  route: string
  amountUsd: number
  tokenIn: string
  tokenOut: string
  txHash?: string
  explorerUrl?: string
  state?: string
  reason?: string
}

/**
 * Circle App Kit on Arc: Send, Bridge, Swap and Unified Balance in one SDK, with the
 * swap actually run here.
 *
 * The reason this panel exists rather than a paragraph: App Kit supports swap on exactly
 * one testnet, and it is Arc. The capability strip below is read from the SDK's own chain
 * table at request time (GET /api/arc/appkit), so the claim is computed, not typed by us.
 * The button then swaps real USDC for EURC on Arc through the same kit.
 */
export default function AppKitPanel() {
  const [caps, setCaps] = useState<Caps | null>(null)
  const [amount, setAmount] = useState('1')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<SwapResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    apiFetch('/api/arc/appkit')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => alive && d && setCaps(d as Caps))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  const run = async () => {
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      const res = await apiFetch('/api/arc/appkit-swap-demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ amountUsd: Number(amount) || 1 }),
        timeoutMs: 180_000,
      })
      if (res.status === 401 || res.status === 403) {
        setError('Sign in with a wallet or email link to run a real swap (guests are read-only).')
        return
      }
      setResult(await readDemo<SwapResult>(res))
    } catch {
      setError('Could not run the App Kit swap. The route can be busy; try again in a moment.')
    } finally {
      setBusy(false)
    }
  }

  const onlyArc = caps?.swapTestnetsSupported.length === 1 && caps.swapTestnetsSupported[0] === 'Arc_Testnet'

  return (
    <DemoPanel
      title="Swap USDC for EURC (Circle App Kit)"
      says={
        <>
          One library for the money moves an agent needs. This runs one of them for real.
          {onlyArc && ' Arc Testnet is the only testnet App Kit can swap on, which is why the swap is here and nowhere else.'}
        </>
      }
      moreTitle="What App Kit can do on this chain"
      more={
        caps ? (
          <>
            <p>Read from App Kit's own chain table when this page loads, so it says what the library says.</p>
            <ul className="mt-3 divide-y divide-foreground/15 border-y border-foreground/15">
              {caps.capabilities.map((c) => (
                <li key={c.name} className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 py-2.5 text-[15px]">
                  <span className="min-w-[9rem] font-medium">{c.name}</span>
                  <span className={c.supported ? 'text-ok' : 'text-foreground/75'}>{c.supported ? 'Supported' : 'Not supported'}</span>
                  {c.note && <span className="w-full text-foreground/75">{c.note}</span>}
                </li>
              ))}
            </ul>
            {caps.tokens?.eurc && (
              <p className="mt-3 break-all font-mono text-sm">
                USDC {caps.tokens.usdc?.slice(0, 10)}..., EURC {caps.tokens.eurc.slice(0, 10)}..., chain {caps.chainId}
              </p>
            )}
          </>
        ) : (
          <p>Reading App Kit's supported chains...</p>
        )
      }
    >
      <DemoRow>
        <DemoAmount label="Amount" value={amount} onChange={setAmount} min="0.01" step="0.5" />
        <Button type="button" variant="inverse" onClick={run} disabled={busy} className="min-h-12">
          {busy ? 'Swapping...' : 'Swap it for EURC'}
        </Button>
      </DemoRow>

      {error && <DemoError>{error}</DemoError>}
      {result && !result.executed && <DemoPrepared>{result.reason}</DemoPrepared>}
      {result?.executed && (
        <DemoLines>
          <DemoLine aside={result.state} href={result.explorerUrl}>
            {result.amountUsd} {result.tokenIn} swapped for {result.tokenOut}. {result.route}
          </DemoLine>
        </DemoLines>
      )}
    </DemoPanel>
  )
}
