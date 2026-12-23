import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../../store/auth'
import { CHAINS } from '../../lib/chains'
import { onNetworkList, registryLine } from '../../lib/network-rows'
import { apiFetch } from '../../lib/api'
import { BACKEND_UNREACHABLE } from '../../lib/mcpBase'
import { fetchPlatformAgents, subscribePlatformAgents } from '../../lib/platformAgents'
import { pickPrimaryAgent } from '../../lib/pickAgent'
import { humanizeActivity, ago } from '../../lib/format'
import { gradeOf } from '../../lib/reputation-bands'
import { useSelectedAgent } from '../../store/agent'
import AppPage from '../../components/app/AppPage'
import { StatusLine, StatusOwl, statusTitle, type AgentState } from '../../components/app/dashboard/AgentStatusBar'
import ChainLogo from '../../components/app/ChainLogo'
import SetupChecklist, { SetupDone, type Step } from '../../components/app/dashboard/SetupChecklist'
import SpendSummary, { type Ix } from '../../components/app/dashboard/SpendSummary'
import TextLink from '../../components/app/TextLink'
import { Figures, type Figure } from '../../components/site/Figures'
import { Notice } from '../../components/site/Notice'
import { Tag } from '../../components/site/Tag'
import { DisplayHeading } from '../../components/ui/display'
import { Skeleton } from '../../components/ui/skeleton'

type Perms = { dailyCapUsd: number; autoApproveUnderUsd: number; frozen: boolean }
/** GET /api/agents/policy: the same permissions plus today's usage against the cap. */
type Policy = { permissions: Perms; spentTodayUsd: number; remainingTodayUsd: number }
type Agent = {
  id: string
  name: string
  walletAddress: string | null
  kya: 'unverified' | 'verified' | 'revoked'
  onchain: 'queued' | 'registered'
  permissions: Perms
  activity: { at: string; text: string }[]
}

/**
 * The overview. First the answer to "is everything all right?", then what is left to set up, four
 * numbers, what the agent did, and the networks. One agent at a time: the one chosen anywhere in
 * the console, or the most telling one.
 */
