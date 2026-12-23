import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { RefreshCw } from 'lucide-react'
import { BACKEND_UNREACHABLE } from '../../lib/mcpBase'
import { apiFetch, readJson, explainError } from '../../lib/api'
import { authHeaders } from '../../store/auth'
import { fetchPlatformAgents, subscribePlatformAgents } from '../../lib/platformAgents'
import { pickPrimaryAgent } from '../../lib/pickAgent'
import { short } from '../../lib/format'
import { paymentWord } from '../../lib/payment-words'
import { CircleWalletPanel } from '../../components/app/WalletPanels'
import AgentSelect from '../../components/app/AgentSelect'
import AppPage from '../../components/app/AppPage'
import TextLink from '../../components/app/TextLink'
import { CopyButton } from '../../components/site/CopyButton'
import { EmptyState } from '../../components/site/EmptyState'
import { Notice } from '../../components/site/Notice'
import { Button } from '../../components/ui/button'
import { DisplayHeading } from '../../components/ui/display'
import { Skeleton } from '../../components/ui/skeleton'
import { useSelectedAgent } from '../../store/agent'
import { CHAIN_BY_ID } from '../../lib/chains'

const FAUCET = 'https://faucet.circle.com'

type Agent = { id: string; name: string; walletAddress: string | null }
type Balance = { address: string; balance: string | null; symbol: string; source: string }
type AssetBalances = { usdcUsd: number; eurcUsd: number }
type Gateway = { available: number; pending: number }
type Instruction = {
  id: string
  amountUsd: number
  count: number
  payee: string
  status: string
  policyNote: string
  txHash?: string
  explorerUrl?: string
  createdAt: string
}

/** Both files share one geometry (a r=9 circle inset in a 24 box), so the marks line up
 *  optically at any size. */
const TOKEN_ICON: Record<string, string> = {
  USDC: '/tokens/usdc.svg',
  EURC: '/tokens/eurc.svg',
}

function TokenIcon({ symbol, size = 22 }: { symbol: string; size?: number }) {
  const src = TOKEN_ICON[symbol]
  // No silent fallback shape: an unknown symbol renders nothing rather than a
  // made-up mark that would read as this token's real brand.
  if (!src) return null
  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      style={{ width: size, height: size }}
      className="shrink-0 rounded-full"
    />
  )
}

