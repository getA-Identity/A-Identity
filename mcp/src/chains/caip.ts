/**
 * CAIP-2 chain ids - Chain Agnostic Improvement Proposals. One data model across
 * ecosystems, so a new chain is a new row, not a new special case.
 *
 *   CAIP-2  chain:   namespace:reference          e.g. eip155:5042002, stellar:testnet
 *
 * References are NOT all numeric: EVM uses an integer, Stellar a network label,
 * Bitcoin a genesis-hash prefix. Store the raw reference; never assume it parses
 * as a number. See ./README.md.
 */

/** CAIP-2 namespace: 3-8 chars of [-a-z0-9]. */
const NAMESPACE_RE = /^[-a-z0-9]{3,8}$/
/** CAIP-2 reference: 1-32 chars of [-_a-zA-Z0-9]. */
const REFERENCE_RE = /^[-_a-zA-Z0-9]{1,32}$/

export type Caip2 = { namespace: string; reference: string }

/** Parse a CAIP-2 chain id, validating both halves. Returns null if malformed. */
export function parseCaip2(chainId: string): Caip2 | null {
  const i = chainId.indexOf(':')
  if (i <= 0) return null
  const namespace = chainId.slice(0, i)
  const reference = chainId.slice(i + 1)
  if (!NAMESPACE_RE.test(namespace) || !REFERENCE_RE.test(reference)) return null
  return { namespace, reference }
}

/** True if the given CAIP-2 id is a well-formed identifier. */
export function isValidCaip2(chainId: string): boolean {
  return parseCaip2(chainId) !== null
}

/** The EVM numeric chain id encoded in an eip155 CAIP-2, or null for non-EVM/malformed. */
export function evmChainIdFromCaip2(chainId: string): number | null {
  const parsed = parseCaip2(chainId)
  if (!parsed || parsed.namespace !== 'eip155') return null
  const n = Number(parsed.reference)
  return Number.isInteger(n) && n > 0 ? n : null
}
