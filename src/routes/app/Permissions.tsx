import { useCallback, useEffect, useId, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ExternalLink, X } from 'lucide-react'
import { authHeaders } from '../../store/auth'
import AuditTrail from '../../components/app/permissions/AuditTrail'

import { apiFetch, readJson, explainError } from '../../lib/api'
import { fetchPlatformAgents, noteRead } from '../../lib/platformAgents'
import { pickPrimaryAgent } from '../../lib/pickAgent'
import { short } from '../../lib/format'
import { cn } from '../../lib/utils'
import { useSelectedAgent } from '../../store/agent'
import AgentSelect from '../../components/app/AgentSelect'
import AppPage from '../../components/app/AppPage'
import AgentsUnread from '../../components/app/agent/AgentsUnread'
import { usdc } from '../../components/app/money'
import { EmptyState } from '../../components/site/EmptyState'
import { Notice } from '../../components/site/Notice'
import { Button } from '../../components/ui/button'
import { DisplayHeading } from '../../components/ui/display'
import { NumberField } from '../../components/ui/number-field'
import { Panel } from '../../components/ui/panel'
import { Skeleton } from '../../components/ui/skeleton'
import LimitsStage from '../../components/app/permissions/LimitsStage'
import PayeeAdder from '../../components/app/permissions/PayeeAdder'
import { Row } from '../../components/app/permissions/ToggleRow'
import PolicyTester from '../../components/app/permissions/PolicyTester'
import VaultPanel from '../../components/app/permissions/VaultPanel'
import CirclePolicyPanel from '../../components/app/permissions/CirclePolicyPanel'
import { paneId, tabId, TabRow } from '../../components/app/settlements/TabRow'
import { CHAIN_BY_ID } from '../../lib/chains'

/** Rules is the USDC payment policy, governed by `permissions` and enforced by the server and,
 *  where there is one, by the on-chain vault. Decisions is the record of the policy checks the
 *  agent asked for; a payment and its verdict are on the Payments screen. */
const TABS = [
  { id: 'payments', label: 'Rules' },
  { id: 'audit', label: 'Decisions' },
] as const
type Tab = (typeof TABS)[number]['id']

type Permissions = {
  dailyCapUsd: number
  autoApproveUnderUsd: number
  payeeAllowlist: string[]
  agentToAgent: boolean
  agentToHuman: boolean
  frozen: boolean
}

type Policy = {
  agentId: string
  name: string
  permissions: Permissions
  spentTodayUsd: number
  remainingTodayUsd: number
  resetsAt: string
}

type Agent = { id: string; name: string }

/** Result of pushing the saved limits onto the agent's on-chain policy vault. */
type VaultSyncNote = {
  synced: boolean
  ownerGated?: boolean
  reason?: string
  note?: string
  txs?: { setPolicy?: string; setFrozen?: string }
}

const ARCSCAN_TX = `${CHAIN_BY_ID.arc.explorer}/tx/`

