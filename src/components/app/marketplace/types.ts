/**
 * Module-scope types, consts, and pure helpers of the marketplace screen,
 * moved verbatim from Marketplace.tsx and shared with the marketplace/
 * components. Must preserve the exact shapes and values: the SORT_KEYS order
 * drives the sort dropdown, the saved-search revival defaults keep older
 * localStorage presets alive, and fmtUsd/cheapestService feed the price line.
 *
 * MarketAgent here is the roster's own shape; a deliberately diverged twin
 * lives in src/components/app/profile/types.ts (that one makes `chain`
 * optional, lifts `positivePct` out of `feedbackBreakdown`, and adds
 * `registration`). The two screens read different slices of the same payload;
 * do not try to unify them.
 */

export type Service = { name: string; priceUsd: number; unit: string }

export type MarketAgent = {
  id: string
  name: string
  logoUrl?: string
  description: string
  category: string
  capabilities: string[]
  /** The chain this agent's identity and payable wallet live on. Stays the primary one:
   *  the wallet line and every settlement claim are about THIS chain. */
  chain: string
  /**
   * Every network the agent is really registered on, identity chain first, as registry
   * chain slugs. The backend rolls it up from the agent's identity chain plus the chains
   * we have deployed its spend vaults on (see agentChainIds in mcp/src/marketplace/marketplace.ts),
   * so it is never padded with a chain we merely support.
   *
   * Optional so a payload that has not started sending it degrades to the single `chain`
   * instead of emptying the card. Absent means "we were not told", not "one chain".
   */
  chains?: string[]
  kya: string
  onchain: string
  onchainTx?: string
  onchainExplorer?: string
  onchainAgentId?: string
  reputation?: { score: number; breakdown: { settlement: number; validation: number; tenure: number } }
  walletAddress: string | null
  followers: number
  followedByViewer: boolean
  activity: { at: string; text: string }[]
  createdAt: string
  // Commerce fields (all real backend state; optional so an older payload degrades
  // to the plain card instead of crashing the roster).
  services?: Service[]
  priceFromUsd?: number | null
  soldCount?: number
  feedback?: { avg: number | null; count: number }
  feedbackBreakdown?: { positive: number; neutral: number; negative: number; positivePct: number | null }
  online?: boolean
  payments?: string[]
  cardStyle?: number | null
}

/** One row of GET /api/marketplace/leaderboard, in the server's own order. */
export type RankedAgent = {
  id: string
  name: string
  logoUrl?: string
  category: string
  kya: string
  onchainAgentId?: string
  reputation: { score: number }
  feedback: { avg: number | null; count: number }
  followers: number
  tasksDone: number
  rankScore: number
  rank: number
}

/**
 * Whom the marketplace shows first: an agent with at least one finished paid job, or a score of 300
 * or more. Most registered agents are tries that never worked, and a list full of them says nothing
 * about the few that did. Nobody is dropped: every view counts the rest and has a button for them.
 */
export const RECORD_SCORE = 300
export const hasRecord = (score: number | null | undefined, paidJobs: number | null | undefined) => (paidJobs ?? 0) > 0 || (score ?? 0) >= RECORD_SCORE

export type SortKey = 'default' | 'reputation' | 'followers' | 'newest' | 'rating' | 'price' | 'selling'
export const SORT_KEYS: SortKey[] = ['default', 'reputation', 'followers', 'newest', 'rating', 'price', 'selling']
export const SORT_LABELS: Record<SortKey, string> = {
  default: 'Default',
  reputation: 'Highest score',
  followers: 'Most followed',
  newest: 'Newest',
  rating: 'Highest rating',
  price: 'Lowest price',
  selling: 'Best selling',
}

export type PayFilter = 'all' | 'escrow' | 'x402'
/** How a worker is paid, in words. The keys are the server's and stay as they are. */
export const PAY_LABELS = { escrow: 'when you approve', x402: 'for each request' } as const

/** A saved toolbar preset. Older entries (query/sort/showAll/view only) are
 *  revived with defaults for the newer filter fields, so nothing saved before
 *  this redesign is lost or crashes the parse. */
export type SavedSearch = {
  name: string
  query: string
  sort: SortKey
  showAll: boolean
  view: 'list' | 'grid'
  cats: string[]
  online: boolean
  pay: PayFilter
  chain: string
}

export function reviveSavedSearches(raw: string | null): SavedSearch[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object')
      .filter((x) => typeof x.name === 'string')
      .map((x) => ({
        name: x.name as string,
        query: typeof x.query === 'string' ? x.query : '',
        sort: SORT_KEYS.includes(x.sort as SortKey) ? (x.sort as SortKey) : 'default',
        showAll: Boolean(x.showAll),
        view: x.view === 'grid' ? 'grid' : 'list',
        cats: Array.isArray(x.cats) ? (x.cats as unknown[]).filter((c): c is string => typeof c === 'string') : [],
        online: Boolean(x.online),
        pay: x.pay === 'escrow' || x.pay === 'x402' ? x.pay : 'all',
        chain: typeof x.chain === 'string' ? x.chain : 'all',
      }))
  } catch {
    return []
  }
}

export const fmtUsd = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })

/** The cheapest listed service, for the "from $X per unit" line. Falls back to the
 *  server's priceFromUsd (without a unit) if the services array is ever absent.
 *
 *  Takes only the two price fields, not a whole MarketAgent, so the agent profile
 *  can reuse it: that screen's deliberately diverged twin of MarketAgent carries
 *  the identical `services` and `priceFromUsd` shapes but makes `chain` optional. */
export function cheapestService(
  a: Pick<MarketAgent, 'services' | 'priceFromUsd'>,
): { priceUsd: number; unit: string } | null {
  if (a.services && a.services.length > 0) {
    const s = a.services.reduce((min, sv) => (sv.priceUsd < min.priceUsd ? sv : min))
    return { priceUsd: s.priceUsd, unit: s.unit.replace(/^per\s+/i, '').trim() }
  }
  if (typeof a.priceFromUsd === 'number') return { priceUsd: a.priceFromUsd, unit: '' }
  return null
}
