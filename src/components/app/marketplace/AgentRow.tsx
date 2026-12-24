import { Link } from 'react-router-dom'
import { ChevronDown, ExternalLink } from 'lucide-react'
import AgentAvatar from '../../AgentAvatar'
import { Button } from '../../ui/button'
import { Tag } from '../../site/Tag'
import { plainActivity } from '../profile/activity'
import { AgentFacts, AgentState, FollowButton, PriceLine } from './AgentFacts'
import { TagRow } from './AgentCardChrome'
import type { MarketAgent } from './types'

/**
 * One agent as a row of the list: the same facts as the card, all of what it says it can do, and
 * two things only the list has, its activity and the button that writes a queued agent to Arc.
 */
export default function AgentRow({
  a,
  matchReasons,
  onToggleFollow,
  onAnchor,
  anchoring,
  anchorNote,
}: {
  a: MarketAgent
  /** Present when the search in your own words picked this agent, even with no reason given. */
  matchReasons?: string[]
  onToggleFollow: (id: string) => void
  onAnchor: (id: string) => void
  anchoring: boolean
  anchorNote?: string
}) {
  const to = `/app/marketplace/${a.id}`
  return (
    <li className="grid gap-x-8 gap-y-5 py-6 @3xl:grid-cols-[minmax(0,1fr)_280px]">
      <div className="min-w-0">
        <div className="flex items-start gap-4">
          <AgentAvatar seed={a.onchainAgentId || a.id} name={a.name} category={a.category} size={64} verdict={a.kya === 'verified' ? 'allow' : 'warn'} src={a.logoUrl} />
          <div className="min-w-0 flex-1">
            <h3 className="text-sub font-semibold">
              <Link to={to} className="block truncate underline-offset-4 hover:underline">
                {a.name}
              </Link>
            </h3>
            <p className="text-small text-foreground/75">{a.category}</p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <AgentState a={a} />
          {a.onchain === 'registered' ? (
            a.onchainExplorer ? (
              <a href={a.onchainExplorer} target="_blank" rel="noopener noreferrer" className="group/link -my-2 inline-flex py-2">
                <Tag tone="accent" className="gap-1.5 group-hover/link:underline">
                  Public ID {a.onchainAgentId ?? ''} <ExternalLink size={16} aria-hidden="true" />
                </Tag>
              </a>
            ) : (
              <Tag tone="accent">Public ID {a.onchainAgentId ?? ''}</Tag>
            )
          ) : (
            <Tag tone="careful">No public ID yet</Tag>
          )}
        </div>
        <p className="mt-3 max-w-[60ch] text-body text-foreground/80">{a.description || 'No description yet.'}</p>
        {matchReasons && <p className="mt-2 text-small leading-snug text-accent">Matches: {matchReasons.join(', ') || 'your words'}</p>}
        <TagRow tags={a.capabilities} max={Number.POSITIVE_INFINITY} className="mt-3" />
        <details className="group/act mt-2 text-small">
          <summary className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 font-medium underline-offset-4 hover:underline">
            Activity ({a.activity.length})
            <ChevronDown size={17} aria-hidden="true" className="transition-transform duration-200 group-open/act:rotate-180 motion-reduce:transition-none" />
          </summary>
          <ul className="flex max-h-60 flex-col gap-2.5 overflow-y-auto pb-1 pr-2">
            {a.activity.map((ev, i) => (
              <li key={i} className="break-words leading-snug text-foreground/80">
                {plainActivity(ev.text)} <span className="whitespace-nowrap text-foreground/75">{new Date(ev.at).toLocaleString()}</span>
              </li>
            ))}
          </ul>
        </details>
      </div>

      <div className="flex flex-col">
        <PriceLine a={a} />
        <AgentFacts a={a} className="mt-2" />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button asChild variant="inverse">
            <Link to={to}>See the profile</Link>
          </Button>
          <FollowButton a={a} onToggle={onToggleFollow} />
        </div>
        {a.onchain !== 'registered' && (
          <div className="mt-2">
            <Button type="button" variant="outline" onClick={() => onAnchor(a.id)} disabled={anchoring}>
              {anchoring ? 'Writing its public ID...' : 'Write its public ID on Arc'}
            </Button>
            <p role="status" className="mt-2 text-small leading-snug text-warn empty:hidden">{anchorNote}</p>
          </div>
        )}
      </div>
    </li>
  )
}
