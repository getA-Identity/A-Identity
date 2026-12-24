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
 * it says that none have been recorded and still shows the engine's own self-check. It renders
 * nothing only when the backend cannot be reached at all.
 */
import { useEffect, useState } from 'react'
import { apiFetch } from '../../lib/api'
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
  bySurface: Record<string, number>
  ci: { agents: number; checks: number }
  disclosure: string[]
}

type Status = { enforcing: boolean; vectors: { pass: boolean }[] }

const usd = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`
const pct = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 100) : 0)

export default function TractionPanel() {
  const [t, setT] = useState<Traction | null>(null)
  const [status, setStatus] = useState<Status | null>(null)

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const [tr, st] = await Promise.all([apiFetch('/api/traction'), apiFetch('/api/guardrail-status')])
        if (!active) return
        if (tr.ok) setT((await tr.json()) as Traction)
        // The status endpoint answers 503 when the engine is NOT enforcing, and that body is
        // the interesting one, so it is read either way.
        setStatus((await st.json()) as Status)
      } catch {
        // A public panel that cannot load is simply not shown. No error banner for something
        // nobody asked for.
      }
    })()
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
    lede: 'Owners set limits, and our policy engine checks every payment that goes through us against them. These are its real decisions so far, not a forecast.',
    aside: status && (
      <Tag tone={status.enforcing ? 'live' : 'stop'}>
        {status.enforcing ? 'Enforcing now' : 'Not enforcing'}, {status.vectors.filter((v) => v.pass).length} of {status.vectors.length} live tests pass
      </Tag>
    ),
  }
  const counted = (
    <Folds>
      <Fold title="How these are counted">
        <p>
          Stopped is USD of intended action the policy refused. It is protected value, not revenue. Totals only: nothing here identifies an agent, an owner, a holding or an individual amount.
          {(t?.ci.checks ?? 0) > 0 && ` Our own monitoring (${t?.ci.checks} canary checks) is left out of every number above.`}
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

  if (!hasActivity || !t)
    return (
      <Band tone="ink">
        <BandHead {...words} />
        <Notice title="The engine is live, and no policy decisions have been recorded yet.">
          Numbers appear here once agents start asking for verdicts. We would rather show none than invent any.
          {t ? ` ${t.registeredAgents} agent${t.registeredAgents === 1 ? '' : 's'} registered so far, which is not the same as traction.` : ''}
        </Notice>
        <div className="mt-[var(--head)]">{counted}</div>
      </Band>
    )

  return (
    <>
      <Band tone="ink" stand>
        <BandHead {...words} />
        <Figures
          label="Guardrail numbers"
          items={[
            { value: usd(t.protectedNotionalUsd), label: 'stopped', note: 'action the policy refused, not revenue', tone: 'accent' },
            { value: t.checks.toLocaleString('en-US'), label: t.checks === 1 ? 'decision' : 'decisions', note: `for ${t.activeAgents} active agent${t.activeAgents === 1 ? '' : 's'}` },
            { value: `${pct(t.warn, t.checks)}%`, label: 'needed a person', note: `${t.warn.toLocaleString('en-US')} paused for approval` },
            { value: `${pct(t.deny, t.checks)}%`, label: 'refused', note: `${t.deny.toLocaleString('en-US')} of ${t.checks.toLocaleString('en-US')}` },
          ]}
        />
      </Band>
      <Band tone="cream" size="tight">
        {counted}
      </Band>
    </>
  )
}
