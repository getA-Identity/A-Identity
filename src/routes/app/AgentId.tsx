import { useCallback, useEffect, useState } from 'react'
import { useAgentReputation, useMcpHealth, useResolveAgent } from '../../hooks/useMcp'
import { pickPrimaryAgent } from '../../lib/pickAgent'
import { CHAIN_BY_ID } from '../../lib/chains'
import { fetchPlatformAgents, subscribePlatformAgents } from '../../lib/platformAgents'
import { kyaPresentation, type KyaStatus } from '../../lib/kya'
import { apiFetch } from '../../lib/api'
import { useSelectedAgent } from '../../store/agent'
import AgentSelect from '../../components/app/AgentSelect'
import AppPage from '../../components/app/AppPage'
import AvatarCard from '../../components/app/agent/AvatarCard'
import PassportPicture from '../../components/app/agent/PassportPicture'
import RegisterForm from '../../components/app/agent/RegisterForm'
import Reputation from '../../components/app/agent/Reputation'
import { Notice } from '../../components/site/Notice'
import { RailSteps } from '../../components/site/RailSteps'
import { Tag } from '../../components/site/Tag'
import { Button } from '../../components/ui/button'
import { DisplayHeading } from '../../components/ui/display'
import { Panel } from '../../components/ui/panel'
import { Skeleton } from '../../components/ui/skeleton'

type Stage = 'register' | 'verify' | 'live'

const STAGES: { key: Stage; label: string; desc: string }[] = [
  { key: 'register', label: 'Register', desc: 'Create your on-chain agent identity via ERC-8004.' },
  { key: 'verify', label: 'KYA Verify', desc: 'Pass Know Your Agent checks. No personal data exposed.' },
  { key: 'live', label: 'Go Live', desc: 'Agent is verified and ready to pay and receive.' },
]

/** A REAL agent registered on Arc (ERC-8004 token #849980), shown as an example only
 *  when the signed-in account has no agent of its own yet. Resolved live on-chain. */
const DEMO_AGENT_ID = 'eip155:5042002:8004/849980'

/** The subset of a real platform agent the identity card renders. */
type RealAgent = {
  id: string
  name: string
  category: string
  /** All three backend states, revoked included: narrowing this to two is what let a
   *  revoked attestation render as a neutral "pending" chip. */
  kya: KyaStatus
  onchain: 'queued' | 'registered'
  onchainAgentId?: string
  walletAddress: string | null
  createdAt: string
  /** The uploaded profile image, when the owner set one (a small data: URL). */
  logoUrl?: string
}

