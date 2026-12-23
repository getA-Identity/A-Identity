import { useCallback, useEffect, useState } from 'react'
import { authHeaders } from '../../store/auth'
import { apiFetch, readJson, explainError } from '../../lib/api'
import { invalidatePlatformAgents } from '../../lib/platformAgents'
import { Fold, Folds } from '../site/Fold'
import { Tag } from '../site/Tag'
import { Button } from '../ui/button'
import { DisplayHeading } from '../ui/display'
import { Panel } from '../ui/panel'
import { Skeleton } from '../ui/skeleton'
import TextLink from './TextLink'
import { CHAIN_BY_ID } from '../../lib/chains'

const short = (a: string) => (a.length > 14 ? `${a.slice(0, 8)}...${a.slice(-4)}` : a)

type CircleWalletState = {
  circleWalletId: string | null
  circleWalletAddress?: string | null
  configured?: boolean
  walletAddress?: string | null
  blockchain?: string | null
  state?: string | null
  balances?: { amount: string; symbol?: string; tokenAddress?: string }[]
  explorer?: string | null
  reason?: string
  error?: string
}

/**
 * Provision a Circle Agent Wallet for the agent: the hosted wallet layer enforcement
 * layer that complements the on-chain vault. The agent's USDC lives in a Circle-managed
 * wallet on Arc whose hosted policy engine SCREENS every transfer (sanctions, address
 * allow/block, freeze). Precise by design: Circle screens at the wallet layer; the spend
 * cap stays on our server + the on-chain vault. Credential-gated behind Circle keys.
 */
export function CircleWalletPanel({ agentId, first = false }: { agentId: string; /** True when the agent has no wallet at all, so this is the one thing to do. */ first?: boolean }) {
  const [wallet, setWallet] = useState<CircleWalletState | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await apiFetch(`/api/agents/circle-wallet?agentId=${agentId}`)
      setWallet(await readJson<CircleWalletState>(res))
      setErr(null)
    } catch {
      setErr('Could not load Circle wallet status.')
    } finally {
      setLoading(false)
    }
  }, [agentId])

  useEffect(() => {
    if (agentId) load()
  }, [agentId, load])

  const provision = async () => {
    setBusy(true)
    setErr(null)
    try {
      const res = await apiFetch('/api/agents/circle-wallet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        // primary: an agent with no wallet takes the hosted one as its wallet.
        body: JSON.stringify({ agentId, fund: true, primary: true }),
        timeoutMs: 90_000, // Circle provisions + funds the wallet on-chain; can be slow
        onWaking: () => setErr('Our server is waking up...'),
      })
      const j = await readJson<{ error?: string; funded?: { error?: string } | null }>(res)
      if (!res.ok) {
        setErr(explainError(res.status, j.error))
        return
      }
      // The wallet exists either way. If its starter funding did not go out, say why.
      setErr(j.error ?? j.funded?.error ?? null)
      await load()
      // The agent may have just taken this wallet as its own: let every screen read it again.
      invalidatePlatformAgents()
    } catch {
      setErr('Provisioning timed out. It runs on Circle + on-chain and can be slow, give it a moment and try again.')
    } finally {
      setBusy(false)
    }
  }

  const has = !!wallet?.circleWalletId
  const addr = wallet?.circleWalletAddress ?? wallet?.walletAddress ?? null
  const usdc = wallet?.balances?.find((b) => (b.symbol ?? '').toUpperCase().includes('USDC'))

  const facts = [
    ['State', wallet?.state ?? (wallet?.configured === false ? 'Keys off' : 'Not set')],
    ['USDC balance', usdc ? `$${Number(usdc.amount).toFixed(2)}` : 'Not set'],
    ['Network', wallet?.blockchain ?? 'ARC-TESTNET'],
  ] as const

  return (
    <Panel>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <DisplayHeading size="sub" as="h2">
          Circle Agent Wallet
        </DisplayHeading>
        {has && <Tag tone="live">Live on Arc</Tag>}
      </div>
      <p className="mt-2 max-w-[62ch] text-base leading-relaxed text-foreground/80">
        A Circle-managed wallet, screened at the wallet layer. Circle screens every transfer (sanctions, allow/block, freeze) and settles real USDC.
      </p>

      {loading ? (
        <div className="mt-6 grid gap-5 sm:grid-cols-3" aria-label="Reading the Circle wallet">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-12 w-full max-w-[200px]" />
          ))}
        </div>
      ) : has ? (
        <>
          <dl className="mt-6 grid gap-x-8 gap-y-4 sm:grid-cols-3">
            {facts.map(([k, v]) => (
              <div key={k}>
                <dt className="text-[15px] text-foreground/75">{k}</dt>
                <dd className="mt-0.5 text-[17px] font-semibold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
          {addr && (
            <TextLink href={wallet?.explorer ?? `${CHAIN_BY_ID.arc.explorer}/address/${addr}`} className="mt-4 font-mono" title={addr}>
              {short(addr)}
            </TextLink>
          )}
          {wallet?.configured === false && wallet?.reason && (
            <p className="mt-2 text-[15px] text-foreground/75">Wallet stored; live balance needs Circle keys on the backend. {wallet.reason}</p>
          )}
          <p className="mt-2 text-[15px] text-foreground/75">Address payments now settle through Circle, screened by its hosted policy at the wallet layer.</p>
        </>
      ) : (
        <Button type="button" variant={first ? 'default' : 'secondary'} onClick={provision} disabled={busy} className="mt-6">
          {busy ? 'Creating it on Circle...' : 'Create a Circle Agent Wallet'}
        </Button>
      )}
      {err && (
        <p role="alert" className="mt-4 text-base font-medium text-danger">
          {err}
        </p>
      )}

      <Folds className="mt-7">
        <Fold size="sm" title="How it works">
          Give the agent a <b>Circle-managed wallet</b> on Arc. Circle's hosted policy engine screens every transfer at the <b>wallet layer</b> (sanctions, address allow and block, and freeze) and settles real USDC. It complements the onchain vault: the server sets the spend cap, Circle screens at the wallet layer, and the vault contract enforces it onchain, reverting any payment over the cap.
        </Fold>
      </Folds>
    </Panel>
  )
}
