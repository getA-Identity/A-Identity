/**
 * What the console's Network list (routes/app/Dashboard.tsx) shows for each chain, kept out of
 * the component so network-rows.test.ts can hold every row to the generated chain registry.
 * Siblings are imported with a .ts extension because node --test loads this file directly.
 */
import { CHAIN_SETTLEMENT_PAUSED, type Chain, type ChainId } from './chains.ts'

/**
 * Where our checks are paid through somebody else's payment service, so the registry declares no
 * settlement token of ours: on Celo its own facilitator settles in USDC (mcp/src/payments/celo-x402.ts).
 */
const PAID_THROUGH_THEIRS: Partial<Record<ChainId, string>> = { celo: 'USDC' }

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
  const symbol = c.settlementSymbol ?? PAID_THROUGH_THEIRS[c.id]
  const pays = paused ? `Our payments in ${paused.symbol} here are paused since ${paused.since}.` : symbol ? `We take payment in ${symbol} here.` : ''
  const ids = c.registries.identity ? (c.registries.reputation ? 'Agents have public IDs and ratings here.' : 'Agents have public IDs here.') : ''
  return [ids, pays].filter(Boolean).join(' ') || 'We only read here.'
}