export default function Wallet() {
  const [agents, setAgents] = useState<Agent[]>([])
  const agentId = useSelectedAgent((s) => s.agentId)
  const syncRoster = useSelectedAgent((s) => s.syncRoster)
  const [balance, setBalance] = useState<Balance | null>(null)
  const [assets, setAssets] = useState<AssetBalances | null>(null)
  const [gw, setGw] = useState<Gateway | null>(null)
  const [txs, setTxs] = useState<Instruction[]>([])
  const [txsLoaded, setTxsLoaded] = useState(false)
  const [loadingBal, setLoadingBal] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  // Whether each read has come back, so a silent source reads "No answer" and not a loading bar
  // that never ends.
  const [balanceRead, setBalanceRead] = useState(false)
  const [gwRead, setGwRead] = useState(false)
  const [assetsRead, setAssetsRead] = useState(false)

  const loadAgents = useCallback(async (force = false) => {
    try {
      const data = await fetchPlatformAgents<Agent>({ force })
      setAgents(data.agents)
      syncRoster(data.agents.map((a) => a.id), pickPrimaryAgent(data.agents)?.id)
      setError(null)
    } catch {
      setError(BACKEND_UNREACHABLE)
    } finally {
      setLoaded(true)
    }
  }, [syncRoster])

  useEffect(() => {
    loadAgents()
    // Refresh the roster when an agent is created/anchored elsewhere in the app.
    return subscribePlatformAgents(() => loadAgents(true))
  }, [loadAgents])

  const agent = agents.find((a) => a.id === agentId)

  // `isActive` guards every setState so a late response for a previously-selected agent
  // can't clobber the state of the one now shown.
  const refresh = useCallback(async (a: Agent | undefined, isActive: () => boolean = () => true) => {
    if (!a) return
    // Real recent payments for this agent.
    apiFetch(`/api/instructions?agentId=${a.id}`)
      .then((r) => r.json())
      .then((d: { instructions: Instruction[] }) => { if (isActive()) setTxs([...d.instructions].reverse().slice(0, 8)) })
      .catch(() => { if (isActive()) setTxs([]) })
      .finally(() => { if (isActive()) setTxsLoaded(true) })
    // Live USDC and EURC balances read from Arc via the treasury read.
    apiFetch(`/api/agents/treasury?agentId=${a.id}`)
      .then((r) => readJson<{ balances?: AssetBalances; error?: string }>(r))
      .then((d) => { if (isActive()) setAssets(d.balances ?? null) })
      .catch(() => { if (isActive()) setAssets(null) })
      .finally(() => { if (isActive()) setAssetsRead(true) })
    if (a.walletAddress) {
      // Circle Gateway unified balance: the chain-abstracted USDC this wallet can
      // mint on any supported chain. Read live; absent when Gateway has nothing.
      apiFetch(`/api/arc/gateway-balance?address=${a.walletAddress}`)
        .then((r) => readJson<{ available?: number; pending?: number }>(r))
        .then((d) => {
          if (isActive()) setGw(typeof d.available === 'number' ? { available: d.available, pending: d.pending ?? 0 } : null)
        })
        .catch(() => { if (isActive()) setGw(null) })
        .finally(() => { if (isActive()) setGwRead(true) })
      // Live on-chain USDC balance on Arc.
      if (isActive()) setLoadingBal(true)
      try {
        const r = await apiFetch(`/api/wallet-balance?address=${a.walletAddress}`)
        const b = await readJson<Balance>(r)
        if (isActive()) setBalance(b)
      } catch {
        if (isActive()) setBalance(null)
      } finally {
        if (isActive()) {
          setLoadingBal(false)
          setBalanceRead(true)
        }
      }
    } else if (isActive()) {
      setBalance(null)
      setGw(null)
    }
  }, [])

  useEffect(() => {
    let active = true
    setBalanceRead(false)
    setGwRead(false)
    setAssetsRead(false)
    if (agent) refresh(agent, () => active)
    return () => { active = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentId, agent?.walletAddress])

  // Starter funding for a wallet that is still empty: sent once per agent by the server, inside
  // its ceilings. The answer says what happened, and the faucet link stays for when it says no.
  const [starterBusy, setStarterBusy] = useState(false)
  const [starterNote, setStarterNote] = useState<string | null>(null)
  // The agent on screen now. A send can take a minute, and its answer belongs to the agent it
  // was sent for: if another one is open by then, nothing is written onto its page.
  const shownAgentId = useRef(agentId)
  const sendStarter = async () => {
    if (!agent) return
    const sentFor = agent.id
    const stillShown = () => shownAgentId.current === sentFor
    setStarterBusy(true)
    setStarterNote(null)
    try {
      const res = await apiFetch('/api/agents/starter-funding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ agentId: agent.id }),
        timeoutMs: 60_000,
      })
      const d = await readJson<{ error?: string; already?: boolean; funded?: { amountUsd?: number; unconfirmed?: boolean; error?: string } }>(res)
      if (!stillShown()) return
      if (!res.ok) setStarterNote(explainError(res.status, d.error))
      else if (d.funded?.error) setStarterNote(d.funded.error)
      else if (d.funded?.unconfirmed) setStarterNote(`${d.funded.amountUsd} test USDC was sent and is waiting for the chain to confirm.`)
      else if (d.already) setStarterNote('This wallet already received its starter funding.')
      else setStarterNote(`${d.funded?.amountUsd} test USDC arrived.`)
      await refresh(agent, stillShown)
    } catch {
      if (stillShown()) setStarterNote('Could not send it just now. Try again in a moment, or use the faucet.')
    } finally {
      setStarterBusy(false)
    }
  }
  useEffect(() => {
    shownAgentId.current = agentId
    setStarterNote(null)
  }, [agentId])

  const bal = balance?.balance != null ? Number(balance.balance) : null

  // The total only sums what was really read. Without an answer from Arc there is no total, and
  // without one from Gateway it is the Arc wallet alone, and says so.
  const total = bal == null ? null : bal + (gw?.available ?? 0)
  const reading = loadingBal || !balanceRead
  const parts: { label: string; value: number | null; busy: boolean; note?: string }[] = [
    { label: 'On Circle Arc', value: bal, busy: reading },
    {
      label: 'In Circle Gateway',
      value: gw?.available ?? null,
      busy: !gwRead,
      note: gw && gw.pending > 0 ? `+${gw.pending.toFixed(2)} pending` : 'usable on any chain it supports',
    },
  ]

  return (
    <AppPage title="Wallet" description="Your agent's Arc wallet. The balance is read live from Arc testnet, and you set what it may spend in Limits.">
      <div className="flex flex-col gap-5">
        {error && (
          <Notice tone="careful" title="The wallet could not be read" role="alert">
            {error}
          </Notice>
        )}

        {!loaded && !agent && <Skeleton className="h-[320px] w-full rounded-[32px]" />}

        {loaded && agents.length === 0 && !error && (
          <EmptyState
            title="No agent yet, so no wallet"
            action={
              <Button asChild>
                <Link to="/app/agent-id">Register an agent</Link>
              </Button>
            }
          >
            Register one in Agent ID to get a wallet.
          </EmptyState>
        )}

        {agent && (
          <>
            <AgentSelect agents={agents} inline className="mb-1" />

            {/* The money: one figure, and under it the two places it was read from. */}
            <section data-tour="balance" aria-labelledby="balance-title" className="rounded-[32px] bg-ink">
              <div className="dark p-6 text-cream sm:p-9 lg:p-11">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 id="balance-title" className="text-[17px] font-medium text-cream/85">
                    What {agent.name} has
                  </h2>
                  {agent.walletAddress && (
                    <Button type="button" variant="ghost" onClick={() => refresh(agent)} disabled={loadingBal} className="-my-2 -mr-3 text-cream hover:bg-cream/10">
                      <RefreshCw size={17} aria-hidden="true" className={loadingBal ? 'animate-spin motion-reduce:animate-none' : ''} /> Refresh
                    </Button>
                  )}
                </div>

                {agent.walletAddress ? (
                  <>
                    <div aria-live="polite" className="mt-5 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                      {reading ? (
                        <>
                          <span className="sr-only">Reading the balance</span>
                          <Skeleton className="h-[clamp(3rem,2rem+5vw,6rem)] w-[min(80%,360px)]" />
                        </>
                      ) : total == null ? (
                        <span className="text-[clamp(2rem,1.5rem+2.4vw,3.25rem)] font-semibold leading-none tracking-[-0.04em]">No answer</span>
                      ) : (
                        <>
                          <span className="text-[clamp(3.25rem,2rem+6vw,6.5rem)] font-semibold leading-[0.9] tracking-[-0.05em] tabular-nums">{total.toFixed(2)}</span>
                          <span className="inline-flex items-center gap-2 text-[22px] font-medium text-cream/85">
                            <TokenIcon symbol="USDC" size={26} /> USDC
                          </span>
                        </>
                      )}
                    </div>
                    {!reading && total == null && <p className="mt-3 text-base text-cream/80">Arc did not answer, so there is no number to show. Press Refresh to ask again.</p>}
                    {!reading && total != null && gwRead && !gw && <p className="mt-3 text-base text-cream/80">Gateway did not answer, so this is the Arc wallet alone.</p>}

                    <dl className="mt-8 grid max-w-[620px] gap-x-10 border-t border-cream/20 pt-4 sm:grid-cols-2">
                      {parts.map((x) => (
                        <div key={x.label} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 py-1.5">
                          <dt className="text-base text-cream/85">{x.label}</dt>
                          <dd className="text-[17px] font-semibold tabular-nums">{x.busy ? <Skeleton className="h-6 w-16" /> : x.value == null ? 'No answer' : x.value.toFixed(2)}</dd>
                          {x.note && <dd className="col-span-2 text-[15px] text-cream/75">{x.note}</dd>}
                        </div>
                      ))}
                    </dl>

                    {bal === 0 && (
                      <div className="mt-6 flex flex-wrap items-center gap-3">
                        <Button type="button" onClick={sendStarter} disabled={starterBusy}>
                          {starterBusy ? 'Sending...' : 'Send test USDC'}
                        </Button>
                        <TextLink href={FAUCET} className="min-h-11 text-cream">
                          Or use faucet.circle.com
                        </TextLink>
                      </div>
                    )}
                    {starterNote && (
                      <p role="status" className="mt-3 text-base text-cream/90">
                        {starterNote}
                      </p>
                    )}

                    <div data-tour="address" className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-cream/20 pt-4">
                      <span className="font-mono text-[15px]" title={agent.walletAddress}>
                        {short(agent.walletAddress)}
                      </span>
                      <CopyButton value={agent.walletAddress} label="Copy address" className="-ml-2 text-cream/90 hover:bg-cream/10 hover:text-cream" />
                      <TextLink href={`${CHAIN_BY_ID.arc.explorer}/address/${agent.walletAddress}`} className="min-h-11 text-cream">
                        View on the Arc explorer
                      </TextLink>
                      <TextLink href={FAUCET} className="min-h-11 text-cream">
                        Fund with testnet USDC
                      </TextLink>
                    </div>
                  </>
                ) : (
                  <p className="mt-4 max-w-[46ch] text-[clamp(1.25rem,1.14rem+0.7vw,1.75rem)] font-medium leading-snug">This agent has no wallet yet. Create a hosted one below: there is no key to save.</p>
                )}
              </div>
            </section>

            {!agent.walletAddress && (
              <div data-tour="panels">
                <CircleWalletPanel agentId={agentId} first />
              </div>
            )}

            <div className="grid items-start gap-x-12 gap-y-10 pt-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,19rem)]">
              <section data-tour="payments" className="min-w-0">
                <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                  <DisplayHeading size="sub" as="h2">
                    Recent payments
                  </DisplayHeading>
                  <TextLink to="/app/settlements">All payments</TextLink>
                </div>
                {!txsLoaded && txs.length === 0 ? (
                  <ul className="mt-4 border-t border-foreground/15" aria-label="Reading the payments">
                    {[0, 1, 2].map((i) => (
                      <li key={i} className="flex items-center justify-between gap-6 border-b border-foreground/15 py-4">
                        <Skeleton className="h-6 w-44" />
                        <Skeleton className="h-6 w-20" />
                      </li>
                    ))}
                  </ul>
                ) : txs.length > 0 ? (
                  <ul className="mt-4 border-t border-foreground/15">
                    {txs.map((tx) => {
                      const sum = tx.amountUsd * tx.count
                      const settled = tx.status === 'executed_onchain'
                      return (
                        <li key={tx.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-5 border-b border-foreground/15 py-3.5">
                          <span className="truncate font-mono text-[15px]" title={tx.payee}>
                            {short(tx.payee)}
                          </span>
                          <span className="text-right text-[17px] font-semibold tabular-nums">
                            -{sum < 0.01 ? sum.toFixed(4) : sum.toFixed(2)} <span className="font-normal text-foreground/75">USDC</span>
                          </span>
                          <span className="text-[15px] leading-snug text-foreground/75">{tx.policyNote}</span>
                          {settled && tx.explorerUrl ? (
                            <TextLink href={tx.explorerUrl} className="justify-self-end">
                              Settled
                            </TextLink>
                          ) : (
                            <span className="text-right text-[15px] text-foreground/80">{paymentWord(tx.status)}</span>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <p className="mt-4 text-[17px] text-foreground/75">No payments yet. Make one in Payments.</p>
                )}
                <p className="mt-4 max-w-[64ch] text-[15px] leading-relaxed text-foreground/75">
                  Payments run through the policy engine first. Above your limits, they pause for approval; nothing moves real USDC without it.
                </p>
              </section>

              <section data-tour="tokens">
                <DisplayHeading size="sub" as="h2">
                  Tokens
                </DisplayHeading>
                <dl className="mt-4 border-t border-foreground/15">
                  {(['USDC', 'EURC'] as const).map((t) => {
                    const v = assets ? { USDC: assets.usdcUsd, EURC: assets.eurcUsd }[t] : null
                    return (
                      <div key={t} className="flex min-h-[60px] items-center justify-between gap-4 border-b border-foreground/15 py-3">
                        <dt className="flex items-center gap-3 text-[17px] font-medium">
                          <TokenIcon symbol={t} size={30} /> {t}
                        </dt>
                        <dd className="text-[17px] font-semibold tabular-nums">
                          {agent.walletAddress && v == null ? assetsRead ? <span className="font-normal text-foreground/75">No answer</span> : <Skeleton className="h-6 w-16" /> : `$${(v ?? 0).toFixed(2)}`}
                        </dd>
                      </div>
                    )
                  })}
                </dl>
                <p className="mt-3 text-[15px] text-foreground/75">Read live from Arc.</p>
              </section>
            </div>

            {agent.walletAddress && (
              <div data-tour="panels" className="mt-6">
                <CircleWalletPanel agentId={agentId} />
              </div>
            )}
          </>
        )}
      </div>
    </AppPage>
  )
}
