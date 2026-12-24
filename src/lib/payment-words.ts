import { CHAINS, CHAIN_BY_ID, type Chain } from './chains'

/**
 * What happened to a payment, in words that cannot be read as more than it is.
 *
 * Three pairs must never blur. CLEARED is not SENT: a payment that passed the rules has moved
 * nothing yet, so only one with a receipt says "paid". REAL is not PRACTICE: a practice run says
 * that no money moved. SENT is not SETTLED, and it is not UNSENT either: a payment that went out
 * and has no receipt yet may have arrived. Every screen that names a payment's state reads it
 * here, so the lists on Payments, Wallet and Overview can never describe the same payment
 * differently.
 */
export type PaymentStatus =
  | 'auto_approved'
  | 'pending_approval'
  | 'approved'
  | 'executed_simulated'
  | 'executed_onchain'
  | 'rejected'

export const PAYMENT_WORDS: Record<PaymentStatus, { word: string; stage: string }> = {
  pending_approval: { word: 'Waits for you', stage: 'Nothing is sent.' },
  approved: { word: 'Approved, not sent', stage: 'Prepared. No money has moved.' },
  auto_approved: { word: 'Cleared, not sent', stage: 'Prepared. No money has moved.' },
  executed_onchain: { word: 'Paid', stage: 'It arrived. The receipt is public.' },
  executed_simulated: { word: 'Practice run', stage: 'No money moved.' },
  rejected: { word: 'Refused', stage: 'No payment was made.' },
}

/** The marks the server leaves on a payment it has sent and has no answer about. */
export type OpenMarks = { status?: string; unconfirmedTx?: string; unconfirmedCircleTx?: string; circleIdempotencyKey?: string }

/** Whether a settlement was sent for this instruction with no known outcome yet. */
export function settlementOpen(ix: OpenMarks): boolean {
  return Boolean(ix.unconfirmedTx || ix.unconfirmedCircleTx || ix.circleIdempotencyKey)
}

/** Sent, and still not over: neither waiting for a yes nor finished. */
export function isUnconfirmed(ix: OpenMarks): boolean {
  return settlementOpen(ix) && (ix.status === 'pending_approval' || ix.status === 'approved' || ix.status === 'auto_approved')
}

export const UNCONFIRMED = { word: 'Sent, not confirmed', stage: 'It may have arrived. Press the button to read it again. Nothing is sent twice.' }

/** The word for a state the server sent. One we do not know yet is shown as it came, never hidden. */
export function paymentWord(ix: OpenMarks & { status: string }): string {
  if (isUnconfirmed(ix)) return UNCONFIRMED.word
  return PAYMENT_WORDS[ix.status as PaymentStatus]?.word ?? ix.status.replace(/_/g, ' ')
}

/**
 * Which chain a row settled on, READ FROM THE ROW rather than assumed.
 *
 * The explorer URL the backend attaches to a receipt is the one piece of chain evidence a row
 * carries, so the name is matched against the generated chain registry. A new chain names
 * itself here the day it lands in the registry, and a URL we do not recognise stays generic
 * ("on chain") instead of borrowing a chain's name it cannot prove.
 */
export function receiptChain(explorerUrl?: string): Chain | undefined {
  if (!explorerUrl) return undefined
  return CHAINS.find((c) => c.explorer && explorerUrl.startsWith(c.explorer))
}

/** The network's name and which money moves there, read off the registry: "Arc (test money)", "Base (real money)". */
export function chainLabel(c: Chain): string {
  return `${plainName(c)} (${c.testnet ? 'test money' : 'real money'})`
}

/** A network's name without the registry's own word for its test or its real one. */
export function plainName(c: Chain): string {
  return c.shortName.replace(/ (?:mainnet|testnet|test|sepolia)$/i, '')
}

/**
 * The network a hosted wallet lives on, and what its money is called there. The server names the
 * chain it read the balance from; before it has answered, it is the chain the registry gives our
 * hosted wallets. Test money is called test money on every screen.
 */
export function walletNetwork(chain?: string | null): { name: string; usdc: string; test: boolean } {
  const c = CHAINS.find((x) => x.id === chain || x.caip2 === chain) ?? CHAIN_BY_ID.arc
  return { name: plainName(c), usdc: c.testnet ? 'test USDC' : 'USDC', test: c.testnet }
}
