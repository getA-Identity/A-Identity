/**
 * The numbers behind the skyline on /proof, one entry per mainnet we run on.
 *
 * Pure: it turns the two reads the page already makes (the settlement logs and the split by
 * network) into one count per network, with our own payments apart from everyone else's. A
 * network whose log did not answer has no count, never a zero.
 */
import { CHAINS, type ChainId } from '../../lib/chains'
import { SETTLEMENT_LOGS, type LogKey, type LogResults } from '../../lib/settlement-logs'
import { SPLIT_RAILS, type NetworkSplit } from '../../lib/settlement-networks'

/** The page of each network, so a block is a link before the rail index has answered. */
const PAGE: Partial<Record<ChainId, string>> = {
  'arc-mainnet': 'arc',
  stellar: 'stellar',
  algorand: 'algorand',
  base: 'base',
  rhchain: 'robinhood',
  arbitrum: 'arbitrum',
  celo: 'celo',
}

/** Networks that keep a log of their own. Every other one is counted from the split. */
const OWN_LOG: Partial<Record<ChainId, LogKey>> = { algorand: 'algorand', stellar: 'stellar', celo: 'celo' }

/** The order until every log has answered, so nothing jumps while the numbers arrive. */
const FIRST_ORDER: readonly ChainId[] = ['algorand', 'celo', 'arc-mainnet', 'stellar', 'rhchain', 'arbitrum', 'base']

export type Tower = {
  chain: ChainId
  name: string
  page: string | null
  /** wait: not read yet. none: asked, and the log gave no answer. */
  state: 'wait' | 'none' | 'ok'
  count: number
  /** Payments from wallets we do not control, or null when the log does not tell them apart. */
  external: number | null
  /** The log is full at this many rows, so the count is its newest rows and not all time. */
  cappedAt: number | null
  /** One of the logs behind this count did not answer, so there may be more. */
  partial: boolean
}

type Reads = { logs: LogResults; split: NetworkSplit | null; railsAsked: boolean; pages?: { slug: string; chains: string[] }[] | null }

export function towersOf({ logs, split, railsAsked, pages }: Reads): Tower[] {
  // Until one log has answered there is no telling a slow start from a log that is silent.
  const anyAnswer = split !== null || SETTLEMENT_LOGS.some((s) => logs[s.key]?.status === 'ok')
  const towers = CHAINS.filter((c) => c.status === 'live' && !c.testnet).map((c): Tower => {
    const base = {
      chain: c.id,
      name: c.name,
      page: pages?.find((p) => p.chains.includes(c.id))?.slug ?? PAGE[c.id] ?? null,
      count: 0,
      external: null,
      cappedAt: null,
      partial: false,
    }
    const own = OWN_LOG[c.id]
    if (own) {
      const r = logs[own]
      if (!r) return { ...base, state: 'wait' }
      if (r.status === 'failed') return { ...base, state: anyAnswer ? 'none' : 'wait' }
      const { count, internal, cappedAt } = r.read
      return { ...base, state: 'ok', count, external: internal === null ? null : count - internal, cappedAt }
    }
    if (!split) return { ...base, state: railsAsked && anyAnswer ? 'none' : 'wait' }
    const readable = SPLIT_RAILS.filter((rail) => split.logs[rail].readable)
    if (readable.length === 0) return { ...base, state: 'none' }
    const cells = split.rows.filter((r) => r.chain === c.id).flatMap((r) => readable.map((rail) => r.byRail[rail]))
    const internal = cells.reduce((n, cell) => n + (cell?.internal.count ?? 0), 0)
    const external = cells.reduce((n, cell) => n + (cell?.external.count ?? 0), 0)
    return { ...base, state: 'ok', count: internal + external, external, partial: readable.length < SPLIT_RAILS.length }
  })
  const at = (id: ChainId) => (FIRST_ORDER.includes(id) ? FIRST_ORDER.indexOf(id) : FIRST_ORDER.length)
  towers.sort((a, b) => at(a.chain) - at(b.chain))
  if (towers.some((t) => t.state === 'wait')) return towers
  return towers.sort((a, b) => (b.state === 'ok' ? b.count : -1) - (a.state === 'ok' ? a.count : -1))
}

/**
 * Where a count stands on the ruler, 0 to 1. Every step up is ten times as many, because on a
 * plain scale one payment beside two thousand would be a hairline. `top` is the busiest network.
 */
export const onRuler = (count: number, top: number) => (count <= 1 ? 0 : Math.log10(count) / Math.log10(Math.max(10, top)))

/** The marks of the ruler that fit under the busiest network. */
export const marksOf = (top: number) => [10, 100, 1000, 10_000, 100_000].filter((n) => n <= Math.max(10, top))
