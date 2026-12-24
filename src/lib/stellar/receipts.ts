/**
 * Seller receipts on Stellar: the payments that arrived, by the account that received them.
 *
 * A public read of GET /api/x402/stellar/receipts, which serves the settled rows of our service's
 * own settlement log, newest first and in pages. A seller pastes the account they are paid at
 * and sees what arrived for it; with no account the read lists every receiving account.
 *
 * Each row says three things a total would hide: whether the payer is one of our own accounts or
 * not, whether the receiving account is ours or an outside seller's, and whether the payment was
 * our own sale or one that our payment service only carried for another seller. Carried payments
 * are summed on a line of their own and are never added to our own sales.
 *
 * Pure: the shape of the answer, the address of a page of it, and the words. No React.
 */

export type Sum = { count: number; usd: number }

export type Receipt = {
  ts: string
  network: string
  /** Null when the row names a network our list of chains does not know. */
  testnet: boolean | null
  payer: string
  payerLabel: 'internal' | 'external'
  payTo: string
  seller: 'ours' | 'outside'
  kind: 'own-sale' | 'facilitated'
  amountUsd: number
  assetSymbol: string
  tool: string
  tx: string | null
  explorerUrl: string | null
  broadcaster?: string
  /** The name and version a seller's software gave itself on the settle call. Its own word, not checked. */
  kit: string | null
}

export type Seller = { payTo: string; seller: 'ours' | 'outside'; network: string; count: number; usd: number }

export type ReceiptsAnswer = {
  readAt: string
  filter: { payTo: string | null; network: string | null }
  total: number
  nextCursor: string | null
  notSettled?: { reverted: number; ambiguous: number }
  accounting?: {
    ownSales: Sum & { internalPayer: Sum; externalPayer: Sum }
    facilitated: Sum & { ourSeller: Sum; outsideSeller: Sum; outsideSellerAccounts: number }
  }
  sellers?: Seller[]
  receipts: Receipt[]
}

export const RECEIPTS_PATH = '/api/x402/stellar/receipts'
export const RECEIPTS_PAGE = 25

/** A Stellar account (G...) or contract (C...) address, by shape. Our service checks it properly. */
export const isStellarAddress = (v: string) => /^[GC][A-Z2-7]{55}$/.test(v)

/** The address of one page of receipts. An empty filter is left out, never sent empty. */
export function receiptsPath(filter: { payTo: string; network: string }, cursor: string | null): string {
  const q = new URLSearchParams({ limit: String(RECEIPTS_PAGE) })
  if (filter.payTo) q.set('payTo', filter.payTo)
  if (filter.network) q.set('network', filter.network)
  if (cursor) q.set('cursor', cursor)
  return `${RECEIPTS_PATH}?${q.toString()}`
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isSum = (v: unknown) => isObj(v) && isNum(v.count) && isNum(v.usd)

/** Whether an answer has the shape the block draws. Anything else is a read that failed. */
export function isReceiptsAnswer(v: unknown): boolean {
  if (!isObj(v) || typeof v.readAt !== 'string' || !isNum(v.total) || !isObj(v.filter)) return false
  if (!(v.nextCursor === null || typeof v.nextCursor === 'string')) return false
  if (!Array.isArray(v.receipts)) return false
  const rows = v.receipts.every(
    (r) => isObj(r) && typeof r.ts === 'string' && typeof r.payer === 'string' && typeof r.payTo === 'string' && isNum(r.amountUsd) && typeof r.assetSymbol === 'string' && typeof r.tool === 'string',
  )
  if (!rows) return false
  if (v.sellers !== undefined && !(Array.isArray(v.sellers) && v.sellers.every((s) => isObj(s) && typeof s.payTo === 'string' && isNum(s.count)))) return false
  if (v.notSettled !== undefined && !(isObj(v.notSettled) && isNum(v.notSettled.reverted) && isNum(v.notSettled.ambiguous))) return false
  if (v.accounting !== undefined) {
    const a = v.accounting
    if (!isObj(a) || !isSum(a.ownSales) || !isSum(a.facilitated)) return false
    const own = a.ownSales as Record<string, unknown>
    const carried = a.facilitated as Record<string, unknown>
    if (!isSum(own.internalPayer) || !isSum(own.externalPayer) || !isSum(carried.ourSeller) || !isSum(carried.outsideSeller) || !isNum(carried.outsideSellerAccounts)) return false
  }
  return true
}

export const RECEIPT_WORDS = {
  title: 'Receipts for a seller.',
  text: 'The payments on Stellar that arrived, by the account that received them. A payment is listed once we have seen it arrive ourselves, whoever sent it on.',
  field: 'The account you are paid at',
  hint: 'Paste it to see what arrived for it. Leave it empty to see every account.',
  wrong: 'That is not a Stellar address. One has 56 characters and starts with G or C.',
  show: 'Show receipts',
  clear: 'Show every account',
  networks: 'Network',
  every: 'Both networks',
  waiting: 'The receipts are read live. One moment.',
  absent: 'Our service answered, but it does not offer this list yet. Nothing is shown rather than an empty list, because an empty list would say that there are no receipts.',
  failed: 'The receipts could not be read just now. That is a read that failed, not an empty list.',
  again: 'Read again',
  noneFor: 'No payment that arrived at this account is on record.',
  none: 'No payment that arrived is on record for this choice.',
  own: 'Our own sales',
  carried: 'Carried for other sellers',
  carriedNote: 'Our payment service moved these for a seller who is paid at another account. They are not our income and are not counted on the left.',
  keeps: 'The record keeps its newest rows, so this is not every payment since paying opened here.',
  more: 'Show more',
  reading: 'Reading',
} as const

/** "2026-12-24 18:09 UTC": one zone for every reader. A time that does not parse is shown as sent. */
export const receiptTime = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`
}

/** What the read left out, in one sentence: a payment that failed or could not be confirmed is never a receipt. */
export function leftOut(notSettled: ReceiptsAnswer['notSettled']): string {
  if (!notSettled || notSettled.reverted + notSettled.ambiguous === 0) return ''
  return ` ${notSettled.reverted} that failed and ${notSettled.ambiguous} that could not be confirmed are not listed.`
}
