import type { Chain } from '../../lib/chains'
import { resolveEvidence, type RoadmapItem, type RoadmapLink, type RoadmapStatus, type RoadmapTrackId } from '../../lib/roadmap'

export type StatusFilter = RoadmapStatus | 'all'
export type TrackFilter = RoadmapTrackId | 'all'

/** A network as a visitor knows it: its name, and whether the money on it is real. */
export function networkName(c: Chain): string {
  // This one goes by its whole name on every page of the site.
  const name = c.id === 'arbitrum' ? c.name : c.shortName.replace(/ (Mainnet|Testnet|test|Sepolia)$/, '')
  return c.testnet ? `${name}, test money` : name
}

/** The pages of this site a visitor can check an item on, by address, in plain words. A link that is
 *  not here (a file, an answer for machines, a page of the docs) stands with the exact text. */
const PAGES: Record<string, string> = {
  '/': 'The home page',
  '/manifesto': 'Who we are',
  '/proof': 'All proof pages',
  '/proof/arc': 'The record on Arc',
  '/proof/stellar': 'The record on Stellar',
  '/proof/algorand': 'The record on Algorand',
  '/proof/base': 'The record on Base',
  '/proof/arbitrum': 'The record on Arbitrum One',
  '/proof/robinhood': 'The record on Robinhood Chain',
  '/proof/celo': 'The record on Celo',
  '/celo-proof': 'Payments on Celo, one by one',
  '/arc': 'Our page about Arc',
  '/stellar': 'Our page about Stellar',
  '/stellar?network=testnet': 'Try it with test money',
  '/app/vault/stellar': 'Look into a vault',
  '/check/algorand': 'Check on Algorand',
  '/check/robinhood': 'Check on Robinhood Chain',
  '/check/arbitrum': 'Check on Arbitrum One',
  '/explorer': 'Look up an agent',
  '/login': 'Sign in',
  'https://www.circle.com/alliance-program': 'The program at Circle',
}

export function plainLinks(item: RoadmapItem): RoadmapLink[] {
  return (item.evidence ?? []).flatMap((ev) => {
    const label = PAGES[ev.href]
    if (label) return [{ label, href: ev.href }]
    // A page of this site that nobody has named yet keeps the label it came with.
    return resolveEvidence(ev.href).kind === 'route' ? [ev] : []
  })
}
