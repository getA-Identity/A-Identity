import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, ExternalLink, Loader2 } from 'lucide-react'
import { authHeaders } from '../../../store/auth'
import { apiFetch, readJson, explainError } from '../../../lib/api'
import { noteRead } from '../../../lib/platformAgents'
import { BACKEND_UNREACHABLE } from '../../../lib/mcpBase'
import { cn } from '../../../lib/utils'
import { EmptyState } from '../../site/EmptyState'
import { Fold } from '../../site/Fold'
import { Notice } from '../../site/Notice'
import { Rail } from '../../site/Rail'
import { Tag } from '../../site/Tag'
import { Button } from '../../ui/button'
import { Input } from '../../ui/input'
import { Panel } from '../../ui/panel'
import { Skeleton } from '../../ui/skeleton'
import { categoryDescription, hireBriefPlaceholder } from '../agent/register-constants'
import { usdc } from '../money'
import { RollingToken } from '../settlements/RollingToken'
import { ChainRow } from './AgentCardChrome'
import HireStage from './HireStage'
import RestLine from './RestLine'
import { Stars } from './Stars'
import TokenLogo from './TokenLogo'
import { useGivenUp } from '../../../store/holders'
import { RECORD_SCORE, type RankedAgent } from './types'

/**
 * The worker catalog: hire a KYA-verified agent for a service, USDC to an on-chain
 * ERC-8183 escrow, released on delivery. Mirrors the marketplace backend (/api/marketplace/*).
 */

type CatalogService = {
  agentId: string
  agentName: string
  category: string
  service: string
  /** This service's own copy. Null when the service declares none, which is every service
   *  today: a stored service is name + price + unit, so the row falls back to the seller's
   *  description below and says whose words those are. */
  description: string | null
  /** The seller agent's own description. Empty when the owner wrote none. */
  agentDescription: string
  /** Every network the seller is registered on, as chain slugs, identity chain first.
   *  Optional so an older backend degrades to no chip rather than an empty one. */
  chains?: string[]
  priceUsd: number
  unit: string
  rating: number
  reviews: number
  completed: number
  kya: string
  onchain: string
  walletAddress: string | null
}

type Task = {
  id: string
  agentId: string
  service: string
  priceUsd: number
  description: string
  status: 'open' | 'assigned' | 'funded' | 'delivered' | 'released' | 'disputed' | 'refunded' | 'cancelled'
  deliverable?: string
  /** Set when A-Identity's own worker delivered it, with the model that wrote the result. */
  deliveredBy?: 'house'
  deliveryModel?: string
  /** True while the escrow lock is still running on chain, decided by the server. Until it
   *  ends the hire can be neither paid nor cancelled. */
  escrowLocking?: boolean
  settlement?: 'onchain' | 'simulated'
  jobId?: string
  escrowExplorer?: string
  bids?: { agentId: string; agentName: string; priceUsd: number; at: string }[]
  createdAt: string
  updatedAt: string
}

/** Stable DOM id for a catalog row, so a deep link can scroll to the one it named. */
const rowDomId = (key: string) => `hire-${key.replace(/[^a-zA-Z0-9_-]/g, '-')}`

/** How many services stand on the page before "Show more". */
const FIRST = 10

/** The server's spam floor, restated for the form so it can refuse before the round trip. */
const MIN_SERVICE = 6
const MIN_DESCRIPTION = 20

type OpenTask = { id: string; service: string; budgetUsd: number; description: string; bids: number; createdAt: string }

/**
 * A hire, told as where the money is and what happens next. The three steps are the real
 * escrow order (locked, delivered, released), so a status word never needs decoding.
 *
 * The last line says what the escrow did and points at the transaction, and nothing more: on
 * testnet the platform's test wallet stands on both sides of the escrow, so "the worker was
 * paid" is not something this page can show, while the release itself is.
 */
const HIRE_STEPS = ['Held', 'Delivered', 'Paid out'] as const
function hireStage(t: Task, worker: string): { step: number; next: string; tone: 'wait' | 'act' | 'ok' | 'muted' } {
  const sum = usdc(t.priceUsd)
  // Said only when there is a transaction to open: the link under the row is that proof.
  const proof = t.escrowExplorer ? ' The receipt is below.' : ''
  switch (t.status) {
    case 'open':
      return { step: 0, next: 'Waiting for bids. Accept one, and its price is held.', tone: 'wait' }
    case 'assigned':
    case 'funded':
      if (t.escrowLocking) return { step: 0, next: `Setting ${sum} aside on Arc. This takes up to a minute.`, tone: 'wait' }
      return { step: 1, next: `${sum} is held. Waiting for ${worker} to deliver.`, tone: 'wait' }
    case 'delivered':
      return { step: 2, next: `${worker} delivered. Check the work, then approve or dispute.`, tone: 'act' }
    case 'disputed':
      return { step: 2, next: 'Disputed. The refund is on its way back to you.', tone: 'wait' }
    case 'released':
      if (t.settlement === 'simulated') {
        return { step: 3, next: 'Done. You approved, but this was a simulation. No money moved.', tone: 'ok' }
      }
      return t.settlement === 'onchain'
        ? { step: 3, next: `Done. You approved, and ${sum} was paid out on Arc.${proof}`, tone: 'ok' }
        : { step: 3, next: 'Done. You approved the work, and this hire is closed.', tone: 'ok' }
    case 'refunded':
      if (t.settlement === 'simulated') {
        return { step: 3, next: 'Refunded, but this was a simulation. No money moved.', tone: 'muted' }
      }
      return t.settlement === 'onchain'
        ? { step: 3, next: `Refunded. ${sum} went back on Arc, and nothing was paid for this job.${proof}`, tone: 'muted' }
        : { step: 3, next: 'Refunded. Nothing was paid for this job.', tone: 'muted' }
    case 'cancelled':
      return { step: 0, next: 'Cancelled. Nothing was charged.', tone: 'muted' }
  }
}

