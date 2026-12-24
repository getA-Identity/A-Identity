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
import Passport from '../../components/app/agent/Passport'
import PassportPicture from '../../components/app/agent/PassportPicture'
import RegisterForm from '../../components/app/agent/RegisterForm'
import Reputation from '../../components/app/agent/Reputation'
import { proofDay } from '../../components/app/profile/activity'
import { Notice } from '../../components/site/Notice'
import { RailSteps } from '../../components/site/RailSteps'
import { Tag } from '../../components/site/Tag'
import { Button } from '../../components/ui/button'
import { DisplayHeading } from '../../components/ui/display'
import { Panel } from '../../components/ui/panel'
import { Skeleton } from '../../components/ui/skeleton'

type Stage = 'register' | 'verify' | 'live'

const STAGES: { key: Stage; label: string; desc: string }[] = [
  { key: 'register', label: 'Register', desc: 'It gets a public ID that anyone can look up.' },
  { key: 'verify', label: 'Prove its wallet', desc: 'It signs once to show that it controls its wallet. No personal data is shown.' },
  { key: 'live', label: 'Go live', desc: 'It is ready to pay and to be paid.' },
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
  activity?: { at: string; text: string }[]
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
  const { agent: liveAgent, source } = useResolveAgent(DEMO_AGENT_ID, useExampleFallback)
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
    ? `Public ID ${realAgent.onchainAgentId}`
    : realAgent?.id ?? (liveAgent ? `Public ID ${liveAgent.agentId.split('/').pop()}` : '-')
  const category = realAgent?.category ?? 'Trading / Finance'
  // One read of the KYA state, shared with the marketplace profile hero, so verified,
  // pending and revoked each get their own word, glyph and tone on both surfaces.
  const kya = kyaPresentation(realAgent?.kya)
  const proved = kya.status === 'verified' ? proofDay(realAgent?.activity) : null
  const registeredLabel = realAgent?.createdAt
    ? new Date(realAgent.createdAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
    : liveAgent?.registeredAt || 'No date' // '' is the backend's "undated", not a date
  // Platform agents are minted on Arc, but the label is derived rather than typed: the
  // registry is what knows a chain's name, and a hand-typed one is how a page ends up
  // calling some other chain's agent an Arc agent.
  const networkLabel = `${CHAIN_BY_ID.arc.shortName}, ${CHAIN_BY_ID.arc.testnet ? 'test money' : 'real money'}`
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
    <Panel data-tour="register" id="register" tone={showReg ? 'default' : 'violet'} className="rise">
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-5">
        <div className="min-w-0 max-w-[62ch]">
          <DisplayHeading size="title" as="h2">
            {isSample ? 'Register your first agent' : 'Register a new agent'}
          </DisplayHeading>
          <p className="mt-2 text-body text-foreground/85">
            Give it a name, limits and a wallet. Its public ID is written on Arc, where anyone can see it, only after you approve that.
          </p>
        </div>
        <Button type="button" size={showReg ? 'default' : 'lg'} variant={showReg ? 'outline' : 'default'} aria-expanded={showReg} onClick={() => setShowReg((v) => !v)}>
          {showReg ? 'Cancel' : 'New agent'}
        </Button>
      </div>
      {showReg && <RegisterForm onClose={() => setShowReg(false)} onCreated={(id) => loadAgents({ force: true, select: id })} />}
    </Panel>
  )

  return (
    <AppPage
      tone="violet"
      title="Agent ID"
      description="Who your agent is, on a public list. Anyone who is about to pay it can look it up and see who holds it."
      actions={agents.length > 1 ? <AgentSelect agents={agents} /> : undefined}
    >
      {isSample && (
        <Notice title="This is a real example agent, not yours">
          Public ID 849980 on Arc, with test money, read live just now. A-Identity registered it and holds it. You have no agent yet. Register one below and it gets a passport of its own.
        </Notice>
      )}

      <Passport
        tour="passport"
        name={agentName}
        id={realChecked ? <span className="break-all">{agentIdLabel}</span> : <Skeleton className="h-5 w-44" />}
        tags={
          <>
            <Tag tone={kya.tone === 'ok' ? 'live' : kya.tone === 'danger' ? 'stop' : 'onInk'} className="gap-1.5">
              <kya.Icon size={16} aria-hidden="true" />
              {kya.label}
            </Tag>
            <Tag tone={mcpOnline && realAgent ? 'live' : 'onInk'}>{sourceWord}</Tag>
          </>
        }
        about={proved ? `${kya.detail} Checked on ${proved}.` : kya.detail}
        picture={<PassportPicture src={realAgent?.logoUrl} verdict={kya.verdict} />}
        facts={[
          ['Category', category],
          ['Registered', realChecked ? registeredLabel : null],
          ['Network', networkLabel],
          ['Registered by', 'A-Identity'],
        ]}
      />

      {isSample && register}

      <Reputation score={score} breakdown={breakdown} loading={scoreLoading} missing={`The score of ${owner} did not load. Reload the page to try again.`} />

      <div className={realAgent ? 'grid gap-[var(--gap)] xl:grid-cols-2' : ''}>
        <Panel data-tour="stages" className="rise">
          <DisplayHeading size="title" as="h2">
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
            name={realAgent.name}
            category={realAgent.category}
            logoUrl={realAgent.logoUrl}
            verdict={kya.verdict}
            onChanged={() => loadAgents({ force: true, select: realAgent.id })}
          />
        )}
      </div>

      {!isSample && register}

      {(realAgent?.onchainAgentId || liveAgent) && (
        <p data-dev className="max-w-[80ch] text-small text-foreground/75">
          For developers: the public ID is an ERC-8004 token on {CHAIN_BY_ID.arc.name}.{!realAgent && ` Read live from its registry (source: ${source ?? 'rpc'}).`}
        </p>
      )}
    </AppPage>
  )
}
