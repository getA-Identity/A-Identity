import { useSelectedAgent } from '../../store/agent'
import { ChevronDown } from 'lucide-react'
import { cn } from '../../lib/utils'

/**
 * Which agent the money screens are about. One choice, shared by all of them.
 *
 * An account with one agent has nothing to choose, so it shows nothing. The control is the
 * browser's own select, which every phone and every screen reader already knows how to open. Its arrow
 * is drawn here, because the page's is dark ink and this one stands on ink and violet heads too.
 */
export default function AgentSelect({
  agents,
  className,
  inline,
}: {
  agents: { id: string; name: string }[]
  className?: string
  inline?: boolean
}) {
  const agentId = useSelectedAgent((s) => s.agentId)
  const setAgentId = useSelectedAgent((s) => s.setAgentId)

  if (agents.length < 2) return null

  return (
    <div className={cn(inline ? 'inline-flex max-w-full' : 'flex', 'items-center gap-3 text-small', className)}>
      <label htmlFor="agent-select" className="text-small font-medium">
        Agent
      </label>
      <div className="relative min-w-0">
        <select
          id="agent-select"
          value={agentId}
          onChange={(e) => setAgentId(e.target.value)}
          style={{ backgroundImage: 'none' }}
          className="min-h-11 w-full min-w-[200px] max-w-[320px] cursor-pointer appearance-none truncate rounded-full bg-card py-2 pl-5 pr-11 text-body text-card-foreground transition-colors duration-150 hover:bg-foreground/[0.07]"
        >
          {agents.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
        <ChevronDown size={18} aria-hidden="true" className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-card-foreground" />
      </div>
    </div>
  )
}
