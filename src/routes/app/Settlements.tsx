import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { authHeaders } from '../../store/auth'

import { apiFetch, readJson, explainError } from '../../lib/api'
import { fetchPlatformAgents, noteRead } from '../../lib/platformAgents'
import { pickPrimaryAgent } from '../../lib/pickAgent'
import { cn } from '../../lib/utils'
import { type Chain, type ChainId } from '../../lib/chains'
import { chainLabel, isUnconfirmed, receiptChain, settlementOpen, walletNetwork } from '../../lib/payment-words'
import { useSelectedAgent } from '../../store/agent'
import AgentSelect from '../../components/app/AgentSelect'
import AppPage from '../../components/app/AppPage'
import AgentsUnread from '../../components/app/agent/AgentsUnread'
import { DEMO_DETAILS } from '../../components/app/settlements/details'
import { Fold } from '../../components/site/Fold'
import ChainLogo from '../../components/app/ChainLogo'
import PaymentRow, { type Instruction, type Status } from '../../components/app/settlements/PaymentRow'
import { paneId, tabId, TabRow } from '../../components/app/settlements/TabRow'
import WaitingRail from '../../components/app/settlements/WaitingRail'
import { nth } from '../../components/site/Band'
import { EmptyState } from '../../components/site/EmptyState'
import { Notice } from '../../components/site/Notice'
import { Button } from '../../components/ui/button'
import { DisplayHeading } from '../../components/ui/display'
import { Input } from '../../components/ui/input'
import { Panel } from '../../components/ui/panel'
import { Skeleton } from '../../components/ui/skeleton'

/* The demonstrations are code-split and grouped into tabs, so only the ones you open load and
   only they send a request. The page itself is the payments. */
const AutopilotPanel = lazy(() => import('../../components/app/settlements/AutopilotPanel'))
const BatchPanel = lazy(() => import('../../components/app/settlements/BatchPanel'))
const X402Panel = lazy(() => import('../../components/app/settlements/X402Panel'))
const NanopayPanel = lazy(() => import('../../components/app/settlements/NanopayPanel'))
const EscrowPanel = lazy(() => import('../../components/app/settlements/EscrowPanel'))
const TrustOraclePanel = lazy(() => import('../../components/app/settlements/TrustOraclePanel'))
const GatewayPanel = lazy(() => import('../../components/app/settlements/GatewayPanel'))
const CctpPanel = lazy(() => import('../../components/app/settlements/CctpPanel'))
const AppKitPanel = lazy(() => import('../../components/app/settlements/AppKitPanel'))
const GasPanel = lazy(() => import('../../components/app/settlements/GasPanel'))

type Tab = 'payments' | 'automation' | 'commerce' | 'rails'

const TABS: { id: Tab; label: string }[] = [
  { id: 'payments', label: 'Payments' },
  { id: 'automation', label: 'Automation' },
  { id: 'commerce', label: 'Between agents' },
  { id: 'rails', label: 'Across networks' },
]

/** What each of the other tabs shows, over its demonstrations. */
const SAYS: Record<Exclude<Tab, 'payments'>, string> = {
  automation: 'An agent that pays on its own, and stops at the budget you gave it.',
  commerce: 'An agent gets paid by another agent, or checks one before it pays.',
  rails: 'The same USDC on another network, and what it costs to move it.',
}

type Agent = { id: string; name: string }