export default function Permissions() {
  const [tab, setTab] = useState<Tab>('payments')
  const [agents, setAgents] = useState<Agent[]>([])
  const agentId = useSelectedAgent((s) => s.agentId)
  const syncRoster = useSelectedAgent((s) => s.syncRoster)
  const [policy, setPolicy] = useState<Policy | null>(null)
  const [draft, setDraft] = useState<Permissions | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  /** The list of agents did not come back. That is not an account without one. */
  const [unread, setUnread] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [vaultSync, setVaultSync] = useState<VaultSyncNote | null>(null)

  // Live "resets in" countdown, ticking each minute.
  const [now, setNow] = useState(() => new Date().getTime())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date().getTime()), 30_000)
    return () => clearInterval(t)
  }, [])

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

  // `isActive` guards setState so a late policy response for a previously-selected agent
  // can't overwrite the caps/limits now shown for a different one.
  const loadPolicy = useCallback(async (id: string, isActive: () => boolean = () => true, keepDraft = false) => {
    try {
      const res = await apiFetch(`/api/agents/policy?agentId=${id}`)
      const p = (await res.json()) as Policy
      // An error body is not a policy: say it could not be read instead of showing an empty page.
      if (!res.ok || !p?.permissions || typeof p.spentTodayUsd !== 'number' || typeof p.remainingTodayUsd !== 'number') throw new Error('no policy')
      if (isActive()) {
        noteRead('limits', true)
        setPolicy(p)
        if (!keepDraft) setDraft(p.permissions)
        setError(null)
      }
    } catch {
      if (isActive()) {
        noteRead('limits', false)
        setError('The rules of this agent could not be read. They still decide on every payment. Try again in a moment.')
        // The rules of the agent chosen before must not stand under this one's name.
        setPolicy((was) => (was?.agentId === id ? was : null))
      }
    } finally {
      if (isActive()) setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    if (agentId) loadPolicy(agentId, () => active)
    return () => { active = false }
  }, [agentId, loadPolicy])

  const retry = async () => {
    setRetrying(true)
    await loadAgents()
    if (agentId) await loadPolicy(agentId)
    setRetrying(false)
  }

  /** The rules on screen are still those of the agent chosen before this one. */
  const switching = Boolean(policy && policy.agentId !== agentId)

  const save = async () => {
    if (!draft || !agentId || switching) return
    setSaving(true)
    setSaved(false)
    setVaultSync(null)
    try {
      const res = await apiFetch('/api/agents/permissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ agentId, permissions: draft }),
        onWaking: () => setError('Our server is waking up...'),
      })
      // Fail loudly instead of showing a false "saved": a guest (401) or a caller who
      // does not own this agent (403) is rejected by the backend, and the limits revert
      // on reload, which reads as "I set it but nothing changed".
      if (!res.ok) {
        const j = await readJson<{ error?: string }>(res)
        setError(explainError(res.status, j.error))
        return
      }
      setError(null)
      // When the agent has an on-chain vault, the backend reports whether it pushed
      // the new limits on-chain (or that the owner must sign the change).
      const j = (await res.json().catch(() => null)) as { agent?: { vaultSync?: VaultSyncNote } } | null
      if (j?.agent?.vaultSync) setVaultSync(j.agent.vaultSync)
      await loadPolicy(agentId)
      setSaved(true)
      setTimeout(() => setSaved(false), 2500)
    } catch {
      setError('Save failed. Our server may be waking up; try again in a moment.')
    } finally {
      setSaving(false)
    }
  }

  const set = <K extends keyof Permissions>(key: K, value: Permissions[K]) =>
    setDraft((d) => (d ? { ...d, [key]: value } : d))

  const untilReset = (iso: string) => {
    const ms = new Date(iso).getTime() - now
    if (ms <= 0) return 'now'
    const h = Math.floor(ms / 3_600_000)
    const m = Math.floor((ms % 3_600_000) / 60_000)
    return `${h}h ${m}m`
  }

  // The rules on screen against the ones the server keeps. Until they are saved they decide
  // nothing, so the page says so for as long as it is true.
  const unsaved = Boolean(policy && draft && JSON.stringify(policy.permissions) !== JSON.stringify(draft))
  const fields = useId()

  return (
    <AppPage
      title="Limits"
      description="What your agent may do without asking you. The rules below decide on every payment it asks for."
      tone="violet"
      actions={agents.length > 0 ? <AgentSelect agents={agents} inline /> : undefined}
    >
      {unread && !policy && <AgentsUnread busy={retrying} onRetry={retry} />}
      {error && !policy && !unread && (
        <Notice tone="careful" role="alert" action={<Button type="button" variant="secondary" onClick={retry} disabled={retrying}>{retrying ? 'Reading...' : 'Try again'}</Button>}>{error}</Notice>
      )}

      {loading && !error && !unread && (
        <div aria-label="Loading the limits" className="grid gap-[inherit]">
          <Skeleton className="h-[400px] w-full rounded-panel" />
          <Skeleton className="h-14 w-60 rounded-panel" />
          <Skeleton className="h-[260px] w-full rounded-panel" />
        </div>
      )}

      {!loading && !error && !unread && agents.length === 0 && (
        <EmptyState
          title="No agent to set limits for."
          action={
            <Button asChild>
              <Link to="/app/agent-id">Register an agent</Link>
            </Button>
          }
        >
          Register one in Agent ID, then set what it may spend here.
        </EmptyState>
      )}

      {policy && draft && (
        <>
          <LimitsStage
            name={policy.name || 'your agent'}
            cap={policy.permissions.dailyCapUsd}
            auto={policy.permissions.autoApproveUnderUsd}
            narrowed={!policy.permissions.agentToAgent || !policy.permissions.agentToHuman || policy.permissions.payeeAllowlist.length > 0}
            frozen={policy.permissions.frozen}
            spent={policy.spentTodayUsd}
            left={policy.remainingTodayUsd}
            resetsIn={untilReset(policy.resetsAt)}
          />

          <TabRow tabs={TABS} active={tab} onSelect={setTab} label="Rules and decisions" name="limits" tour="tabs" />

          <div id={paneId('limits', tab)} role="tabpanel" aria-labelledby={tabId('limits', tab)}>
            {tab === 'payments' && (
              <>
                <div className="flex flex-col gap-4 sm:gap-6">
                  <div className="grid gap-4 sm:gap-6 xl:grid-cols-12">
                  <div className="grid gap-4 sm:gap-6 xl:col-span-7 xl:grid-rows-[auto_1fr]">
                    <Panel data-tour="limits">
                      <DisplayHeading size="title" as="h2">How much</DisplayHeading>
                      <div className="mt-6 grid gap-6 sm:grid-cols-2">
                        <div>
                          <label htmlFor={`${fields}-auto`} className="text-body font-medium">One payment, without asking</label>
                          <Amount>
                            <NumberField id={`${fields}-auto`} value={draft.autoApproveUnderUsd} onChange={(n) => set('autoApproveUnderUsd', n)} className="min-h-[52px] rounded-card pr-16 text-sub font-semibold" />
                          </Amount>
                          <p className="mt-2 text-small leading-snug text-pretty text-foreground/75">
                            {draft.autoApproveUnderUsd > 0 ? `A payment above ${usdc(draft.autoApproveUnderUsd)} waits for you.` : 'Every payment waits for you.'}
                          </p>
                        </div>
                        <div>
                          <label htmlFor={`${fields}-cap`} className="text-body font-medium">All payments in one day</label>
                          <Amount>
                            <NumberField id={`${fields}-cap`} value={draft.dailyCapUsd} onChange={(n) => set('dailyCapUsd', n)} className="min-h-[52px] rounded-card pr-16 text-sub font-semibold" />
                          </Amount>
                          <p className="mt-2 text-small leading-snug text-foreground/75">
                            A payment that would take the day past {usdc(draft.dailyCapUsd)} waits for you.
                          </p>
                        </div>
                      </div>
                    </Panel>

                    <Panel data-tour="access">
                      <DisplayHeading size="title" as="h2">Who it may pay</DisplayHeading>
                      <div className="mt-2 divide-y divide-border">
                        <Row
                          label="Other agents"
                          desc={draft.agentToAgent ? 'It pays other agents on its own, within the limits above.' : 'A payment to another agent waits for you.'}
                          on={draft.agentToAgent}
                          onChange={() => set('agentToAgent', !draft.agentToAgent)}
                        />
                        <Row
                          label="People, at a wallet address"
                          desc={draft.agentToHuman ? 'It pays wallet addresses on its own, within the limits above.' : 'A payment to a wallet address waits for you.'}
                          on={draft.agentToHuman}
                          onChange={() => set('agentToHuman', !draft.agentToHuman)}
                        />
                        <div className="pt-4">
                          <h3 className="text-body font-medium leading-snug">Only these receivers</h3>
                          <p className="mt-1 text-small leading-snug text-foreground/75">
                            {draft.payeeAllowlist.length === 0 ? 'There is no list, so it may pay anyone within the limits above.' : 'A payment to anyone else waits for you. Empty the list to let it pay anyone within the limits.'}
                          </p>
                          {draft.payeeAllowlist.length > 0 && (
                            <ul className="mt-3 flex flex-wrap gap-2">
                              {draft.payeeAllowlist.map((p) => (
                                <li key={p} title={p} className="inline-flex min-h-11 items-center rounded-full bg-foreground/[0.07] pl-4 font-mono text-small">
                                  {p.length > 14 ? short(p) : p}
                                  <button
                                    type="button"
                                    onClick={() => set('payeeAllowlist', draft.payeeAllowlist.filter((x) => x !== p))}
                                    className="grid h-11 w-11 cursor-pointer place-items-center rounded-full text-foreground/70 transition-colors duration-150 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                                    aria-label={`Remove ${p}`}
                                  >
                                    <X size={16} aria-hidden="true" />
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                          <PayeeAdder
                            onAdd={(v) => {
                              if (v && !draft.payeeAllowlist.includes(v)) set('payeeAllowlist', [...draft.payeeAllowlist, v])
                            }}
                          />
                        </div>
                      </div>
                    </Panel>

                  </div>
                    <div className="xl:col-span-5">
                      <PolicyTester key={agentId} agentId={agentId} unsaved={unsaved} onSpent={() => loadPolicy(agentId, () => true, unsaved)} />
                    </div>
                  </div>

                    <Panel data-tour="safety" className={cn('pb-2 sm:pb-4', draft.frozen && 'bg-danger/10')}>
                      <DisplayHeading size="title" as="h2">Stop everything</DisplayHeading>
                      <Row
                        label="Freeze the agent"
                        desc={draft.frozen ? 'Frozen: every payment waits for you until you switch this off.' : 'For an emergency. Every payment waits for you until you switch it off again.'}
                        on={draft.frozen}
                        danger
                        onChange={() => set('frozen', !draft.frozen)}
                      />
                    </Panel>

                    {/* While something is not saved the bar stays in sight: a rule that is only on
                        the screen protects nothing. On a small screen it stands above the feedback button. */}
                    <div className={cn(unsaved && 'sticky bottom-[76px] z-20 xl:bottom-3')}>
                      <div data-tour="save" className={cn('flex flex-wrap items-center gap-x-4 gap-y-3', unsaved && 'tone tone-ink rounded-panel px-6 py-4 shadow-[0_18px_36px_-16px_rgb(25_40_55/0.5)]')}>
                        <Button type="button" onClick={save} disabled={saving || switching} size="lg">
                          {saving ? 'Saving...' : 'Save the rules'}
                        </Button>
                        {unsaved && (
                          <Button type="button" variant="ghost" onClick={() => setDraft(policy.permissions)} disabled={saving}>
                            Undo
                          </Button>
                        )}
                        <p role="status" className={cn('text-small', unsaved ? 'text-foreground/85' : 'text-foreground/75')}>
                          {unsaved ? 'Not saved yet. The old rules still decide.' : saved ? 'Saved. They decide from now on.' : 'Saved rules apply to every new payment at once.'}
                        </p>
                      </div>
                    </div>
                    {error && (
                      <Notice tone="careful" role="alert">{error}</Notice>
                    )}

                    {/* What the vault did with the new limits, for an agent that has one. */}
                    {vaultSync && (
                      <Notice tone={vaultSync.synced ? 'good' : 'careful'} role="status">
                        {vaultSync.synced ? (
                          <>
                            Your vault has the new limits too.
                            {vaultSync.txs?.setPolicy && (
                              <a href={`${ARCSCAN_TX}${vaultSync.txs.setPolicy}`} target="_blank" rel="noopener noreferrer" className="ml-2 inline-flex items-center gap-1 font-medium text-accent underline-offset-4 hover:underline">
                                See the receipt <ExternalLink size={14} aria-hidden="true" />
                              </a>
                            )}
                          </>
                        ) : (
                          <>
                            {vaultSync.ownerGated ? 'Your vault still has the old limits. Its owner has to sign the change on the vault page.' : 'Your vault still has the old limits.'}
                            {vaultSync.reason && !vaultSync.ownerGated && ` The reason we got: ${vaultSync.reason}`}
                          </>
                        )}
                      </Notice>
                    )}
                  </div>

                <div className="console-part">
                  <DisplayHeading size="title" as="h2">Keep the same limits outside our server</DisplayHeading>
                  <p className="mt-2 text-body text-foreground/75">Optional. Our server already checks every payment. These two places can refuse one as well.</p>
                </div>
                <div className="mt-6 grid gap-4 sm:gap-6">
                  <VaultPanel agentId={agentId} />
                  <CirclePolicyPanel agentId={agentId} />
                </div>
              </>
            )}

            {tab === 'audit' && <AuditTrail agentId={agentId} />}
          </div>
        </>
      )}
    </AppPage>
  )
}

/** A number field with its unit inside it. */
function Amount({ children }: { children: ReactNode }) {
  return (
    <div className="relative mt-2">
      {children}
      <span aria-hidden="true" className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-small text-foreground/70">USDC</span>
    </div>
  )
}
