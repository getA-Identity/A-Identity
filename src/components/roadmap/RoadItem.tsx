import { Link } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import ChainLogo from '../app/ChainLogo'
import { CHAIN_BY_ID, type Chain } from '../../lib/chains'
import { resolveEvidence, trackMeta, type RoadmapItem, type RoadmapLink } from '../../lib/roadmap'
import { Fold } from '../site/Fold'

/**
 * One item as one line. The line carries the title and, only where the data has one, a date: the
 * day it landed or the day it is due. It opens to the text, the chains and the places to check.
 */
export function RoadItem({ item }: { item: RoadmapItem }) {
  const chains = (item.chains ?? []).map((id) => CHAIN_BY_ID[id]).filter(Boolean)
  const when =
    item.status === 'shipped' && item.date ? <time dateTime={item.date}>{item.date}</time>
    : item.status === 'committed' && item.due ? <>Due <time dateTime={item.due}>{item.due}</time></>
    : null
  return (
    <Fold
      id={item.id}
      size="sm"
      className="last:border-b-0"
      title={
        <>
          {item.title}
          {when && <span className="mt-0.5 block text-[15px] font-normal tabular-nums text-foreground/70 sm:hidden">{when}</span>}
        </>
      }
      aside={when && <span className="hidden tabular-nums sm:inline">{when}</span>}
    >
      <p>{item.summary}</p>
      {item.details && <p className="mt-3">{item.details}</p>}
      <p className="mt-3 text-[15px] text-foreground/70">{trackMeta(item.track).label}</p>
      {chains.length > 0 && <ChainList chains={chains} label="Chains" className="mt-3" />}
      {item.evidence && item.evidence.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-x-5">
          <span className="text-[15px] text-foreground/70">Check it:</span>
          {item.evidence.map((ev) => (
            <EvidenceLink key={`${ev.href}:${ev.label}`} link={ev} />
          ))}
        </div>
      )}
    </Fold>
  )
}

/** A route goes through the router; an API answer, a docs page or a repository file opens in a
 *  new tab and says so with the arrow, because leaving the site should never be a surprise. */
export function EvidenceLink({ link }: { link: RoadmapLink }) {
  const { href, kind } = resolveEvidence(link.href)
  const cls = 'inline-flex min-h-11 items-center gap-1 rounded text-base font-medium text-foreground underline decoration-foreground/35 underline-offset-4 hover:decoration-current focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring'
  if (kind === 'route')
    return (
      <Link to={href} className={cls}>
        {link.label}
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
        <li key={c.id} className="inline-flex items-center gap-2 text-[15px] text-foreground/80">
          <ChainLogo id={c.id} size={22} />
          {c.shortName}
        </li>
      ))}
    </ul>
  )
}
