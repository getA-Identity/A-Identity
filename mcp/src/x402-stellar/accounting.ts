/**
 * Accounting for the Stellar settlement log: whose sale a settled payment was, what it was
 * worth, and who paid it. Pure, so every count a page shows can be tested without a ledger.
 *
 * Three questions are kept apart here, because answering one with another is how a proof page
 * ends up overstating itself:
 *
 *   kind    own-sale or facilitated. An own sale paid OUR payTo for one of our checks: that is
 *           revenue. A facilitated payment went through our facilitator to ANOTHER payTo: we
 *           moved it and paid the network fee, and none of it is ours.
 *   seller  ours or outside. A facilitated payment whose payTo is another account of ours (an
 *           example seller we run) is still not an outside seller using the kit.
 *   payer   internal or external, by the published list in rail.ts (stellarInternalPayers).
 *
 * The facilitator used to write its rows at 0 USD, which kept them out of revenue by hiding
 * what moved. Now a facilitated row carries its real value and its kind, and every total says
 * which rows it sums.
 */
import type { StellarSettlementRecord } from '../storage.js'

export type StellarSettlementKind = 'own-sale' | 'facilitated'
export type SellerLabel = 'ours' | 'outside'
export type PayerLabel = 'internal' | 'external'

/**
 * Whose sale a row was.
 *
 * A row written since 2026-12-24 says so itself. An older row has no `kind`: it is facilitated
 * when it names the third-party payTo it was broadcast for (`facilitatedFor`, written since the
 * facilitator opened), and an own sale otherwise.
 */
export function stellarSettlementKind(r: Pick<StellarSettlementRecord, 'kind' | 'facilitatedFor'>): StellarSettlementKind {
  if (r.kind === 'own-sale' || r.kind === 'facilitated') return r.kind
  return r.facilitatedFor ? 'facilitated' : 'own-sale'
}

/** Assets counted at 1 USD per unit. The symbol on a row is the registry token's, written by
 *  the settlement itself and never taken from a request. */
const USD_UNIT_SYMBOLS = new Set(['USDC'])

/**
 * The USD value of what a row moved.
 *
 * `amountUsd` when the row recorded one above zero. Otherwise the transfer's own base units over
 * the row's own decimals, for an asset counted at 1 USD: that is how a facilitator row written
 * at 0 USD still reports what it moved. Anything else is 0, never a guess.
 */
export function stellarSettlementUsd(
  r: Pick<StellarSettlementRecord, 'amountUsd' | 'value' | 'assetDecimals' | 'assetSymbol'>,
): number {
  if (typeof r.amountUsd === 'number' && Number.isFinite(r.amountUsd) && r.amountUsd > 0) return r.amountUsd
  if (!USD_UNIT_SYMBOLS.has(r.assetSymbol)) return 0
  if (!Number.isInteger(r.assetDecimals) || r.assetDecimals < 0 || r.assetDecimals > 18) return 0
  let units: bigint
  try {
    units = BigInt(r.value)
  } catch {
    return 0
  }
  if (units <= 0n) return 0
  return Number((Number(units) / 10 ** r.assetDecimals).toFixed(r.assetDecimals))
}

/**
 * The row the facilitator writes: the settlement's own row, with its kind and its real value.
 *
 * `ourPayTo` is the payTo this deployment sells to on the row's network. A settle request for it
 * is our own sale arriving through the facilitator (the seller kit in front of our own checks);
 * any other payTo is a payment we moved for someone else.
 */
export function facilitatorRecord(rec: StellarSettlementRecord, ourPayTo: string | null): StellarSettlementRecord {
  const kind: StellarSettlementKind = ourPayTo !== null && rec.payTo === ourPayTo ? 'own-sale' : 'facilitated'
  return { ...rec, kind, amountUsd: stellarSettlementUsd({ ...rec, amountUsd: 0 }) }
}

/**
 * The name a seller kit gave itself on a settle request, or null.
 *
 * Self-reported: a caller can send any text here, so it is a label on the row and never a
 * reason to trust the request. Bounded and plain, so a row cannot carry markup or a novel.
 */
export function kitLabel(header: unknown): string | null {
  const v = Array.isArray(header) ? header[0] : header
  if (typeof v !== 'string') return null
  const s = v.trim()
  return /^[A-Za-z0-9@][A-Za-z0-9@/._-]{0,63}$/.test(s) ? s : null
}

type Sum = { count: number; usd: number }
const zero = (): Sum => ({ count: 0, usd: 0 })
const add = (s: Sum, usd: number) => {
  s.count += 1
  s.usd = Number((s.usd + usd).toFixed(7))
}

export type StellarAccounting = {
  /** Settled payments to our own payTo for our own checks. The only rows that are revenue. */
  ownSales: Sum & { internalPayer: Sum; externalPayer: Sum }
  /** Settled payments our facilitator moved to another payTo. Never revenue, never demand for
   *  our checks, and never in the external-payer count of our own sales. */
  facilitated: Sum & {
    /** The payTo is another account on our published list: our own example seller. */
    ourSeller: Sum
    /** The payTo is not ours: a seller outside the team. */
    outsideSeller: Sum
    internalPayer: Sum
    externalPayer: Sum
    /** Distinct receiving accounts outside the team. */
    outsideSellerAccounts: number
  }
  note: string
}

