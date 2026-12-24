/**
 * The guardrail in numbers, live.
 *
 * Everything shown here is measured, aggregate and free of anything that identifies an agent,
 * an owner, a holding or an individual amount. That is what makes it publishable.
 *
 * The first number is `protectedNotionalUsd`: USD of intended action the policy actually
 * refused. It is labelled as money stopped and NOT as revenue, because mixing the two would be
 * the easiest and most dishonest number to inflate in this whole product.
 *
 * With no decisions recorded yet it does not hide, and it does not show a row of zeroes either:
 * it says that none have been recorded and still shows the engine's own self-check. Totals that
 * could not be read are said to be unread, never to be none. It renders
 * nothing only when the backend cannot be reached at all.
 */
import { useEffect, useState } from 'react'
import { apiFetch } from '../../lib/api'
import { TWO_TRIES, isList, isNum, isObj, maybe } from '../../lib/shape'
import { Band, BandHead } from '../site/Band'
import { Figures } from '../site/Figures'
import { Fold, Folds } from '../site/Fold'
import { Notice } from '../site/Notice'
import { Tag } from '../site/Tag'

type Traction = {
  activeAgents: number
  registeredAgents: number
  checks: number
  allow: number
  warn: number
  deny: number
  overrideAttempts: number
  protectedNotionalUsd: number
  bySurface?: Record<string, number>
  ci?: { agents: number; checks: number }
}

type Status = { enforcing: boolean; vectors: { pass: boolean }[] }

const isTraction = (v: unknown): v is Traction =>
  isObj(v) &&
  [v.activeAgents, v.registeredAgents, v.checks, v.warn, v.deny, v.protectedNotionalUsd].every(isNum) &&
  maybe(v.bySurface, (s) => isObj(s) && Object.values(s).every(isNum)) &&
  maybe(v.ci, isObj)
const isStatus = (v: unknown): v is Status => isObj(v) && typeof v.enforcing === 'boolean' && isList(v.vectors)

const usd = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`
/** A share of a handful sounds like more than it is, so under a hundred answers they are counted. */
const share = (part: number, total: number) => (total >= 100 ? `${Math.round((part / total) * 100)}%` : part.toLocaleString('en-US'))

export default function TractionPanel() {
  const [t, setT] = useState<Traction | null>(null)
  const [status, setStatus] = useState<Status | null>(null)

  useEffect(() => {
    let active = true
    // Each read on its own, so one that failed does not hide the other. The status endpoint answers
    // 503 when the engine is NOT enforcing, and that body is the interesting one, so its status is
    // not asked: only a body of the expected shape is kept.
    void Promise.allSettled([apiFetch('/api/traction', TWO_TRIES).then(async (r) => (r.ok ? ((await r.json()) as unknown) : null)), apiFetch('/api/guardrail-status', TWO_TRIES).then((r) => r.json() as Promise<unknown>)]).then(([tr, st]) => {
      // A public panel that cannot load is simply not shown. No error banner for something
      // nobody asked for.
      if (!active) return
      if (tr.status === 'fulfilled' && isTraction(tr.value)) setT(tr.value)
      if (st.status === 'fulfilled' && isStatus(st.value)) setStatus(st.value)
    })
    return () => {
      active = false
    }
  }, [])

  // Nothing to say only when the backend answered neither call.
  if (!t && !status) return null

  const surfaces = Object.entries(t?.bySurface ?? {}).filter(([, n]) => n > 0)
  const hasActivity = (t?.checks ?? 0) > 0

  const words = {
    title: 'The limits, at work.',
    lede: 'Owners set the limits. We compare every payment that goes through us with them. These are the real answers so far, not a forecast.',
    aside: status && (
      <Tag tone={status.enforcing ? 'live' : 'stop'}>
        {status.enforcing ? 'Limits are on' : 'Limits are off'}, {status.vectors.filter((v) => v.pass).length} of {status.vectors.length} live tests pass
      </Tag>
    ),
  }
  const counted = (
    <Folds>
      <Fold title="How these are counted">
        <p>
          Stopped is the money in actions the limits turned down. It is protected money, not our revenue. These are totals only: nothing here shows an agent, an owner, what anyone holds or a single amount.
          {(t?.ci?.checks ?? 0) > 0 && ` Our own daily tests (${t?.ci?.checks} of them) are left out of every number above.`}
        </p>
        {surfaces.length > 0 && <p className="mt-3">By kind of action: {surfaces.map(([s, n]) => `${s} ${n.toLocaleString('en-US')}`).join(', ')}.</p>}
        {(t?.overrideAttempts ?? 0) > 0 && (
          <p className="mt-3">
            {t?.overrideAttempts} attempt{t?.overrideAttempts === 1 ? '' : 's'} to overwrite a refusal, each one refused.
          </p>
        )}
      </Fold>
    </Folds>
  )

  // The totals did not come, which is not the same as none.
  if (!t)
    return (
      <Band tone="ink">
        <BandHead {...words} />
        <Notice title="The numbers could not be read just now.">We would rather show none than invent any. Open this page again in a minute to see them.</Notice>
      </Band>
    )

  if (!hasActivity)
    return (
      <Band tone="ink">
        <BandHead {...words} />
        <Notice title="The limits are live, and no answer has been recorded yet.">
          Numbers appear here once agents start to ask. We would rather show none than invent any.
          {` ${t.registeredAgents} agent${t.registeredAgents === 1 ? ' is' : 's are'} registered so far, which does not mean that they are in use.`}
        </Notice>
        <div className="mt-[var(--head)]">{counted}</div>
      </Band>
    )

  return (
    <>
      <Band tone="ink" stand>
        <BandHead {...words} />
        <Figures
          label="The limits in numbers"
          items={[
            { value: usd(t.protectedNotionalUsd), label: 'stopped', note: 'turned down by the limits, not our revenue', tone: 'accent' },
            { value: t.checks.toLocaleString('en-US'), label: t.checks === 1 ? 'answer' : 'answers', note: `for ${t.activeAgents} active agent${t.activeAgents === 1 ? '' : 's'}` },
            { value: share(t.deny, t.checks), label: 'refused', note: `${t.deny.toLocaleString('en-US')} of ${t.checks.toLocaleString('en-US')} answers` },
            { value: share(t.warn, t.checks), label: 'waited for a person', note: `${t.warn.toLocaleString('en-US')} of ${t.checks.toLocaleString('en-US')} answers` },
          ]}
        />
      </Band>
      <Band tone="cream" size="tight">
        {counted}
      </Band>
    </>
  )
}
