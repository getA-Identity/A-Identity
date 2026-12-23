/**
 * What happened to a payment, in words that cannot be read as more than it is.
 *
 * Two pairs must never blur. CLEARED is not SENT: a payment that passed the rules has moved
 * nothing yet, so only a settled one says "settled". REAL is not SIMULATED: a simulation says
 * that no money moved. Every screen that names a payment's state reads it here, so the list on
 * Payments and the list on Wallet can never describe the same payment differently.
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
  executed_onchain: { word: 'Settled', stage: 'On chain, with a receipt.' },
  executed_simulated: { word: 'Simulated', stage: 'No money moved.' },
  rejected: { word: 'Refused', stage: 'No payment was made.' },
}

/** The word for a state the server sent. One we do not know yet is shown as it came, never hidden. */
export function paymentWord(status: string): string {
  return PAYMENT_WORDS[status as PaymentStatus]?.word ?? status.replace(/_/g, ' ')
}
