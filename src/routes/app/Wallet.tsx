import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { RefreshCw } from 'lucide-react'
import { apiFetch, readJson, explainError } from '../../lib/api'
import { authHeaders } from '../../store/auth'
import { fetchPlatformAgents, noteRead, subscribePlatformAgents } from '../../lib/platformAgents'
import { pickPrimaryAgent } from '../../lib/pickAgent'
import { short } from '../../lib/format'
import { cn } from '../../lib/utils'
import { paymentWord, walletNetwork, type OpenMarks } from '../../lib/payment-words'
import { CircleWalletPanel } from '../../components/app/WalletPanels'
import AgentSelect from '../../components/app/AgentSelect'
import AgentsUnread from '../../components/app/agent/AgentsUnread'
import AppPage from '../../components/app/AppPage'
import { amount, usdc } from '../../components/app/money'
import { plainNote } from '../../components/app/plain'
import Freshness from '../../components/app/Freshness'
import TextLink from '../../components/app/TextLink'
import { CopyButton } from '../../components/site/CopyButton'
import { EmptyState } from '../../components/site/EmptyState'
import { Rail } from '../../components/site/Rail'
import { RollingNumber } from '../../components/site/RollingNumber'
import { Tag } from '../../components/site/Tag'
import { RollingToken } from '../../components/app/settlements/RollingToken'
import { Button } from '../../components/ui/button'
import { DisplayHeading } from '../../components/ui/display'
import { Panel } from '../../components/ui/panel'
import { Skeleton } from '../../components/ui/skeleton'
import { useSelectedAgent } from '../../store/agent'
import { CHAIN_BY_ID } from '../../lib/chains'

const FAUCET = 'https://faucet.circle.com'

