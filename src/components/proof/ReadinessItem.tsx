/**
 * One item of the readiness checklist. On top, for everybody: its number and name, its status,
 * the one line that says what "ready" means, and how many of its results are done. Under that,
 * in the part for developers: every result the plan names, with its own status, its links and
 * what is still missing or not shown.
 *
 * Nothing is written here. The rows are lib/stellar-readiness.ts, and the item's status and
 * its count are worked out from them.
 */
import { itemStatus, type ReadinessItem as Item, type ReadinessResult } from '../../lib/stellar-readiness'
import { READINESS_PAGE, evidenceHeading, resultCounts, resultsWord } from '../../lib/stellar-readiness-words'
import { Fold } from '../site/Fold'
import { CaptionedLink, Progress, StatusTag } from './ReadinessParts'

/** One result: a report or the proof page links to it by its id, and the page opens the line around it. */
function ResultRow({ result }: { result: ReadinessResult }) {
  return (
    <li id={result.id} className="border-b border-border py-5 last:border-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <h4 className="min-w-0 flex-1 basis-[16rem] text-body font-medium leading-snug text-foreground [overflow-wrap:anywhere]">{result.title}</h4>
        <StatusTag status={result.status} />
      </div>
      {result.evidence.length > 0 && (
        <div className="mt-4">
          <p className="text-small font-medium text-foreground">{evidenceHeading(result.status)}</p>
          <div className="mt-2 grid gap-3">
            {result.evidence.map((link) => (
              <CaptionedLink key={link.href + link.label} link={link} />
            ))}
          </div>
        </div>
      )}
      <p className="mt-4 text-small leading-relaxed [overflow-wrap:anywhere]">{result.note}</p>
    </li>
  )
}

export default function ReadinessItem({ item, open }: { item: Item; /** The part for developers stands open: for the one item whose row is its plan. */ open?: boolean }) {
  const heading = `${item.id}-title`
  return (
    <article id={item.id} aria-labelledby={heading} className="rise border-b border-border pt-8 first:pt-0">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <h3 id={heading} className="flex min-w-0 flex-1 items-baseline gap-3 text-sub font-semibold">
          <span className="shrink-0 tabular-nums text-foreground/60">{item.n}</span>
          <span className="min-w-0">{item.title}</span>
        </h3>
        <StatusTag status={itemStatus(item)} className="mt-0.5" />
      </div>
      <p className="mt-3 max-w-[68ch] text-body text-foreground/80">{item.description}</p>
      <Progress counts={resultCounts(item)} className="mt-5" />
      <div data-dev className="mt-3">
        <Fold size="sm" open={open} title={READINESS_PAGE.devTitle} aside={resultsWord(item.results.length)} className="border-b-0 [&>div]:max-w-none [&>div]:pr-0">
          <ul className="border-t border-border">
            {item.results.map((r) => (
              <ResultRow key={r.id} result={r} />
            ))}
          </ul>
        </Fold>
      </div>
    </article>
  )
}
