import { Link } from 'react-router-dom'
import { Rolling } from '../../site/Rail'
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
        <h2 id="top-agents" className="text-title font-semibold">
          Top of the ranking
        </h2>
        <button type="button" onClick={onMore} className="inline-flex min-h-11 cursor-pointer items-center text-small font-medium text-accent underline-offset-4 hover:underline">
          See the whole ranking
        </button>
      </div>
      {/* Two and two on a phone: four short blocks, not four screens. */}
      <div className="relative mt-4">
      <Rolling className="rail-bleed absolute bottom-5 z-0" />
      <ul className="shelf grid-cols-2 @3xl:grid-cols-4">
        {list.map((r) => (
          <li key={r.id}>
            <Link
              to={`/app/marketplace/${r.id}`}
              className="rise block-hit tone tone-ink flex h-full flex-col rounded-t-panel px-4 pb-5 pt-5 hover:bg-row focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring sm:px-6 sm:pb-6 sm:pt-6"
            >
              <span className="flex items-start justify-between gap-2">
                <AgentAvatar seed={r.onchainAgentId || r.id} name={r.name} category={r.category} size={64} verdict={r.kya === 'verified' ? undefined : 'warn'} src={r.logoUrl} />
                <span className="text-section font-semibold">
                  <span className="sr-only">Place </span>
                  {r.rank}
                </span>
              </span>
              <span className="mt-4 block truncate text-sub font-semibold">{r.name}</span>
              <span className="block truncate text-small text-foreground/80">{r.category}</span>
              <span className="mt-3 block text-small leading-snug text-foreground/85">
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
      </div>
    </section>
  )
}
