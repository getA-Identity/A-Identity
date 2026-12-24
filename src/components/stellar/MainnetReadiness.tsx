import { Link } from 'react-router-dom'
import type { PasskeyStatus } from '../../lib/stellar/passkey-api'
import { Chip } from './bits'
import { money } from './format'

/**
 * The mainnet view's two honest statements, shown before the first step.
 *
 * 1. What is ready and what waits. The list is the backend's own readiness answer
 *    (GET /api/stellar/passkey/status, `readiness.steps`), drawn as it came: each step is
 *    ready or waiting with the reason the server gave. Nothing here decides readiness, and a
 *    deployment that does not list its steps is said to be unlisted, never assumed ready.
 * 2. The real-money disclosure, with a box to tick. On mainnet the first thing the page does
 *    is a transaction on the real network, so the box comes before that button rather than
 *    after it. The coded caps are repeated here from the same status answer.
 */

type Step = { id: string; label: string; ready: boolean; note: string }

function stepsOf(status: PasskeyStatus | null): { steps: Step[]; every: boolean | null; summary: string | null } {
  const r = status?.raw.readiness
  if (!r || typeof r !== 'object') return { steps: [], every: null, summary: null }
  const o = r as Record<string, unknown>
  const steps = Array.isArray(o.steps)
    ? o.steps.flatMap((s): Step[] => {
        if (!s || typeof s !== 'object') return []
        const x = s as Record<string, unknown>
        if (typeof x.id !== 'string' || typeof x.ready !== 'boolean') return []
        return [{ id: x.id, label: typeof x.label === 'string' ? x.label : x.id, ready: x.ready, note: typeof x.note === 'string' ? x.note : '' }]
      })
    : []
  return { steps, every: typeof o.everyStepReady === 'boolean' ? o.everyStepReady : null, summary: typeof o.summary === 'string' ? o.summary : null }
}

export default function MainnetReadiness({
  status,
  accepted,
  onAccept,
  disabled,
}: {
  status: PasskeyStatus | null
  accepted: boolean
  onAccept: (v: boolean) => void
  disabled?: boolean
}) {
  const { steps, every, summary } = stepsOf(status)
  const caps = status?.caps ?? null
  const waiting = steps.filter((s) => !s.ready)
  const keysOnly = waiting.length > 0 && waiting.every((s) => s.id === 'relayKey' || s.id === 'operatorKey')

  return (
    <div className="grid gap-4">
      <div className="rounded-xl border border-border bg-background/40 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm font-semibold text-foreground">What is ready on Stellar mainnet</p>
          {every === true && <Chip tone="ok">every step ready</Chip>}
          {every === false && <Chip tone="warn">{waiting.length} waiting</Chip>}
          {every === null && <Chip tone="muted">not listed</Chip>}
        </div>
        {steps.length > 0 ? (
          <ul className="mt-3 grid gap-2.5">
            {steps.map((s) => (
              <li key={s.id} className="grid gap-1 sm:grid-cols-[7.5rem_1fr] sm:gap-3">
                <span>
                  <Chip tone={s.ready ? 'ok' : 'warn'}>{s.ready ? 'ready' : 'waiting'}</Chip>
                </span>
                <span className="text-[13px] leading-relaxed text-foreground/70">
                  <span className="font-semibold text-foreground">{s.label}.</span> {s.note}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-[13px] leading-relaxed text-foreground/65">
            {status
              ? 'This deployment does not list its mainnet readiness step by step, so nothing here is claimed to be ready.'
              : 'The backend has not answered yet, so nothing here is claimed to be ready.'}
          </p>
        )}
        {every === false && (
          <p className="mt-3 text-[13px] leading-relaxed text-warn">
            {keysOnly
              ? 'The steps that wait are keys that have not been set on this deployment. Until they are, the mainnet steps below answer prepared: each one is checked and reports what it would have submitted, and nothing is sent to the network.'
              : 'Until every step is ready, treat the mainnet steps below as not ready: a step may answer prepared or be refused.'}
          </p>
        )}
        {summary && <p className="mt-2 text-xs text-foreground/45">The server's own words, read live: {summary}</p>}
      </div>

      <div className="rounded-xl border border-warn/35 bg-warn/[0.06] p-4">
        <p className="text-sm font-semibold leading-relaxed text-foreground">This side uses real money. Read this before the first step.</p>
        <ul className="mt-3 grid gap-1.5 text-[13px] leading-relaxed text-foreground/70">
          <li>The USDC is real Circle USDC on Stellar mainnet. Circle, its issuer, can freeze a USDC balance, a vault's included.</li>
          <li>
            The vault contract and the passkey path have had no third-party audit. The smart-account code is OpenZeppelin's and
            is third-party code we did not write.
          </li>
          <li>A vault's owner is permanent: there is no owner transfer and no upgrade, so the passkey account you create here owns its vault for good.</li>
          <li>
            The amounts are capped in code, for every visitor
            {caps ? (
              <>
                : a seed of {money(caps.seedUsdDefault)}, a daily cap of at most {money(caps.dailyCapMaxUsd)}, payments of at most{' '}
                {money(caps.agentPayMaxUsd)}, and {money(caps.sharedDailyCeilingUsd)} a day in seeds across everyone together
              </>
            ) : null}
            . You cannot raise them from this page.
          </li>
          <li>
            You pay no network fee. The relayer (OpenZeppelin Channels) pays for each transaction your passkey signs, our operator
            account pays for the vault deploy and the agent's payment, and every transaction below names the account that paid.
          </li>
        </ul>
        <p className="mt-3 text-xs text-foreground/55">
          The full terms and the risk disclosure are on the{' '}
          <Link to="/terms" className="underline underline-offset-2 hover:text-foreground">
            terms page
          </Link>
          .
        </p>
        <label className="mt-4 flex cursor-pointer items-start gap-3 text-sm text-foreground">
          <input
            type="checkbox"
            checked={accepted}
            disabled={disabled}
            onChange={(e) => onAccept(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 accent-accent"
          />
          <span>I understand. This is Stellar mainnet, the money is real, the contract is unaudited, and I act at my own risk.</span>
        </label>
      </div>
    </div>
  )
}
