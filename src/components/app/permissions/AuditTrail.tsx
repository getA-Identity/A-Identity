/**
 * The record of decisions, and the badge an owner may publish about it.
 *
 * The decision trail is the product's receipt: what the agent intended, what the policy
 * answered, why, and what happened next. Two honesty rules carry over from the backend into
 * how this renders:
 *
 *  - The account snapshot is never stored, only a hash of it, so there is nothing here that
 *    could turn into a holdings dossier. The hash is shown as evidence of WHICH state a
 *    verdict was computed against.
 *  - A decision flagged `unverifiable` failed closed for lack of data. That is materially
 *    different from a clean refusal and is labeled, not blended in.
 *
 * The badge is opt-in and coarse: it carries no number.
 */
import { useCallback, useEffect, useState } from 'react'
import { CircleAlert, CircleCheck, OctagonX, RefreshCw } from 'lucide-react'
import { authHeaders } from '../../../store/auth'
import { noteRead } from '../../../lib/platformAgents'
import { apiFetch, readJson, explainError } from '../../../lib/api'
import { CopyButton } from '../../site/CopyButton'
import { EmptyState } from '../../site/EmptyState'
import { Figures } from '../../site/Figures'
import { Notice } from '../../site/Notice'
import { Tag } from '../../site/Tag'
import { Button } from '../../ui/button'
import { DisplayHeading } from '../../ui/display'
import { Panel } from '../../ui/panel'
import { Skeleton } from '../../ui/skeleton'

type Verdict = 'ALLOW' | 'WARN' | 'DENY'
type Outcome = 'executed' | 'blocked' | 'awaiting_human' | 'abandoned'
type Enforcement = 'process' | 'wrapper' | 'none'

/**
 * Where a decision's numbers came from. OPTIONAL, and optional forever: rows written
 * before the caller seam existed carry none, and the backend deliberately does not
 * backfill them. So an absent value renders as "not recorded" and never as "direct":
 * inventing a provenance is the one thing an audit view must not do.
 */
type Provenance = {
  callerId: string | null
  venue: string | null
  enforcement: Enforcement
  intentSource: 'direct' | 'caller-adapter'
  snapshotSource: 'direct' | 'caller-adapter' | 'absent'
}

type AuditEntry = {
  id: string
  ts: string
  surface: string
  intent: {
    kind: string
    notionalUsd: number
    side?: string
    symbol?: string
    assetClass?: string
    settingKey?: string
    cadence?: string
    label?: string
    merchant?: string
    mcc?: string
    cardId?: string
  }
  verdict: Verdict
  reasons: string[]
  codes: string[]
  policyId: string
  policyVersion: number
  snapshotHash: string | null
  unverifiable: boolean
  outcome: Outcome
  outcomeAt?: string
  evidenceRef?: string
  overrideAttempts?: number
  caller?: Provenance
}

type Summary = {
  total: number
  allow: number
  warn: number
  deny: number
  unverifiable: number
  blockedNotionalUsd: number
}

type Badge = { surface: string; level: string; label: string; note: string }

