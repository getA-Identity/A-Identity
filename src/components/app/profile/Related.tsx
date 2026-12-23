import { Link } from 'react-router-dom'
import AgentAvatar from '../../AgentAvatar'
import { DisplayHeading } from '../../ui/display'
import type { MarketAgent } from './types'

/**
 * Other verified agents from the same list, closest first (AgentProfile ranks them). Rows that
 * stand still, so each one can be read and pressed.
 */
export default function Related({ related }: { related: MarketAgent[] }) {
  if (related.length === 0) return null
  return (
    <section>
      <DisplayHeading size="sub" as="h2">
        More agents
      </DisplayHeading>
      <ul className="mt-4 grid border-t border-foreground/15 md:grid-cols-2 md:gap-x-10">
        {related.map((r) => (
          <li key={r.id} className="min-w-0 border-b border-foreground/15">
            <Link to={`/app/marketplace/${r.id}`} className="flex items-center gap-4 rounded-lg py-3.5 transition-colors duration-150 hover:bg-foreground/[0.04] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
              <AgentAvatar seed={r.onchainAgentId || r.id} category={r.category} size={44} verdict={r.kya === 'verified' ? 'allow' : 'warn'} src={r.logoUrl} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[17px] font-medium">{r.name}</span>
                <span className="block truncate text-[15px] text-foreground/75">{r.category}</span>
              </span>
              <span className="shrink-0 text-right text-[15px] tabular-nums">
                <span className="block">{r.feedback?.avg != null ? `${r.feedback.avg.toFixed(1)} of 10 (${r.feedback.count})` : 'No ratings'}</span>
                <span className="block text-foreground/75">{r.soldCount ?? 0} sold</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
