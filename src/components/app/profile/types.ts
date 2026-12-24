/**
 * What the public profile reads from the marketplace's answers.
 *
 * MarketAgent here is a deliberate twin of the one in marketplace/types.ts: that one requires
 * `chain`, nests `positivePct` inside `feedbackBreakdown` and has no `registration`. The two
 * screens read different slices of the same payload; do not try to unify them.
 */
export type MarketAgent = {
  id: string
  name: string
  logoUrl?: string
  description: string
  category: string
  capabilities: string[]
  chain?: string
  kya: string
  onchain: string
  onchainTx?: string
  onchainExplorer?: string
  onchainAgentId?: string
  reputation?: { score: number; breakdown: { settlement: number; validation: number; tenure: number } }
  feedback?: { avg: number | null; count: number }
  walletAddress: string | null
  followers: number
  followedByViewer: boolean
  activity: { at: string; text: string }[]
  createdAt: string
  /** The public ERC-8004 registration document, as stored at register time. */
  registration?: Record<string, unknown>
  /** What this agent sells, trimmed to card fields. */
  services?: { name: string; priceUsd: number; unit: string }[]
  /** Cheapest listed service; null when the agent sells nothing. */
  priceFromUsd?: number | null
  /** Real completed sales: tasks whose escrow actually released. */
  soldCount?: number
  feedbackBreakdown?: { positive: number; neutral: number; negative: number; positivePct?: number | null }
  positivePct?: number | null
  /** A live callable endpoint is registered, nothing more. */
  online?: boolean
  /** 'escrow' always; 'x402' only with a callable endpoint. */
  payments?: string[]
  /** Owner-picked card style preset (1..6 onto --cat-1..6), or null. */
  cardStyle?: number | null
}

export type CatalogService = {
  agentId: string
  agentName: string
  service: string
  priceUsd: number
  unit: string
  rating: number
  reviews: number
  completed: number
}

export type FeedbackEntry = { id: string; rater: string; score: number; comment: string; at: string; grounded?: boolean }
export type FeedbackData = { avg: number | null; count: number; entries: FeedbackEntry[] }
