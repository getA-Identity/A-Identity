/**
 * The console's Network list, held to the generated chain registry (src/lib/chains.ts): a row
 * names only what the registry lists, never calls a chain undeployed, and says where a rail of
 * ours paused instead of claiming it settles. The pinned rows are the record of 2026-11-28;
 * change them with the registry, never to make a row say more than it does.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CHAINS, CHAIN_BY_ID, CHAIN_SETTLEMENT_PAUSED } from './chains.ts'
import { networkSays, onNetworkList } from './network-rows.ts'

test('only live and beta chains get a row, read from the registry status', () => {
  for (const c of CHAINS) assert.equal(onNetworkList(c), c.status === 'live' || c.status === 'beta', c.id)
  assert.equal(onNetworkList({ ...CHAIN_BY_ID.base, status: 'planned' }), false, 'a planned chain has no row')
})

test('a row never calls a chain undeployed, and a paused rail never reads as settling', () => {
  for (const c of CHAINS.filter(onNetworkList)) {
    const line = networkSays(c)
    assert.doesNotMatch(line, /deployed/, `${c.id}: absent from the registry is not the same as not deployed`)
    const paused = CHAIN_SETTLEMENT_PAUSED[c.id]
    if (paused) {
      assert.ok(line.endsWith(`Our payments in ${paused.symbol} here are paused since ${paused.since}.`), `${c.id}: ${line}`)
      assert.doesNotMatch(line, /We take payment/, `${c.id}: a paused rail does not settle`)
    } else if (c.settlementSymbol) {
      assert.ok(line.endsWith(`We take payment in ${c.settlementSymbol} here.`), `${c.id}: ${line}`)
    }
  }
  // A chain that lists no canonical ERC-8004 address and declares no settlement token says only
  // that we read there.
  assert.equal(networkSays({ ...CHAIN_BY_ID.stellar, registries: {}, settlementSymbol: null }), 'We only read here.')
  // Arbitrum One's only rail of ours paused on 2026-11-11.
  assert.equal(networkSays(CHAIN_BY_ID.arbitrum), 'Agents have public IDs and ratings here. Our payments in USDC here are paused since 2026-11-11.')
  // On Base the EIP-3009 rail paused the same day, and Circle Gateway still sells there.
  assert.equal(networkSays(CHAIN_BY_ID.base), 'Agents have public IDs and ratings here. We take payment in USDC here.')
  // Celo's own payment service settles there, so the registry holds no token of a rail of ours, and we are paid all the same.
  assert.equal(CHAIN_BY_ID.celo.settlementSymbol, null)
  assert.equal(networkSays(CHAIN_BY_ID.celo), 'Agents have public IDs and ratings here. We take payment in USDC here.')
})