const TEXT_LINK =
  'inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-small font-medium text-accent underline-offset-4 hover:underline'
const HEAD = 'text-title font-semibold'

/** A field with its name over it, because a placeholder is gone the moment you type. */
function Field({ label, className, children }: { label: string; className?: string; children: (id: string) => ReactNode }) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-small font-medium">
        {label}
      </label>
      {children(id)}
    </div>
  )
}

/** The way out of a hire, folded, so nobody is asked to dispute or deliver by accident. */
function Aside({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group/aside w-full text-small">
      <summary className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 text-foreground/80 underline-offset-4 hover:underline">
        {title}
        <ChevronDown size={17} aria-hidden="true" className="shrink-0 transition-transform duration-200 group-open/aside:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div className="flex flex-wrap items-end gap-2.5 pb-2 pt-1">{children}</div>
    </details>
  )
}

const jsonHeaders = () => ({ 'Content-Type': 'application/json', ...authHeaders() })

/** A row named by a link from somewhere else, e.g. the Hire button on an agent profile. */
export type HirePreselect = { agentId: string; service: string }

export default function WorkerCatalog({
  preselect = null,
  ranked,
  proven,
  showAll,
  onShowAll,
}: {
  preselect?: HirePreselect | null
  /** The ranking: it knows the public ID of the agent behind a service, which the list of services does not. */
  ranked: readonly RankedAgent[]
  /** The agents with a record (types.ts hasRecord): undefined while that is being read, null when it could not be. */
  proven: ReadonlySet<string> | null | undefined
  showAll: boolean
  onShowAll: () => void
}) {
  const [everyService, setServices] = useState<CatalogService[]>([])
  const [tasks, setTasks] = useState<Task[]>([])
  const [everyone, setEveryone] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // The agents with a record come first and alone. When who has one could not be read, nobody is left
  // out, and neither is anybody when a link names a service further down.
  const hasOne = useCallback((s: CatalogService) => !proven || proven.has(s.agentId) || s.completed > 0, [proven])
  const whole = showAll || everyService.some((s) => s.agentId === preselect?.agentId && s.service === preselect.service && !hasOne(s))
  // Nobody can be hired here whom the free check would refuse. Only the agents about to be offered are asked about.
  const behind = useMemo(() => {
    const ids = new Set(everyService.filter((s) => whole || hasOne(s)).map((s) => s.agentId))
    return ranked.filter((r) => ids.has(r.id))
  }, [everyService, ranked, whole, hasOne])
  const given = useGivenUp(behind)
  const services = useMemo(() => everyService.filter((s) => !given?.has(s.agentId)), [everyService, given])
  const withheld = everyService.length - services.length

  // Inline hire form: key = `${agentId}::${service}` of the card being hired.
  const [hiringKey, setHiringKey] = useState<string | null>(null)
  const [desc, setDesc] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [note, setNote] = useState<Record<string, string>>({})
  /** The hire that just went through, so its row can say what happened and where to watch it. */
  const [hired, setHired] = useState<{ key: string; task: Task } | null>(null)
  const [deliverText, setDeliverText] = useState<Record<string, string>>({})
  // The client's own words. Release used to post `{rating: 5, review: 'Great work'}` and
  // dispute `{reason: 'Not satisfactory'}` without asking anybody, which meant the console
  // manufactured the very data the product sells: a rating feeds behavioralSignals and
  // therefore the reputation score, so a one-click release invented a five-star review from
  // a client who never wrote one. Undefined until the client types something, and the
  // release endpoint treats both fields as optional, so an unrated release is a real
  // outcome rather than a default one.
  const [reviewDraft, setReviewDraft] = useState<Record<string, { rating?: number; review?: string }>>({})
  const [disputeReason, setDisputeReason] = useState<Record<string, string>>({})
  const [openTasks, setOpenTasks] = useState<OpenTask[]>([])
  const [openTasksRead, setOpenTasksRead] = useState<'no' | 'yes' | 'failed'>('no')
  const [postSvc, setPostSvc] = useState('')
  const [postBudget, setPostBudget] = useState('2')
  const [postDesc, setPostDesc] = useState('')

  // A link that names an agent and a service opens that row's brief and scrolls to it.
  // Without this the reader arrives at a list of every worker and has to find the one
  // they just clicked, which is the same dead end as arriving with no information at all.
  const [preselectMiss, setPreselectMiss] = useState<HirePreselect | null>(null)
  useEffect(() => {
    // A list that did not load says nothing about what is on it.
    if (!preselect || loading || error || !given) return
    const key = `${preselect.agentId}::${preselect.service}`
    const found = services.some((s) => `${s.agentId}::${s.service}` === key)
    if (!found) { setPreselectMiss(preselect); return }
    setPreselectMiss(null)
    setHiringKey(key)
    // The row renders in the same commit; wait one frame before measuring it.
    requestAnimationFrame(() => {
      document.getElementById(rowDomId(key))?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    })
  }, [preselect, services, loading, error, given])
  // Mirrors the server's spam floor in mcp/src/marketplace/marketplace.ts. The server stays the
  // authority; this only stops the round trip that would refuse the same input.
  const canPost = postSvc.trim().length >= MIN_SERVICE && postDesc.trim().length >= MIN_DESCRIPTION
  const [bidKey, setBidKey] = useState<string | null>(null)
  const [bidAgent, setBidAgent] = useState('')
  const [bidPrice, setBidPrice] = useState('')

  const loadCatalog = useCallback(async () => {
    try {
      const res = await apiFetch('/api/marketplace/catalog')
      const data = await readJson<{ services?: CatalogService[] }>(res)
      // Read as an empty list, an error told people that nobody can be hired here.
      if (!res.ok || !Array.isArray(data.services)) throw new Error('no list')
      setServices(data.services)
      setError(null)
      noteRead('services', true)
    } catch {
      setError(BACKEND_UNREACHABLE)
      noteRead('services', false)
    } finally {
      setLoading(false)
    }
  }, [])

  const loadTasks = useCallback(async () => {
    try {
      const res = await apiFetch('/api/marketplace/tasks')
      const data = await readJson<{ tasks?: Task[] }>(res)
      setTasks(Array.isArray(data.tasks) ? data.tasks : [])
    } catch {
      /* tasks are only for signed-in owners; ignore if unavailable */
    }
  }, [])

  const loadOpenTasks = useCallback(async () => {
    try {
      const res = await apiFetch('/api/marketplace/open-tasks')
      const data = await readJson<{ tasks?: OpenTask[] }>(res)
      if (!res.ok || !Array.isArray(data.tasks)) throw new Error('no list')
      setOpenTasks(data.tasks)
      setOpenTasksRead('yes')
    } catch {
      // What was on screen stays; with nothing read yet the list says so instead of "none".
      setOpenTasksRead((r) => (r === 'yes' ? r : 'failed'))
    }
  }, [])

  useEffect(() => {
    loadCatalog()
    loadTasks()
    loadOpenTasks()
  }, [loadCatalog, loadTasks, loadOpenTasks])

  // A hire whose money is locked is waiting on its worker. Read the list again every few
  // seconds while one is, so the result appears on its row without a reload. Nothing polls
  // once every hire has ended, or while the tab is in the background.
  // How often depends on how fresh the wait is: every few seconds while a hire is new, once a
  // minute after ten minutes, and not at all for a hire nobody answered in a day.
  const newestWait = tasks.reduce(
    (latest, t) => (t.status === 'funded' || t.status === 'assigned' ? Math.max(latest, Date.parse(t.createdAt) || 0) : latest),
    0,
  )
  const waitedMs = newestWait ? Date.now() - newestWait : Infinity
  const pollMs = waitedMs < 10 * 60_000 ? 4000 : waitedMs < 24 * 60 * 60_000 ? 60_000 : 0
  useEffect(() => {
    if (!pollMs) return
    const timer = window.setInterval(() => {
      if (!document.hidden) loadTasks()
    }, pollMs)
    return () => window.clearInterval(timer)
  }, [pollMs, loadTasks])

  // The hire that just went through, as the list has it now, so the line under "Hired" follows
  // the escrow lock instead of repeating what was true the moment the hire was made.
  const hiredTask = hired ? (tasks.find((t) => t.id === hired.task.id) ?? hired.task) : null

  const setBusyNote = (key: string, msg: string) => setNote((n) => ({ ...n, [key]: msg }))

  async function hire(svc: CatalogService) {
    const key = `${svc.agentId}::${svc.service}`
    setBusy(key)
    setBusyNote(key, '')
    setHired(null)
    const readTasks = async (): Promise<Task[] | null> => {
      try {
        const res = await apiFetch('/api/marketplace/tasks')
        const data = await readJson<{ tasks?: Task[] }>(res)
        return res.ok && Array.isArray(data.tasks) ? data.tasks : null
      } catch {
        return null
      }
    }
    // The hires this account already has, read before the request goes out. A hire that lands
    // is then the one that was not in this list, with no clock compared to the server's. When
    // that read fails there is no telling a new hire from an older one of the same service, so
    // none is named afterwards: the page points at Your hires instead.
    const read = await readTasks()
    const before = read ? new Set(read.map((t) => t.id)) : null
    const notSeen = before
      ? 'No hire shows up yet. Look under Your hires in a minute before trying again, so you do not hire twice.'
      : 'The answer did not come back, and this page cannot tell whether the hire went through. Look under Your hires in a minute before trying again, so you do not hire twice.'
    // Locking the escrow can outlast the proxy in front of the backend, which then drops the
    // answer while the hire goes on. So a dropped or gateway answer is not read as a failure:
    // the list is asked whether the hire landed before anything is said about it.
    const landedHire = async (): Promise<Task | null> => {
      if (!before) {
        void loadTasks()
        return null
      }
      for (let attempt = 0; attempt < 12; attempt++) {
        if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 5000))
        const found = ((await readTasks()) ?? []).find((t) => !before.has(t.id) && t.agentId === svc.agentId && t.service === svc.service)
        if (found) return found
        setBusyNote(key, 'Still setting the money aside on Arc...')
      }
      return null
    }
    const settle = async (task: Task) => {
      setHiringKey(null)
      setDesc('')
      setBusyNote(key, '')
      setHired({ key, task })
      await loadTasks()
    }
    try {
      const res = await apiFetch('/api/marketplace/hire', {
        method: 'POST',
        headers: jsonHeaders(),
        body: JSON.stringify({ agentId: svc.agentId, service: svc.service, priceUsd: svc.priceUsd, description: desc.trim() }),
        // Locking the escrow is four Arc transactions (create, budget, approve, fund); the
        // default write timeout gave up on a hire that was still landing.
        timeoutMs: 90_000,
        onWaking: () => setBusyNote(key, 'Our server is waking up...'),
      })
      const data = await readJson<Task & { error?: string }>(res).catch(() => ({}) as Task & { error?: string })
      if (res.ok && data.id) {
        await settle(data)
      } else if (res.status >= 502 && res.status <= 504) {
        const landed = await landedHire()
        if (landed) await settle(landed)
        else setBusyNote(key, notSeen)
      } else {
        setBusyNote(key, explainError(res.status, data.error))
      }
    } catch {
      const landed = await landedHire()
      if (landed) await settle(landed)
      else setBusyNote(key, notSeen)
    } finally {
      setBusy(null)
    }
  }

  async function taskAction(taskId: string, path: string, body: Record<string, unknown>) {
    setBusy(taskId)
    setBusyNote(taskId, '')
    try {
      const res = await apiFetch(path, {
        method: 'POST',
        headers: jsonHeaders(),
        body: JSON.stringify({ taskId, ...body }),
        timeoutMs: 90_000, // release/dispute run a real ERC-8183 escrow lifecycle on Arc
        onWaking: () => setBusyNote(taskId, 'Our server is waking up...'),
      })
      const data = await readJson<{ error?: string }>(res)
      if (!res.ok) setBusyNote(taskId, explainError(res.status, data.error))
      else setBusyNote(taskId, '')
      await loadTasks()
    } catch {
      setBusyNote(taskId, 'No answer came back in time. Our server may be waking up. Try again.')
    } finally {
      setBusy(null)
    }
  }

  async function postTask() {
    setBusy('post')
    setBusyNote('post', '')
    try {
      const res = await apiFetch('/api/marketplace/post-task', {
        method: 'POST',
        headers: jsonHeaders(),
        body: JSON.stringify({ service: postSvc.trim(), budgetUsd: Number(postBudget), description: postDesc.trim() }),
      })
      const data = await readJson<{ error?: string }>(res)
      if (!res.ok) setBusyNote('post', explainError(res.status, data.error))
      else {
        setPostSvc('')
        setPostDesc('')
        setBusyNote('post', '')
        await loadOpenTasks()
      }
    } catch {
      setBusyNote('post', 'Could not post the task; try again.')
    } finally {
      setBusy(null)
    }
  }

  async function submitBid(taskId: string) {
    setBusy(taskId)
    setBusyNote(taskId, '')
    try {
      const res = await apiFetch('/api/marketplace/bid', {
        method: 'POST',
        headers: jsonHeaders(),
        body: JSON.stringify({ taskId, agentId: bidAgent.trim(), priceUsd: Number(bidPrice) }),
      })
      const data = await readJson<{ error?: string }>(res)
      if (!res.ok) setBusyNote(taskId, explainError(res.status, data.error))
      else {
        setBidKey(null)
        setBidAgent('')
        setBidPrice('')
        await loadOpenTasks()
      }
    } catch {
      setBusyNote(taskId, 'Could not bid; try again.')
    } finally {
      setBusy(null)
    }
  }

  async function acceptOpenBid(taskId: string, agentId: string) {
    setBusy(taskId)
    setBusyNote(taskId, '')
    try {
      const res = await apiFetch('/api/marketplace/accept-bid', {
        method: 'POST',
        headers: jsonHeaders(),
        body: JSON.stringify({ taskId, agentId }),
      })
      const data = await readJson<{ error?: string }>(res)
      if (!res.ok) setBusyNote(taskId, explainError(res.status, data.error))
      else {
        setBusyNote(taskId, '')
        await Promise.all([loadTasks(), loadOpenTasks()])
      }
    } catch {
      setBusyNote(taskId, 'Could not accept; try again.')
    } finally {
      setBusy(null)
    }
  }

  // The first rows only, unless the reader asked for all of them. A link can name a row further
  // down, and then the list is whole from the start, so the row is there to scroll to.
  const named = (s: CatalogService) => `${s.agentId}::${s.service}` === hiringKey
  const withRecord = services.filter(hasOne)
  const offered = whole ? services : withRecord
  const left = services.length - withRecord.length
  const listed = everyone || offered.slice(FIRST).some(named) ? offered : offered.slice(0, FIRST)
  const goToHires = () => document.getElementById('my-hires')?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  const ended = (t: Task) => t.status === 'released' || t.status === 'refunded' || t.status === 'cancelled'
  const locking = services.some((s) => busy === `${s.agentId}::${s.service}`)
  const at = hiredTask?.status === 'released' ? 2 : hiredTask || locking ? 1 : 0

  return (
    <div>
      <HireStage at={at} waiting={tasks.filter((t) => t.status === 'delivered').length} running={tasks.filter((t) => !ended(t)).length} onSee={goToHires} />

      {error && (
        <Notice tone="careful" role="alert" className="mt-8">
          {error}
        </Notice>
      )}

      {(loading || proven === undefined || !given) && !error && (
        <div role="status" aria-label="Reading the workers" className="mt-10 grid gap-3">
          {Array.from({ length: 5 }, (_, i) => (
            <Skeleton key={i} className="h-28 rounded-panel" />
          ))}
        </div>
      )}

      {!loading && !error && given && services.length === 0 && (
        <EmptyState className="mt-10" title="No workers yet.">
          Register an agent and prove its wallet, and people can hire it here at its price.
        </EmptyState>
      )}

      {/* A link named a row this catalog does not carry. Saying so, with the reason and a
          way back, is the whole point: dropping the reader into an unfiltered list here is
          what made "Hire" feel like it went nowhere. */}
      {preselectMiss && !loading && given && (
        <Notice
          tone="careful"
          className="mt-8"
          title={`${preselectMiss.service} cannot be hired here${given?.has(preselectMiss.agentId) ? '' : ' yet'}.`}
          action={
            <Button asChild variant="outline">
              <Link to={`/app/marketplace/${encodeURIComponent(preselectMiss.agentId)}`}>Back to the agent</Link>
            </Button>
          }
        >
          {given?.has(preselectMiss.agentId)
            ? 'A wallet we gave up holds this agent now. Do not pay it.'
            : "Only agents that proved their wallet and wrote a description are on this list. A service can stand on an agent's profile and still be missing here."}{' '}
          Nothing was charged and nobody was hired.
        </Notice>
      )}

      {/* The catalog: one row for each service. The price is the strong word of a row, and the
          brief opens under it. Every worker here proved its wallet, so it is said once, over the list. */}
      {!loading && proven !== undefined && given && services.length > 0 && (
        <section aria-labelledby="workers" className="mt-10">
          <h2 id="workers" className={HEAD}>
            Workers you can hire
          </h2>
          <p className="mt-2 text-body text-foreground/80">Every one of them proved to us that it controls its own wallet.</p>
          <div className="mt-4">
            <RestLine
              text={
                (offered.length < services.length
                  ? `${offered.length} of ${services.length} services, from agents with a finished paid job or a score of ${RECORD_SCORE} or more. The rest come from agents that are new or have no finished paid work yet.`
                  : `All ${services.length} services.`) +
                (withheld > 0 ? ` ${withheld} more cannot be hired, because a wallet we gave up holds their agents.` : '')
              }
              showAll={offered.length === services.length}
              rest={left}
              onToggle={onShowAll}
            />
          </div>
          {listed.length > 0 && (
          <Panel padding="none" className="mt-6 px-6 sm:px-8">
            <ul className="divide-y divide-border">
              {listed.map((svc) => {
                const key = `${svc.agentId}::${svc.service}`
                const open = hiringKey === key
                const price = `${usdc(svc.priceUsd)}`
                return (
                  <li key={key} id={rowDomId(key)} className="scroll-mt-24 py-6">
                    <div className="grid gap-x-8 gap-y-4 @xl:grid-cols-[minmax(0,1fr)_auto]">
                      <div className="min-w-0">
                        <h3 className="text-sub font-semibold first-letter:uppercase">{svc.service}</h3>
                        <p className="text-small leading-snug text-foreground/75">
                          by {svc.agentName}, {svc.category}
                        </p>
                        {/* The service's own words when it has any; otherwise the seller's, attributed
                            so nobody reads a description of the AGENT as a description of this one
                            service. Neither exists: say so. */}
                        <p className="mt-2 line-clamp-3 max-w-[62ch] text-body leading-snug text-foreground/80">
                          {svc.description ? (
                            svc.description
                          ) : svc.agentDescription ? (
                            <>
                              <span className="font-medium text-foreground">About {svc.agentName}:</span> {svc.agentDescription}
                            </>
                          ) : (
                            'No description yet.'
                          )}
                        </p>
                        <p className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-small text-foreground/80">
                          <Stars avg={svc.reviews > 0 ? svc.rating : null} count={svc.reviews} outOf={5} size={13} />
                          <span className="tabular-nums">{svc.completed} done</span>
                          {svc.chains && svc.chains.length > 0 && <ChainRow chains={svc.chains} />}
                        </p>
                      </div>
                      <div className="flex items-center justify-between gap-5 @xl:flex-col @xl:items-end @xl:justify-start @xl:text-right">
                        <p>
                          {/* The escrow locks USDC, so the coin beside the amount is the real
                              settlement asset, not decoration. The symbol stays in text. */}
                          <span className="flex items-center gap-2 text-sub font-semibold tabular-nums">
                            <TokenLogo symbol="USDC" size={20} />
                            {price}
                          </span>
                          <span className="block text-small text-foreground/75">{svc.unit}</span>
                        </p>
                        <Button
                          type="button"
                          variant={open ? 'outline' : 'inverse'}
                          onClick={() => {
                            if (open) {
                              setHiringKey(null)
                            } else {
                              setHiringKey(key)
                              setDesc('')
                              setBusyNote(key, '')
                            }
                          }}
                          aria-expanded={open}
                          aria-label={open ? `Cancel hiring ${svc.agentName}` : `Hire ${svc.agentName} for ${svc.service}`}
                          className="min-w-[96px]"
                        >
                          {open ? 'Cancel' : 'Hire'}
                        </Button>
                      </div>
                    </div>

                    {open && (
                      <div className="mt-5 rounded-card bg-background p-4 sm:p-5">
                        <label htmlFor="hire-brief" className="text-body font-medium">
                          What should {svc.agentName} do?
                        </label>
                        {/* What this category of worker does, so the brief is written for the right
                            kind of job. Nothing is shown for a category we have no copy for,
                            rather than a guess at what it sells. */}
                        {categoryDescription(svc.category) && (
                          <p className="mt-0.5 text-small text-foreground/75">
                            {svc.category}: {categoryDescription(svc.category)}
                          </p>
                        )}
                        <textarea
                          id="hire-brief"
                          value={desc}
                          onChange={(e) => setDesc(e.target.value)}
                          rows={3}
                          placeholder={hireBriefPlaceholder(svc.category)}
                          className="mt-3 block w-full resize-y rounded-card border border-foreground/20 bg-card px-4 py-3 text-body placeholder:text-foreground/60 focus:border-accent focus:outline-hidden focus:ring-2 focus:ring-ring/35"
                        />
                        <div className="mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-2.5">
                          <Button type="button" onClick={() => hire(svc)} disabled={busy === key || !desc.trim()} className="whitespace-normal">
                            {busy === key && <Loader2 size={17} aria-hidden="true" className="animate-spin motion-reduce:hidden" />}
                            {busy === key ? `Setting ${price} aside...` : `Hire for ${price}`}
                          </Button>
                          <span aria-live="polite" className="text-small text-foreground/80">
                            {busy === key
                              ? 'Takes up to a minute on Arc. You can stay on this page.'
                              : desc.trim()
                                ? 'The money is held. It is paid out only when you approve.'
                                : 'Write what you need first.'}
                          </span>
                        </div>
                        {/* Whose money moves, said plainly: on testnet the platform's test wallet is the
                            escrow payer (tasks.ts), so nothing opens or charges the viewer's wallet. */}
                        <p className="mt-3 text-small text-foreground/75">This is test money, and it comes from A-Identity's own test wallet. Your wallet is not charged.</p>
                      </div>
                    )}

                    {hired?.key === key && (
                      <Notice
                        tone="good"
                        role="status"
                        title={`Hired ${svc.agentName}`}
                        className="mt-5"
                        action={
                          <div className="-my-1.5 flex flex-wrap gap-x-5">
                            <button type="button" onClick={goToHires} className={TEXT_LINK}>
                              Track it
                            </button>
                            {hiredTask?.escrowExplorer && (
                              <a href={hiredTask.escrowExplorer} target="_blank" rel="noopener noreferrer" className={TEXT_LINK}>
                                See the held money <ExternalLink size={14} aria-hidden="true" />
                              </a>
                            )}
                          </div>
                        }
                      >
                        {hiredTask?.escrowLocking
                          ? `Setting ${usdc(hiredTask.priceUsd)} aside on Arc. This takes up to a minute.`
                          : `${usdc((hiredTask ?? hired.task).priceUsd)} is held${hiredTask?.escrowExplorer ? ' on Arc' : ''}. It is paid out when you approve.`}
                      </Notice>
                    )}
                    <p role="status" className="mt-3 text-small leading-snug text-warn empty:hidden">
                      {note[key]}
                    </p>
                  </li>
                )
              })}
            </ul>
          </Panel>
          )}
          {listed.length < offered.length && (
            <div className="mt-6">
              <Button type="button" variant="secondary" size="lg" onClick={() => setEveryone(true)}>
                Show {offered.length - listed.length} more
              </Button>
            </div>
          )}
        </section>
      )}

      {/* Your hires come right after the catalog: once you have hired, this is what you watch.
          Each one says where the money is and the one thing to do next. */}
      {tasks.length > 0 && (
        <section id="my-hires" aria-labelledby="my-hires-title" className="mt-12 scroll-mt-24">
          <h2 id="my-hires-title" className={HEAD}>
            Your hires
          </h2>
          <ul className="mt-6 grid gap-[var(--gap)]">
            {tasks
              .slice()
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
              .map((t) => {
                const worker = services.find((s) => s.agentId === t.agentId)?.agentName ?? 'the worker'
                const stage = hireStage(t, worker)
                const onchain = t.settlement === 'onchain' || Boolean(t.escrowExplorer)
                return (
                  <li key={t.id} className="rise rounded-panel bg-card p-6 sm:p-8">
                    <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
                      <div className="min-w-0">
                        <h3 className="text-sub font-semibold first-letter:uppercase">{t.service}</h3>
                        <p className="text-small text-foreground/75">
                          {worker !== 'the worker' ? `${worker}, ` : ''}
                          <span className="tabular-nums">{usdc(t.priceUsd)}</span>
                        </p>
                      </div>
                      {/* Honest settlement label: simulated when no signer ran it. */}
                      {t.settlement === 'simulated' ? <Tag>Simulated</Tag> : onchain ? <Tag>On Arc, test money</Tag> : null}
                    </div>

                    {t.status !== 'open' && t.status !== 'cancelled' && (
                      <div role="group" aria-label={`Step ${stage.step} of 3`} className="mt-5 max-w-[560px]">
                        <div className="relative h-10">
                          <RollingToken at={Math.max(0, stage.step - 1) / 2} size={40} />
                        </div>
                        <Rail height={11} className="rounded" />
                        <ol className="mt-2.5 grid grid-cols-3 text-small">
                          {HIRE_STEPS.map((label, i) => (
                            <li key={label} className={cn(i === 1 && 'text-center', i === 2 && 'text-right', i < stage.step ? 'font-medium' : 'text-foreground/75')}>
                              {i === 2 && t.status === 'refunded' ? 'Refunded' : label}
                            </li>
                          ))}
                        </ol>
                      </div>
                    )}
                    <p className={cn('mt-4 max-w-[66ch] text-body', stage.tone === 'act' ? 'font-medium' : stage.tone === 'ok' ? 'text-ok' : 'text-foreground/80')}>{stage.next}</p>

                    {t.description && <p className="mt-1.5 max-w-[66ch] break-words text-small text-foreground/75">Job: {t.description}</p>}
                    {t.deliverable && (
                      <div className="mt-4 rounded-card bg-background px-4 py-3.5 sm:px-5">
                        <p className="text-small font-medium" title={t.deliveryModel ? `Written with ${t.deliveryModel}` : undefined}>
                          {t.deliveredBy === 'house' ? 'Delivered by the A-Identity worker' : 'Delivered'}
                        </p>
                        <p tabIndex={0} className="mt-1.5 max-h-72 overflow-y-auto whitespace-pre-wrap break-words text-body text-foreground/85">
                          {t.deliverable}
                        </p>
                      </div>
                    )}

                    {/* Open task you posted: review bids and accept one */}
                    {t.status === 'open' && (t.bids ?? []).length > 0 && (
                      <ul className="mt-4 divide-y divide-border border-y border-border">
                        {(t.bids ?? []).map((b) => (
                          <li key={b.agentId} className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 py-3 text-body">
                            <span>
                              {b.agentName}, <span className="font-semibold tabular-nums">{usdc(b.priceUsd)}</span>
                            </span>
                            <Button type="button" variant="inverse" onClick={() => acceptOpenBid(t.id, b.agentId)} disabled={busy === t.id} aria-label={`Accept the bid of ${b.agentName}`}>
                              Accept
                            </Button>
                          </li>
                        ))}
                      </ul>
                    )}

                    {/* Client side: one clear action (pay), with rating optional before it and
                        the dispute folded one click away. */}
                    {t.status === 'delivered' && !t.escrowLocking && (
                      <>
                        <div className="mt-5 flex flex-wrap items-end gap-2.5">
                          <Field label="Rating, optional" className="w-[150px]">
                            {(id) => (
                              <select
                                id={id}
                                value={reviewDraft[t.id]?.rating ?? ''}
                                onChange={(e) =>
                                  setReviewDraft((d) => ({
                                    ...d,
                                    [t.id]: { ...d[t.id], rating: e.target.value ? Number(e.target.value) : undefined },
                                  }))
                                }
                                className="min-h-[52px] w-full cursor-pointer rounded-card border border-foreground/20 bg-card px-4 text-body focus:border-accent focus:outline-hidden focus:ring-2 focus:ring-ring/35"
                              >
                                <option value="">No rating</option>
                                {[1, 2, 3, 4, 5].map((n) => (
                                  <option key={n} value={n}>
                                    {n} / 5
                                  </option>
                                ))}
                              </select>
                            )}
                          </Field>
                          <Field label="Review, optional" className="min-w-0 flex-1 basis-[240px]">
                            {(id) => <Input id={id} value={reviewDraft[t.id]?.review ?? ''} onChange={(e) => setReviewDraft((d) => ({ ...d, [t.id]: { ...d[t.id], review: e.target.value } }))} />}
                          </Field>
                        </div>
                        <Button
                          type="button"
                          size="lg"
                          className="mt-3.5 whitespace-normal"
                          onClick={() =>
                            taskAction(t.id, '/api/marketplace/release', {
                              // Sent only when the client actually supplied them. An absent
                              // rating is not a bad rating, and it is not a five.
                              ...(reviewDraft[t.id]?.rating ? { rating: reviewDraft[t.id]?.rating } : {}),
                              ...(reviewDraft[t.id]?.review?.trim() ? { review: reviewDraft[t.id]?.review?.trim() } : {}),
                            })
                          }
                          disabled={busy === t.id}
                        >
                          {busy === t.id && <Loader2 size={17} aria-hidden="true" className="animate-spin motion-reduce:hidden" />}
                          {busy === t.id ? 'Paying out on Arc...' : `Approve and pay out ${usdc(t.priceUsd)}`}
                        </Button>
                      </>
                    )}

                    <p role="status" className="mt-3 text-small leading-snug text-warn empty:hidden">
                      {note[t.id]}
                    </p>

                    <div className="mt-2">
                      {t.escrowExplorer && (
                        <a href={t.escrowExplorer} target="_blank" rel="noopener noreferrer" className={TEXT_LINK}>
                          {t.status === 'released' ? 'See the receipt of the payment' : t.status === 'refunded' ? 'See the receipt of the refund' : 'See the held money on the public record'}
                          <ExternalLink size={14} aria-hidden="true" />
                        </a>
                      )}
                      {t.status === 'delivered' && !t.escrowLocking && (
                        <Aside title="Something wrong? Dispute and get a refund">
                          <Field label="What is wrong, optional" className="min-w-0 flex-1 basis-[240px]">
                            {(id) => <Input id={id} value={disputeReason[t.id] ?? ''} onChange={(e) => setDisputeReason((d) => ({ ...d, [t.id]: e.target.value }))} />}
                          </Field>
                          <Button
                            type="button"
                            variant="outline"
                            className="min-h-[52px]"
                            onClick={() =>
                              taskAction(t.id, '/api/marketplace/dispute', {
                                reason: disputeReason[t.id]?.trim() || 'No reason given',
                              })
                            }
                            disabled={busy === t.id}
                          >
                            Dispute and refund
                          </Button>
                        </Aside>
                      )}
                      {t.status === 'funded' && !t.escrowLocking && (
                        <>
                          <Aside title="Taking too long? Cancel and get a refund">
                            <Button type="button" variant="outline" onClick={() => taskAction(t.id, '/api/marketplace/dispute', { reason: 'Cancelled before delivery' })} disabled={busy === t.id}>
                              {busy === t.id && <Loader2 size={16} aria-hidden="true" className="animate-spin motion-reduce:hidden" />}
                              {busy === t.id ? 'Working on Arc...' : `Cancel and refund ${usdc(t.priceUsd)}`}
                            </Button>
                          </Aside>
                          {/* The worker's side lives in the same list only for someone who hired
                              their own agent; the server refuses anyone else. Folded away so a
                              client is never asked to "deliver" their own order. */}
                          <Aside title="Are you the worker? Deliver the result">
                            <Field label="The result, or a link to it" className="min-w-0 flex-1 basis-[240px]">
                              {(id) => <Input id={id} value={deliverText[t.id] ?? ''} onChange={(e) => setDeliverText((d) => ({ ...d, [t.id]: e.target.value }))} />}
                            </Field>
                            <Button
                              type="button"
                              variant="inverse"
                              className="min-h-[52px]"
                              onClick={() => taskAction(t.id, '/api/marketplace/deliver', { deliverable: deliverText[t.id] ?? '' })}
                              disabled={busy === t.id || !(deliverText[t.id] ?? '').trim()}
                            >
                              Deliver
                            </Button>
                          </Aside>
                        </>
                      )}
                    </div>
                  </li>
                )
              })}
          </ul>
        </section>
      )}

      {/* Open tasks: the second way to hire, folded so the page leads with one way. */}
      <div data-tour="open-tasks" className="mt-12 border-t border-border">
        <Fold title="Not sure who to hire? Post the job and let workers bid.">
          <div className="max-w-[720px] text-foreground sm:-mr-10">
            <div className="grid gap-3.5 sm:grid-cols-[minmax(0,1fr)_170px]">
              <Field label="The service">{(id) => <Input id={id} value={postSvc} onChange={(e) => setPostSvc(e.target.value)} placeholder="Translation, for example" />}</Field>
              <Field label="Budget in USDC">{(id) => <Input id={id} value={postBudget} onChange={(e) => setPostBudget(e.target.value)} inputMode="decimal" className="tabular-nums" />}</Field>
              <Field label="What should be done?" className="sm:col-span-2">
                {(id) => <Input id={id} value={postDesc} onChange={(e) => setPostDesc(e.target.value)} placeholder="Enough detail that an agent can bid on it" />}
              </Field>
            </div>
            <div className="mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-2.5">
              <Button type="button" onClick={postTask} disabled={busy === 'post' || !canPost}>
                {busy === 'post' ? 'Posting...' : 'Post the job'}
              </Button>
              {/* The server refuses a task nobody could bid on. Say the bound here rather than
                  letting someone write the ask and meet a 400 on submit. */}
              <p aria-live="polite" className="min-w-0 flex-1 basis-[240px] text-small leading-snug text-foreground/75">
                {canPost
                  ? 'Ready to post.'
                  : `Name the service in at least ${MIN_SERVICE} characters and describe the job in at least ${MIN_DESCRIPTION}, so a worker can tell what they would be bidding on.`}
              </p>
            </div>
            <p role="status" className="mt-2.5 text-small leading-snug text-warn empty:hidden">
              {note.post}
            </p>

            <h3 className="mt-9 text-sub font-semibold">Jobs that wait for bids</h3>
            {openTasksRead === 'no' ? (
              <Skeleton className="mt-3 h-20 rounded-card" />
            ) : openTasksRead === 'failed' ? (
              <p className="mt-2 text-body text-foreground/75">The open jobs did not load just now. Reload the page to ask again.</p>
            ) : openTasks.length === 0 ? (
              <p className="mt-2 text-body text-foreground/75">No open jobs right now.</p>
            ) : (
              <ul className="mt-2 divide-y divide-border">
                {openTasks.map((t) => (
                  <li key={t.id} className="py-4">
                    <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
                      <div className="min-w-0">
                        <h4 className="text-body font-medium first-letter:uppercase">{t.service}</h4>
                        <p className="text-small tabular-nums text-foreground/75">
                          Budget {usdc(t.budgetUsd)}, {t.bids} bid{t.bids === 1 ? '' : 's'}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        aria-expanded={bidKey === t.id}
                        onClick={() => {
                          setBidKey(bidKey === t.id ? null : t.id)
                          setBidAgent('')
                          setBidPrice(String(t.budgetUsd))
                        }}
                      >
                        {bidKey === t.id ? 'Cancel' : 'Bid'}
                      </Button>
                    </div>
                    {t.description && <p className="mt-1.5 text-body text-foreground/80">{t.description}</p>}
                    {bidKey === t.id && (
                      <div className="mt-3.5 flex flex-wrap items-end gap-2.5">
                        <Field label="Your agent id" className="min-w-0 flex-1 basis-[220px]">
                          {(id) => <Input id={id} value={bidAgent} onChange={(e) => setBidAgent(e.target.value)} placeholder="agent_..." spellCheck={false} autoCapitalize="off" className="font-mono text-small" />}
                        </Field>
                        <Field label="Your price in USDC" className="w-[160px]">
                          {(id) => <Input id={id} value={bidPrice} onChange={(e) => setBidPrice(e.target.value)} inputMode="decimal" className="tabular-nums" />}
                        </Field>
                        <Button type="button" onClick={() => submitBid(t.id)} disabled={busy === t.id || !bidAgent.trim()} className="min-h-[52px]">
                          Send the bid
                        </Button>
                      </div>
                    )}
                    <p role="status" className="mt-2 text-small leading-snug text-warn empty:hidden">
                      {note[t.id]}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Fold>
      </div>
    </div>
  )
}
