/**
 * Is a wallet one of ours, and is it one we gave up? Asked of the lists generated from the backend's
 * own ledger (arc-ledger.ts), so a page can say it without a read of its own. An address we gave up is
 * not ours any more, and neither is anything it holds.
 */
import { ARC_LEDGER_KEYS, ARC_LEDGER_RETIRED } from './arc-ledger.ts'

const low = (address: string | null | undefined): string => (address ?? '').trim().toLowerCase()

/** The entry of an address we gave up, with the day we did, or null. */
export function gaveUp(address: string | null | undefined): { address: string; label: string; retiredOn: string } | null {
  const a = low(address)
  return a ? (ARC_LEDGER_RETIRED.find((r) => r.address === a) ?? null) : null
}

/** Whether a wallet is one of our own. A key is the same wallet on every network. */
export function isOurWallet(address: string | null | undefined): boolean {
  const a = low(address)
  return a !== '' && !gaveUp(a) && Object.values(ARC_LEDGER_KEYS).some((keys) => keys.includes(a))
}
