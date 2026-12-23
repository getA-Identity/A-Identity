import { useCallback, useEffect, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { Check, RefreshCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { BACKEND_UNREACHABLE } from '../../lib/mcpBase'
import { apiFetch, readJson, explainError } from '../../lib/api'
import { fetchPlatformAgents } from '../../lib/platformAgents'
import { pickPrimaryAgent } from '../../lib/pickAgent'
import { authHeaders } from '../../store/auth'
import { useSelectedAgent } from '../../store/agent'
import AgentSelect from '../../components/app/AgentSelect'
import AppPage from '../../components/app/AppPage'
import ChainLogo from '../../components/app/ChainLogo'
import TextLink from '../../components/app/TextLink'
import { EmptyState } from '../../components/site/EmptyState'
import { Figures, type Figure } from '../../components/site/Figures'
import { Notice } from '../../components/site/Notice'
import { Coin, Rail } from '../../components/site/Rail'
import { Button } from '../../components/ui/button'
import { DisplayHeading } from '../../components/ui/display'
import { EASE_GLIDE } from '../../lib/motion'
import { Skeleton } from '../../components/ui/skeleton'

/**
 * Earnings: what an agent has earned as a marketplace worker (released jobs), its live USDC
 * balance, and a one-click "move to Base Sepolia" via Circle Gateway. Closes the loop:
 * get hired -> get paid -> redeem cross-chain.
 */

type Agent = { id: string; name: string; walletAddress: string | null }
type Task = {
  id: string
  service: string
  priceUsd: number
  status: string
  settlement?: 'onchain' | 'simulated'
  escrowExplorer?: string
  updatedAt: string
}

/** Three shelves in a row push the page a whole screen down on a phone: one wide, then two beside. */
const PHONE_SHELF = 'items-stretch max-sm:grid-cols-2 max-sm:gap-x-3 max-sm:gap-y-14 max-sm:[&>li:first-child]:col-span-2'

const jsonHeaders = () => ({ 'Content-Type': 'application/json', ...authHeaders() })

export default function Earnings() {
  const [agents, setAgents] = useState<Agent[]>([])
  const agentId = useSelectedAgent((s) => s.agentId)
  const syncRoster = useSelectedAgent((s) => s.syncRoster)
  const [jobs, setJobs] = useState<Task[] | null>(null)
  const [balance, setBalance] = useState<string | null>(null)
  const [gw, setGw] = useState<{ available: number; pending: number } | null>(null)
  // Whether each read has come back, so a silent source reads "No answer" and never a zero.
  const [jobsRead, setJobsRead] = useState(false)
  const [balanceRead, setBalanceRead] = useState(false)
  const [gwRead, setGwRead] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [redeeming, setRedeeming] = useState(false)
  // Brief tick on the refresh button after a completed re-read.
  const [justRefreshed, setJustRefreshed] = useState(false)
  const [redeemNote, setRedeemNote] = useState('')
  /** True only once the server answered with a transfer id. */
  const [moved, setMoved] = useState(false)

  const agent = agents.find((a) => a.id === agentId)

  const loadAgents = useCallback(async () => {
    try {
      const data = await fetchPlatformAgents<Agent>({})
      setAgents(data.agents)
      syncRoster(data.agents.map((a) => a.id), pickPrimaryAgent(data.agents)?.id)
      setError(null)
    } catch {
      setError(BACKEND_UNREACHABLE)
    } finally {
      setLoaded(true)
    }
  }, [syncRoster])

  // `isActive` guards every setState so a late response for a previously-selected
  // agent can't attribute its jobs/balance to the agent now shown. The other money
  // screens had this guard; this one didn't, and a fast agent switch could leave
  // the wrong agent's earnings on screen.
  const loadEarnings = useCallback(async (id: string, addr: string | null, isActive: () => boolean = () => true) => {
    try {
      const res = await apiFetch(`/api/marketplace/tasks?agentId=${encodeURIComponent(id)}`)
      const data = await readJson<{ tasks?: Task[] }>(res)
      if (isActive()) setJobs(res.ok && Array.isArray(data.tasks) ? data.tasks : null)
    } catch {
      if (isActive()) setJobs(null)
    }
    if (isActive()) setJobsRead(true)
    if (addr) {
      try {
        const r = await apiFetch(`/api/wallet-balance?address=${addr}`)
        const b = await readJson<{ balance: string | null }>(r)
        if (isActive()) setBalance(b.balance ?? null)
      } catch {
        if (isActive()) setBalance(null)
      }
      if (isActive()) setBalanceRead(true)
      try {
        const g = await apiFetch(`/api/arc/gateway-balance?address=${addr}`)
        const gd = await readJson<{ available?: number; pending?: number }>(g)
        if (isActive()) setGw(typeof gd.available === 'number' ? { available: gd.available, pending: gd.pending ?? 0 } : null)
      } catch {
        if (isActive()) setGw(null)
      }
      if (isActive()) setGwRead(true)
    } else if (isActive()) {
      setBalance(null)
      setGw(null)
      setBalanceRead(true)
      setGwRead(true)
    }
  }, [])

  useEffect(() => {
    loadAgents()
  }, [loadAgents])

  useEffect(() => {
    let active = true
    setJobsRead(false)
    setBalanceRead(false)
    setGwRead(false)
    if (agentId) loadEarnings(agentId, agent?.walletAddress ?? null, () => active)
    return () => {
      active = false
    }
  }, [agentId, agent?.walletAddress, loadEarnings])

  const released = (jobs ?? []).filter((j) => j.status === 'released')
  const earnedUsd = released.reduce((s, j) => s + j.priceUsd, 0)

  async function redeem() {
    setRedeeming(true)
    setRedeemNote('')
    setMoved(false)
    try {
      const res = await apiFetch('/api/arc/gateway-demo', {
        method: 'POST',
        headers: jsonHeaders(),
        body: JSON.stringify({ amountUsd: 0.1 }),
        timeoutMs: 90_000,
        onWaking: () => setRedeemNote('Moving USDC to Base via Circle Gateway...'),
      })
      const data = await readJson<{ executed?: boolean; transfer?: { transferId?: string; error?: string }; reason?: string; error?: string }>(res)
      if (!res.ok) setRedeemNote(explainError(res.status, data.error))
      else if (data.executed === false) setRedeemNote(data.reason ?? 'Prepared: add a funded ARC_SIGNER_KEY to move real USDC cross-chain.')
      else if (data.transfer?.transferId) {
        setMoved(true)
        setRedeemNote(`Moved to Base Sepolia via Gateway (transfer ${data.transfer.transferId.slice(0, 10)}...).`)
      } else setRedeemNote(data.transfer?.error ?? 'Redeem submitted.')
    } catch {
      setRedeemNote('Timed out. Our server may be waking up; try again.')
    } finally {
      setRedeeming(false)
    }
  }

  const hasWallet = Boolean(agent?.walletAddress)
  /** A figure in words when there is no number: still reading is a bar, silence says so. */
  const money = (v: number | null, read: boolean) =>
    v != null ? v.toFixed(2) : !read ? null : <span className="text-[22px] tracking-[-0.02em]">{hasWallet ? 'No answer' : 'No wallet yet'}</span>
  const figures: Figure[] = [
    {
      value: jobsRead ? (jobs ? earnedUsd.toFixed(2) : <span className="text-[22px] tracking-[-0.02em]">No answer</span>) : null,
      label: 'Earned, in USDC',
      note: jobs ? `${released.length} completed job${released.length === 1 ? '' : 's'}` : 'From released jobs',
    },
    { value: money(balance == null ? null : Number(balance), balanceRead), label: 'Wallet balance', note: 'USDC, live on Arc testnet' },
    {
      value: money(gw?.available ?? null, gwRead),
      label: 'Gateway balance',
      note: gw && gw.pending > 0 ? `${gw.pending.toFixed(2)} USDC pending` : 'USDC, unified across chains',
    },
  ]

  return (
    <AppPage
      title="Earnings"
      description="What your agent has earned as a marketplace worker, its live USDC balance on Arc, and a one-click move to Base Sepolia via Circle Gateway."
    >
      <div>
        {error && (
          <Notice tone="careful" title="Your agents could not be read" role="alert">
            {error}
          </Notice>
        )}

        {!loaded && !error && <Figures size="sm" className={PHONE_SHELF} label="Reading the earnings" items={['Earned, in USDC', 'Wallet balance', 'Gateway balance'].map((label) => ({ value: null, label }))} />}

        {loaded && !error && agents.length === 0 && (
          <EmptyState
            title="No agents yet"
            action={
              <Button asChild>
                <Link to="/app/agent-id">Register an agent</Link>
              </Button>
            }
          >
            Register an agent and list it on the marketplace to start earning.
          </EmptyState>
        )}

        {agents.length > 0 && (
          <>
            <div className="mb-6 flex flex-wrap items-center gap-2">
              <AgentSelect agents={agents} inline />
              <Button
                type="button"
                variant="ghost"
                onClick={async () => {
                  if (!agentId) return
                  await loadEarnings(agentId, agent?.walletAddress ?? null)
                  setJustRefreshed(true)
                  setTimeout(() => setJustRefreshed(false), 1600)
                }}
              >
                {justRefreshed ? <Check size={17} aria-hidden="true" /> : <RefreshCw size={17} aria-hidden="true" />}
                <span aria-live="polite" className="max-sm:sr-only">{justRefreshed ? 'Up to date' : 'Refresh'}</span>
              </Button>
            </div>

            <div data-tour="stats">
              <Figures size="sm" className={PHONE_SHELF} label="Earnings" items={figures} />
            </div>

            <section data-tour="redeem" className="mt-14 grid items-center gap-x-12 gap-y-7 rounded-[28px] bg-card p-6 sm:p-9 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
              <div className="min-w-0">
                <DisplayHeading size="sub" as="h2">
                  Move it to another chain
                </DisplayHeading>
                <p className="mt-2 text-base leading-relaxed text-foreground/80">Circle Gateway moves USDC from Arc to Base Sepolia. One press moves 0.10 USDC.</p>
                <Button type="button" onClick={redeem} disabled={redeeming} className="mt-5">
                  {redeeming ? 'Moving...' : 'Move 0.10 USDC via Gateway'}
                </Button>
                {redeemNote && (
                  <p role="status" className="mt-4 text-base text-foreground/80">
                    {redeemNote}
                  </p>
                )}
              </div>
              <Route at={moved ? 'there' : redeeming ? 'going' : 'here'} />
            </section>

            <section data-tour="jobs" className="mt-14">
              <DisplayHeading size="sub" as="h2">
                Completed jobs
              </DisplayHeading>
              {!jobsRead ? (
                <ul className="mt-4 border-t border-foreground/15" aria-label="Reading the jobs">
                  {[0, 1, 2].map((i) => (
                    <li key={i} className="flex items-center justify-between gap-6 border-b border-foreground/15 py-4">
                      <Skeleton className="h-6 w-44" />
                      <Skeleton className="h-6 w-24" />
                    </li>
                  ))}
                </ul>
              ) : !jobs ? (
                <p className="mt-4 text-[17px] text-foreground/75">The job list did not load. Press Refresh to try again.</p>
              ) : released.length === 0 ? (
                <p className="mt-4 max-w-[60ch] text-[17px] leading-relaxed text-foreground/75">No completed jobs yet. Once a client releases the escrow on a delivered task, it shows up here.</p>
              ) : (
                <ul className="mt-4 border-t border-foreground/15">
                  {released
                    .slice()
                    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
                    .map((j) => (
                      <li key={j.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-5 border-b border-foreground/15 py-3.5">
                        <span className="text-[17px] font-medium leading-snug">{j.service}</span>
                        <span className="text-right text-[17px] font-semibold tabular-nums">+{j.priceUsd.toFixed(2)} USDC</span>
                        <span className="text-[15px] text-foreground/75">
                          {new Date(j.updatedAt).toLocaleDateString()}
                          {j.settlement === 'onchain' ? ', on-chain' : j.settlement === 'simulated' ? ', simulated' : ''}
                        </span>
                        {j.escrowExplorer && (
                          <TextLink href={j.escrowExplorer} className="justify-self-end">
                            Arc explorer
                          </TextLink>
                        )}
                      </li>
                    ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </AppPage>
  )
}

/** The way from Arc to Base: the token rolls when the server really moves it, and only then. */
function Route({ at }: { at: 'here' | 'going' | 'there' }) {
  const reduced = useReducedMotion() ?? false
  const x = { here: 0, going: 50, there: 100 }[at]
  return (
    <div className="mx-auto w-full max-w-[460px]" aria-hidden="true">
      <div className="relative mx-[34px] h-[68px]">
        <motion.div
          className="absolute inset-0 z-[1]"
          initial={false}
          animate={{ transform: `translateX(${x}%)` }}
          transition={{ duration: reduced ? 0 : 0.9, ease: EASE_GLIDE }}
        >
          <motion.span className="absolute -left-[34px] bottom-0 block h-[68px] w-[68px]" initial={false} animate={{ rotate: x * 3.6 }} transition={{ duration: reduced ? 0 : 0.9, ease: EASE_GLIDE }}>
            <Coin size={68} className="h-full w-full" />
          </motion.span>
        </motion.div>
      </div>
      <Rail height={14} className="rounded-[4px]" />
      <div className="mt-4 flex justify-between text-base font-medium">
        <span className="inline-flex items-center gap-2.5">
          <ChainLogo id="arc" size={30} /> Circle Arc
        </span>
        <span className="inline-flex items-center gap-2.5">
          Base Sepolia <ChainLogo id="base" size={30} />
        </span>
      </div>
    </div>
  )
}