export default function Settlements() {
  const [agents, setAgents] = useState<Agent[]>([])
  const agentId = useSelectedAgent((s) => s.agentId)
  const syncRoster = useSelectedAgent((s) => s.syncRoster)
  const [items, setItems] = useState<Instruction[]>([])
  const [amount, setAmount] = useState('0.01')
  const [payee, setPayee] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  /** The payments of this agent were read at least once. Without it an empty list means nothing. */
  const [read, setRead] = useState(false)
  /** The list of agents did not come back. That is not an account without one. */
  const [unread, setUnread] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [tab, setTab] = useState<Tab>('payments')
  // Which chain's receipts the finished list shows. The choices are built from the chains the
  // rows themselves settled on.
  const [chainScope, setChainScope] = useState<ChainId | 'all'>('all')
  /** Id of the pending payment being edited, and the values being edited into it. */
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState<{ amount: string; payee: string } | null>(null)
  /** Id of the pending payment somebody is about to refuse. */
  const [refusing, setRefusing] = useState<string | null>(null)

  const loadAgents = useCallback(async () => {
    try {
      const data = await fetchPlatformAgents<Agent>()
      setAgents(data.agents)
      setUnread(false)
      syncRoster(data.agents.map((a) => a.id), pickPrimaryAgent(data.agents)?.id)
      if (!data.agents.length) setLoading(false)
    } catch {
      setUnread(true)
      setLoading(false)
    }
  }, [syncRoster])

  useEffect(() => {
    void loadAgents()
  }, [loadAgents])

  // `isActive` guards setState so a late response for a previously-selected agent can't
  // overwrite the settlements now shown for a different one.
  const load = useCallback(async (id: string, isActive: () => boolean = () => true) => {
    try {
      const res = await apiFetch(`/api/instructions?agentId=${id}`)
      const data = (await res.json()) as { instructions: Instruction[] }
      // Pin real on-chain settlements to the top, then the active queue, then rejected,
      // then simulated rows, so the on-chain proof leads instead of being buried under
      // repeated "simulated" lines. Newest first within each group.
      const rank = (s: Status) =>
        s === 'executed_onchain' ? 0
          : s === 'pending_approval' || s === 'approved' || s === 'auto_approved' ? 1
          : s === 'rejected' ? 2
          : 3
      const sorted = [...data.instructions].sort(
        (a, b) => rank(a.status) - rank(b.status) || b.createdAt.localeCompare(a.createdAt),
      )
      if (isActive()) { setItems(sorted); setRead(true); setError(null); noteRead('payments', true) }
    } catch {
      if (isActive()) { setError('The payments of this agent could not be read. What waits for you still waits.'); noteRead('payments', false) }
    } finally {
      if (isActive()) setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    // Never one agent's payments under another one's name.
    setItems([])
    setRead(false)
    if (agentId) {
      setLoading(true)
      load(agentId, () => active)
    }
    return () => { active = false }
  }, [agentId, load])

  const retry = async () => {
    setRetrying(true)
    await loadAgents()
    if (agentId) await load(agentId)
    setRetrying(false)
  }

  const createPayment = async () => {
    if (!agentId) return
    setBusy('create')
    setError(null)
    try {
      const res = await apiFetch('/api/instructions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({
          agentId,
          type: 'payment',
          amountUsd: Math.max(0, Number(amount) || 0), // never send a negative amount
          payee: payee.trim() || 'agent://provider',
        }),
        onWaking: () => setError('Our server is waking up...'),
      })
      if (!res.ok) {
        const j = await readJson<{ error?: string }>(res)
        setError(explainError(res.status, j.error))
        return
      }
      const typedPayee = payee.trim() !== ''
      const made = await readJson<{ id?: string; status?: string }>(res).catch(() => ({}) as { id?: string; status?: string })
      setPayee('')
      setError(null)
      await load(agentId)
      // Within the limits there is no question left to ask, so it settles now: that is what
      // the auto-approve line promises. A payment over a limit stops in the queue and waits.
      // Only for a payee somebody typed; the placeholder payee settles nowhere.
      if (typedPayee && made.id && made.status === 'auto_approved') await act('execute', made.id)
    } catch {
      setError('Could not create the payment. Our server may be waking up, try again in a moment.')
    } finally {
      setBusy(null)
    }
  }

  /**
   * Edit a pending payment: reject the original, then create a replacement.
   *
   * Nothing is rewritten in place. The queue keeps both the payment that was proposed and
   * the one that was actually authorised, so an approval always points at the exact terms
   * a human saw. A pending instruction has not committed against the daily cap, so there
   * is nothing to unwind when it is rejected.
   *
   * Order is deliberate. Rejecting first means a failed create leaves the original
   * cancelled, and we keep the editor open holding the values so it can be retried. The
   * other order would risk two live payments for the same thing, and someone approving
   * both, which is the worse failure by a distance.
   */
  const saveEdit = async (id: string) => {
    if (!draft) return
    const original = items.find((i) => i.id === id)
    if (original && settlementOpen(original)) {
      setError('A payment was already sent for this one and has no known outcome, so an edit could pay twice. Approve it to read that payment again.')
      return
    }
    const amountUsd = Math.max(0, Number(draft.amount) || 0)
    const nextPayee = draft.payee.trim()
    if (!nextPayee) { setError('Say who gets the new payment.'); return }
    setBusy(id)
    setError(null)
    try {
      const rej = await apiFetch('/api/instructions/reject', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ id, reason: 'Cancelled by a human, replaced with edited terms.' }),
        onWaking: () => setError('Our server is waking up...'),
      })
      if (!rej.ok) {
        const j = await readJson<{ error?: string }>(rej)
        setError(explainError(rej.status, j.error))
        // A refusal can mean the original just settled, so the list is read again.
        await load(agentId)
        return
      }

      const made = await apiFetch('/api/instructions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ agentId, type: 'payment', amountUsd, payee: nextPayee }),
      })
      if (!made.ok) {
        const j = await readJson<{ error?: string }>(made)
        setError(
          `The original was cancelled but the replacement did not go through: ${explainError(made.status, j.error)} Your edits are still here, try again.`,
        )
        await load(agentId)
        return
      }

      setDraft(null)
      setEditing(null)
      setError(null)
      await load(agentId)
    } catch {
      setError('Could not save the edit. Our server may be waking up, try again in a moment.')
    } finally {
      setBusy(null)
    }
  }

  /** The no of the person who decides. A waiting payment has sent nothing, so there is nothing to undo. */
  const refuse = async (id: string) => {
    setBusy(id)
    setError(null)
    try {
      const res = await apiFetch('/api/instructions/reject', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ id }),
        onWaking: () => setError('Our server is waking up...'),
      })
      if (!res.ok) {
        const j = await readJson<{ error?: string }>(res)
        setError(explainError(res.status, j.error))
        // It can mean that the payment was decided meanwhile, so the list is read again.
        await load(agentId)
        return
      }
      setRefusing(null)
      setError(null)
      await load(agentId)
    } catch {
      setError('Could not refuse the payment. Our server may be waking up, try again in a moment.')
    } finally {
      setBusy(null)
    }
  }

  const act = async (path: 'approve' | 'execute', id: string) => {
    setBusy(id)
    setError(null)
    try {
      // Execute settles on-chain, which can take longer than a normal request; give it room.
      const res = await apiFetch(`/api/instructions/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ id }),
        timeoutMs: path === 'execute' ? 90_000 : 60_000,
        onWaking: () => setError('Our server is waking up...'),
      })
      if (!res.ok) {
        const j = await readJson<{ error?: string }>(res)
        setError(explainError(res.status, j.error))
        return
      }
      setError(null)
      await load(agentId)
    } catch {
      setError(`Could not ${path} the payment. Sending can take a moment. Give it a few seconds and try again.`)
    } finally {
      setBusy(null)
    }
  }

  /**
   * Everything the queue can honestly say about chains, derived from the receipts.
   *
   * `rails` counts only rows that CARRY a receipt: a payment still waiting for approval has
   * not settled anywhere, so counting it under a chain would be an invention. That is also
   * why the filter carries a sentence saying so, rather than leaving the reader to
   * assume the counts add up to the length of the list.
   */
  const rails = useMemo(() => {
    const seen = new Map<ChainId, { chain: Chain; count: number }>()
    for (const ix of items) {
      const c = receiptChain(ix.explorerUrl)
      if (!c) continue
      const hit = seen.get(c.id)
      if (hit) hit.count += 1
      else seen.set(c.id, { chain: c, count: 1 })
    }
    return [...seen.values()].sort((a, b) => b.count - a.count)
  }, [items])

  // Groups: what needs a person, oldest first because that is the order it was asked in,
  // and everything that is over.
  const pending = useMemo(() => items.filter((i) => i.status === 'pending_approval' && !isUnconfirmed(i)).sort((a, b) => a.createdAt.localeCompare(b.createdAt)), [items])
  const prepared = useMemo(() => items.filter((i) => (i.status === 'approved' || i.status === 'auto_approved') && !isUnconfirmed(i)), [items])
  // Sent with no receipt yet. They wait for nobody, but they do need a look, so they come first.
  const unconfirmed = useMemo(() => items.filter(isUnconfirmed), [items])
  const over = useMemo(() => items.filter((i) => i.status === 'executed_onchain' || i.status === 'executed_simulated' || i.status === 'rejected'), [items])

  /**
   * How the summary line is allowed to name a chain.
   *
   * "on Arc (test money)" is only said when EVERY settled row resolved to that one chain. A row
   * whose receipt URL is not in the registry counts as unknown and drops the whole line
   * back to no network at all, because one unrecognised receipt is enough to make the specific
   * claim wrong.
   */
  const settledWhere = useMemo(() => {
    const names = new Set(
      items
        .filter((i) => i.status === 'executed_onchain')
        .map((i) => {
          const c = receiptChain(i.explorerUrl)
          return c ? chainLabel(c) : null
        }),
    )
    return names.size === 1 && !names.has(null) ? ` on ${[...names][0]}` : ''
  }, [items])

  const shownItems = useMemo(
    () => (chainScope === 'all' ? over : over.filter((ix) => receiptChain(ix.explorerUrl)?.id === chainScope)),
    [over, chainScope],
  )

  const settledOnchain = items.filter((i) => i.status === 'executed_onchain').length

  const row = (ix: Instruction) => (
    <PaymentRow
      key={ix.id}
      ix={ix}
      busy={busy === ix.id}
      draft={editing === ix.id ? draft : null}
      refusing={refusing === ix.id}
      onApprove={() => act('approve', ix.id)}
      onSend={() => act('execute', ix.id)}
      onEdit={() => { setRefusing(null); setEditing(ix.id); setDraft({ amount: String(ix.amountUsd), payee: ix.payee }); setError(null) }}
      onAskRefuse={() => { setEditing(null); setDraft(null); setRefusing(ix.id); setError(null) }}
      onRefuse={() => refuse(ix.id)}
      onDraft={setDraft}
      onReplace={() => saveEdit(ix.id)}
      onKeep={() => { setEditing(null); setDraft(null); setRefusing(null) }}
    />
  )

  return (
    <AppPage
      tone="ink"
      title="Payments"
      description="Every payment goes through your limits before any money moves. Each one says what really happened to it."
      actions={<AgentSelect agents={agents} inline />}
    >
      {error && !(unread && tab === 'payments') && (
        <Notice tone="careful" role="alert" action={!read && !loading ? <Button type="button" variant="secondary" onClick={retry} disabled={retrying}>{retrying ? 'Reading...' : 'Try again'}</Button> : undefined}>
          {error}
        </Notice>
      )}

      <TabRow tabs={TABS} active={tab} onSelect={setTab} label="Payments and demonstrations" name="pay" tour="tabs" />

      <div id={paneId('pay', tab)} role="tabpanel" aria-labelledby={tabId('pay', tab)}>
        {tab === 'payments' && unread && agents.length === 0 && <AgentsUnread busy={retrying} onRetry={retry} className="mt-10" />}
        {tab === 'payments' && loading && agents.length === 0 && !unread && (
          <div aria-label="Loading the payments" className="grid gap-4 sm:gap-6 xl:grid-cols-12">
            <Skeleton className="h-[340px] rounded-panel xl:col-span-7" />
            <Skeleton className="h-[340px] rounded-panel xl:col-span-5" />
          </div>
        )}
        {tab === 'payments' && !loading && agents.length === 0 && !unread && (
          <EmptyState
            title="No agent to pay with."
            className="mt-10"
            action={
              <Button asChild>
                <Link to="/app/agent-id">Register an agent</Link>
              </Button>
            }
          >
            Register one in Agent ID first. The demonstrations in the other tabs can be read without one.
          </EmptyState>
        )}
        {tab === 'payments' && agents.length > 0 && (
          <>
            <div className="grid gap-4 sm:gap-6 xl:grid-cols-12">
              <Panel data-tour="new-payment" className="xl:col-span-7">
                <DisplayHeading size="title" as="h2">Make a payment</DisplayHeading>
                <div className="mt-6">
                  <label htmlFor="pay-payee" className="text-small font-medium">Who gets it</label>
                  <Input
                    id="pay-payee"
                    value={payee}
                    onChange={(e) => setPayee(e.target.value)}
                    placeholder="Wallet address or agent"
                    aria-describedby="pay-help"
                    spellCheck={false}
                    autoCapitalize="off"
                    className="mt-2 font-mono text-small"
                  />
                </div>
                <div className="mt-5 flex items-end gap-3">
                  <div className="min-w-0 flex-1">
                    <label htmlFor="pay-amount" className="text-small font-medium">How much, in USDC</label>
                    <div className="relative mt-2">
                      <img src="/tokens/usdc.svg" alt="" aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2" />
                      <Input id="pay-amount" type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className="pl-11 font-medium tabular-nums" />
                    </div>
                  </div>
                  <Button type="button" size="lg" onClick={createPayment} disabled={busy === 'create'}>
                    {busy === 'create' ? 'Paying...' : 'Pay'}
                  </Button>
                </div>
                {/* Two lines of room in both states, so typing a receiver moves nothing. */}
                <p id="pay-help" className="mt-5 min-h-[3em] text-small text-foreground/75">
                  {payee.trim()
                    ? `Inside your limits it is paid right away, in ${walletNetwork().usdc}. Above them it stops and waits for you. Keep amounts small, such as 0.01: a shared demo wallet may pay.`
                    : 'Leave the first field empty to practise: the entry is written down, but no money moves.'}
                </p>
              </Panel>
              <div className="xl:col-span-5">
                <WaitingRail waiting={pending.map((p) => ({ id: p.id, amount: p.amountUsd * p.count }))} prepared={prepared.length} unconfirmed={unconfirmed.length} loading={loading} unread={!loading && !read} />
              </div>
            </div>

            <div data-tour="queue">
              {unconfirmed.length + pending.length + prepared.length > 0 && (
                <List title="Needs you">
                  {unconfirmed.map(row)}
                  {pending.map(row)}
                  {prepared.map(row)}
                </List>
              )}

              {loading && (
                <div aria-label="Loading the payments" className="mt-10 grid gap-4">
                  {[0, 1, 2].map((i) => (
                    <Skeleton key={i} className="h-24 rounded-panel" />
                  ))}
                </div>
              )}

              {over.length > 0 && (
                <List
                  title="What happened before"
                  note={settledOnchain > 0 ? `${settledOnchain} paid${settledWhere}.` : 'Nothing is paid yet.'}
                  above={
                    rails.length > 0 && (
                      <>
                        <div role="group" aria-label="Show payments by network" className="mt-6 flex flex-wrap gap-2">
                          <Choice on={chainScope === 'all'} onClick={() => setChainScope('all')} count={over.length}>All</Choice>
                          {rails.map(({ chain, count }) => (
                            <Choice key={chain.id} on={chainScope === chain.id} onClick={() => setChainScope(chain.id)} count={count}>
                              <ChainLogo id={chain.id} size={18} /> {chainLabel(chain)}
                            </Choice>
                          ))}
                        </div>
                        <p className="mt-3 text-small text-foreground/75">A network counts only the payments that carry its receipt, so the numbers do not add up to all.</p>
                      </>
                    )
                  }
                >
                  {shownItems.map(row)}
                </List>
              )}

              {!loading && over.length > 0 && shownItems.length === 0 && (
                <p className="mt-4 text-body">
                  No payment here carries a receipt from that network.{' '}
                  <button type="button" onClick={() => setChainScope('all')} className="cursor-pointer font-medium text-accent underline underline-offset-4">
                    Show all
                  </button>
                </p>
              )}

              {!loading && read && items.length === 0 && (
                <EmptyState title="No payments yet." className="mt-12">
                  Make one above and see what your limits say to it.
                </EmptyState>
              )}
            </div>
          </>
        )}

        {tab !== 'payments' && (
          <>
            <p className="max-w-[62ch] text-body text-foreground/80">{SAYS[tab]} These are demonstrations. Each one runs with test money, or says that it only prepared the payment and sent nothing.</p>
            <Suspense
              fallback={
                <div aria-label="Loading the demonstrations" className="mt-6 grid gap-6 xl:grid-cols-2">
                  {[0, 1].map((i) => (
                    <Skeleton key={i} className="h-[380px] rounded-panel" />
                  ))}
                </div>
              }
            >
              <div className="mt-6 grid gap-4 sm:gap-6 xl:grid-cols-2">
                {tab === 'automation' && (
                  <>
                    <AutopilotPanel />
                    <BatchPanel />
                  </>
                )}
                {tab === 'commerce' && (
                  <>
                    <EscrowPanel />
                    <TrustOraclePanel />
                    <X402Panel />
                    <NanopayPanel />
                  </>
                )}
                {tab === 'rails' && (
                  <>
                    <GatewayPanel />
                    <CctpPanel />
                    <AppKitPanel />
                                        <GasPanel />
                  </>
                )}
              </div>
            </Suspense>
            <div data-dev className="mt-10 border-t border-border">
              <Fold title="For developers">
                <div key={tab} id={DEMO_DETAILS} className="grid gap-8" />
              </Fold>
            </div>
          </>
        )}
      </div>
    </AppPage>
  )
}

/** One group of payments: its name, a line about it, and the rows on one block. */
function List({ title, note, above, children }: { title: string; note?: string; above?: ReactNode; children: ReactNode }) {
  return (
    <section className="console-part">
      <DisplayHeading size="title" as="h2">{title}</DisplayHeading>
      {note && <p className="mt-2 text-body text-foreground/75">{note}</p>}
      {above}
      <Panel padding="none" className="rise mt-6 px-6 sm:px-8" style={nth(1)}>
        <ul className="divide-y divide-border">{children}</ul>
      </Panel>
    </section>
  )
}

function Choice({ on, onClick, count, children }: { on: boolean; onClick: () => void; count: number; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cn(
        'inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full px-4 text-small font-medium transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
        on ? 'bg-foreground text-background' : 'bg-foreground/[0.07] text-foreground/85 hover:bg-foreground/[0.12]',
      )}
    >
      {children} <span className="tabular-nums opacity-80">{count}</span>
    </button>
  )
}
