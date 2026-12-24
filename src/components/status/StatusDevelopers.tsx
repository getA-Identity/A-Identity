import { type ReactNode } from 'react'
import { Fact, OutLink } from '../proof/parts'
import { SOCIALS } from '../../lib/brand'
import { type Chain } from '../../lib/chains'
import {
  clock,
  isCommit,
  lastSettled,
  networksOf,
  passkeyPath,
  stamp,
  GUARDRAIL_PATH,
  HEALTH_PATH,
  LOADING,
  RAIL_LOADING,
  type Guardrail,
  type Health,
  type Passkey,
  type Rail,
  type RailReads,
  type Read,
} from '../../lib/status'
import { PAST_CHECKS } from '../../lib/status-words'

/**
 * The same reads as the service sent them: the address that was asked, the status it drew, the
 * commit that is running, and the service's own words. Closed for everybody else.
 */

/** One read, word for word: its value when it answered, its error when it did not. */
function Raw<T>({ read, children }: { read: Read<T>; children: (data: T) => ReactNode }) {
  if (read.state === 'loading') return <>reading</>
  if (read.state === 'failed') return <span className="text-danger">read failed at {clock(read.at)}: {read.error}</span>
  return (
    <>
      {children(read.data)} <span className="text-foreground/70">(read {clock(read.at)})</span>
    </>
  )
}

const yes = (v: boolean | undefined) => (v === undefined ? 'not reported' : v ? 'yes' : 'no')

export default function StatusDevelopers({
  health,
  guardrail,
  rails,
  railReads,
  networks,
  passkey,
}: {
  health: Read<Health>
  guardrail: Read<Guardrail>
  rails: readonly Rail[]
  railReads: Partial<Record<Rail['key'], RailReads>>
  networks: readonly Chain[]
  passkey: Record<string, Read<Passkey>>
}) {
  return (
    <>
      <p>
        One GET per question from your browser, no retry and no stored result. "Open" is HTTP 402 on a paid tool asked without a payment; this
        page reads that status only, never the price in the answer, and the request settles nothing. HTTP 429 means this caller was rate limited
        and is shown as not read; HTTP 501 is the rail's own "not configured". GET {GUARDRAIL_PATH} answers 503 when the engine is not enforcing:
        a 503 that carries enforcing false is shown as "not holding", and a 503 without it as a failed read.
      </p>
      <dl className="mt-6 border-t border-border">
        <Fact label={`GET ${HEALTH_PATH}`}>
          <Raw read={health}>
            {(h) => (
              <>
                status {h.status ?? 'not reported'}, commit{' '}
                {isCommit(h.commit) ? <OutLink href={`${SOCIALS.github}/commit/${h.commit}`}>{h.commitShort ?? h.commit.slice(0, 7)}</OutLink> : 'not reported'}
                {h.branch ? `, branch ${h.branch}` : ''}
                {h.startedAt ? `, started ${stamp(h.startedAt)}` : ''}
                {h.node ? `, Node ${h.node}` : ''}
                {h.version ? `, version ${h.version}` : ''}
              </>
            )}
          </Raw>
        </Fact>
        <Fact label={`GET ${GUARDRAIL_PATH}`}>
          <Raw read={guardrail}>
            {(g) => (
              <>
                HTTP {g.code}, enforcing {String(g.enforcing)}
                {g.checkedAt ? `, checked ${stamp(g.checkedAt)}` : ''}
              </>
            )}
          </Raw>
        </Fact>
        {rails.map((rail) => {
          const r = railReads[rail.key] ?? RAIL_LOADING
          return (
            <Fact key={rail.key} label={rail.label}>
              <span className="block">
                GET {rail.status}:{' '}
                <Raw read={r.status}>
                  {(s) => (
                    <>
                      configured {yes(s.configured)}
                      {s.configured === false && s.reason ? ` (${s.reason})` : ''}
                      {networksOf(s).map((n) => `, ${n.network}${n.configured === false ? ' not configured' : ''}`)}
                    </>
                  )}
                </Raw>
              </span>
              <span className="mt-1 block">
                GET {rail.paywall}, unpaid: <Raw read={r.paywall}>{(code) => <>HTTP {code}</>}</Raw>
              </span>
              <span className="mt-1 block">
                GET {rail.log}:{' '}
                <Raw read={r.proof}>
                  {(p) => {
                    const last = lastSettled(p)
                    return <>{last ? `last settled row ${last.ts}${last.network ? ` on ${last.network}` : ''}` : 'no settled row among the recent rows the log publishes'}</>
                  }}
                </Raw>
              </span>
            </Fact>
          )
        })}
        {networks.map((c) => (
          <Fact key={c.caip2} label={`Passkey path, ${c.caip2}`}>
            <span className="block">
              GET {passkeyPath(c.caip2)}:{' '}
              <Raw read={passkey[c.caip2] ?? LOADING}>
                {(p) => (
                  <>
                    served {yes(p.served)}, relay configured {yes(p.readiness?.relay)}, operator configured {yes(p.readiness?.operator)}, all steps {yes(p.readiness?.allSteps)}
                    {p.readiness?.note && <span className="mt-1 block text-foreground/80">{p.readiness.note}</span>}
                  </>
                )}
              </Raw>
            </span>
          </Fact>
        ))}
        <Fact label="Scheduled checks">
          {PAST_CHECKS.map((c, i) => (
            <span key={c.file} className={i > 0 ? 'mt-1 block' : 'block'}>
              <OutLink href={`${SOCIALS.github}/blob/main/.github/workflows/${c.file}`}>{`.github/workflows/${c.file}`}</OutLink>
            </span>
          ))}
        </Fact>
      </dl>
    </>
  )
}
