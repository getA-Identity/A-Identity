import { Link } from 'react-router-dom'
import AgentAvatar from '../../AgentAvatar'
import { AgentFacts, AgentState, FollowButton, PriceLine } from './AgentFacts'
import type { MarketAgent } from './types'

/**
 * One agent as a block on the shelf. The whole block opens the profile (the link on the name is
 * stretched over it), and following is the one other thing you can do from here. Everything on
 * it is stored state; nothing invents a number, a tier or a claim.
 */
export default function AgentCard({ a, matchReasons, onToggleFollow }: { a: MarketAgent; /** Why the search in your own words picked this agent, when it did. */ matchReasons?: string[]; onToggleFollow: (id: string) => void }) {
  const tags = a.capabilities.slice(0, 3)
  const more = a.capabilities.length - tags.length
  return (
    <article className="group relative flex h-full flex-col rounded-t-[26px] bg-card px-5 pb-5 pt-5 transition-colors duration-150 has-[h3_a:focus-visible]:ring-[3px] has-[h3_a:focus-visible]:ring-inset has-[h3_a:focus-visible]:ring-ring sm:px-6 sm:pb-6 sm:pt-6">
      <div className="flex items-start justify-between gap-3">
        <AgentAvatar seed={a.onchainAgentId || a.id} category={a.category} size={64} verdict={a.kya === 'verified' ? 'allow' : 'warn'} src={a.logoUrl} />
        <div className="flex flex-col items-end gap-1.5">
          <AgentState a={a} />
        </div>
      </div>
      <h3 className="mt-4 text-[21px] font-semibold leading-snug tracking-[-0.02em]">
        <Link to={`/app/marketplace/${a.id}`} className="block truncate underline-offset-4 outline-hidden after:absolute after:inset-0 after:rounded-t-[26px] group-hover:underline">
          {a.name}
        </Link>
      </h3>
      <p className="truncate text-[15px] text-foreground/75">{a.category}</p>
      <p className="mt-2.5 line-clamp-3 text-base leading-snug text-foreground/80">{a.description || 'No description yet.'}</p>
      {tags.length > 0 && (
        <p className="mt-2.5 text-[15px] leading-snug text-foreground/75">
          <span className="sr-only">It can do: </span>
          {tags.join(', ')}
          {more > 0 && ` and ${more} more`}
        </p>
      )}
      {matchReasons && matchReasons.length > 0 && <p className="mt-2.5 text-[15px] leading-snug text-accent dark:text-[#b79cff]">Matches: {matchReasons.join(', ')}</p>}
      {/* The free room lands here, so the lines under it stand level across a row. */}
      <div className="min-h-4 flex-1" />
      <AgentFacts a={a} className="border-t border-foreground/15 pt-2.5" />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2.5">
        <PriceLine a={a} />
        <FollowButton a={a} onToggle={onToggleFollow} className="relative z-10" />
      </div>
    </article>
  )
}
