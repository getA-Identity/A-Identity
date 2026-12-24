import { Link } from 'react-router-dom'
import { ArrowUpRight, ChevronDown } from 'lucide-react'
import ChainLogo from '../app/ChainLogo'
import { CHAIN_BY_ID, type Chain } from '../../lib/chains'
import { resolveEvidence, trackMeta, type RoadmapItem, type RoadmapLink } from '../../lib/roadmap'
import { Named } from '../company/Named'
import { Fold } from '../site/Fold'
import { networkName, plainLinks } from './roadmap-ui'

/**
 * One item as one line. The line carries the title and, only where the data has one, a date: the
 * day it happened or the day it is due. It opens to one or two plain sentences, the networks and the
 * pages where a visitor can see it. The exact text with all its evidence opens under that.
 */
export function RoadItem({ item }: { item: RoadmapItem }) {
  const chains = (item.chains ?? []).map((id) => CHAIN_BY_ID[id]).filter(Boolean)
  const links = plainLinks(item)
  const when =
    item.status === 'shipped' && item.date ? <time dateTime={item.date}>{item.date}</time>
    : item.status === 'committed' && item.due ? <>Was due <time dateTime={item.due}>{item.due}</time></>
    : null
  return (
    <Fold
      id={item.id}
      size="sm"
      className="last:border-b-0"
      title={
        <>
          <Named text={item.plain.title} />
          {when && <span className="mt-0.5 block text-small font-normal tabular-nums text-foreground/70 sm:hidden">{when}</span>}
        </>
      }
      aside={when && <span className="hidden tabular-nums sm:inline">{when}</span>}
    >
      <p>
        <Named text={item.plain.text} />
      </p>
      {chains.length > 0 && <ChainList chains={chains} label="Networks" className="mt-4" />}
      {links.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-x-5">
          {links.map((l) => (
            <EvidenceLink key={l.href} link={l} />
          ))}
        </div>
      )}
      <Exact item={item} />
    </Fold>
  )
}

/** The exact wording, as it stands in ROADMAP.md, with every place to check it. It is a quiet line of
 *  its own and not a Fold: a Fold inside a Fold would show the outer one's sign. */
function Exact({ item }: { item: RoadmapItem }) {
  return (
    <details className="group/exact mt-2">
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded text-small font-medium text-foreground/75 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        For developers
        <ChevronDown size={16} aria-hidden="true" className="transition-[rotate] duration-200 group-open/exact:rotate-180 motion-reduce:transition-none" />
      </summary>
      <div data-dev className="mt-1 rounded-card bg-row p-5 text-small">
        <p className="font-medium text-foreground">{item.title}</p>
        <p className="mt-2">{item.summary}</p>
        {item.details && <p className="mt-2">{item.details}</p>}
        <p className="mt-2 text-foreground/75">{trackMeta(item.track).label}</p>
        {item.evidence && item.evidence.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-x-5">
            {item.evidence.map((ev) => (
              <EvidenceLink key={`${ev.href}:${ev.label}`} link={ev} />
            ))}
          </div>
        )}
      </div>
    </details>
  )
}

/** A route goes through the router; an API answer, a docs page or a repository file opens in a
 *  new tab and says so with the arrow, because leaving the site should never be a surprise. */
export function EvidenceLink({ link }: { link: RoadmapLink }) {
  const { href, kind } = resolveEvidence(link.href)
  const cls = 'inline-flex min-h-11 items-center gap-1 rounded text-small font-medium text-foreground underline decoration-foreground/35 underline-offset-4 hover:decoration-current focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring'
  if (kind === 'route')
    return (
      <Link to={href} className={cls}>
        <Named text={link.label} />
      </Link>
    )
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>
      {link.label}
      <ArrowUpRight size={15} aria-hidden="true" className="shrink-0" />
    </a>
  )
}

export function ChainList({ chains, label, className }: { chains: readonly Chain[]; label: string; className?: string }) {
  return (
    <ul aria-label={label} className={`flex flex-wrap items-center gap-x-5 gap-y-2 ${className ?? ''}`}>
      {chains.map((c) => (
        <li key={c.id} className="inline-flex items-center gap-2 text-small text-foreground/80">
          <ChainLogo id={c.id} size={22} />
          <span>
            <Named text={networkName(c)} />
          </span>
        </li>
      ))}
    </ul>
  )
}
