/**
 * What the console needs to act on a Stellar vault WITHOUT our backend: which build a new
 * vault is created from, which public RPCs to call, and whether a network is real money.
 *
 * Everything comes from files generated out of the backend chain registry (chains.ts and
 * vault-builds.generated.ts), so nothing here names a host, a hash or a contract. The
 * builders themselves live in vault-tx.ts and are loaded on demand, because they bring the
 * Stellar SDK with them and no public page should pay for that.
 */
import { CHAIN_RPC_URLS, type ChainId } from '../chains'
import { STELLAR_VAULT_BUILDS, type StellarVaultBuild } from './vault-builds.generated'

/** The build-table row for a CAIP-2 network or registry id; null for anything else. */
export function vaultBuildFor(network: string | null | undefined): StellarVaultBuild | null {
  if (!network) return null
  return STELLAR_VAULT_BUILDS.find((b) => b.caip2 === network || b.chainId === network) ?? null
}

/** The public Soroban RPCs the registry lists for a network, in the registry's order. */
export function rpcUrlsFor(build: StellarVaultBuild): readonly string[] {
  return CHAIN_RPC_URLS[build.chainId as ChainId] ?? []
}

/**
 * Whether signing on this network moves real money. A network the table does not know is
 * treated as real money: the gate that asks for the acknowledgement fails closed.
 */
export function isRealMoney(network: string | null | undefined): boolean {
  const build = vaultBuildFor(network)
  return build ? build.realMoney : true
}

/** The transaction builders, loaded when first needed. */
export function loadVaultTx(): Promise<typeof import('./vault-tx')> {
  return import('./vault-tx')
}

/** The host of an RPC address, for a sentence that says where a transaction went. */
export function rpcHost(url: string): string {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}