type Agent = { id: string; name: string; walletAddress: string | null }
type Balance = { address: string; balance: string | null; symbol: string; source: string; chain?: string }
type AssetBalances = { usdcUsd: number; eurcUsd: number }
type Gateway = { available: number; pending: number }
type Instruction = OpenMarks & {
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

/** A USDC amount without its unit, where the coin and its name stand beside it. */
const figure = (n: number) => usdc(n).replace(/ USDC$/, '')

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
  /** The payments did not come back, which is not the same as having none. */
  const [txsFailed, setTxsFailed] = useState(false)
  const [loadingBal, setLoadingBal] = useState(false)
  /** The list of agents did not come back. That is not an account without one. */
  const [unread, setUnread] = useState(false)
  const [asking, setAsking] = useState(false)
  const [loaded, setLoaded] = useState(false)
  // Whether each read has come back, so a silent source reads "No answer" and not a loading bar
  // that never ends.
  const [balanceRead, setBalanceRead] = useState(false)
  /** Wall-clock ms of the last answer, so the figure can say how old it is. */
  const [readAt, setReadAt] = useState<number | null>(null)
  const [gwRead, setGwRead] = useState(false)
  const [assetsRead, setAssetsRead] = useState(false)

  const loadAgents = useCallback(async (force = false) => {
    try {
      const data = await fetchPlatformAgents<Agent>({ force })
      setAgents(data.agents)
      syncRoster(data.agents.map((a) => a.id), pickPrimaryAgent(data.agents)?.id)
      setUnread(false)
    } catch {
      setUnread(true)
    } finally {
      setLoaded(true)
    }
  }, [syncRoster])

  useEffect(() => {
    loadAgents()
    // Refresh the roster when an agent is created/anchored elsewhere in the app.
    return subscribePlatformAgents(() => loadAgents(true))
  }, [loadAgents])

  const askAgain = async () => {
    setAsking(true)
    await loadAgents(true)
    setAsking(false)
  }

  const agent = agents.find((a) => a.id === agentId)

  // `isActive` guards every setState so a late response for a previously-selected agent
  // can't clobber the state of the one now shown.
  const refresh = useCallback(async (a: Agent | undefined, isActive: () => boolean = () => true) => {
    if (!a) return
    // Real recent payments for this agent.
    apiFetch(`/api/instructions?agentId=${a.id}`)
      .then(async (r) => {
        const d = await readJson<{ instructions?: Instruction[] } | null>(r)
        if (!r.ok || !d || !Array.isArray(d.instructions)) throw new Error('unread')
        if (!isActive()) return
        setTxs([...d.instructions].reverse().slice(0, 8))
        setTxsFailed(false)
        noteRead('payments', true)
      })
      .catch(() => {
        if (!isActive()) return
        setTxs([])
        setTxsFailed(true)
        noteRead('payments', false)
      })
      .finally(() => { if (isActive()) setTxsLoaded(true) })
    // Live USDC and EURC balances read from Arc via the treasury read.
    apiFetch(`/api/agents/treasury?agentId=${a.id}`)
      .then((r) => readJson<{ balances?: AssetBalances; error?: string } | null>(r))
      .then((d) => { if (isActive()) setAssets(typeof d?.balances?.usdcUsd === 'number' && typeof d.balances.eurcUsd === 'number' ? d.balances : null) })
      .catch(() => { if (isActive()) setAssets(null) })
      .finally(() => { if (isActive()) setAssetsRead(true) })
    if (a.walletAddress) {
      // Circle Gateway unified balance: the chain-abstracted USDC this wallet can
      // mint on any supported chain. Read live; absent when Gateway has nothing.
      apiFetch(`/api/arc/gateway-balance?address=${a.walletAddress}`)
        .then((r) => readJson<{ available?: number; pending?: number } | null>(r))
        .then((d) => {
          if (isActive()) setGw(typeof d?.available === 'number' ? { available: d.available, pending: d.pending ?? 0 } : null)
        })
        .catch(() => { if (isActive()) setGw(null) })
        .finally(() => { if (isActive()) setGwRead(true) })
      // Live on-chain USDC balance on Arc.
      if (isActive()) setLoadingBal(true)
      try {
        const r = await apiFetch(`/api/wallet-balance?address=${a.walletAddress}`)
        const b = await readJson<Balance | null>(r)
        if (isActive()) {
          // An answer that is not a number is no answer, and it must never become one.
          const read = b?.balance != null && b.balance !== '' && Number.isFinite(Number(b.balance))
          setBalance(read ? b : null)
          setReadAt(read ? Date.now() : null)
          noteRead('balance', read)
        }
      } catch {
        if (isActive()) {
          setBalance(null)
          noteRead('balance', false)
        }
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
      else if (d.funded?.unconfirmed) setStarterNote(`${d.funded.amountUsd} test USDC was sent and is waiting for the network to confirm it.`)
      else if (d.already) setStarterNote('This wallet already got its first test USDC.')
      else setStarterNote(`${d.funded?.amountUsd} test USDC arrived.`)
      await refresh(agent, stillShown)
    } catch {
      if (stillShown()) setStarterNote('Could not send it just now. Try again in a moment, or use faucet.circle.com.')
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
  const net = walletNetwork(balance?.chain)
  const parts: { label: string; value: number | null; busy: boolean; note?: string }[] = [
    { label: `On ${net.name}`, value: bal, busy: reading },
    {
      label: 'In a shared balance at Circle',
      value: gw?.available ?? null,
      busy: !gwRead,
      note: gw && gw.pending > 0 ? `${usdc(gw.pending)} more on its way` : 'It can be paid out on other networks too.',
    },
  ]

  return (
    <AppPage
      tone="sand"
      title="Wallet"
      description={`Your agent's own money${net.test ? ', in test USDC' : ''}. The balance is read live, and you set what it may spend in Limits.`}
      actions={<AgentSelect agents={agents} inline />}
    >
      {unread && agents.length === 0 && <AgentsUnread busy={asking} onRetry={() => void askAgain()} />}

      {!loaded && !agent && <Skeleton className="h-[480px] w-full rounded-panel" />}

      {loaded && agents.length === 0 && !unread && (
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
          <div className={cn('grid grid-cols-1 gap-4 sm:gap-6', agent.walletAddress && 'xl:grid-cols-12')}>
            {/* The money: one figure, and under it the two places it was read from. The token rolls
                in along the rail when the answer comes, and again each time it is read. */}
            <Panel tone="ink" padding="none" data-tour="balance" role="region" aria-labelledby="balance-title" className="flex flex-col overflow-hidden xl:col-span-8">
              <div className="px-6 pt-6 sm:px-8 sm:pt-8">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 id="balance-title" className="text-title font-semibold">
                    What {agent.name} has
                  </h2>
                  {agent.walletAddress && (
                    <Button type="button" variant="secondary" onClick={() => refresh(agent)} disabled={loadingBal}>
                      <RefreshCw size={17} aria-hidden="true" className={loadingBal ? 'animate-spin motion-reduce:animate-none' : ''} /> Refresh
                    </Button>
                  )}
                </div>

                {agent.walletAddress ? (
                  <>
                    <div aria-live="polite" className="mt-8 flex min-h-16 flex-wrap items-center gap-x-5 gap-y-2">
                      {reading ? (
                        <>
                          <span className="sr-only">Reading the balance</span>
                          <Skeleton className="h-16 w-[min(80%,300px)] rounded-card" />
                        </>
                      ) : total == null ? (
                        <span className="text-section font-semibold">No answer</span>
                      ) : (
                        <>
                          <span className="text-figure font-semibold tabular-nums">
                            <RollingNumber value={figure(total)} />
                          </span>
                          <span className="inline-flex items-center gap-2 text-sub font-medium">
                            <TokenIcon symbol="USDC" size={28} /> USDC
                          </span>
                          {net.test && <Tag tone="onInk">Test money</Tag>}
                        </>
                      )}
                    </div>
                    {!reading && total == null && <p className="mt-3 text-body text-foreground/80">The network did not answer, so there is no number to show. Press Refresh to ask again.</p>}
                    {!reading && total != null && gwRead && !gw && <p className="mt-3 text-body text-foreground/80">Circle did not answer, so this is the wallet alone, without the shared balance.</p>}

                    <dl className="mt-8 grid gap-x-6 border-t border-border sm:grid-cols-2">
                      {parts.map((x) => (
                        <div key={x.label} className="grid content-start gap-y-1 border-b border-border py-4 last:border-b-0 sm:border-b-0">
                          <dt className="text-small text-foreground/80">{x.label}</dt>
                          <dd className="text-sub font-semibold tabular-nums">{x.busy ? <Skeleton className="h-6 w-16" /> : x.value == null ? 'No answer' : usdc(x.value)}</dd>
                          {x.note && <dd className="text-small text-foreground/80">{x.note}</dd>}
                        </div>
                      ))}
                    </dl>

                    {bal === 0 && (
                      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
                        <Button type="button" size="lg" onClick={sendStarter} disabled={starterBusy}>
                          {starterBusy ? 'Sending...' : 'Send test USDC'}
                        </Button>
                        <TextLink href={FAUCET} className="min-h-11">
                          Or use faucet.circle.com
                        </TextLink>
                      </div>
                    )}
                    {starterNote && (
                      <p role="status" className="mt-3 text-body text-foreground/90">
                        {starterNote}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="mt-4 max-w-[46ch] pb-8 text-lead">This agent has no wallet yet. Create one below. Circle keeps it, so there is no key to save.</p>
                )}
              </div>
              {agent.walletAddress && (
                <div className="mt-auto pt-8">
                  <div className="relative mx-6 h-[132px] sm:mx-8">
                    <RollingToken
                      at={reading ? 0 : 1}
                      size={132}
                      className="-mb-1"
                      beside={!reading && readAt != null ? <Freshness at={readAt} prefix="Read" className="text-small text-foreground/80" /> : undefined}
                    />
                  </div>
                  <Rail height={16} className="relative z-[1]" />
                  <div className="h-7" />
                </div>
              )}
            </Panel>

            {agent.walletAddress && (
              <div className="grid min-w-0 grid-cols-1 gap-4 sm:gap-6 xl:col-span-4 xl:grid-rows-[auto_1fr]">
                <Panel data-tour="tokens" role="region" aria-labelledby="tokens-title">
                  <DisplayHeading size="title" as="h2" id="tokens-title">
                    Digital money
                  </DisplayHeading>
                  <dl className="mt-5 border-t border-border">
                    {(['USDC', 'EURC'] as const).map((t) => {
                      const v = assets ? { USDC: assets.usdcUsd, EURC: assets.eurcUsd }[t] : null
                      return (
                        <div key={t} className="flex min-h-[60px] items-center justify-between gap-4 border-b border-border py-3">
                          <dt className="flex items-center gap-3 text-body font-medium">
                            <TokenIcon symbol={t} size={28} /> {t}
                          </dt>
                          <dd className="text-body font-semibold tabular-nums">{v == null ? assetsRead ? <span className="font-normal text-foreground/75">No answer</span> : <Skeleton className="h-6 w-16" /> : amount(v, t)}</dd>
                        </div>
                      )
                    })}
                  </dl>
                  <p className="mt-4 text-small text-foreground/75">
                    Read live from {net.name}.{net.test && ' This is test money. It is worth nothing.'}
                  </p>
                </Panel>
                <Panel data-tour="address" role="region" aria-labelledby="address-title" className="flex flex-col">
                  <DisplayHeading size="title" as="h2" id="address-title">
                    Address
                  </DisplayHeading>
                  <div className="mt-4 flex items-center justify-between gap-3 rounded-card bg-foreground/[0.06] py-1 pl-4 pr-1">
                    <span className="truncate font-mono text-small" title={agent.walletAddress}>
                      {short(agent.walletAddress)}
                    </span>
                    <CopyButton value={agent.walletAddress} what="the wallet address" />
                  </div>
                  <div className="mt-auto flex flex-col items-start pt-4">
                    <TextLink href={`${CHAIN_BY_ID.arc.explorer}/address/${agent.walletAddress}`} className="min-h-11">
                      See its public record
                    </TextLink>
                    <TextLink href={FAUCET} className="min-h-11">
                      Get free test USDC
                    </TextLink>
                  </div>
                </Panel>
              </div>
            )}
          </div>

          {!agent.walletAddress && (
            <div data-tour="panels">
              <CircleWalletPanel agentId={agentId} />
            </div>
          )}

          <Panel data-tour="payments" role="region" aria-labelledby="recent-title" className="rise">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4">
              <DisplayHeading size="title" as="h2" id="recent-title">
                Recent payments
              </DisplayHeading>
              <TextLink to="/app/settlements">All payments</TextLink>
            </div>
            {!txsLoaded && txs.length === 0 ? (
              <ul className="console-list mt-6" aria-label="Reading the payments">
                {[0, 1, 2].map((i) => (
                  <li key={i}>
                    <span className="flex items-center justify-between gap-6">
                      <Skeleton className="h-6 w-44" />
                      <Skeleton className="h-6 w-20" />
                    </span>
                  </li>
                ))}
              </ul>
            ) : txs.length > 0 ? (
              <ul className="console-list mt-6">
                {txs.map((tx) => {
                  const sum = tx.amountUsd * tx.count
                  // Only what left the wallet gets a minus. A refused or a waiting payment took nothing out of it.
                  const settled = tx.status === 'executed_onchain'
                  // Who, why, what became of it, how much. Two lines on a phone, one from there on.
                  return (
                    <li key={tx.id} className="grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-1 xl:grid-cols-[10rem_minmax(0,1fr)_10rem_11rem]">
                      <span className="truncate font-mono text-small font-medium" title={tx.payee}>
                        {short(tx.payee)}
                      </span>
                      <span className={cn('text-right text-body tabular-nums xl:order-last', settled ? 'font-semibold' : 'text-foreground/75')}>
                        {settled && '-'}
                        {usdc(sum)}
                      </span>
                      <span className="text-small leading-snug text-foreground/75">{plainNote(tx.policyNote)}</span>
                      {settled && tx.explorerUrl ? (
                        <TextLink href={tx.explorerUrl} className="justify-self-end xl:justify-self-start">
                          {paymentWord(tx)}
                        </TextLink>
                      ) : (
                        <span className="flex min-h-9 items-center justify-end text-right text-small text-foreground/80 xl:justify-start xl:text-left">{paymentWord(tx)}</span>
                      )}
                    </li>
                  )
                })}
              </ul>
            ) : txsFailed ? (
              <p className="mt-4 text-body text-foreground/80">The payments could not be read just now. This says nothing about whether there are any. {agent.walletAddress ? 'Press Refresh to ask again.' : 'Reload the page to ask again.'}</p>
            ) : (
              <p className="mt-4 text-body text-foreground/80">No payments yet. Make one in Payments.</p>
            )}
            <p className="mt-6 max-w-[72ch] text-small text-foreground/75">Every payment passes your limits first. Above them it waits for your yes, and nothing over a limit is sent without it.</p>
          </Panel>

          {agent.walletAddress && (
            <div data-tour="panels">
              <CircleWalletPanel agentId={agentId} />
            </div>
          )}
        </>
      )}
    </AppPage>
  )
}
