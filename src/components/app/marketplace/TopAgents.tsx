import { Link } from 'react-router-dom'
import AgentAvatar from '../../AgentAvatar'
import { Stars } from './Stars'
import type { RankedAgent } from './types'

/**
 * The first few agents of the ranking, standing on the shelf. They are plain rows of the same
 * ranking the Ranking view shows; there is no place here that anybody can buy, and with no
 * ranking there is no shelf.
 */
const SHOWN = 4

export default function TopAgents({ rows, onMore }: { rows: readonly RankedAgent[]; onMore: () => void }) {
  if (rows.length === 0) return null
  const list = rows.slice(0, SHOWN)
  return (
    <section aria-labelledby="top-agents">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 id="top-agents" className="text-[clamp(1.375rem,1.2rem+0.7vw,1.75rem)] font-semibold leading-tight tracking-[-0.026em]">
          Top of the ranking
        </h2>
        <button type="button" onClick={onMore} className="inline-flex min-h-11 cursor-pointer items-center text-[15px] font-medium text-accent underline-offset-4 hover:underline dark:text-[#b79cff]">
          See the whole ranking
        </button>
      </div>
      {/* Two and two on a phone: four short blocks, not four screens. */}
      <ul className="shelf mt-4 grid-cols-2 gap-x-3 @xl:gap-x-5 @3xl:grid-cols-4" style={{ rowGap: 48 }}>
        {list.map((r) => (
          <li key={r.id}>
            <Link
              to={`/app/marketplace/${r.id}`}
              className="flex h-full flex-col rounded-t-[24px] bg-ink px-4 pb-5 pt-4 text-cream transition-colors duration-150 hover:bg-[#213549] focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring sm:px-5 sm:pb-6 sm:pt-5"
            >
              <span className="flex items-start justify-between gap-2">
                <AgentAvatar seed={r.onchainAgentId || r.id} category={r.category} size={56} verdict={r.kya === 'verified' ? undefined : 'warn'} src={r.logoUrl} />
                <span className="text-[28px] font-semibold leading-none tracking-[-0.04em]">
                  <span className="sr-only">Place </span>
                  {r.rank}
                </span>
              </span>
              <span className="mt-4 block truncate text-[19px] font-semibold leading-snug tracking-[-0.018em]">{r.name}</span>
              <span className="block truncate text-[15px] text-cream/80">{r.category}</span>
              <span className="mt-3 block text-[15px] leading-snug text-cream/85">
                <span className="block">
                  {r.tasksDone} paid job{r.tasksDone === 1 ? '' : 's'} done
                </span>
                <span className="block">Reputation {r.reputation.score}</span>
                <Stars avg={r.feedback.avg} count={r.feedback.count} size={13} className="max-w-full" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