export default function Dashboard() {
  const ecosystem = useAuth((s) => s.ecosystem)

  const [agents, setAgents] = useState<Agent[]>([])
  const [rep, setRep] = useState<number | null>(null)
  const [balance, setBalance] = useState<number | null>(null)
  const [settlements, setSettlements] = useState<number | null>(null)
  const [pending, setPending] = useState<number | null>(null)
  const [txTotal, setTxTotal] = useState<number | null>(null)
  /** How many marketplace hires this account has made. Null until read. */
  const [hires, setHires] = useState<number | null>(null)
  const [instructions, setInstructions] = useState<Ix[] | null>(null)
  const [policy, setPolicy] = useState<Policy | null>(null)
  const [agentTotal, setAgentTotal] = useState<number | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Wall-clock ms of the last successful read, so every figure can say how old it is. */
  const [readAt, setReadAt] = useState<number | null>(null)

  const agentId = useSelectedAgent((s) => s.agentId)
  const syncRoster = useSelectedAgent((s) => s.syncRoster)

  const loadRoster = useCallback(async () => {
    try {
      const list = await fetchPlatformAgents<Agent>()
      const roster = Array.isArray(list.agents) ? list.agents : []
      setAgents(roster)
      setAgentTotal(roster.length)
      syncRoster(roster.map((a) => a.id), pickPrimaryAgent(roster)?.id)
      setError(null)
    } catch {
      // Say the backend is unreachable instead of falling through to "no agent yet":
      // an offline console claiming the account is empty is the one wrong answer here.
      setError(BACKEND_UNREACHABLE)
    } finally {
      setLoaded(true)
    }
  }, [syncRoster])

  useEffect(() => {
    loadRoster()
    // Re-read when an agent is created or anchored elsewhere in the console, so the
    // overview is not the one screen still showing yesterday's roster.
    return subscribePlatformAgents(loadRoster)
  }, [loadRoster])

  // Follow the console-wide selection, falling back to the most demo-worthy agent.
  const agent = agents.find((a) => a.id === agentId) ?? pickPrimaryAgent(agents) ?? null

  // Hires belong to the account, not to one agent, so they are read once.
  useEffect(() => {
    let active = true
    apiFetch('/api/marketplace/tasks')
      .then((r) => r.json())
      .then((d: { tasks?: unknown[] }) => {
        if (active) setHires(Array.isArray(d?.tasks) ? d.tasks.length : 0)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!agent) return
    let active = true
    setRep(null)
    setBalance(null)
    setSettlements(null)
    setPending(null)
    setTxTotal(null)
    setInstructions(null)
    setPolicy(null)
    setReadAt(null)
    ;(async () => {
      const [repRes, ixRes, polRes] = await Promise.all([
        apiFetch(`/api/agents/reputation?agentId=${agent.id}`).then((r) => r.json()).catch(() => null),
        apiFetch(`/api/instructions?agentId=${agent.id}`).then((r) => r.json()).catch(() => null),
        // Today's spend against the cap. The agent object carries the cap but not the
        // usage, and a cap without usage is half a sentence.
        apiFetch(`/api/agents/policy?agentId=${agent.id}`).then((r) => r.json()).catch(() => null),
      ])
      if (!active) return
      if (repRes && !('error' in repRes) && typeof repRes.score === 'number') setRep(repRes.score)
      if (Array.isArray(ixRes?.instructions)) {
        const ix = ixRes.instructions as Ix[]
        setInstructions(ix)
        setSettlements(ix.filter((i) => i.status === 'executed_onchain').length)
        setPending(ix.filter((i) => i.status === 'pending_approval').length)
        setTxTotal(ix.length)
      }
      if (polRes && typeof polRes.spentTodayUsd === 'number') setPolicy(polRes as Policy)
      if (agent.walletAddress) {
        const bal = await apiFetch(`/api/wallet-balance?address=${agent.walletAddress}`)
          .then((r) => r.json())
          .catch(() => null)
        if (active && bal?.balance != null) setBalance(Number(bal.balance))
      }
      if (active) setReadAt(Date.now())
    })()
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent?.id, agent?.walletAddress])

  const p = agent?.permissions
  const activity = agent?.activity ? [...agent.activity].slice(-6).reverse() : []
  const lastActedAt = agent?.activity?.length ? agent.activity[agent.activity.length - 1].at : null
  /** The first read of this agent is still on its way. */
  const reading = !loaded || (Boolean(agent) && readAt == null)

  // What the agent is doing right now, derived only from state we hold. Order matters: a frozen
  // agent is frozen even if something is waiting, and an agent that cannot pay yet is in setup no
  // matter how clean its list looks.
  // A balance that could not be read is not an empty wallet.
  const canPay = Boolean(agent?.walletAddress) && (balance == null || balance > 0) && Boolean(p)
  const state: AgentState = error
    ? 'unreachable'
    : reading
      ? 'loading'
      : !agent
        ? 'none'
        : p?.frozen
          ? 'frozen'
          : (pending ?? 0) > 0
            ? 'waiting'
            : !canPay
              ? 'setup'
              : pending == null
                ? 'unread'
                : 'ready'

  // Only what we can prove. A figure we have not read is left out, never shown as zero.
  const clauses: string[] = []
  if (state === 'unreachable') clauses.push(error ?? '')
  if (state === 'none') clauses.push('Give it an ID, a wallet and limits, and it can pay within them. The steps are below.')
  if (state === 'frozen') clauses.push('Every payment is paused until you unfreeze it.')
  if (state === 'waiting') clauses.push('Nothing moves until you say so.')
  if (state === 'unread') clauses.push('So we cannot say whether something is waiting for you. Reload the page to try again.')
  if (state === 'ready' && balance != null) clauses.push('The agent can pay within your limits.')
  if (policy && !reading) clauses.push(`$${policy.spentTodayUsd.toFixed(2)} of your $${policy.permissions.dailyCapUsd} daily cap used today.`)

  const statusAction =
    state === 'waiting'
      ? { label: pending === 1 ? 'Review the payment' : 'Review the payments', to: '/app/settlements' }
      : state === 'frozen'
        ? { label: 'Unfreeze', to: '/app/permissions' }
        : undefined

  // The onboarding path, with real completion state. Stays until every step is done,
  // because the stall is usually between "registered" and "paid", not at zero.
  const steps: Step[] = [
    {
      label: 'Claim an Agent ID',
      detail: 'A public ID, so other agents can check yours.',
      done: Boolean(agent),
      to: '/app/agent-id',
    },
    {
      label: 'Give it a wallet',
      detail: 'A hosted wallet comes with a new agent. No key to save.',
      done: Boolean(agent?.walletAddress),
      // An agent that exists gets its wallet on the Wallet page; a new one gets it while registering.
      to: agent ? '/app/wallet' : '/app/agent-id',
      blockedBy: agent ? undefined : 'after step 1',
    },
    {
      label: 'Fund it with test USDC',
      detail: 'A hosted wallet is sent test USDC when it is created, while the daily allowance lasts. Otherwise use faucet.circle.com.',
      done: (balance ?? 0) > 0,
      to: '/app/wallet',
      blockedBy: agent?.walletAddress ? undefined : 'after step 2',
    },
    {
      label: 'Set your limits',
      detail: 'How much it may spend a day, and when it must ask you.',
      done: Boolean(p),
      to: '/app/permissions',
      blockedBy: agent ? undefined : 'after step 1',
    },
    {
      label: 'Make the first payment',
      detail: 'Watch your limits decide, then pay.',
      done: (txTotal ?? 0) > 0,
      to: '/app/settlements',
      blockedBy: (balance ?? 0) > 0 ? undefined : 'after step 3',
    },
    {
      label: 'Hire a skill',
      detail: 'Pick a worker in the marketplace. The price waits in escrow until you approve the result.',
      done: (hires ?? 0) > 0,
      // The marketplace opens on its showcase; this step is about the hire list.
      to: '/app/marketplace?tab=hire',
    },
  ]
  // Shrink the list only once it is genuinely finished, and never flash it while the first read is
  // still on its way.
  const setupSettled = loaded && !error && (!agent || readAt != null)
  const showChecklist = setupSettled && steps.some((s) => !s.done)
  const setupFinished = setupSettled && !showChecklist

  /** A number that was read, a bar while it is being read, or the words for why there is none. */
  const figure = (value: string | null): Figure['value'] => (error ? 'No answer' : value ?? (reading ? null : agent ? 'No answer' : 'None yet'))
  const noAnswerSize = (v: Figure['value']) => (v === 'No answer' || v === 'None yet' ? <span className="text-[22px] tracking-[-0.02em]">{v}</span> : v)
  const figures: Figure[] = [
    { value: noAnswerSize(figure(rep != null ? String(rep) : null)), label: 'Reputation', note: rep != null ? `${gradeOf(rep).label}, out of 1000` : 'From real activity', href: '/app/agent-id' },
    { value: noAnswerSize(figure(balance != null ? balance.toFixed(2) : agent && !agent.walletAddress && !reading ? 'None yet' : null)), label: 'Wallet balance', note: 'USDC on Arc', href: '/app/wallet' },
    { value: noAnswerSize(figure(settlements != null ? String(settlements) : null)), label: 'Payments', note: 'Settled on-chain', href: '/app/settlements' },
    {
      value: noAnswerSize(figure(p ? `$${p.dailyCapUsd}` : null)),
      label: 'Daily cap',
      note: policy ? `$${policy.remainingTodayUsd.toFixed(2)} left today` : p ? `Auto-approve under $${p.autoApproveUnderUsd}` : 'Set your limits',
      href: '/app/permissions',
    },
  ]

  return (
    <AppPage
      title={
        <span data-tour="status" aria-live="polite">
          {statusTitle(state, agent?.name ?? 'Your agent', pending ?? 0)}
        </span>
      }
      description={<StatusLine clauses={clauses} agentName={agent?.name ?? ''} lastActedAt={reading ? null : lastActedAt} readAt={reading ? null : readAt} action={statusAction} />}
      actions={<StatusOwl state={state} />}
    >
      {/* Someone who signed in with an Algorand wallet came for the Algorand product, which
          lives on Checks, not in the Arc setup below. One line that says where. */}
      {ecosystem === 'algorand' && (
        <Notice title="Signed in with Algorand" className="mb-8" action={<TextLink to="/app/checks">Checks</TextLink>}>
          See every check your agent paid for, and connect it in one line.
        </Notice>
      )}

      {setupFinished && agent && (
        <SetupDone
          facts={[
            { label: `ERC-8004 ${agent.onchain === 'registered' ? 'anchored' : 'registration queued'}, KYA ${agent.kya}`, to: '/app/agent-id' },
            ...(balance != null ? [{ label: `${balance.toFixed(4)} USDC on Arc`, to: '/app/wallet' }] : []),
            ...(p ? [{ label: p.frozen ? 'Frozen, all activity paused' : `Daily cap $${p.dailyCapUsd}`, to: '/app/permissions' }] : []),
          ]}
        />
      )}

      {(showChecklist || agent || reading) && !error && (
        <div className={showChecklist && !agent ? '' : 'mt-8 grid gap-5 xl:grid-cols-2'}>
          {showChecklist && (
            <div data-tour="checklist">
              <SetupChecklist steps={steps} />
            </div>
          )}
          {/* What the money actually did this week. */}
          {(agent || reading) && (
            <div data-tour="last7">
              <SpendSummary instructions={instructions} loading={reading} />
            </div>
          )}
          {!showChecklist && <Activity items={activity} reading={reading} boxed />}
        </div>
      )}

      <div data-tour="stats" className="mt-12">
        <Figures items={figures} size="sm" className="items-stretch" label="Four numbers about your agent" />
      </div>

      {showChecklist && (
        <div className="mt-14">
          <Activity items={activity} reading={reading} />
        </div>
      )}

      {/* One row per live or beta network (onNetworkList in lib/network-rows). Arc leads with its
          real agent count; every other row names only what the chain registry lists for that
          chain, so none of them can claim more than the registry knows. */}
      <section className="mt-14" data-tour="network">
        <DisplayHeading size="sub" as="h2">
          Networks
        </DisplayHeading>
        <ul className="mt-4 grid border-t border-foreground/15 xl:grid-cols-2 xl:gap-x-10">
          {CHAINS.filter(onNetworkList).map((c) => (
            <li key={c.id} className="flex min-h-[76px] items-center gap-4 border-b border-foreground/15 py-3">
              <ChainLogo id={c.id} size={36} />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-base font-medium">
                  {c.id === 'arc' ? 'Circle Arc' : c.shortName}
                  <Tag tone={c.status === 'live' ? 'live' : 'plain'} className="min-h-6 px-2.5">
                    {c.status}
                  </Tag>
                </p>
                <p className="mt-0.5 text-[15px] leading-snug text-foreground/75">
                  {c.id !== 'arc' ? registryLine(c) : agentTotal != null ? `${agentTotal} live agent${agentTotal === 1 ? '' : 's'}` : loaded ? 'No answer about its agents' : 'Reading its agents'}
                </p>
              </div>
              {c.explorer && (
                <TextLink href={c.explorer} className="shrink-0">
                  <span className="sr-only">{c.shortName} </span>
                  Explorer
                </TextLink>
              )}
            </li>
          ))}
        </ul>
      </section>
    </AppPage>
  )
}

/** What the agent did, newest first. */
function Activity({ items, reading, boxed = false }: { items: { at: string; text: string }[]; reading: boolean; boxed?: boolean }) {
  return (
    <section data-tour="activity" className={boxed ? 'rounded-[24px] bg-card p-5 sm:p-7' : ''}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <DisplayHeading size="sub" as="h2">
          Recent activity
        </DisplayHeading>
        {!boxed && <TextLink to="/app/settlements">All payments</TextLink>}
      </div>
      {reading ? (
        <div className="mt-4 space-y-4" role="status" aria-label="Reading the activity">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-6 w-full" />
          ))}
        </div>
      ) : items.length > 0 ? (
        <ul className="mt-3 border-t border-foreground/15">
          {items.map((a, i) => (
            <li key={i} className="flex items-baseline justify-between gap-6 border-b border-foreground/15 py-3.5 text-base leading-snug last:border-0">
              <span className="min-w-0 break-words">{humanizeActivity(a.text)}</span>
              <time dateTime={a.at} className="shrink-0 text-[15px] tabular-nums text-foreground/70">
                {ago(a.at)}
              </time>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-base text-foreground/75">No activity yet. Register an agent and make a payment.</p>
      )}
    </section>
  )
}
