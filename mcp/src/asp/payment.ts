/**
 * The price list of the trust tools, and the payment status of the service in asp-gateway.ts.
 *
 * The list is the base price per call that the x402 rails read (x402-gateway/rail.ts and the
 * rails pinned to it by their tests). asp-gateway.ts itself takes no payment: it answers every
 * tool for free and says so on /health.
 */

/** Per-call USD prices. Routes NOT listed here (the free trust_preview) are never charged. */
export const PRICES: Record<string, string> = {
  'POST /tools/verify_agent': '$0.001',
  'POST /tools/reputation_score': '$0.002',
  'POST /tools/risk_check': '$0.005',
  'POST /tools/agent_passport': '$0.01',
  'POST /tools/counterparty_check': '$0.008',
  'POST /tools/guardrail_check': '$0.005',
}

export type PaymentStatus = {
  enabled: false
  mode: 'free'
  network: null
  payTo: null
  prices: Record<string, string>
  reason: string
}

/** What asp-gateway.ts reports as `payment` and `paymentReason`. The keys are read by callers of
 *  /health (`payment.mode` tells a free answer from a paid one), so they stay even when null. */
export const FREE_PAYMENT_STATUS: PaymentStatus = {
  enabled: false,
  mode: 'free',
  network: null,
  payTo: null,
  prices: PRICES,
  reason: 'Free mode: the tools on this address are free. No payment is asked for or taken here.',
}
