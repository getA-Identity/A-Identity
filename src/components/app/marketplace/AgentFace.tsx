import AgentAvatar from '../../AgentAvatar'
import { useGivenUp, useKya } from '../../../store/holders'
import type { RankedAgent } from './types'

type Shown = Pick<RankedAgent, 'id' | 'name' | 'category' | 'kya' | 'onchainAgentId' | 'logoUrl'>

/** An agent's picture with the small owl that says how it stands. */
export function AgentFace({ a, size, quiet = false }: { a: Shown; size: number; /** Only a warning is drawn, for a list where every agent proved its wallet. */ quiet?: boolean }) {
  const { verdict } = useKya(a)
  return <AgentAvatar seed={a.onchainAgentId || a.id} name={a.name} category={a.category} size={size} verdict={quiet && verdict === 'allow' ? undefined : verdict} src={a.logoUrl} />
}

/** The no in words, for a list that says nothing else about how its agents stand. */
export function DontPay({ a }: { a: Shown }) {
  return useKya(a).verdict === 'deny' ? <span className="block text-small font-semibold text-danger">Don't pay</span> : null
}

/** What that no means, in the words over a list, when one of the agents on it carries it. */
export function DontPayNote({ rows }: { rows: readonly Shown[] }) {
  return useGivenUp(rows)?.size ? <> "Don't pay" means that a wallet we gave up holds the agent now. Its old proof and its old record no longer speak for it.</> : null
}