const usd = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`

/** The verdict as a word and a shape first, a colour last. */
const VERDICT: Record<Verdict, { word: string; Icon: typeof CircleCheck; cls: string }> = {
  ALLOW: { word: 'Allowed', Icon: CircleCheck, cls: 'text-ok' },
  WARN: { word: 'Needed you', Icon: CircleAlert, cls: 'text-warn' },
  DENY: { word: 'Stopped', Icon: OctagonX, cls: 'text-danger' },
}

const OUTCOME_LABEL: Record<Outcome, string> = {
  executed: 'Carried out',
  blocked: 'Stopped by the rules',
  awaiting_human: 'Waiting for you',
  abandoned: 'Never confirmed',
}

/** What the caller could have done about a refusal, in the order of how much it really holds. */
const ENFORCEMENT_TITLE: Record<Enforcement, string> = {
  process: 'The program that asked starts the service itself and controls what is sent, so a no really stops the action.',
  wrapper: 'The program that asked can only refuse to pass the action on. An agent that reaches the same account another way is not stopped.',
  none: 'We know of nothing between the agent and the service, so the answer is advice and a record.',
}

/** A one-line, human description of the action, built from the recorded intent. */
function describe(i: AuditEntry['intent']): string {
  const amount = i.notionalUsd > 0 ? usd(i.notionalUsd) : null
  switch (i.kind) {
    case 'order':
      return [i.side, i.symbol, amount && `for ${amount}`, i.assetClass === 'option' && '(option)']
        .filter(Boolean)
        .join(' ')
    case 'purchase':
      // The merchant is the whole point of a card receipt, so it leads.
      return [amount ?? 'a purchase', i.merchant && `at ${i.merchant}`].filter(Boolean).join(' ')
    case 'cancel':
      return `cancel ${i.symbol ?? 'an order'}`
    case 'recurring':
      // Covers both a DCA buy and a card subscription, so it reads from whichever it has.
      return `recurring ${[i.side, i.symbol, i.merchant && `at ${i.merchant}`].filter(Boolean).join(' ') || 'charge'}${amount ? ` for ${amount}` : ''}${i.cadence ? `, ${i.cadence}` : ''}`
    case 'settings':
      return `change setting "${i.settingKey ?? 'unknown'}"`
    case 'transfer':
      return `transfer${amount ? ` ${amount}` : ''} out`
    case 'document':
      return `download documents${i.label ? ` (${i.label})` : ''}`
    default:
      return i.kind
  }
}

export default function AuditTrail({ agentId }: { agentId: string }) {
  const [audits, setAudits] = useState<AuditEntry[]>([])
  const [summary, setSummary] = useState<Summary | null>(null)
  const [badge, setBadge] = useState<Badge | null>(null)
  const [badgePublic, setBadgePublic] = useState(false)
  const [badgeUrl, setBadgeUrl] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async (id: string, isActive: () => boolean = () => true) => {
    try {
      const [logRes, regRes] = await Promise.all([
        apiFetch(`/api/agents/audit-log?agentId=${encodeURIComponent(id)}&limit=100`),
        apiFetch(`/api/agents/register?agentId=${encodeURIComponent(id)}`),
      ])
      if (!logRes.ok) {
        const j = await readJson<{ error?: string }>(logRes)
        if (isActive()) {
          setError(`The decisions could not be read. ${explainError(logRes.status, j.error)}`)
          noteRead('decisions', false)
        }
        return
      }
      const log = (await logRes.json()) as { audits: AuditEntry[]; summary: Summary }
      // Without the list this is no answer, and "no decisions yet" would be made up.
      if (!Array.isArray(log?.audits)) throw new Error('no decisions')
      if (isActive()) {
        noteRead('decisions', true)
        setAudits(log.audits)
        setSummary(log.summary ?? null)
        setError(null)
      }
      // The registration view carries the badge set and, when published, the badge url.
      if (regRes.ok) {
        const reg = (await regRes.json()) as { badges?: Badge[]; badgeUrl?: string | null }
        const trade = reg.badges?.find((b) => b.surface === 'trade') ?? null
        if (isActive()) {
          setBadge(trade)
          setBadgeUrl(reg.badgeUrl ?? null)
          setBadgePublic(Boolean(reg.badgeUrl))
        }
      }
    } catch {
      if (isActive()) {
        setError('The decisions could not be read. Try again in a moment.')
        noteRead('decisions', false)
      }
    } finally {
      if (isActive()) setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    setLoading(true)
    // Never one agent's decisions under another one's name.
    setAudits([])
    setSummary(null)
    setError(null)
    if (agentId) void load(agentId, () => active)
    return () => {
      active = false
    }
  }, [agentId, load])

  const togglePublish = async () => {
    setBusy(true)
    try {
      const res = await apiFetch('/api/agents/badge-visibility', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ agentId, public: !badgePublic }),
      })
      if (!res.ok) {
        const j = await readJson<{ error?: string }>(res)
        setError(explainError(res.status, j.error))
        return
      }
      const j = (await res.json()) as { badgePublic: boolean; badgeUrl: string | null }
      setBadgePublic(j.badgePublic)
      setBadgeUrl(j.badgeUrl)
      setError(null)
    } catch {
      setError('Could not change the badge visibility.')
    } finally {
      setBusy(false)
    }
  }

  // The card is about a policy the agent runs under, so it appears once there is one. It stays for
  // an agent whose badge is already public, whose owner has to be able to take it back.
  const showBadgeCard = badgePublic || (badge !== null && badge.level !== 'none' && badge.level !== 'unavailable')

  const absoluteBadgeUrl = badgeUrl ? `${window.location.origin}${badgeUrl}` : null
  // Links to the site rather than /explorer?q=<internal id>: an internal platform id does
  // not always resolve there, and a shared badge that lands on "not found" is worse than a
  // badge that lands on the homepage.
  const markdown = absoluteBadgeUrl
    ? `[![Guardrails](${absoluteBadgeUrl}&format=svg)](${window.location.origin})`
    : ''

  if (loading) {
    return (
      <div aria-label="Loading the decisions" className="grid gap-5">
        <Skeleton className="h-36 rounded-panel" />
        <Skeleton className="h-72 rounded-panel" />
      </div>
    )
  }

  return (
    <div>
      {error && <Notice tone="careful" role="alert" className="mb-5">{error}</Notice>}

      {summary && summary.total > 0 ? (
        <>
          {/* The last figure is measured, not projected: what the rules refused over the rows below. */}
          <div className="pt-1">
            <Figures
              size="sm"
              className="lg:grid-cols-2 xl:grid-cols-4"
              label="Decisions, counted"
              items={[
                { value: summary.allow, label: 'Allowed' },
                { value: summary.warn, label: 'Needed you' },
                { value: summary.deny, label: 'Stopped' },
                { value: usd(summary.blockedNotionalUsd), label: 'Value stopped', tone: 'ink' },
              ]}
            />
          </div>
          {summary.unverifiable > 0 && (
            <Notice className="mt-3">
              {summary.unverifiable} decision{summary.unverifiable === 1 ? '' : 's'} could not be fully checked for
              missing account data, so the answer was no. That is a no for lack of evidence, not a broken rule.
            </Notice>
          )}
        </>
      ) : (
        !error && (
          <EmptyState title="No decisions yet." className="py-6">
            This fills in as your agent asks before it acts, and each line keeps the reasons.
          </EmptyState>
        )
      )}

      <div className="console-part flex flex-wrap items-center justify-between gap-3">
        <DisplayHeading size="title" as="h2">Every decision, with its reason</DisplayHeading>
        <Button type="button" variant="secondary" onClick={() => void load(agentId)}>
          <RefreshCw size={16} aria-hidden="true" /> Read again
        </Button>
      </div>

      {audits.length > 0 && (
        <>
          <Panel padding="none" className="rise mt-6 px-6 sm:px-8">
            <ul className="divide-y divide-border">
              {audits.map((a) => (
                <Decision key={a.id} a={a} />
              ))}
            </ul>
          </Panel>
          <p className="mt-4 max-w-[78ch] text-small text-foreground/75">
            With each decision we keep a fingerprint of the account as it was, never what you hold. So a decision can be
            checked later, and there is no record of your money here. Who asked and what came of it is written down as the asking program told us. A line from before we did that reads &quot;not recorded&quot;; we do not fill it in afterwards.
          </p>
        </>
      )}

      {showBadgeCard && (
        <Panel tone="lilac" className="rise mt-6">
          <DisplayHeading size="title" as="h2">Show that your agent has limits</DisplayHeading>
          <p className="mt-2 max-w-[62ch] text-body text-foreground/75">
            A badge you can publish that says this agent works under limits. It says little on purpose: no numbers, no limits, no names, no amounts and nothing about what you hold.
          </p>

          {badge && (
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Tag tone={badge.level === 'enforced' ? 'live' : badge.level === 'enforced_with_flags' ? 'careful' : 'plain'}>Limits on trades: {badge.label}</Tag>
              <span className="text-small text-foreground/75">{badge.note}</span>
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-2">
            <Button type="button" variant={badgePublic ? 'outline' : 'default'} onClick={togglePublish} disabled={busy}>
              {badgePublic ? 'Take the badge back' : 'Publish the badge'}
            </Button>
            {badgePublic && markdown && <CopyButton value={markdown} label="Copy the badge code" />}
          </div>

          {badgePublic ? (
            <p className="mt-4 break-all font-mono text-tiny text-foreground/75">{markdown}</p>
          ) : (
            <p className="mt-4 text-small text-foreground/75">
              Off by default. Nothing about this agent&apos;s limits is public until you publish it.
            </p>
          )}
        </Panel>
      )}
    </div>
  )
}

/** One decision: the answer, what it was about and why. Where it came from opens under it. */
function Decision({ a }: { a: AuditEntry }) {
  const v = VERDICT[a.verdict]
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-3 py-6 sm:grid-cols-[9rem_minmax(0,1fr)_auto]">
      <div>
        <p className={`flex items-center gap-2 text-body font-semibold ${v.cls}`}>
          <v.Icon size={18} aria-hidden="true" className="shrink-0" /> {v.word}
        </p>
        {a.unverifiable && <p className="mt-1 text-tiny text-warn">Could not be checked</p>}
      </div>
      <div className="col-span-2 min-w-0 sm:col-span-1 sm:col-start-2 sm:row-start-1">
        <p className="text-body font-medium leading-snug first-letter:uppercase">{describe(a.intent)}</p>
        {a.reasons.length ? (
          <ul className="mt-1 space-y-1 text-small leading-snug text-foreground/80">
            {a.reasons.map((r, i) => (
              <li key={i}>{r}</li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-small text-foreground/75">Within every limit.</p>
        )}
        {(a.overrideAttempts ?? 0) > 0 && (
          <p className="mt-1 text-small font-medium text-danger">
            {a.overrideAttempts} attempt{a.overrideAttempts === 1 ? '' : 's'} to get around this {a.overrideAttempts === 1 ? 'was' : 'were'} refused
          </p>
        )}
        <details className="mt-2 text-small">
          <summary className="inline-flex min-h-9 cursor-pointer items-center rounded-md font-medium text-foreground/75 underline decoration-foreground/30 underline-offset-4 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
            Where it came from
          </summary>
          <dl className="mt-2 grid gap-x-5 gap-y-1.5 text-foreground/80 sm:grid-cols-[8rem_minmax(0,1fr)] [&_dd]:break-words [&_dd]:max-sm:mb-2 [&_dt]:text-foreground/70">
            <dt>Action</dt>
            <dd>{[a.intent.kind, a.intent.cardId, a.surface].filter(Boolean).join(', ')}</dd>
            <dt>Rules</dt>
            <dd>Version {a.policyVersion}</dd>
            {/* A row with no caller predates the caller record, and it says so: "not recorded" is
                a fact, "direct" would be a fabrication. */}
            <dt>Service</dt>
            <dd>{a.caller ? (a.caller.venue ?? 'No service named') : 'Not recorded. This decision is older than that record, and it was not filled in later.'}</dd>
            {a.caller && (
              <>
                <dt>Can it stop it?</dt>
                <dd>{ENFORCEMENT_TITLE[a.caller.enforcement]}</dd>
                {a.caller.callerId && (
                  <>
                    <dt>Asked by</dt>
                    <dd className="font-mono text-tiny">{a.caller.callerId}</dd>
                  </>
                )}
                {a.caller.snapshotSource === 'absent' && (
                  <>
                    <dt>Account state</dt>
                    <dd>None supplied</dd>
                  </>
                )}
              </>
            )}
            {a.snapshotHash && (
              <>
                <dt>Fingerprint</dt>
                <dd className="break-all font-mono text-tiny">{a.snapshotHash}</dd>
              </>
            )}
            {a.evidenceRef && (
              <>
                <dt>Reference</dt>
                <dd className="break-all font-mono text-tiny">{a.evidenceRef}</dd>
              </>
            )}
          </dl>
        </details>
      </div>
      <div className="col-start-2 row-start-1 text-right text-small leading-snug sm:col-start-3">
        <p className="font-medium">{OUTCOME_LABEL[a.outcome]}</p>
        <p className="mt-0.5 text-foreground/75 tabular-nums">{new Date(a.ts).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })}</p>
      </div>
    </li>
  )
}
