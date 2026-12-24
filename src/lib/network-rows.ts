/**
 * What the console's Network list (routes/app/Dashboard.tsx) shows for each chain, kept out of
 * the component so network-rows.test.ts can hold every row to the generated chain registry.
 * Siblings are imported with a .ts extension because node --test loads this file directly.
 */
import { CHAIN_SETTLEMENT_PAUSED, type Chain } from './chains.ts'

/**
 * Which chains get a row on the Network list: live and beta only, the same status rule the
 * wallet lists use (chainsFor in lib/wallet/types.ts). A planned entry is descriptor only, so
 * a row for it would describe nothing of ours. The filter reads the registry status, never a
 * list of ids, so promoting a chain in mcp/src/chains/registry.ts adds its row with no edit here.
 */
export const onNetworkList = (c: Chain): boolean => c.status === 'live' || c.status === 'beta'

/**
 * What one network row can honestly say about that network, in plain words.
 *
 * It states what the chain registry does know: whether there is a public list of agents
 * (ERC-8004 identity) and of ratings (reputation), and in which money we take payment there. An
 * absent key means our registry lists no address, not that none exists, so a row with neither
 * claims no absence. A rail of ours that sells nothing today says since when, instead of
 * reading as open (Arbitrum One since 2026-11-11).
 */
export function networkSays(c: Chain): string {
  const paused = CHAIN_SETTLEMENT_PAUSED[c.id]
  const pays = paused ? `Our payments in ${paused.symbol} here are paused since ${paused.since}.` : c.settlementSymbol ? `We take payment in ${c.settlementSymbol} here.` : ''
  const ids = c.registries.identity ? (c.registries.reputation ? 'Agents have public IDs and ratings here.' : 'Agents have public IDs here.') : ''
  return [ids, pays].filter(Boolean).join(' ') || 'We only read here.'
}
