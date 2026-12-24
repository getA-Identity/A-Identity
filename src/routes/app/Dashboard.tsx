import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../store/auth'
import { CHAINS } from '../../lib/chains'
import { networkSays, onNetworkList } from '../../lib/network-rows'
import { apiFetch } from '../../lib/api'
import { fetchPlatformAgents, noteRead, subscribePlatformAgents } from '../../lib/platformAgents'
import { pickPrimaryAgent } from '../../lib/pickAgent'
import { ago } from '../../lib/format'
import { isUnconfirmed, plainName, walletNetwork } from '../../lib/payment-words'
import { levelIndexOf, REPUTATION_LEVELS } from '../../lib/reputation-bands'
import { cn } from '../../lib/utils'
import { useSelectedAgent } from '../../store/agent'
import { useKya } from '../../store/holders'
import AppPage from '../../components/app/AppPage'
import { amount, digits, usdc } from '../../components/app/money'
import { plainActivity } from '../../components/app/plain'
import { StatusLine, StatusOwl, statusTitle, type AgentState } from '../../components/app/dashboard/AgentStatusBar'
import ChainLogo from '../../components/app/ChainLogo'
import SetupChecklist, { SetupDone, SetupLoading, type Step } from '../../components/app/dashboard/SetupChecklist'
import SpendSummary, { type Ix } from '../../components/app/dashboard/SpendSummary'
import TextLink from '../../components/app/TextLink'
import { nth } from '../../components/site/Band'
import { Fold } from '../../components/site/Fold'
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
  const [hiresFailed, setHiresFailed] = useState(false)
  const [instructions, setInstructions] = useState<Ix[] | null>(null)
  const [policy, setPolicy] = useState<Policy | null>(null)
  const [agentTotal, setAgentTotal] = useState<number | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Wall-clock ms at which the reads of this agent came back, each with a figure or without one. */
  const [readAt, setReadAt] = useState<number | null>(null)

  const agentId = useSelectedAgent((s) => s.agentId)
  const syncRoster = useSelectedAgent((s) => s.syncRoster)

  const loadRoster = useCallback(async () => {
    try {
      const list = await fetchPlatformAgents<Agent>()
      const roster = list.agents
      setAgents(roster)
      setAgentTotal(roster.length)
      syncRoster(roster.map((a) => a.id), pickPrimaryAgent(roster)?.id)
      setError(null)
    } catch {
      // Say the read failed instead of falling through to "no agent yet": a console that
      // claims the account is empty when it could not look is the one wrong answer here.
      setError('Our server gave no clear answer. This does not mean that you have none. Try again in a moment.')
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
  const kya = useKya(agent)

  // Hires belong to the account, not to one agent, so they are read once.
  useEffect(() => {
    let active = true
    apiFetch('/api/marketplace/tasks')
      .then((r) => r.json())
      .then((d: { tasks?: unknown[] } | null) => {
        // An answer without the list is no answer. It must not read as "never hired anyone".
        if (!Array.isArray(d?.tasks)) throw new Error('hires could not be read')
        if (active) setHires(d.tasks.length)
      })
      .catch(() => {
        if (active) setHiresFailed(true)
      })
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
      const repOk = typeof repRes?.score === 'number'
      const polOk = typeof polRes?.spentTodayUsd === 'number' && typeof polRes?.remainingTodayUsd === 'number' && typeof polRes?.permissions?.dailyCapUsd === 'number'
      noteRead('score', repOk)
      noteRead('payments', Array.isArray(ixRes?.instructions))
      noteRead('limits', polOk)
      if (repOk) setRep(repRes.score)
      if (Array.isArray(ixRes?.instructions)) {
        const ix = ixRes.instructions as Ix[]
        setInstructions(ix)
        setSettlements(ix.filter((i) => i.status === 'executed_onchain').length)
        setPending(ix.filter((i) => i.status === 'pending_approval' && !isUnconfirmed(i)).length)
        setToSend(ix.filter((i) => (i.status === 'approved' || i.status === 'auto_approved') && !isUnconfirmed(i)).length)
        setUnconfirmed(ix.filter(isUnconfirmed).length)
        setTxTotal(ix.length)
      }
      if (polOk) setPolicy(polRes as Policy)
      if (agent.walletAddress) {
        const bal = await apiFetch(`/api/wallet-balance?address=${agent.walletAddress}`)
          .then((r) => r.json())
          .catch(() => null)
        if (!active) return
        noteRead('balance', bal?.balance != null)
        if (bal?.balance != null) setBalance(Number(bal.balance))
        if (typeof bal?.chain === 'string') setWalletChain(bal.chain)
      }
      if (active) setReadAt(Date.now())
    })()
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent?.id, agent?.walletAddress])

  const p = agent?.permissions
  const activity = [...(agent?.activity ?? [])].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 6)
  const lastActedAt = activity[0]?.at ?? null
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
  if (policy && !reading) clauses.push(`${usdc(policy.spentTodayUsd)} of your daily limit of ${usdc(policy.permissions.dailyCapUsd)} is used today.`)

  const statusAction =
    state === 'unreachable'
      ? { label: 'Try again', onPress: () => { setLoaded(false); setError(null); void loadRoster() } }
      : state === 'unconfirmed' || state === 'tosend'
      ? { label: 'See the payments', to: '/app/settlements' }
      : state === 'waiting'
      ? { label: pending === 1 ? 'Review the payment' : 'Review the payments', to: '/app/settlements' }
      : state === 'frozen'
        ? { label: 'Unfreeze', to: '/app/permissions' }
        : undefined

  // The onboarding path, with real completion state. Stays until every step is done,
  // because the stall is usually between "registered" and "paid", not at zero. A step whose
  // read did not come back is neither done nor left to do: null, and the list says so.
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
      done: agent?.walletAddress && balance == null ? null : (balance ?? 0) > 0,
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
      done: agent && txTotal == null ? null : (txTotal ?? 0) > 0,
      to: '/app/settlements',
      blockedBy: agent?.walletAddress && (balance == null || balance > 0) ? undefined : 'after step 3',
    },
    {
      label: 'Hire a skill',
      detail: 'Pick a worker in the marketplace. The price is held until you approve the result.',
      done: hiresFailed ? null : (hires ?? 0) > 0,
      // The marketplace opens on its showcase; this step is about the hire list.
      to: '/app/marketplace?tab=hire',
    },
  ]
  // Shrink the list only once it is genuinely finished, and never flash it while the first read is
  // still on its way.
  const setupSettled = loaded && !error && (!agent || readAt != null)
  const showChecklist = setupSettled && steps.some((s) => s.done === false)
  const setupFinished = setupSettled && steps.every((s) => s.done)

  /** A number that was read, a bar while it is being read, or the words for why there is none. */
  const figure = (value: string | null): Figure['value'] => (error ? 'No answer' : value ?? (reading ? null : agent ? 'No answer' : 'None yet'))
  const inWords = (v: Figure['value']) => (v === 'No answer' || v === 'None yet' ? <span className="text-title">{v}</span> : v)
  // Each number stands on the ground of the screen it opens.
  const figures: Figure[] = [
    { value: inWords(figure(rep != null ? String(rep) : null)), label: 'Reputation', note: rep != null ? `${REPUTATION_LEVELS[levelIndexOf(rep)].name}, ${rep} of 1000` : 'From real activity', href: '/app/agent-id' },
    { value: inWords(figure(balance != null ? digits(balance) : agent && !agent.walletAddress && !reading ? 'None yet' : null)), label: 'Wallet balance', note: `${net.test ? 'Test USDC' : 'USDC'} on ${net.name}`, href: '/app/wallet', tone: 'sand' },
    { value: inWords(figure(settlements != null ? String(settlements) : null)), label: 'Payments', note: 'Paid, each with a receipt', href: '/app/settlements', tone: 'ink' },
    {
      value: inWords(figure(p ? digits(p.dailyCapUsd) : null)),
      label: 'Daily limit',
      note: policy ? `${usdc(policy.remainingTodayUsd)} left today` : p ? `Up to ${usdc(p.autoApproveUnderUsd)} without asking` : error ? 'What it may spend in a day' : 'Set your limits',
      href: '/app/permissions',
      tone: 'accent',
    },
  ]

  /** Where the visitor's own agent stands. A new one is made on Arc, so that is the word for none. */
  const here = error
    ? 'We could not read where your agent works.'
    : reading
      ? 'Reading where your agent works.'
      : `${agent ? 'Your agent works' : 'A new agent starts'} on ${net.name}, with ${net.test ? 'test' : 'real'} money.`

  return (
    <AppPage
      title={
        <span data-tour="status" aria-live="polite">
          {statusTitle(state, agent?.name ?? 'Your agent', about)}
        </span>
      }
      description={<StatusLine loading={state === 'loading'} clauses={clauses} agentName={agent?.name ?? ''} lastActedAt={reading ? null : lastActedAt} readAt={reading || instructions == null ? null : readAt} action={statusAction} />}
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
            {
              label:
                kya.status === 'given-up'
                  ? kya.label
                  : `${agent.onchain === 'registered' ? 'Public ID registered' : 'Public ID not registered yet'}, identity check ${agent.kya === 'verified' ? 'passed' : agent.kya === 'revoked' ? 'taken back' : 'to do'}`,
              to: '/app/agent-id',
            },
            ...(balance != null ? [{ label: `${amount(balance, net.usdc)} on ${net.name}`, to: '/app/wallet' }] : []),
            ...(p ? [{ label: p.frozen ? 'Frozen, all activity paused' : `Daily limit ${usdc(p.dailyCapUsd)}`, to: '/app/permissions' }] : []),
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

      {/* Where the agent works, in one line. The list of every network is the same each day, so it
          is behind the line: the overview is opened to see whether something needs doing. */}
      <Panel tone="lilac" padding="none" className={cn('rise px-6 sm:px-8', !(showChecklist && agent && !reading) && 'console-part')} data-tour="network">
        <Fold
          className="border-b-0 [&>div]:max-w-none [&>div]:pr-0"
          title={
            <>
              <span className="block text-title font-semibold [text-wrap:balance]">Networks we work with</span>
              <span className="mt-1 block text-body font-normal text-foreground/80">{here}</span>
            </>
          }
        >
          {/* One row per live or beta network (onNetworkList in lib/network-rows). Arc leads with how
              many of the visitor's own agents are there; every other row names only what the chain
              registry lists for that chain, so none of them can claim more than the registry knows. */}
          <ul className="console-list xl:auto-rows-fr xl:grid-cols-2 xl:gap-x-6">
            {CHAINS.filter(onNetworkList).map((c, i) => (
              <li key={c.id} className="rise" style={nth(i % 4)}>
                <div className="grid grid-cols-[44px_minmax(0,1fr)] items-start gap-x-3 sm:grid-cols-[44px_minmax(0,1fr)_auto] sm:items-center sm:gap-x-4">
                  <ChainLogo id={c.id} size={44} />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-body font-medium text-foreground">
                      <span data-names>{plainName(c)}</span>
                      <Tag tone={c.testnet ? 'plain' : 'live'} className={cn('min-h-6 px-2.5', c.testnet && 'text-foreground')}>
                        {c.testnet ? 'Test money' : 'Real money'}
                      </Tag>
                      {c.status === 'beta' && !c.testnet && <Tag className="min-h-6 px-2.5 text-foreground">Early</Tag>}
                    </p>
                    <p className="mt-0.5 text-small leading-snug text-foreground/80">
                      {c.id !== 'arc'
                        ? networkSays(c)
                        : error
                          ? 'No answer about your agents.'
                          : agentTotal == null
                            ? 'Reading your agents'
                            : agentTotal === 0
                              ? 'You have no agent here yet.'
                              : `${agentTotal} of your agents ${agentTotal === 1 ? 'is' : 'are'} here.`}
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
        </Fold>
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
