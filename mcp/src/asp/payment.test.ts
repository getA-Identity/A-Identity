import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FREE_PAYMENT_STATUS, PRICES } from './payment.js'

/**
 * asp-gateway.ts answers every tool without payment, and /health is where a caller reads that:
 * `payment.mode` is what tells a free answer from a paywall that failed open. A change to this
 * status is a change to a published answer, so it is pinned whole.
 */
test('the free service declares itself free, in the fields /health has always had', () => {
  assert.deepEqual(FREE_PAYMENT_STATUS, {
    enabled: false,
    mode: 'free',
    network: null,
    payTo: null,
    prices: PRICES,
    reason: 'Free mode: the tools on this address are free. No payment is asked for or taken here.',
  })
})
