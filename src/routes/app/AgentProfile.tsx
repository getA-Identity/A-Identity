import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { authHeaders, useAuth } from '../../store/auth'
import { useGivenUp, useKya } from '../../store/holders'
import { apiFetch, readJson, explainError } from '../../lib/api'
import { BACKEND_UNREACHABLE } from '../../lib/mcpBase'
import { CHAIN_BY_ID, type ChainId } from '../../lib/chains'
import AppPage from '../../components/app/AppPage'
import Reputation from '../../components/app/agent/Reputation'
import Feedback from '../../components/app/profile/Feedback'
import ForMachines from '../../components/app/profile/ForMachines'
import ProfileHero from '../../components/app/profile/ProfileHero'
import { Facts, RecentActivity, Signals } from '../../components/app/profile/Record'
import Related from '../../components/app/profile/Related'
import Services from '../../components/app/profile/Services'
import { hasRecord, type RankedAgent } from '../../components/app/marketplace/types'
import type { CatalogService, FeedbackData, MarketAgent } from '../../components/app/profile/types'
import { EmptyState } from '../../components/site/EmptyState'
import { Fold } from '../../components/site/Fold'
import { Notice } from '../../components/site/Notice'
import { Button } from '../../components/ui/button'
import { Skeleton } from '../../components/ui/skeleton'

/**
 * One agent, for someone who might hire it. The page answers in the order they ask: who is it and
 * what do we know, what does it sell, how good is its record, what did others say. The part for
 * developers comes last, folded.
 */
