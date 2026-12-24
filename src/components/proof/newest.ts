/**
 * The newest settled payment of each network, read off the same log documents the tiles use.
 *
 * The page hands over each raw document as it arrives, so nothing is fetched twice. Whose
 * payment it is follows the logs: the row's own label where there is one, else the lists of
 * wallets the log publishes. An address we retired is named as such and never as an outsider.
 */
import { CHAINS, type ChainId } from '../../lib/chains'
import { isObj, isStr } from '../../lib/shape'

export type Newest = {
  chain: ChainId
  name: string
  testnet: boolean
  tool: string
  amount: string
  ts: string
  /** Whose wallet paid. retired: an address we gave up, not ours, and never counted as others. */
  payer: 'own' | 'retired' | 'other' | null
  href: string | null
}

type RawRow = {
  ts?: string
  tool?: string
  outcome?: string
  network?: string
  amountUsd?: number
  value?: string
  assetDecimals?: number
  assetSymbol?: string
  payer?: string
  tx?: string
  explorerUrl?: string
  internal?: boolean
}
export type RawDoc = { network?: string; assetSymbol?: string; internalPayers?: string[]; retiredPayers?: { address: string }[]; recent?: RawRow[] }

/** Outcomes that are payments. A row without one comes from a log that records payments only. */
const PAID = new Set(['settled', 'credited', 'completed'])

const list = <T,>(v: readonly T[] | undefined): readonly T[] => (Array.isArray(v) ? v : [])

/** Never throws: what it cannot read in a log is left out. */
export function newestOf(doc: RawDoc): Newest[] {
  if (!isObj(doc)) return []
  const ours = new Set(list(doc.internalPayers).filter(isStr).map((a) => a.toLowerCase()))
  const retired = new Set(list(doc.retiredPayers).filter((r) => isStr(r?.address)).map((r) => r.address.toLowerCase()))
  const who = (r: RawRow): Newest['payer'] => {
    const a = isStr(r.payer) ? r.payer.toLowerCase() : undefined
    if (a && !ours.has(a) && retired.has(a)) return 'retired'
    if (typeof r.internal === 'boolean') return r.internal ? 'own' : 'other'
    return a && ours.size > 0 ? (ours.has(a) ? 'own' : 'other') : null
  }
  const byChain = new Map<ChainId, Newest>()
  for (const r of list(doc.recent)) {
    if (!isObj(r) || !r.ts || !Number.isFinite(Date.parse(r.ts)) || !PAID.has(r.outcome ?? 'settled')) continue
    const chain = CHAINS.find((c) => c.caip2 === (r.network ?? doc.network))
    if (!chain) continue
    const held = byChain.get(chain.id)
    if (held && Date.parse(held.ts) >= Date.parse(r.ts)) continue
    const amount = typeof r.amountUsd === 'number' ? r.amountUsd : r.value && typeof r.assetDecimals === 'number' ? Number(r.value) / 10 ** r.assetDecimals : null
    byChain.set(chain.id, {
      chain: chain.id,
      name: chain.name,
      testnet: chain.testnet,
      tool: r.tool ?? 'payment',
      amount: `${amount ?? '?'} ${r.assetSymbol ?? doc.assetSymbol ?? 'USDC'}`,
      ts: r.ts,
      payer: who(r),
      // A gateway row that is credited has no batch on the chain yet, so there is nothing to open.
      href: r.outcome === 'credited' ? null : (r.explorerUrl ?? (r.tx && chain.explorer ? `${chain.explorer}/tx/${r.tx}` : null)),
    })
  }
  return [...byChain.values()]
}

/** One row per network across every log, the newest first. */
export function mergeNewest(lists: readonly Newest[][]): Newest[] {
  const best = new Map<ChainId, Newest>()
  for (const n of lists.flat()) {
    const held = best.get(n.chain)
    if (!held || Date.parse(n.ts) > Date.parse(held.ts)) best.set(n.chain, n)
  }
  return [...best.values()].sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts))
}
