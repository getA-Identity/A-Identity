/**
 * The SoW 3 section of /proof/stellar: three cards, one per deliverable, each with its status and
 * the links a reviewer opens to check it (SOW 3, section 6, "How to verify this in five minutes").
 *
 * Unlike the SoW 2 section above it, this one is not fetched. Its content is
 * src/lib/stellar-readiness.ts, the same file the checklist page renders, so the D3 card and the
 * checklist cannot disagree, and the section reads the same in the prerendered snapshot and with
 * the backend down. The cost is that a status changes with a release, not with the ledger; the
 * reviewed date under the heading says how old it is.
 */
import { Link } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import {
  LAST_REVIEWED,
  SOW3_DELIVERABLES,
  checklistComplete,
  readinessCounts,
  type ReadinessStatus,
} from '../../lib/stellar-readiness'
import { CaptionedLink, ReadinessChip } from './ReadinessParts'

export default function StellarSow3Evidence() {
  const counts = readinessCounts()
  // The external audit is the one item that stays open, so 14 of the 15 items can be done.
  const checklistItems = counts.items.total - 1
  const d3Status: ReadinessStatus = checklistComplete() ? 'done' : 'in-progress'

  return (
    <section className="rounded-3xl border border-border bg-card p-6 sm:p-8" aria-labelledby="sow3-evidence">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="sow3-evidence" className="scroll-mt-24 text-lg font-bold tracking-tight text-foreground">
            SoW 3 evidence
          </h2>
          <p className="mt-1 max-w-[70ch] text-sm leading-relaxed text-foreground/60">
            The three deliverables of the third Stellar sprint, each with its status on {LAST_REVIEWED} and the links
            that show it. Every link opens in a new tab without an account or a wallet. A status here is reviewed by
            hand with each release, not read from the ledger.
          </p>
        </div>
        <Link
          to="/stellar/readiness"
          className="inline-flex items-center gap-1.5 rounded-full border border-border px-4 py-2 text-xs font-semibold text-foreground/75 transition-colors hover:bg-foreground/[0.04]"
        >
          Open the readiness checklist <ArrowUpRight size={13} className="shrink-0" />
        </Link>
      </div>

      <div className="mt-6 grid gap-px overflow-hidden rounded-2xl border border-border bg-border lg:grid-cols-3">
        {SOW3_DELIVERABLES.map((d) => {
          const isD3 = d.id === 'D3'
          return (
            <div key={d.id} className="bg-background p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h3 className="min-w-0 flex-1 text-sm font-semibold text-foreground">
                  <span className="font-mono text-foreground/50">{d.id}</span> {d.title}
                </h3>
                <ReadinessChip status={isD3 ? d3Status : d.status} />
              </div>
              <p className="mt-2 text-xs leading-relaxed text-foreground/65">{d.caption}</p>
              {isD3 && (
                <p className="mt-2 text-xs leading-relaxed text-foreground/65">
                  Today: {counts.items.done} of {checklistItems} items done, counted from the checklist itself. By
                  result: {counts.results.done} of {counts.results.total} done, {counts.results.inProgress} in
                  progress, {counts.results.open} open.
                </p>
              )}
              <div className="mt-3 flex flex-col gap-2">
                {d.links.map((link) =>
                  isD3 ? (
                    // The checklist is a page of this site, so it opens in place like the button above.
                    <div key={link.href}>
                      <Link
                        to="/stellar/readiness"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline"
                      >
                        {link.label} <ArrowUpRight size={12} className="shrink-0" />
                      </Link>
                      <p className="mt-0.5 text-xs leading-relaxed text-foreground/60">{link.caption}</p>
                    </div>
                  ) : (
                    <CaptionedLink key={link.href} link={link} />
                  ),
                )}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
