/**
 * Generate trust-guard's chain constants from the backend chain registry.
 *
 *   cd mcp && npm run gen:chains
 *
 * @a-identity/trust-guard is a separate published package, so it cannot import from mcp/src.
 * It gets generated files instead. chains/trust-guard-sync.test.ts fails the build if the Arc
 * file ever differs from what the registry says. The Stellar file has no such test yet, so it
 * is only as fresh as the last run of this script.
 */
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { renderTrustGuardArc } from '../dist/chains/trust-guard-view.js'
import { CHAINS } from '../dist/chains/registry.js'

const target = fileURLToPath(new URL('../../trust-guard/src/arc-mainnet.generated.ts', import.meta.url))
writeFileSync(target, renderTrustGuardArc())
console.log(`Generated ${target} from mcp/src/chains/registry.ts`)

/** The Stellar networks the registry declares, each with the USDC contract it settles in. */
function renderTrustGuardStellar() {
  const networks = {}
  for (const chain of CHAINS.filter((c) => c.ecosystem === 'stellar')) {
    const usdc = (chain.settlementTokens ?? []).filter((t) => t.symbol === 'USDC')
    if (usdc.length !== 1) throw new Error(`${chain.id}: expected exactly one USDC settlement token, found ${usdc.length}`)
    networks[chain.caip2] = {
      id: chain.id,
      caip2: chain.caip2,
      name: chain.name,
      testnet: chain.testnet === true,
      usdc: usdc[0].address,
      usdcDecimals: usdc[0].decimals,
      rpcUrls: chain.rpcUrls,
      explorer: chain.explorer,
    }
  }
  if (Object.keys(networks).length === 0) throw new Error('the registry declares no Stellar network')
  return [
    '// GENERATED from mcp/src/chains/registry.ts.',
    '// Never hand-edit: run cd mcp && npm run gen:chains.',
    '',
    '/** The Stellar networks the A-Identity chain registry declares, keyed by x402 network. `usdc`',
    ' *  is the Stellar Asset Contract of Circle USDC on that network, in 7 decimals. */',
    `export const STELLAR_NETWORKS = ${JSON.stringify(networks, null, 2)} as const`,
    '',
  ].join('\n')
}

const stellarTarget = fileURLToPath(new URL('../../trust-guard/src/stellar.generated.ts', import.meta.url))
writeFileSync(stellarTarget, renderTrustGuardStellar())
console.log(`Generated ${stellarTarget} from mcp/src/chains/registry.ts`)