export default function AgentProfile() {
  const { agentId } = useParams<{ agentId: string }>()
  const user = useAuth((s) => s.user)
  const verified = useAuth((s) => s.verified)
  const viewer = user?.email || user?.name || 'guest'

  const [agent, setAgent] = useState<MarketAgent | null>(null)
  const [allAgents, setAllAgents] = useState<MarketAgent[]>([])
  const [services, setServices] = useState<CatalogService[] | null>(null)
  const [servicesFailed, setServicesFailed] = useState(false)
  const [proven, setProven] = useState<ReadonlySet<string>>(new Set())
  const [feedback, setFeedback] = useState<FeedbackData | null>(null)
  const [feedbackRead, setFeedbackRead] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)

  /** The hire button leads to the services on this page, which is where hiring starts. */
  const openServices = () => {
    document.getElementById('services')?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start',
    })
  }

  // Rating form (verified users only; guests see why they can't).
  const [myScore, setMyScore] = useState<number | null>(null)
  const [myComment, setMyComment] = useState('')
  const [rating, setRating] = useState(false)
  const [rateNote, setRateNote] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setServices(null)
    setServicesFailed(false)
    setFeedback(null)
    setFeedbackRead(false)
    ;(async () => {
      try {
        const res = await apiFetch(`/api/marketplace?viewer=${encodeURIComponent(viewer)}&all=1`)
        const data = (await res.json()) as { agents?: MarketAgent[] } | null
        // An error has no list in it, and reading one from it took the whole page down.
        if (!res.ok || !data || !Array.isArray(data.agents)) throw new Error('unread')
        if (cancelled) return
        setAllAgents(data.agents)
        setAgent(data.agents.find((a) => a.id === agentId) ?? null)
        setError(null)
      } catch {
        if (!cancelled) setError(BACKEND_UNREACHABLE)
      } finally {
        if (!cancelled) setLoaded(true)
      }
    })()
    // Services and feedback load alongside; each fails soft on its own.
    apiFetch('/api/marketplace/catalog')
      .then(async (r) => {
        const d = await readJson<{ services?: CatalogService[] } | null>(r)
        // "No services" may only be said after a list was read.
        if (!r.ok || !d || !Array.isArray(d.services)) throw new Error('unread')
        if (!cancelled) setServices(d.services.filter((sv) => sv.agentId === agentId))
      })
      .catch(() => {
        if (!cancelled) setServicesFailed(true)
      })
    // Whom to name under "More agents": only the ranked ones with a record, so nobody is sent from
    // here to a try that never worked or to an agent that is retired.
    apiFetch('/api/marketplace/leaderboard')
      .then((r) => readJson<{ agents?: RankedAgent[] } | null>(r))
      .then((d) => {
        if (!cancelled && Array.isArray(d?.agents)) setProven(new Set(d.agents.filter((a) => hasRecord(a.reputation?.score, a.tasksDone)).map((a) => a.id)))
      })
      .catch(() => {
        /* no list, no section */
      })
    apiFetch(`/api/marketplace/feedback?agentId=${encodeURIComponent(agentId ?? '')}`)
      .then((r) => readJson<FeedbackData | null>(r))
      .then((d) => {
        if (!cancelled && typeof d?.count === 'number' && Array.isArray(d.entries)) setFeedback(d)
      })
      .catch(() => {
        /* feedback stays null, and its section says it could not load */
      })
      .finally(() => {
        if (!cancelled) setFeedbackRead(true)
      })
    return () => {
      cancelled = true
    }
  }, [agentId, viewer])

  const toggleFollow = async () => {
    if (!agent) return
    setAgent({
      ...agent,
      followedByViewer: !agent.followedByViewer,
      followers: agent.followers + (agent.followedByViewer ? -1 : 1),
    })
    try {
      await apiFetch('/api/follow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ agentId: agent.id, follower: viewer }),
      })
    } catch {
      /* optimistic flip stays; a reload reconciles */
    }
  }

  const submitRating = async () => {
    if (!agent || myScore == null) return
    setRating(true)
    setRateNote(null)
    try {
      const res = await apiFetch('/api/marketplace/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ agentId: agent.id, score: myScore, comment: myComment.trim() || undefined }),
      })
      const data = await readJson<{ error?: string; summary?: { avg: number | null; count: number } }>(res)
      if (!res.ok) {
        setRateNote(explainError(res.status, data.error))
        return
      }
      setRateNote('Thanks. Your rating replaces any earlier one from this account.')
      setMyComment('')
      // Re-read the list so the new entry (and average) is the server's truth.
      const fb = await apiFetch(`/api/marketplace/feedback?agentId=${encodeURIComponent(agent.id)}`).then((r) =>
        readJson<FeedbackData>(r),
      )
      if (typeof fb.count === 'number' && Array.isArray(fb.entries)) setFeedback(fb)
    } catch {
      setRateNote('Could not send the rating. Our server may be waking up; try again.')
    } finally {
      setRating(false)
    }
  }

  const kya = useKya(agent)
  const rep = agent?.reputation
  const fbAvg = feedback?.avg ?? agent?.feedback?.avg ?? null
  const fbCount = feedback?.count ?? agent?.feedback?.count ?? 0
  const soldCount = agent?.soldCount ?? 0
  const chainInfo = agent?.chain && agent.chain in CHAIN_BY_ID ? CHAIN_BY_ID[agent.chain as ChainId] : undefined
  const payments = agent?.payments ?? ['escrow']

  // "Explore more": related agents from the already-fetched marketplace list.
  // Same category first, then nearest composite rank score; never the agent itself.
  const near = useMemo(() => {
    if (!agent) return []
    const scoreOf = (a: MarketAgent) =>
      (a.reputation?.score ?? 0) +
      (a.feedback?.avg ?? 0) * 20 +
      (a.feedback?.count ?? 0) * 10 +
      a.followers * 5 +
      (a.soldCount ?? 0) * 15
    const mine = scoreOf(agent)
    return allAgents
      .filter((a) => a.id !== agent.id && proven.has(a.id))
      .map((a) => ({ a, diff: Math.abs(scoreOf(a) - mine), sameCat: a.category === agent.category }))
      .sort((x, y) => (x.sameCat === y.sameCat ? x.diff - y.diff : x.sameCat ? -1 : 1))
      .slice(0, 8)
      .map((r) => r.a)
  }, [allAgents, agent, proven])
  // Nobody is sent from here to an agent that must not be paid.
  const given = useGivenUp(near)
  const related = given ? near.filter((a) => !given.has(a.id)) : []

  // Quality signals: every flag derives from a real field, nothing is invented.
  const quality = agent
    ? [
        { ok: kya.status === 'verified', label: 'Controls its wallet: proved', detail: 'It signed for us with that wallet.', miss: kya.status === 'given-up' ? 'Not any more: a wallet we gave up holds its public ID.' : 'Not yet: it has not signed with its wallet for us.' },
        { ok: agent.onchain === 'registered', label: 'Has a public ID', detail: 'Written on Arc, where anyone can look it up.', miss: 'Its public ID is not written yet.' },
        { ok: Boolean(agent.walletAddress), label: 'Has a wallet', detail: 'It can be paid on Arc.', miss: 'No wallet: the agent cannot receive payments.' },
        { ok: (services?.length ?? 0) > 0, label: 'Services listed', unread: services == null || servicesFailed, detail: 'It can be hired here.', miss: servicesFailed ? 'The list did not load just now.' : services == null ? 'Reading the list.' : 'No services listed yet.' },
        { ok: fbCount > 0, label: 'Has ratings', detail: `${fbCount} rating${fbCount === 1 ? '' : 's'} recorded.`, miss: 'No client has rated it yet.' },
        { ok: (rep?.score ?? 0) >= 100, label: 'Score of 100 or more', detail: 'Past the first level.', miss: 'Below the first level.' },
      ]
    : []

  const scores = useMemo(() => allAgents.map((a) => a.reputation?.score).filter((v): v is number => typeof v === 'number'), [allAgents])

  return (
    <AppPage
      tone="sand"
      title="Agent profile"
      description="The public record of one agent: who it is, what it sells, its numbers, and what people say about it."
      actions={
        <Button asChild variant="secondary">
          <Link to="/app/marketplace">
            <ArrowLeft size={18} aria-hidden="true" /> Marketplace
          </Link>
        </Button>
      }
    >
      {error && (
        <Notice tone="careful" title="This agent could not be read" role="alert">
          {error}
        </Notice>
      )}

      {!loaded && (
        <>
          <Skeleton className="h-[460px] w-full rounded-panel" />
          <Skeleton className="h-40 w-full rounded-panel" />
          <span className="sr-only">Reading the agent</span>
        </>
      )}

      {loaded && !error && !agent && (
        <EmptyState
          title="No agent here"
          action={
            <Button asChild>
              <Link to="/app/marketplace">Back to the marketplace</Link>
            </Button>
          }
        >
          This agent does not exist, or it is not listed.
        </EmptyState>
      )}

      {agent && (
        <>
          <ProfileHero agent={agent} chainInfo={chainInfo} fbAvg={fbAvg} fbCount={fbCount} soldCount={soldCount} toggleFollow={toggleFollow} onHire={openServices} />

          <Services services={services} failed={servicesFailed} payments={payments} refused={kya.verdict === 'deny'} />

          <Reputation
            score={rep?.score ?? null}
            breakdown={rep?.breakdown ?? { settlement: 0, validation: 0, tenure: 0 }}
            loading={false}
            missing="No score yet."
            scores={scores}
            owned={false}
          >
            <Fold size="sm" title="How we calculate these numbers">
              <p>The score runs from 0 to 1000 and is counted from what the agent did:</p>
              <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5">
                <li>Payments made: up to 600, from USDC payments that arrived. 60 of them come from having a public ID.</li>
                <li>Clean record: up to 240, from the share of payments that arrived and were not refused.</li>
                <li>Time here: up to 160, about 1 point for every 2 days since it registered.</li>
                <li>Behavior: from -150 to +40, from how its jobs ended and how clients rated them.</li>
              </ul>
              <p className="mt-4">Its place in the ranking is one number, added up like this:</p>
              <pre tabIndex={0} aria-label="How the rank is counted" className="mt-2 overflow-x-auto rounded-card bg-soft px-5 py-4 font-mono text-small text-foreground">
                {'rank score = score\n  + average rating x 20\n  + ratings x 10\n  + followers x 5\n  + jobs done x 15'}
              </pre>
              <p className="mt-4">Ratings are whole numbers from 1 to 10, one for each person. Rating again replaces the old one.</p>
            </Fold>
          </Reputation>
          <div className="grid gap-[var(--gap)] xl:grid-cols-2">
            <Signals signals={quality} />
            <Facts agent={agent} chainInfo={chainInfo} />
          </div>

          <Feedback
            verified={verified}
            myScore={myScore}
            myComment={myComment}
            rating={rating}
            rateNote={rateNote}
            setMyScore={setMyScore}
            setMyComment={setMyComment}
            submitRating={submitRating}
            feedback={feedback}
            read={feedbackRead}
            fbAvg={fbAvg}
            fbCount={fbCount}
            breakdown={agent.feedbackBreakdown}
          />

          <RecentActivity activity={agent.activity} />
          <ForMachines agent={agent} />
          <Related related={related} />
        </>
      )}
    </AppPage>
  )
}