export const ACCOUNTING_NOTE =
  'Settled rows only. ownSales are payments to our own payTo for our own checks and are the only ' +
  'revenue here. facilitated are payments our facilitator broadcast to another payTo: they are ' +
  'recorded at the value the transfer moved (USDC counted at 1 USD), they are not revenue of ' +
  'ours, and they are in neither the internal nor the external count of our own sales. A ' +
  'facilitated payment to another account of ours is counted under ourSeller, never as an ' +
  'outside seller.'

/** Split the settled rows of a log. `ours` is the published list of our own accounts. */
export function stellarAccounting(rows: StellarSettlementRecord[], ours: ReadonlySet<string>): StellarAccounting {
  const ownSales = { ...zero(), internalPayer: zero(), externalPayer: zero() }
  const facilitated = { ...zero(), ourSeller: zero(), outsideSeller: zero(), internalPayer: zero(), externalPayer: zero() }
  const outside = new Set<string>()
  for (const r of rows) {
    if (r.outcome !== 'settled') continue
    const usd = stellarSettlementUsd(r)
    const internal = ours.has(r.payer)
    if (stellarSettlementKind(r) === 'own-sale') {
      add(ownSales, usd)
      add(internal ? ownSales.internalPayer : ownSales.externalPayer, usd)
      continue
    }
    add(facilitated, usd)
    add(internal ? facilitated.internalPayer : facilitated.externalPayer, usd)
    if (stellarSellerLabel(r, ours) === 'ours') add(facilitated.ourSeller, usd)
    else {
      add(facilitated.outsideSeller, usd)
      outside.add(r.payTo)
    }
  }
  return { ownSales, facilitated: { ...facilitated, outsideSellerAccounts: outside.size }, note: ACCOUNTING_NOTE }
}

/** One settled payment as a seller reads it. */
export type StellarReceipt = {
  ts: string
  network: string
  payer: string
  payerLabel: PayerLabel
  payTo: string
  seller: SellerLabel
  kind: StellarSettlementKind
  amountUsd: number
  /** Base units, as the transfer event reported them. */
  value: string
  assetSymbol: string
  assetDecimals: number
  tool: string
  tx: string | null
  ledger: number | null
  broadcaster: StellarSettlementRecord['broadcaster']
  /** Self-reported by the seller kit on the settle request. Absent on a row that carries none. */
  kit: string | null
}

/**
 * Whose account a row paid. An own sale paid our payTo by construction, so it stays ours after
 * a payee rotation takes that account off the configured list; a facilitated row is ours only
 * when its payTo is on the published list.
 */
export function stellarSellerLabel(r: StellarSettlementRecord, ours: ReadonlySet<string>): SellerLabel {
  return stellarSettlementKind(r) === 'own-sale' || ours.has(r.payTo) ? 'ours' : 'outside'
}

export function stellarReceipt(r: StellarSettlementRecord, ours: ReadonlySet<string>): StellarReceipt {
  return {
    ts: r.ts,
    network: r.network,
    payer: r.payer,
    payerLabel: ours.has(r.payer) ? 'internal' : 'external',
    payTo: r.payTo,
    seller: stellarSellerLabel(r, ours),
    kind: stellarSettlementKind(r),
    amountUsd: stellarSettlementUsd(r),
    value: r.value,
    assetSymbol: r.assetSymbol,
    assetDecimals: r.assetDecimals,
    tool: r.tool,
    tx: r.tx ?? null,
    ledger: r.ledger ?? null,
    broadcaster: r.broadcaster,
    kit: kitLabel(r.kit),
  }
}

export type StellarSellerSummary = { payTo: string; seller: SellerLabel; network: string; count: number; usd: number; lastTs: string }

/** Every receiving account with a settled payment, per network, busiest first. */
export function stellarSellers(rows: StellarSettlementRecord[], ours: ReadonlySet<string>): StellarSellerSummary[] {
  const by = new Map<string, StellarSellerSummary>()
  for (const r of rows) {
    if (r.outcome !== 'settled') continue
    const key = `${r.network}|${r.payTo}`
    const s = by.get(key) ?? { payTo: r.payTo, seller: 'outside' as SellerLabel, network: r.network, count: 0, usd: 0, lastTs: r.ts }
    if (stellarSellerLabel(r, ours) === 'ours') s.seller = 'ours'
    s.count += 1
    s.usd = Number((s.usd + stellarSettlementUsd(r)).toFixed(7))
    if (r.ts > s.lastTs) s.lastTs = r.ts
    by.set(key, s)
  }
  return [...by.values()].sort((a, b) => b.count - a.count || a.payTo.localeCompare(b.payTo))
}
