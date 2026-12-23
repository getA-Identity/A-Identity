import type { ChainStatus } from '../../lib/chains'
import type { RoadmapStatus, RoadmapTrackId } from '../../lib/roadmap'

export type StatusFilter = RoadmapStatus | 'all'
export type TrackFilter = RoadmapTrackId | 'all'

/** The registry's lifecycle statuses, in the order the page lists them. */
export const CHAIN_STATUS_ORDER: readonly ChainStatus[] = ['live', 'beta', 'planned', 'deprecated']

export const CHAIN_STATUS_LABEL: Record<ChainStatus, string> = { live: 'Live', beta: 'Beta', planned: 'Planned', deprecated: 'Deprecated' }
