import { Link } from 'react-router-dom'
import { Chip, Net, linkClass } from '../proof/parts'
import { CHAINS } from '../../lib/chains'
import { ago } from '../../lib/format'
import { chainName } from '../../lib/settlement-logs'
import { lastSettled, networksOf, sellingOf, stamp, RAIL_LOADING, type Rail, type RailReads } from '../../lib/status'
import { RAIL_WORDS, SELLING_SAY, STATUS_WORDS } from '../../lib/status-words'
import { Answer, StatusLine, StatusList } from './StatusLine'

/**
 * Each way to pay for a check, one line each: is it open, where, and when did it last take a
 * payment. "Open" rests on one thing only: a check asked without a payment was answered with a
 * request for payment. The three reads behind a line are separate, so one that failed does not
 * hide what the others said.
 */
const W = STATUS_WORDS.pay

/** The networks a way to pay named in its own answer, with the ones where it is not set up. */
function Where({ reads }: { reads: RailReads }) {
  if (reads.status.state !== 'ok') return null
  // Only a network our list of chains can name: an id nobody reads stays in the part for developers.
  const networks = networksOf(reads.status.data).filter((n) => CHAINS.some((c) => c.caip2 === n.network))
  if (networks.length === 0) return null
  return (
    <>
      {' '}
      On{' '}
      {networks.map((n, i) => (
        <span key={n.network}>
          {i > 0 && ', '}
          <Net name={chainName(n.network)} />
          {n.configured === false && ' (not set up)'}
        </span>
      ))}
      .
    </>
  )
}

function Last({ reads }: { reads: RailReads }) {
  if (reads.proof.state === 'loading') return null
  if (reads.proof.state === 'failed') return <span className="block">{W.unread}</span>
  const last = lastSettled(reads.proof.data)
  if (!last) return <span className="block">{W.none}</span>
  return (
    <span className="block">
      {W.last}: <span className="font-semibold text-foreground">{ago(last.ts)}</span> ({stamp(last.ts)}
      {last.network && CHAINS.some((c) => c.caip2 === last.network) && (
        <>
          , <Net name={chainName(last.network)} />
        </>
      )}
      ).
    </span>
  )
}

export default function PayLines({ rails, reads }: { rails: readonly Rail[]; reads: Partial<Record<Rail['key'], RailReads>> }) {
  return (
    <StatusList label={W.title}>
      {rails.map((rail, i) => {
        const r = reads[rail.key] ?? RAIL_LOADING
        const words = RAIL_WORDS[rail.key] ?? { name: rail.label, what: '' }
        const selling = r.paywall.state === 'ok' ? SELLING_SAY[sellingOf(r.paywall.data)] : null
        return (
          <StatusLine
            key={rail.key}
            i={i}
            name={words.name}
            read={r.paywall}
            answer={
              <Answer read={r.paywall}>
                {selling && <Chip tone={selling.tone}>{selling.chip}</Chip>}
                {/* Said once: a way to pay that is closed for this reason already says so. */}
                {r.status.state === 'ok' && r.status.data.configured === false && r.paywall.state === 'ok' && sellingOf(r.paywall.data) !== 'not-set-up' && <Chip tone="warn">not set up</Chip>}
              </Answer>
            }
          >
            <span className="block">
              {words.what}
              <Where reads={r} />
            </span>
            <Last reads={r} />
            <Link to={rail.page} className={`${linkClass} mt-1 inline-flex min-h-11 items-center sm:min-h-0`}>
              {W.record}
            </Link>
          </StatusLine>
        )
      })}
    </StatusList>
  )
}