export default function AgentId() {
  const [showReg, setShowReg] = useState(false)

  const mcpOnline = useMcpHealth() === 'online'

  // The user's first real agent (from the platform), when available. Drives the
  // identity card below; falls back to the live example agent (#849980) only when there are none.
  const [agents, setAgents] = useState<RealAgent[]>([])
  const selectedId = useSelectedAgent((s) => s.agentId)
  const setSelectedId = useSelectedAgent((s) => s.setAgentId)
  const syncRoster = useSelectedAgent((s) => s.syncRoster)
  const [realAgent, setRealAgent] = useState<RealAgent | null>(null)
  const [realChecked, setRealChecked] = useState(false)
  const [realRep, setRealRep] = useState<{
    score: number
    breakdown: { settlement: number; validation: number; tenure: number }
  } | null>(null)
  /** True once the reputation read for the SELECTED agent settled (either way), so the
   *  score cards can stop showing skeletons instead of spinning forever. */
  const [repSettled, setRepSettled] = useState(false)

  // Load the account's agents; default the selection to the primary agent. `select`
  // optionally forces the selection to a specific id (used right after a create so the
  // brand-new agent shows immediately, even though it doesn't yet outrank older ones).
  const loadAgents = useCallback(async (opts: { force?: boolean; select?: string } = {}) => {
    try {
      const list = await fetchPlatformAgents<RealAgent>({ force: opts.force })
      setAgents(list.agents)
      if (opts.select && list.agents.some((a) => a.id === opts.select)) {
        setSelectedId(opts.select)
      } else {
        syncRoster(list.agents.map((a) => a.id), pickPrimaryAgent(list.agents)?.id)
      }
    } catch {
      /* keep the fallbacks */
    } finally {
      setRealChecked(true)
    }
  }, [setSelectedId, syncRoster])

  useEffect(() => {
    loadAgents()
    // When an agent is created/anchored (here or elsewhere), re-fetch so the roster and
    // the identity card reflect it without a manual page switch.
    return subscribePlatformAgents(() => loadAgents({ force: true }))
  }, [loadAgents])

  // Show whichever agent is selected and recompute its reputation live from the backend,
  // so you can run any existing agent through reputation, not just the newest one.
  useEffect(() => {
    let cancelled = false
    const a = agents.find((x) => x.id === selectedId) ?? null
    setRealAgent(a)
    setRealRep(null)
    setRepSettled(false)
    if (!a) return
    ;(async () => {
      try {
        const rep = await apiFetch(`/api/agents/reputation?agentId=${a.id}`).then((r) => r.json())
        if (!cancelled && rep && !('error' in rep)) setRealRep({ score: rep.score, breakdown: rep.breakdown })
      } catch {
        /* leave reputation null */
      } finally {
        if (!cancelled) setRepSettled(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [selectedId, agents])

  // Only resolve the live example agent (#849980, a real ERC-8004 token read on-chain) as a
  // fallback, and only once we've confirmed the account has no real agent. Avoids two throwaway
  // requests on every mount when a real agent already exists.
  const useExampleFallback = realChecked && !realAgent
  const { agent: liveAgent, source, loading: agentLoading } = useResolveAgent(DEMO_AGENT_ID, useExampleFallback)
  const { reputation: liveRep, loading: repLoading } = useAgentReputation(DEMO_AGENT_ID, useExampleFallback)

  // Real reputation when available; no fabricated fallback (show '-' if we have none).
  // The cards were stuck on skeletons for real agents: `repLoading` belongs to the
  // sample fallback hook, which never runs when a real agent exists.
  const scoreLoading = realAgent ? !repSettled : repLoading || !realChecked
  const score = realRep?.score ?? liveRep?.score ?? null
  const breakdown = realRep?.breakdown ?? liveRep?.breakdown ?? { settlement: 0, validation: 0, tenure: 0 }

  // Identity-card fields: prefer the real agent, else the live example resolve / placeholders.
  const agentName = realAgent?.name ?? `${liveAgent?.domain?.split('.')[0] || 'Example'} Agent`
  const agentIdLabel = realAgent?.onchainAgentId
    ? `ERC-8004 #${realAgent.onchainAgentId}`
    : realAgent?.id ?? liveAgent?.agentId ?? '-'
  const category = realAgent?.category ?? 'Trading / Finance'
  // One read of the KYA state, shared with the marketplace profile hero, so verified,
  // pending and revoked each get their own word, glyph and tone on both surfaces.
  const kya = kyaPresentation(realAgent?.kya)
  const registeredLabel = realAgent?.createdAt
    ? new Date(realAgent.createdAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
    : liveAgent?.registeredAt || 'No date' // '' is the backend's "undated", not a date
  // Platform agents are minted on Arc, but the label is derived rather than typed: the
  // registry is what knows a chain's name, and a hand-typed one is how a page ends up
  // calling some other chain's agent an Arc agent.
  const networkLabel = `${CHAIN_BY_ID.arc.shortName} ${CHAIN_BY_ID.arc.testnet ? 'testnet' : 'mainnet'}`
  // Honest progress: only a REAL agent advances the stepper. The illustrative sample
  // (shown when the account has no agent yet) sits at stage 0: the user hasn't
  // registered anything, so nothing is "done".
  const stageIndex = !realAgent
    ? 0
    : realAgent.onchain === 'registered' && realAgent.kya === 'verified'
      ? 2
      : realAgent.kya === 'verified' || realAgent.onchain === 'registered'
        ? 1
        : 0
  // The passport is the user's own agent when there is one. Otherwise it is a REAL example agent,
  // resolved live from Arc's ERC-8004 registry and named as an example.
  const isSample = realChecked && !realAgent

  const owner = realAgent?.name ?? 'the example agent'
  const sourceWord = !mcpOnline ? 'Offline' : realAgent ? 'Live' : 'Example'

  const register = (
    <Panel data-tour="register" id="register" tone={isSample && !showReg ? 'brand' : 'default'}>
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
        <div className="min-w-0 max-w-[62ch]">
          <DisplayHeading size="sub" as="h2">
            {isSample ? 'Register your first agent' : 'Register a new agent'}
          </DisplayHeading>
          <p className="mt-2 text-base leading-relaxed text-foreground/80">
            Human approval required for deployment: writing an ERC-8004 identity on-chain (Arc) needs your explicit approval.
          </p>
        </div>
        <Button type="button" variant={showReg ? 'outline' : isSample ? 'default' : 'secondary'} aria-expanded={showReg} onClick={() => setShowReg((v) => !v)}>
          {showReg ? 'Cancel' : 'New agent'}
        </Button>
      </div>
      {showReg && <RegisterForm onClose={() => setShowReg(false)} onCreated={(id) => loadAgents({ force: true, select: id })} />}
    </Panel>
  )

  return (
    <AppPage
      title="Agent ID"
      description="Your agent's on-chain passport. ERC-8004 gives every agent a verifiable identity, so others can trust it before transacting."
    >
      <div className="flex flex-col gap-5">
        <AgentSelect agents={agents} className="mb-1" />

        {isSample && (
          <Notice title="This is a real example agent, not yours">
            ERC-8004 #849980 on Arc testnet, resolved live on-chain. A-Identity registered it and holds it. You haven't created an agent yet: register one below to get your own on-chain passport.
          </Notice>
        )}

        {/* The passport. Ink in both themes, so the words on it read the dark tokens in both. */}
        <section data-tour="passport" aria-label="Agent passport" className="rounded-[32px] bg-ink">
          <div className="dark grid items-center gap-x-10 gap-y-7 p-6 text-cream sm:p-9 md:grid-cols-[minmax(0,1fr)_auto] lg:p-11">
            <PassportPicture src={realAgent?.logoUrl} verdict={kya.verdict} className="w-[180px] md:order-last md:w-[208px] xl:w-[256px]" />
            <div className="min-w-0">
              <h2 className="text-[clamp(1.75rem,1.4rem+1.6vw,2.75rem)] font-semibold leading-[1.05] tracking-[-0.03em] [overflow-wrap:anywhere]">{agentName}</h2>
              {realChecked ? (
                <p className="mt-2.5 break-all font-mono text-[15px] text-cream/80">{agentIdLabel}</p>
              ) : (
                <Skeleton className="mt-3 h-5 w-44" />
              )}
              <div className="mt-5 flex flex-wrap items-center gap-2">
                <Tag tone={kya.tone === 'ok' ? 'live' : kya.tone === 'danger' ? 'stop' : 'onInk'} className="gap-1.5">
                  <kya.Icon size={15} aria-hidden="true" />
                  {kya.label}
                </Tag>
                <Tag tone={mcpOnline && realAgent ? 'live' : 'onInk'}>{sourceWord}</Tag>
              </div>
              <p className="mt-3 max-w-[48ch] text-[15px] leading-snug text-cream/80">{kya.detail}</p>
              <dl className="mt-7 grid max-w-[600px] grid-cols-2 gap-x-6 gap-y-5 xl:grid-cols-3">
                {(
                  [
                    ['Category', category],
                    ['Registered', realChecked ? registeredLabel : null],
                    ['Network', networkLabel],
                    ['Standard', 'ERC-8004'],
                    ['Issuer', 'A-Identity'],
                  ] as const
                ).map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-[15px] text-cream/75">{label}</dt>
                    <dd className="mt-0.5 text-[17px] font-medium">{value ?? <Skeleton className="h-6 w-24" />}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </section>

        {isSample && register}

        <Reputation score={score} breakdown={breakdown} loading={scoreLoading} missing={`The reputation of ${owner} did not load. Reload the page to try again.`} />

        <div className={realAgent ? 'grid gap-5 xl:grid-cols-2' : ''}>
          <Panel data-tour="stages">
            <DisplayHeading size="sub" as="h2">
              Registration
            </DisplayHeading>
            <RailSteps
              name="stages"
              size="sm"
              className="mt-6"
              steps={STAGES.map(({ key, label, desc }, i) => ({
                id: `stage-${key}`,
                title: label,
                state: i < stageIndex ? 'done' : i === stageIndex ? 'now' : 'next',
                children: desc,
              }))}
            />
          </Panel>
          {/* Only for an agent you own: the example has no owner here, so nothing to change. */}
          {realAgent && (
            <AvatarCard
              agentId={realAgent.id}
              category={realAgent.category}
              logoUrl={realAgent.logoUrl}
              verdict={kya.verdict}
              onChanged={() => loadAgents({ force: true, select: realAgent.id })}
            />
          )}
        </div>

        {!isSample && register}

        {!agentLoading && mcpOnline && (
          <p className="mt-1 text-[15px] text-foreground/75">
            Identity resolved live on-chain from Arc's ERC-8004 registry (source: {source ?? 'rpc'}). No mock data. Reputation: settlement + validation + tenure, max 1000.
          </p>
        )}
      </div>
    </AppPage>
  )
}
