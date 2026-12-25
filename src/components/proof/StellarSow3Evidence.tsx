/**
 * The third-sprint floor of /proof/stellar: the three deliverables of SoW 3, one card each, with
 * its status, what is true on the reviewed day (and what is not delivered yet), and, in the part
 * for developers, the links a reviewer opens to check it.
 *
 * Unlike the SoW 2 evidence in the page's part for developers, this floor is not fetched. Its
 * content is lib/stellar-readiness.ts, the same file the checklist page renders, so the D3 card
 * and the checklist cannot disagree, and the floor reads the same in the saved page and with
 * our service down. The cost is that a status changes with a release and not with the ledger;
 * the floor says so, with the day the statuses were set.
 */
import { Link } from 'react-router-dom'
import { LAST_REVIEWED, SOW3_DELIVERABLES, checklistComplete, readinessCounts, sitePath, type ReadinessStatus, type Sow3Deliverable } from '../../lib/stellar-readiness'
import { SOW3_BLOCK, d3Words, linksWord, sow3Lede } from '../../lib/stellar-readiness-words'
import { nth, type Tone } from '../site/Band'
import { Fold } from '../site/Fold'
import { Button } from '../ui/button'
import { CaptionedLink, StatusTag } from './ReadinessParts'
import { OutLink, Stop, linkClass } from './parts'

function Deliverable({ d, at, status, counted }: { d: Sow3Deliverable; at: number; status: ReadinessStatus; counted?: string }) {
  return (
    <li className="rise grid gap-x-6 gap-y-2 rounded-card bg-card p-6 text-body text-card-foreground sm:grid-cols-[3rem_minmax(0,1fr)]" style={nth(at)}>
      <span className="text-title font-semibold text-accent">{d.id}</span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <h3 className="min-w-0 flex-1 basis-[14rem] font-semibold">{d.title}</h3>
          <StatusTag status={status} />
        </div>
        <p className="mt-2 text-card-foreground/80 [overflow-wrap:anywhere]">{d.caption}</p>
        {counted && <p className="mt-2 text-card-foreground/80">{counted}</p>}
        {counted ? (
          // These links stand in the open. The checklist is a page of this site, so it opens in
          // place; a link that leaves the site (the spend record is a file in the repository)
          // keeps its whole address and opens as an outside link.
          d.links.map((link) => {
            const to = sitePath(link.href)
            return (
              <div key={link.href} className="mt-2 text-small">
                {to ? (
                  <Link to={to} className={`${linkClass} inline-flex min-h-11 items-center`}>
                    {link.label}
                  </Link>
                ) : (
                  <OutLink href={link.href} mono={false} className="inline-flex min-h-11 items-center">
                    {link.label}
                  </OutLink>
                )}
                <p className="text-card-foreground/80">{link.caption}</p>
              </div>
            )
          })
        ) : (
          <div data-dev className="mt-3">
            <Fold size="sm" title={SOW3_BLOCK.devTitle} aside={linksWord(d.links.length)} className="border-b-0 border-t [&>div]:max-w-none [&>div]:pr-0">
              <div className="grid gap-4">
                {d.links.map((link) => (
                  <CaptionedLink key={link.href} link={link} />
                ))}
              </div>
            </Fold>
          </div>
        )}
      </div>
    </li>
  )
}

export default function StellarSow3Evidence({ tone = 'cream' }: { tone?: Tone }) {
  const counts = readinessCounts()
  // D3 has no status of its own: it is done when every item but the external audit is.
  const d3Status: ReadinessStatus = checklistComplete() ? 'done' : 'in-progress'

  return (
    <Stop
      id={SOW3_BLOCK.id}
      tone={tone}
      title={SOW3_BLOCK.title}
      text={
        <>
          <p data-names className="font-medium text-foreground">
            {SOW3_BLOCK.name}
          </p>
          <p>{sow3Lede(LAST_REVIEWED)}</p>
          <p>{SOW3_BLOCK.links}</p>
        </>
      }
      aside={
        <Button asChild variant="secondary">
          <Link to={SOW3_BLOCK.open.to}>{SOW3_BLOCK.open.label}</Link>
        </Button>
      }
    >
      <ul aria-label={SOW3_BLOCK.name} className="grid gap-[var(--gap)]">
        {SOW3_DELIVERABLES.map((d, at) => (
          <Deliverable key={d.id} d={d} at={at} status={d.id === 'D3' ? d3Status : d.status} counted={d.id === 'D3' ? d3Words(counts) : undefined} />
        ))}
      </ul>
    </Stop>
  )
}
