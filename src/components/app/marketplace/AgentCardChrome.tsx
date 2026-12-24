/**
 * Two small pieces the marketplace views share: the networks an agent is on, and
 * what it says it can do. They take props only and show stored state, nothing else.
 */
import { CHAIN_BY_ID, type ChainId } from '../../../lib/chains'
import { cn } from '../../../lib/utils'
import ChainLogo from '../ChainLogo'

/**
 * The networks an agent is on, as a row of round chain logos.
 *
 * A card used to name one chain and stop there, which stopped being the whole truth the
 * day an agent could hold a spend vault on a second network. This shows the real set and
 * NOTHING else: ids the registry does not know are dropped rather than drawn, the list is
 * never padded with a chain we merely support, and the overflow reads "+N more"
 * rather than hiding the count (same pattern as TagRow below).
 *
 * The wording stays at "networks", not "anchored" or "settling": the caller decides which
 * of those a chain in the list has earned, and the on-chain / queued badge next to this
 * row is what says whether an identity is broadcast yet.
 *
 * One chain is named; several are counted, and their names are in the title.
 */
export function ChainRow({ chains, max = 4, className }: { chains: string[]; /** How many logos fit before the rest is only counted. */ max?: number; className?: string }) {
  // De-duplicated defensively: the server already rolls the list up, and a repeated slug
  // would otherwise draw the same logo twice under a colliding React key.
  const known = [...new Set(chains)]
    .map((id) => (id in CHAIN_BY_ID ? CHAIN_BY_ID[id as ChainId] : undefined))
    .filter((c): c is (typeof CHAIN_BY_ID)[ChainId] => Boolean(c))
  if (known.length === 0) return null
  const head = known.slice(0, max)
  const rest = known.length - head.length
  const label = known.length === 1 ? known[0].shortName : rest > 0 ? `+${rest} more` : `${known.length} networks`
  return (
    <span className={cn('inline-flex items-center gap-2 text-small', className)} title={`Networks: ${known.map((c) => (c.testnet ? `${c.shortName} (test money)` : c.shortName)).join(', ')}`}>
      <span className="flex items-center gap-1">
        {head.map((c) => (
          <ChainLogo key={c.id} id={c.id} size={20} className="ring-1 ring-foreground/10" />
        ))}
      </span>
      {label}
    </span>
  )
}

/** What the agent says it can do. */
export function TagRow({ tags, max = 3, className }: { tags: string[]; /** Pass Infinity where there is room for the full list. */ max?: number; className?: string }) {
  if (tags.length === 0) return null
  const head = tags.slice(0, max)
  const rest = tags.length - head.length
  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)}>
      {head.map((t) => (
        <span key={t} className="rounded-full bg-foreground/[0.07] px-3 py-1 text-small text-foreground/80">
          {t}
        </span>
      ))}
      {rest > 0 && <span className="text-small text-foreground/75">+{rest} more</span>}
    </div>
  )
}
