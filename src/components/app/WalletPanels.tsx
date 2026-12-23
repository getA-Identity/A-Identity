import { useCallback, useEffect, useState } from 'react'
import { ExternalLink, Wallet } from 'lucide-react'
import { authHeaders } from '../../store/auth'
import { apiFetch, readJson, explainError } from '../../lib/api'
import { invalidatePlatformAgents } from '../../lib/platformAgents'
import { Skeleton } from '../ui/skeleton'
import { Stat } from '../ui/stat'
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
export function CircleWalletPanel({ agentId }: { agentId: string }) {
  // Full explanation folds away; the panel leads with one sentence.
  const [cwHow, setCwHow] = useState(false)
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
        onWaking: () => setErr('Waking up the backend (free tier)…'),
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

  return (
    <section className="overflow-hidden rounded-2xl border border-usdc/25 bg-gradient-to-b from-usdc/[0.06] to-card p-6 shadow-[0_1px_3px_rgba(16,24,40,0.04)] sm:p-7">
      <div className="flex items-center gap-3">
        <div className="grid h-9 w-9 place-items-center rounded-xl bg-usdc text-white">
          <Wallet size={16} />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-[15px] font-semibold text-foreground">Circle Agent Wallet</h3>
            {has && (
              <span className="rounded-full bg-usdc/10 px-2 py-0.5 text-[10px] font-semibold text-usdc">
                Live on Arc
              </span>
            )}
          </div>
          <p className="text-xs font-medium text-foreground/60">A Circle-managed wallet, screened at the wallet layer</p>
        </div>
      </div>
      <div className="mb-4 mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-foreground/65">
        <span>Circle screens every transfer (sanctions, allow/block, freeze) and settles real USDC.</span>
        <button
          type="button"
          onClick={() => setCwHow((v) => !v)}
          aria-expanded={cwHow}
          className="font-semibold text-usdc hover:underline"
        >
          {cwHow ? 'Hide details' : 'How it works'}
        </button>
      </div>
      <div className={`cn-collapse ${cwHow ? 'cn-open' : ''}`}>
        <p className="pb-4 text-xs leading-relaxed text-foreground/65">
          Give the agent a <b>Circle-managed wallet</b> on Arc. Circle's hosted policy engine screens
          every transfer at the <b>wallet layer</b> (sanctions, address allow and block, and freeze) and
          settles real USDC. It complements the onchain vault: the server sets the spend cap, Circle
          screens at the wallet layer, and the vault contract enforces it onchain, reverting any payment over the cap.
        </p>
      </div>

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-4 w-40" />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="rounded-2xl border border-foreground/[0.06] bg-card px-4 py-3">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="mt-1.5 h-4 w-20" />
              </div>
            ))}
          </div>
        </div>
      ) : has ? (
        <div className="space-y-3">
          {addr && (
            <a
              href={wallet?.explorer ?? `${CHAIN_BY_ID.arc.explorer}/address/${addr}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-usdc hover:underline"
            >
              {short(addr)} <ExternalLink size={11} />
            </a>
          )}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Stat label="Wallet State" value={wallet?.state ?? (wallet?.configured === false ? 'Keys off' : 'Not set')} />
            <Stat label="USDC Balance" value={usdc ? `$${Number(usdc.amount).toFixed(2)}` : 'Not set'} />
            <Stat label="Network" value={wallet?.blockchain ?? 'ARC-TESTNET'} />
          </div>
          {wallet?.configured === false && wallet?.reason && (
            <p className="text-[11px] text-foreground/45">
              Wallet stored; live balance needs Circle keys on the backend. {wallet.reason}
            </p>
          )}
          <p className="text-[11px] text-foreground/45">
            Address payments now settle through Circle, screened by its hosted policy at the wallet layer.
          </p>
        </div>
      ) : (
        <button
          type="button"
          onClick={provision}
          disabled={busy}
          className="rounded-full bg-usdc px-4 py-2 text-sm font-semibold text-white transition-transform hover:scale-[1.02] disabled:opacity-50"
        >
          {busy ? 'Provisioning on Circle...' : 'Provision Circle Agent Wallet'}
        </button>
      )}
      {err && <div className="mt-3 text-xs text-red-600">{err}</div>}
    </section>
  )
}
