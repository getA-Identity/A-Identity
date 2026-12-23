/**
 * Look-alike payee addresses.
 *
 * The trick this answers: someone makes an address whose first and last characters match one the
 * owner already pays, plants it in the payment history with a tiny transfer, and waits for it to
 * be copied. Wallets and explorers shorten an address to its two ends, so on a screen the two
 * read the same.
 *
 * It reads the text of the addresses and nothing else: no network call, no chain id, no verdict.
 * The caller brings the payees the owner already knows and decides what a match means. Nothing
 * calls it yet. It comes from the NEAR check that used to live in this repository, where a new
 * account imitating a known payee was refused, and it is kept here for the payee check.
 */
import { isAddress } from 'viem'
import { isAlgorandAddress } from './chains/algorand/ids.js'
import { isAccountId, isContractId } from './chains/stellar/strkey.js'

/**
 * Characters compared at each end. Wallets show 4 to 6, so these are the ones an attacker has to
 * match. Two unrelated EVM addresses share the first 4 and the last 4 hex digits with probability
 * 16^-8, 1 in 4.3 billion, and the base32 forms are no more likely to, so a match is deliberate.
 */
const VISIBLE_ENDS = 4

/** The part of an address a reader compares, with the kind of address it is. Null for anything else. */
function readable(address: string): { form: 'evm' | 'stellar' | 'algorand'; text: string } | null {
  if (isAddress(address, { strict: false })) return { form: 'evm', text: address.slice(2).toLowerCase() }
  if (isAccountId(address) || isContractId(address)) return { form: 'stellar', text: address }
  if (isAlgorandAddress(address)) return { form: 'algorand', text: address }
  return null
}

/** True when two DIFFERENT addresses of one kind show the same first and last characters. */
export function looksLikeAddress(payee: string, known: string): boolean {
  const a = readable(payee)
  const b = readable(known)
  if (!a || !b || a.form !== b.form || a.text === b.text) return false
  return (
    a.text.slice(0, VISIBLE_ENDS) === b.text.slice(0, VISIBLE_ENDS) &&
    a.text.slice(-VISIBLE_ENDS) === b.text.slice(-VISIBLE_ENDS)
  )
}

/** The known payee this address imitates, or null. An address already on the list imitates nobody. */
export function findLookalikePayee(payee: string, knownPayees: readonly string[]): string | null {
  const self = readable(payee)
  if (!self) return null
  if (knownPayees.some((known) => readable(known)?.text === self.text)) return null
  return knownPayees.find((known) => looksLikeAddress(payee, known)) ?? null
}
