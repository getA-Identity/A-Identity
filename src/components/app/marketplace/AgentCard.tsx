import { Link } from 'react-router-dom'
import AgentAvatar from '../../AgentAvatar'
import { AgentState, FollowButton, PriceLine } from './AgentFacts'
import { ScoreLine } from './ScoreLine'
import type { MarketAgent } from './types'

/**
 * One agent as a block on the shelf, with only what a choice is made on: who it is, one sentence,
 * and where its reputation stands on the rail. Everything else is on its own page, which the whole
 * block opens (the link on the name is stretched over it). Everything on it is stored state;
 * nothing invents a number, a tier or a claim.
 */
export default function AgentCard({ a, matchReasons, onToggleFollow }: { a: MarketAgent; /** Why the search in your own words picked this agent, when it did. */ matchReasons?: string[]; onToggleFollow: (id: string) => void }) {
  return (
    <article className="rise block-hit group relative flex h-full flex-col rounded-t-panel bg-card px-6 pb-6 pt-6 hover:bg-row has-[h3_a:focus-visible]:ring-[3px] has-[h3_a:focus-visible]:ring-inset has-[h3_a:focus-visible]:ring-ring">
      <div className="flex items-start justify-between gap-3">
        <AgentAvatar seed={a.onchainAgentId || a.id} name={a.name} category={a.category} size={64} verdict={a.kya === 'verified' ? 'allow' : 'warn'} src={a.logoUrl} />
        <div className="flex flex-col items-end gap-1.5">
          <AgentState a={a} />
        </div>
      </div>
      <h3 className="mt-5 text-sub font-semibold">
        <Link to={`/app/marketplace/${a.id}`} title={a.name} className="block truncate underline-offset-4 outline-hidden after:absolute after:inset-0 after:rounded-t-panel group-hover:underline">
          {a.name}
        </Link>
      </h3>
      <p className="truncate text-small text-foreground/75">{a.category}</p>
      <p className="mt-3 line-clamp-2 min-h-[2.8em] text-body leading-[1.4] text-foreground/80">{a.description || 'No description yet.'}</p>
      {matchReasons && matchReasons.length > 0 && <p className="mt-2 text-small text-accent">Matches: {matchReasons.join(', ')}</p>}
      {/* The free room lands here, so the rails under it stand level across a row. */}
      <div className="min-h-5 flex-1" />
      <ScoreLine score={a.reputation ? a.reputation.score : null} />
      <div className="mt-5 flex flex-wrap items-center justify-between gap-x-3 gap-y-2.5">
        <PriceLine a={a} />
        <FollowButton a={a} onToggle={onToggleFollow} className="relative z-10" />
      </div>
    </article>
  )
}
