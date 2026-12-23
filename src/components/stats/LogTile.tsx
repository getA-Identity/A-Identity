import {
  EVIDENCE_LABEL,
  EVIDENCE_SENTENCE,
  coverageSentence,
  payersSentence,
  type LogResult,
  type LogSpec,
} from '../../lib/settlement-logs'
import { Link } from 'react-router-dom'
import { OutLink, linkClass } from '../proof/parts'
import { int } from './format'

/**
 * One settlement log on /proof: what it counted, what a row had to pass to be counted, and
 * where to open it.
 *
 * Its count is the log's own and is never added to another's. The words are built from the
 * shared spec (src/lib/settlement-logs.ts) and the read only.
 */
export function LogTile({ spec, result }: { spec: LogSpec; result: LogResult | undefined }) {
  const ok = result?.status === 'ok' ? result.read : null
  const failed = result?.status === 'failed'
  return (
    <li className="grid gap-x-6 gap-y-2 border-b border-foreground/15 py-5 last:border-0 sm:grid-cols-[6.5rem_minmax(0,1fr)]">
      <span className="text-[clamp(1.5rem,1.3rem+0.8vw,2rem)] font-semibold leading-none tracking-[-0.03em] tabular-nums text-foreground">
        {failed ? '-' : ok ? int(ok.count) : <span aria-label="Loading" className="block h-[0.8em] w-[2.4ch] animate-pulse rounded-md bg-current opacity-15 motion-reduce:animate-none" />}
      </span>
      <div className="min-w-0 text-[15px] leading-relaxed">
        <h3 className="text-[17px] font-semibold leading-snug text-foreground">{spec.label}</h3>
        <p className="mt-1">
          {/* A read that failed says only what is true at any moment, the saved page included: the page
              reads this log live and keeps reading it. "Did not answer" baked into it read as an outage. */}
          {failed
            ? `Checking this log live. ${spec.basis}`
            : ok
              ? `${coverageSentence(result)} ${payersSentence(spec, result)}`
              : spec.basis}
          {ok && ` ${spec.basis}`}
        </p>
        <p className="mt-1">{`${EVIDENCE_LABEL[spec.evidence]}: ${EVIDENCE_SENTENCE[spec.evidence]}`}</p>
        {ok && ok.usd != null && (
          <p className="mt-1">
            {`$${ok.usd.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} across the log, in stablecoin.`}
          </p>
        )}
        <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
          <OutLink href={spec.href} mono={false}>
            Open the raw log
          </OutLink>
          {spec.pageHref &&
            (spec.pageHref.startsWith('/') ? (
              <Link to={spec.pageHref} className={linkClass}>
                Its proof page
              </Link>
            ) : (
              <OutLink href={spec.pageHref} mono={false}>
                Its proof page
              </OutLink>
            ))}
        </p>
      </div>
    </li>
  )
}

/**
 * The line that says when the settlement logs were last read here, and how many answered.
 *
 * The count of logs answering is shown only once at least one has answered. Before that the line
 * stays neutral: the saved page is made with no backend to read, and it used to bake in
 * "0 of 6 answering", which a reader of the static page took for an outage.
 */
export function LogsReadLine({ readAt, answered, total }: { readAt: number | null; answered: number; total: number }) {
  return (
    <p className="text-[15px] leading-relaxed text-foreground/75">
      {readAt && answered > 0
        ? `Settlement logs last read at ${new Date(readAt).toLocaleTimeString('en-US')}, ${int(answered)} of ${int(total)} answering.`
        : 'Settlement logs: checking live sources.'}
    </p>
  )
}
