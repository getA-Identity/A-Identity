import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../store/auth'
import { CHAINS } from '../../lib/chains'
import { networkSays, onNetworkList } from '../../lib/network-rows'
import { apiFetch } from '../../lib/api'
import { BACKEND_UNREACHABLE } from '../../lib/mcpBase'
import { fetchPlatformAgents, subscribePlatformAgents } from '../../lib/platformAgents'
import { pickPrimaryAgent } from '../../lib/pickAgent'
import { ago } from '../../lib/format'
import { isUnconfirmed, plainName, walletNetwork } from '../../lib/payment-words'
import { levelIndexOf, REPUTATION_LEVELS } from '../../lib/reputation-bands'
import { cn } from '../../lib/utils'
import { useSelectedAgent } from '../../store/agent'
import AppPage from '../../components/app/AppPage'
import { plainActivity } from '../../components/app/plain'
import { StatusLine, StatusOwl, statusTitle, type AgentState } from '../../components/app/dashboard/AgentStatusBar'
import ChainLogo from '../../components/app/ChainLogo'
import SetupChecklist, { SetupDone, SetupLoading, type Step } from '../../components/app/dashboard/SetupChecklist'
import SpendSummary, { type Ix } from '../../components/app/dashboard/SpendSummary'
import TextLink from '../../components/app/TextLink'
import { nth } from '../../components/site/Band'
import { Figures, type Figure } from '../../components/site/Figures'
import { Notice } from '../../components/site/Notice'
import { Tag } from '../../components/site/Tag'
import { DisplayHeading } from '../../components/ui/display'
import { Panel } from '../../components/ui/panel'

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
  /** Cleared by the rules or by you, and still not sent. */
  const [toSend, setToSend] = useState(0)
  /** Sent, with no receipt yet: neither waiting for you nor over. */
  const [unconfirmed, setUnconfirmed] = useState(0)
  /** The chain the balance was read from. */
  const [walletChain, setWalletChain] = useState<string | null>(null)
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
    setToSend(0)
    setUnconfirmed(0)
    setWalletChain(null)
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
        setPending(ix.filter((i) => i.status === 'pending_approval' && !isUnconfirmed(i)).length)
        setToSend(ix.filter((i) => (i.status === 'approved' || i.status === 'auto_approved') && !isUnconfirmed(i)).length)
        setUnconfirmed(ix.filter(isUnconfirmed).length)
        setTxTotal(ix.length)
      }
      if (polRes && typeof polRes.spentTodayUsd === 'number') setPolicy(polRes as Policy)
      if (agent.walletAddress) {
        const bal = await apiFetch(`/api/wallet-balance?address=${agent.walletAddress}`)
          .then((r) => r.json())
          .catch(() => null)
        if (active && bal?.balance != null) setBalance(Number(bal.balance))
        if (active && typeof bal?.chain === 'string') setWalletChain(bal.chain)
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
            : unconfirmed > 0
              ? 'unconfirmed'
              : toSend > 0
                ? 'tosend'
                : !canPay
                  ? 'setup'
                  : pending == null
                    ? 'unread'
                    : 'ready'
  const about = state === 'waiting' ? (pending ?? 0) : state === 'unconfirmed' ? unconfirmed : toSend
  const net = walletNetwork(walletChain)

  // Only what we can prove. A figure we have not read is left out, never shown as zero.
  const clauses: ReactNode[] = []
  if (state === 'unreachable') clauses.push(error ?? '')
  if (state === 'none') clauses.push('Give it an ID, a wallet and limits, and it can pay within them. The steps are below.')
  if (state === 'frozen') clauses.push('Every payment is paused until you unfreeze it.')
  // While an agent is frozen everything it asks for waits, so this is when the number matters most.
  if (state === 'frozen' && (pending ?? 0) > 0)
    clauses.push(
      <Link to="/app/settlements" className="font-medium text-foreground underline decoration-foreground/40 underline-offset-4 hover:decoration-foreground">
        {pending === 1 ? '1 payment waits for you.' : `${pending} payments wait for you.`}
      </Link>,
    )
  // Only the waiting ones are held. The agent goes on paying inside its limits, and the line says it.
  if (state === 'waiting') clauses.push(`${pending === 1 ? 'It is not sent until you approve it.' : 'They are not sent until you approve them.'} Smaller payments inside your limits still go out.`)
  if (state === 'unconfirmed') clauses.push(`${unconfirmed === 1 ? 'It may have arrived' : 'They may have arrived'}. Look again in Payments: nothing is sent twice.`)
  if (state === 'tosend') clauses.push(`${toSend === 1 ? 'It is' : 'They are'} cleared and not sent yet, so no money has moved.`)
  if (state === 'unread') clauses.push('So we cannot say whether something is waiting for you. Reload the page to try again.')
  if (state === 'ready' && balance != null) clauses.push('The agent can pay within your limits.')
  if (policy && !reading) clauses.push(`$${policy.spentTodayUsd.toFixed(2)} of your $${policy.permissions.dailyCapUsd} daily limit used today.`)

  const statusAction =
    state === 'unconfirmed' || state === 'tosend'
      ? { label: 'See the payments', to: '/app/settlements' }
      : state === 'waiting'
      ? { label: pending === 1 ? 'Review the payment' : 'Review the payments', to: '/app/settlements' }
      : state === 'frozen'
        ? { label: 'Unfreeze', to: '/app/permissions' }
        : undefined

  // The onboarding path, with real completion state. Stays until every step is done,
  // because the stall is usually between "registered" and "paid", not at zero.
  const steps: Step[] = [
    {
      label: 'Claim an Agent ID',
      detail: 'A public ID, so others can look your agent up.',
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
      detail: 'Pick a worker in the marketplace. The price is held until you approve the result.',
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
  const inWords = (v: Figure['value']) => (v === 'No answer' || v === 'None yet' ? <span className="text-title">{v}</span> : v)
  // Each number stands on the ground of the screen it opens.
  const figures: Figure[] = [
    { value: inWords(figure(rep != null ? String(rep) : null)), label: 'Reputation', note: rep != null ? `${REPUTATION_LEVELS[levelIndexOf(rep)].name}, ${rep} of 1000` : 'From real activity', href: '/app/agent-id' },
    { value: inWords(figure(balance != null ? balance.toFixed(2) : agent && !agent.walletAddress && !reading ? 'None yet' : null)), label: 'Wallet balance', note: `${net.test ? 'Test USDC' : 'USDC'} on ${net.name}`, href: '/app/wallet', tone: 'sand' },
    { value: inWords(figure(settlements != null ? String(settlements) : null)), label: 'Payments', note: 'Paid, each with a receipt', href: '/app/settlements', tone: 'ink' },
    {
      value: inWords(figure(p ? `$${p.dailyCapUsd}` : null)),
      label: 'Daily limit', note: policy ? `$${policy.remainingTodayUsd.toFixed(2)} left today` : p ? `Up to $${p.autoApproveUnderUsd} without asking` : 'Set your limits',
      href: '/app/permissions',
      tone: 'accent',
    },
  ]

  return (
    <AppPage
      title={
        <span data-tour="status" aria-live="polite">
          {statusTitle(state, agent?.name ?? 'Your agent', about)}
        </span>
      }
      description={<StatusLine loading={state === 'loading'} clauses={clauses} agentName={agent?.name ?? ''} lastActedAt={reading ? null : lastActedAt} readAt={reading ? null : readAt} action={statusAction} />}
      prop={<StatusOwl state={state} />}
    >
      {/* Someone who signed in with an Algorand wallet came for the Algorand product, which
          lives on Checks, not in the Arc setup below. One line that says where. */}
      {ecosystem === 'algorand' && (
        <Notice title="Signed in with Algorand" action={<TextLink to="/app/checks">Checks</TextLink>}>
          See every check your agent paid for, and connect it in one line.
        </Notice>
      )}

      {(showChecklist || agent || reading) && !error && (
        <div className={cn('grid gap-[inherit]', !(showChecklist && !agent) && 'xl:grid-cols-2')}>
          {/* What is left to set up, or what the agent did once nothing is. The same place and the
              same height while it is being read, so the week beside it never moves. */}
          {reading ? (
            <SetupLoading />
          ) : showChecklist ? (
            <div data-tour="checklist">
              <SetupChecklist steps={steps} />
            </div>
          ) : (
            <Activity items={activity} />
          )}
          {/* What the money actually did this week. */}
          {(agent || reading) && (
            <div data-tour="last7">
              <SpendSummary instructions={instructions} loading={reading} usdc={net.usdc} />
            </div>
          )}
        </div>
      )}

      {setupFinished && agent && (
        <SetupDone
          facts={[
            { label: `${agent.onchain === 'registered' ? 'Public ID registered' : 'Public ID not registered yet'}, identity check ${agent.kya === 'verified' ? 'passed' : agent.kya === 'revoked' ? 'taken back' : 'to do'}`, to: '/app/agent-id' },
            ...(balance != null ? [{ label: `${balance.toFixed(4)} ${net.usdc} on ${net.name}`, to: '/app/wallet' }] : []),
            ...(p ? [{ label: p.frozen ? 'Frozen, all activity paused' : `Daily limit $${p.dailyCapUsd}`, to: '/app/permissions' }] : []),
          ]}
        />
      )}

      <div data-tour="stats" className="mt-6">
        <Figures items={figures} size="sm" className="lg:grid-cols-2 xl:grid-cols-4" label="Four numbers about your agent" />
      </div>

      {showChecklist && agent && !reading && (
        <div className="console-part">
          <Activity items={activity} />
        </div>
      )}

      {/* One row per live or beta network (onNetworkList in lib/network-rows). Arc leads with its
          real agent count; every other row names only what the chain registry lists for that
          chain, so none of them can claim more than the registry knows. */}
      <Panel tone="lilac" className={cn('rise', !(showChecklist && agent && !reading) && 'console-part')} data-tour="network">
        <DisplayHeading size="title" as="h2">
          Networks
        </DisplayHeading>
        <ul className="console-list mt-6 xl:auto-rows-fr xl:grid-cols-2 xl:gap-x-6">
          {CHAINS.filter(onNetworkList).map((c, i) => (
            <li key={c.id} className="rise" style={nth(i % 4)}>
              <div className="grid grid-cols-[44px_minmax(0,1fr)] items-start gap-x-3 sm:grid-cols-[44px_minmax(0,1fr)_auto] sm:items-center sm:gap-x-4">
                <ChainLogo id={c.id} size={44} />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-body font-medium">
                    <span data-names>{plainName(c)}</span>
                    <Tag tone={c.testnet ? 'plain' : 'live'} className="min-h-6 px-2.5">
                      {c.testnet ? 'Test money' : 'Real money'}
                    </Tag>
                    {c.status === 'beta' && !c.testnet && <Tag className="min-h-6 px-2.5">Early</Tag>}
                  </p>
                  <p className="mt-0.5 text-small leading-snug text-foreground/80">
                    {c.id !== 'arc' ? networkSays(c) : agentTotal != null ? `${agentTotal} agent${agentTotal === 1 ? ' is' : 's are'} live here.` : loaded ? 'No answer about its agents.' : 'Reading its agents'}
                  </p>
                </div>
                {c.explorer && (
                  <TextLink href={c.explorer} className="col-start-2 justify-self-start sm:col-start-3">
                    <span className="sr-only" data-names>
                      {plainName(c)},{' '}
                    </span>
                    Public record
                  </TextLink>
                )}
              </div>
            </li>
          ))}
        </ul>
      </Panel>
    </AppPage>
  )
}

/** What the agent did, newest first. */
function Activity({ items }: { items: { at: string; text: string }[] }) {
  return (
    <Panel data-tour="activity" className="rise h-full">
      <DisplayHeading size="title" as="h2">
        Recent activity
      </DisplayHeading>
      {items.length > 0 ? (
        <ul className="console-list mt-6">
          {items.map((a, i) => (
            <li key={i} className="!min-h-[60px]">
              <div className="flex items-baseline justify-between gap-6 text-body leading-snug">
                <span className="min-w-0 break-words">{plainActivity(a.text)}</span>
                <time dateTime={a.at} className="shrink-0 text-small tabular-nums text-foreground/75">
                  {ago(a.at)}
                </time>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-body text-foreground/80">No activity yet. Make a payment and it is written down here.</p>
      )}
    </Panel>
  )
}
