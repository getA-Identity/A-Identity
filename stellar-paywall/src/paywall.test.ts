/**
 * The paywall, exercised through a real Express app on a loopback port with a stubbed
 * facilitator. No request leaves the machine. The stock @x402/express middleware runs for
 * real, so these tests hold the kit to the stock packages as they are installed.
 */
import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'

import { Keypair } from '@stellar/stellar-sdk'
import type { FacilitatorClient } from '@x402/core/server'
import { SettleError, type PaymentPayload, type PaymentRequirements, type SettleResponse, type SupportedResponse, type VerifyResponse } from '@x402/core/types'
import express from 'express'

import type { StellarPaywallConfig } from './config.js'
import { FacilitatorHttpError } from './facilitator.js'
import { stellarPaywall } from './paywall.js'
import { decodeReceipt, type PaywallReceipt } from './receipt.js'
import { KIT_ID, KIT_VERSION } from './version.js'

const PAY_TO = Keypair.random().publicKey()
const PAYER = Keypair.random().publicKey()
const TX = 'ab'.repeat(32)
const SECRET_CONTENT = 'paid-weather-report'
const SUPPORTED: SupportedResponse = {
  kinds: [{ x402Version: 2, scheme: 'exact', network: 'stellar:testnet', extra: { areFeesSponsored: true } }],
  extensions: [],
  signers: {},
}

type Stub = {
  client: FacilitatorClient
  calls: { verify: number; settle: number; supported: number }
  verify?: (p: PaymentPayload, r: PaymentRequirements) => Promise<VerifyResponse>
  settle?: (p: PaymentPayload, r: PaymentRequirements) => Promise<SettleResponse>
  supported?: () => Promise<SupportedResponse>
}

function stub(over: Pick<Stub, 'verify' | 'settle' | 'supported'> = {}): Stub {
  const s: Stub = {
    ...over,
    calls: { verify: 0, settle: 0, supported: 0 },
    client: {
      getSupported: async () => {
        s.calls.supported++
        return s.supported ? s.supported() : SUPPORTED
      },
      verify: async (p, r) => {
        s.calls.verify++
        return s.verify ? s.verify(p, r) : { isValid: true, payer: PAYER }
      },
      settle: async (p, r) => {
        s.calls.settle++
        return s.settle ? s.settle(p, r) : { success: true, transaction: TX, network: r.network, payer: PAYER }
      },
    },
  }
  return s
}

type Site = { url: string; handlerRuns: () => number; logs: string[]; close: () => Promise<void> }

async function site(config: Partial<StellarPaywallConfig> & { facilitator?: unknown }, options: { mount?: string; handlerStatus?: number } = {}): Promise<Site> {
  const logs: string[] = []
  let runs = 0
  const app = express()
  const full = {
    network: 'stellar:testnet',
    payTo: PAY_TO,
    routes: { 'GET /weather': { priceUsd: '0.01' }, 'GET /forecast': { priceUsd: '0.01' } },
    logger: (m: string) => logs.push(m),
    ...config,
  } as StellarPaywallConfig
  if (options.mount) app.use(options.mount, stellarPaywall(full))
  else app.use(stellarPaywall(full))
  const paid = (_req: express.Request, res: express.Response) => {
    runs++
    res.status(options.handlerStatus ?? 200).json({ report: SECRET_CONTENT })
  }
  app.get('/weather', paid)
  app.get('/forecast', paid)
  app.get('/api/weather', paid)
  app.get('/free', (_req, res) => {
    res.json({ free: true })
  })
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => server.once('listening', () => resolve()))
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}`,
    handlerRuns: () => runs,
    logs,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}

function b64(v: unknown): string {
  return Buffer.from(JSON.stringify(v), 'utf8').toString('base64')
}

/** Ask for the price, then build the payment header a client would send for it. */
async function paymentFor(s: Site, path = '/weather', nonce = 'AAAA'): Promise<string> {
  const res = await fetch(`${s.url}${path}`)
  assert.equal(res.status, 402)
  const challenge = JSON.parse(Buffer.from(res.headers.get('payment-required') ?? '', 'base64').toString('utf8')) as { accepts: PaymentRequirements[]; resource: unknown }
  return b64({ x402Version: 2, resource: challenge.resource, accepted: challenge.accepts[0], payload: { transaction: nonce } })
}

async function get(s: Site, path: string, payment?: string) {
  const res = await fetch(`${s.url}${path}`, payment ? { headers: { 'PAYMENT-SIGNATURE': payment } } : {})
  const text = await res.text()
  let body: Record<string, unknown> = {}
  try {
    body = JSON.parse(text) as Record<string, unknown>
  } catch {
    body = {}
  }
  return { status: res.status, headers: res.headers, text, body }
}

/** The one assertion every refusal has to pass: the paid content did not leave. */
function assertNotServed(r: { text: string }): void {
  assert.ok(!r.text.includes(SECRET_CONTENT), 'the paid content was served')
}

test('an unpaid request gets a 402 naming the seller account, the network and the price', async () => {
  const f = stub()
  const s = await site({ facilitator: f.client })
  try {
    const res = await fetch(`${s.url}/weather`)
    assert.equal(res.status, 402)
    const challenge = JSON.parse(Buffer.from(res.headers.get('payment-required') ?? '', 'base64').toString('utf8')) as { accepts: PaymentRequirements[] }
    const a = challenge.accepts[0] as PaymentRequirements
    assert.equal(a.payTo, PAY_TO)
    assert.equal(a.network, 'stellar:testnet')
    assert.equal(a.scheme, 'exact')
    // 0.01 USD in a 7-decimal token.
    assert.equal(a.amount, '100000')
    assert.equal(a.extra.areFeesSponsored, true)
    assertNotServed({ text: await res.text() })
    assert.equal(s.handlerRuns(), 0)
    assert.equal((await get(s, '/free')).status, 200)
  } finally {
    await s.close()
  }
})

test('a verified and settled payment is served once, with a receipt that names the kit version', async () => {
  const f = stub()
  const receipts: PaywallReceipt[] = []
  const s = await site({ facilitator: f.client, onReceipt: (r) => void receipts.push(r) })
  try {
    const payment = await paymentFor(s)
    const r = await get(s, '/weather', payment)
    assert.equal(r.status, 200)
    assert.equal(r.body.report, SECRET_CONTENT)
    assert.ok(r.headers.get('payment-response'))
    assert.equal(r.headers.get('x-paywall-kit'), KIT_ID)
    const receipt = decodeReceipt(r.headers.get('x-paywall-receipt') ?? '')
    assert.equal(receipt.kit.version, KIT_VERSION)
    assert.equal(receipt.transaction, TX)
    assert.equal(receipt.explorerUrl, `https://stellar.expert/explorer/testnet/tx/${TX}`)
    assert.equal(receipt.payer, PAYER)
    assert.equal(receipt.payTo, PAY_TO)
    assert.equal(receipt.amount, '100000')
    assert.equal(receipt.priceUsd, '0.01')
    assert.equal(receipt.resource, 'GET /weather')
    assert.equal(receipt.network, 'stellar:testnet')
    assert.deepEqual(receipts, [receipt])
    assert.deepEqual(f.calls, { verify: 1, settle: 1, supported: 1 })

    // The same payment again: refused, not settled again, not served again.
    const again = await get(s, '/weather', payment)
    assert.equal(again.status, 409)
    assert.equal(again.body.error, 'payment_already_used')
    assertNotServed(again)
    // And it does not buy a different route either.
    const other = await get(s, '/forecast', payment)
    assert.equal(other.status, 409)
    assertNotServed(other)
    assert.equal(f.calls.settle, 1)
  } finally {
    await s.close()
  }
})

test('a seller callback that throws does not take the paid content away', async () => {
  const s = await site({
    facilitator: stub().client,
    onReceipt: () => {
      throw new Error('database down')
    },
  })
  try {
    const r = await get(s, '/weather', await paymentFor(s))
    assert.equal(r.status, 200)
    assert.match(s.logs.join('\n'), /onReceipt threw/)
  } finally {
    await s.close()
  }
})

test('FAIL CLOSED: every invalid configuration refuses the paid route with 503 and its reasons', async () => {
  const f = stub()
  const cases: [string, Record<string, unknown>, RegExp][] = [
    ['no payTo', { payTo: undefined }, /payTo is missing/],
    ['empty payTo', { payTo: '' }, /payTo is missing/],
    ['bad payTo', { payTo: 'GNOTANACCOUNT' }, /not a valid Stellar account id/],
    ['unknown network', { network: 'stellar:futurenet' }, /network must be one of/],
    ['no network', { network: undefined }, /network must be one of/],
    ['no facilitator', { facilitator: undefined }, /facilitator must be/],
    ['OpenZeppelin without a key', { facilitator: 'openzeppelin-channels' }, /facilitatorApiKey is missing/],
    ['price of zero', { routes: { 'GET /weather': { priceUsd: 0 } } }, /needs priceUsd/],
    ['broken trust hook', { trust: { check: 'yes' } }, /trust must be/],
  ]
  for (const [name, over, reason] of cases) {
    const s = await site({ facilitator: f.client, ...over } as Partial<StellarPaywallConfig>)
    try {
      for (const payment of [undefined, b64({ x402Version: 2, payload: { transaction: 'AAAA' } })]) {
        const r = await get(s, '/weather', payment)
        assert.equal(r.status, 503, name)
        assert.equal(r.body.error, 'paywall_not_configured', name)
        assert.match((r.body.problems as string[]).join(' '), reason, name)
        assert.equal(r.headers.get('retry-after'), null, name)
        assertNotServed(r)
      }
      assert.equal(s.handlerRuns(), 0, name)
      // The route list was readable, so the seller's free routes are not taken down.
      assert.equal((await get(s, '/free')).status, 200, name)
      assert.match(s.logs.join('\n'), /NOT CONFIGURED/, name)
    } finally {
      await s.close()
    }
  }
  assert.deepEqual(f.calls, { verify: 0, settle: 0, supported: 0 })
})

test('FAIL CLOSED: with no readable route list, everything behind the paywall refuses', async () => {
  for (const routes of [undefined, {}, { weather: { priceUsd: '0.01' } }]) {
    const s = await site({ facilitator: stub().client, routes } as unknown as Partial<StellarPaywallConfig>)
    try {
      for (const path of ['/weather', '/free']) {
        const r = await get(s, path)
        assert.equal(r.status, 503)
        assert.equal(r.body.error, 'paywall_not_configured')
        assertNotServed(r)
      }
      assert.equal(s.handlerRuns(), 0)
    } finally {
      await s.close()
    }
  }
})

test('FAIL CLOSED: mounted under a path prefix, the paywall refuses instead of matching nothing', async () => {
  const s = await site({ facilitator: stub().client, routes: { 'GET /api/weather': { priceUsd: '0.01' } } }, { mount: '/api' })
  try {
    const r = await get(s, '/api/weather')
    assert.equal(r.status, 503)
    assert.equal(r.body.error, 'paywall_mounted_under_prefix')
    assertNotServed(r)
    assert.equal(s.handlerRuns(), 0)
  } finally {
    await s.close()
  }
})

test('FAIL CLOSED: a facilitator that cannot be reached refuses with 503 and Retry-After, then recovers', async () => {
  let down = true
  const f = stub({
    supported: async () => {
      if (down) throw new TypeError('fetch failed')
      return SUPPORTED
    },
  })
  const s = await site({ facilitator: f.client, retryAfterSeconds: 7 })
  try {
    for (const payment of [undefined, b64({ x402Version: 2, payload: { transaction: 'AAAA' } })]) {
      const r = await get(s, '/weather', payment)
      assert.equal(r.status, 503)
      assert.equal(r.body.error, 'facilitator_unreachable')
      assert.equal(r.headers.get('retry-after'), '7')
      assertNotServed(r)
    }
    assert.equal(s.handlerRuns(), 0)
    assert.equal((await get(s, '/free')).status, 200)
    down = false
    assert.equal((await get(s, '/weather', await paymentFor(s))).status, 200)
  } finally {
    await s.close()
  }
})

test('FAIL CLOSED: a facilitator that does not list this network refuses', async () => {
  const f = stub({ supported: async () => ({ kinds: [{ x402Version: 2, scheme: 'exact', network: 'stellar:pubnet', extra: { areFeesSponsored: true } }], extensions: [], signers: {} }) })
  const s = await site({ facilitator: f.client })
  try {
    const r = await get(s, '/weather')
    assert.equal(r.status, 503)
    assert.equal(r.body.error, 'facilitator_unreachable')
    assert.match(String(r.body.message), /does not list the exact scheme on stellar:testnet/)
    assertNotServed(r)
  } finally {
    await s.close()
  }
})

test('FAIL CLOSED: a verification that errors refuses with 503, and one that says no gets a 402', async () => {
  let mode: 'throw' | 'invalid' = 'throw'
  const f = stub({
    verify: async () => {
      if (mode === 'throw') throw new TypeError('fetch failed')
      return { isValid: false, invalidReason: 'invalid_exact_stellar_payload_signature' }
    },
  })
  const s = await site({ facilitator: f.client })
  try {
    const payment = await paymentFor(s)
    const errored = await get(s, '/weather', payment)
    assert.equal(errored.status, 503)
    assert.equal(errored.body.error, 'facilitator_unreachable')
    assert.equal(errored.headers.get('retry-after'), '5')
    assertNotServed(errored)
    mode = 'invalid'
    const refused = await get(s, '/weather', payment)
    assert.equal(refused.status, 402)
    assert.ok(refused.headers.get('payment-required'))
    assertNotServed(refused)
    assert.equal(s.handlerRuns(), 0)
    assert.equal(f.calls.settle, 0)
  } finally {
    await s.close()
  }
})

test('FAIL CLOSED: a settlement the facilitator fails or refuses never releases the content', async () => {
  let mode: 'failed' | 'refused' | 'busy' | 'thrown' = 'failed'
  const f = stub({
    settle: async (_p, r) => {
      if (mode === 'refused') throw new FacilitatorHttpError(403, 'payTo is not allowlisted')
      if (mode === 'busy') throw new FacilitatorHttpError(503, 'fee budget exhausted')
      if (mode === 'thrown') throw new Error('something unexpected')
      return { success: false, errorReason: 'settlement_failed', transaction: '', network: r.network }
    },
  })
  const s = await site({ facilitator: f.client })
  try {
    const failed = await get(s, '/weather', await paymentFor(s, '/weather', 'ONE'))
    assert.equal(failed.status, 402)
    assertNotServed(failed)
    assert.equal(failed.headers.get('x-paywall-receipt'), null)

    mode = 'refused'
    const refused = await get(s, '/weather', await paymentFor(s, '/weather', 'TWO'))
    assert.equal(refused.status, 503)
    assert.equal(refused.body.error, 'facilitator_refused')
    // Not allowlisted: repeating the request cannot help, so no Retry-After.
    assert.equal(refused.headers.get('retry-after'), null)
    assert.equal(refused.body.retryable, false)
    assertNotServed(refused)

    mode = 'busy'
    const busy = await get(s, '/weather', await paymentFor(s, '/weather', 'FOUR'))
    assert.equal(busy.status, 503)
    assert.equal(busy.body.error, 'facilitator_refused')
    assert.equal(busy.headers.get('retry-after'), '5')
    assertNotServed(busy)

    mode = 'thrown'
    const thrown = await get(s, '/weather', await paymentFor(s, '/weather', 'THREE'))
    assert.equal(thrown.status, 402)
    assertNotServed(thrown)
  } finally {
    await s.close()
  }
})

test('a handler that fails is not charged for: no settlement, its own status passes through', async () => {
  const f = stub()
  const s = await site({ facilitator: f.client }, { handlerStatus: 500 })
  try {
    const r = await get(s, '/weather', await paymentFor(s))
    assert.equal(r.status, 500)
    assert.equal(f.calls.settle, 0)
    assert.equal(r.headers.get('x-paywall-receipt'), null)
  } finally {
    await s.close()
  }
})

test('PENDING: a settlement that outlives the bounded wait answers 503 with Retry-After, and the retry settles nothing twice', async () => {
  let finish: (r: SettleResponse) => void = () => {}
  const f = stub({ settle: () => new Promise<SettleResponse>((resolve) => (finish = resolve)) })
  const s = await site({ facilitator: f.client, settleTimeoutMs: 60, retryAfterSeconds: 3 })
  try {
    const payment = await paymentFor(s)
    const first = await get(s, '/weather', payment)
    assert.equal(first.status, 503)
    assert.equal(first.body.error, 'settlement_pending')
    assert.equal(first.body.retryable, true)
    assert.equal(first.headers.get('retry-after'), '3')
    assertNotServed(first)

    const second = await get(s, '/weather', payment)
    assert.equal(second.status, 503)
    assert.equal(second.body.error, 'settlement_pending')
    assertNotServed(second)
    assert.equal(f.calls.settle, 1)

    // The facilitator answers late: the payment did land.
    finish({ success: true, transaction: TX, network: 'stellar:testnet', payer: PAYER })
    await new Promise((resolve) => setTimeout(resolve, 10))
    const third = await get(s, '/weather', payment)
    assert.equal(third.status, 200)
    assert.equal(third.body.report, SECRET_CONTENT)
    assert.equal(decodeReceipt(third.headers.get('x-paywall-receipt') ?? '').transaction, TX)
    const response = JSON.parse(Buffer.from(third.headers.get('payment-response') ?? '', 'base64').toString('utf8')) as { success: boolean; transaction: string }
    assert.deepEqual([response.success, response.transaction], [true, TX])

    const fourth = await get(s, '/weather', payment)
    assert.equal(fourth.status, 409)
    assertNotServed(fourth)
    // One payment, one settle call, whatever the buyer retried.
    assert.equal(f.calls.settle, 1)
  } finally {
    await s.close()
  }
})

test('PENDING: a broadcast transaction is read again on retry, and served only once it is confirmed', async () => {
  let ledger: 'pending' | 'confirmed' = 'pending'
  const asked: string[] = []
  const f = stub({
    settle: async () => {
      throw new FacilitatorHttpError(202, 'broadcast, not confirmed', { ambiguous: true, transaction: TX })
    },
  })
  const s = await site({
    facilitator: f.client,
    confirmSettlement: async (transaction) => {
      asked.push(transaction)
      return ledger
    },
  })
  try {
    const payment = await paymentFor(s)
    const first = await get(s, '/weather', payment)
    assert.equal(first.status, 503)
    assert.equal(first.body.error, 'settlement_pending')
    assert.equal(first.body.transaction, TX)
    assert.equal(first.body.explorerUrl, `https://stellar.expert/explorer/testnet/tx/${TX}`)
    assertNotServed(first)

    const second = await get(s, '/weather', payment)
    assert.equal(second.status, 503)
    assertNotServed(second)

    ledger = 'confirmed'
    const third = await get(s, '/weather', payment)
    assert.equal(third.status, 200)
    assert.equal(third.body.report, SECRET_CONTENT)
    assert.equal(decodeReceipt(third.headers.get('x-paywall-receipt') ?? '').transaction, TX)
    assert.deepEqual(asked, [TX, TX])
    assert.equal(f.calls.settle, 1)
    assert.equal((await get(s, '/weather', payment)).status, 409)
  } finally {
    await s.close()
  }
})

test('PENDING: a settlement the ledger refused goes back to the stock flow, and an unreadable one ends as 409', async () => {
  const f = stub({
    settle: async () => {
      throw new FacilitatorHttpError(202, 'broadcast, not confirmed', { ambiguous: true, transaction: TX })
    },
  })
  const failing = await site({ facilitator: f.client, confirmSettlement: async () => 'failed' })
  try {
    const payment = await paymentFor(failing)
    assert.equal((await get(failing, '/weather', payment)).status, 503)
    f.verify = async () => ({ isValid: false, invalidReason: 'invalid_exact_stellar_payload_expired' })
    const after = await get(failing, '/weather', payment)
    assert.equal(after.status, 402)
    assertNotServed(after)
  } finally {
    await failing.close()
  }

  const g = stub({
    settle: async () => {
      throw new TypeError('fetch failed')
    },
  })
  const unreadable = await site({ facilitator: g.client, pendingTtlMs: 30 })
  try {
    const payment = await paymentFor(unreadable)
    assert.equal((await get(unreadable, '/weather', payment)).status, 503)
    await new Promise((resolve) => setTimeout(resolve, 50))
    for (let i = 0; i < 2; i++) {
      const r = await get(unreadable, '/weather', payment)
      assert.equal(r.status, 409)
      assert.equal(r.body.error, 'settlement_unresolved')
      assert.equal(r.headers.get('retry-after'), null)
      assertNotServed(r)
    }
    assert.equal(g.calls.settle, 1)
  } finally {
    await unreadable.close()
  }
})

test('PENDING: a settle answer that failed but names a broadcast transaction is not answered as "not charged"', async () => {
  // The stock Stellar facilitator answers this way when it broadcast the transaction and
  // its own poll did not see it confirmed: success false, WITH the transaction hash.
  const shapes: [string, () => Promise<SettleResponse>][] = [
    ['returned', async () => ({ success: false, errorReason: 'settle_exact_stellar_transaction_failed', transaction: TX, network: 'stellar:testnet', payer: PAYER })],
    ['stock pending reason', async () => ({ success: false, errorReason: 'settlement_pending', transaction: TX, network: 'stellar:testnet', payer: PAYER })],
    ['thrown', async () => { throw new SettleError(400, { success: false, errorReason: 'settlement_pending', transaction: TX, network: 'stellar:testnet' }) }],
  ]
  for (const [name, settle] of shapes) {
    let ledger: 'pending' | 'confirmed' = 'pending'
    const f = stub({ settle })
    const s = await site({ facilitator: f.client, confirmSettlement: async () => ledger })
    try {
      const payment = await paymentFor(s)
      const first = await get(s, '/weather', payment)
      assert.equal(first.status, 503, name)
      assert.equal(first.body.error, 'settlement_pending', name)
      assert.equal(first.body.transaction, TX, name)
      assert.equal(first.headers.get('retry-after'), '5', name)
      assertNotServed(first)
      // One payment, one settle call: the stock retry of a pending settlement is not used.
      assert.equal(f.calls.settle, 1, name)

      ledger = 'confirmed'
      const second = await get(s, '/weather', payment)
      assert.equal(second.status, 200, name)
      assert.equal(decodeReceipt(second.headers.get('x-paywall-receipt') ?? '').transaction, TX, name)
      assert.equal(f.calls.settle, 1, name)
    } finally {
      await s.close()
    }
  }
})

test('PENDING: a late answer that failed but names a transaction stays pending until the ledger is read', async () => {
  let finish: (r: SettleResponse) => void = () => {}
  let ledger: 'pending' | 'confirmed' = 'pending'
  const asked: string[] = []
  const f = stub({ settle: () => new Promise<SettleResponse>((resolve) => (finish = resolve)) })
  const s = await site({
    facilitator: f.client,
    settleTimeoutMs: 60,
    confirmSettlement: async (transaction) => {
      asked.push(transaction)
      return ledger
    },
  })
  try {
    const payment = await paymentFor(s)
    assert.equal((await get(s, '/weather', payment)).status, 503)
    finish({ success: false, errorReason: 'settle_exact_stellar_transaction_failed', transaction: TX, network: 'stellar:testnet' })
    await new Promise((resolve) => setTimeout(resolve, 10))
    const second = await get(s, '/weather', payment)
    assert.equal(second.status, 503)
    assert.equal(second.body.error, 'settlement_pending')
    assert.equal(second.body.transaction, TX)
    assertNotServed(second)
    ledger = 'confirmed'
    assert.equal((await get(s, '/weather', payment)).status, 200)
    assert.deepEqual(asked, [TX, TX])
    assert.equal(f.calls.settle, 1)
  } finally {
    await s.close()
  }
})

test('a facilitator URL never reaches the buyer with credentials or a query string on the receipt', async () => {
  const withCredentials = await site({ facilitator: 'https://seller:hunter2@facilitator.example/x402' })
  try {
    const r = await get(withCredentials, '/weather')
    assert.equal(r.status, 503)
    assert.equal(r.body.error, 'paywall_not_configured')
    assert.ok(!r.text.includes('hunter2'), 'the credential was sent to the buyer')
    assert.ok(!withCredentials.logs.join('\n').includes('hunter2'), 'the credential was logged')
  } finally {
    await withCredentials.close()
  }
})

test('PENDING: the same payment sent twice at once is settled once', async () => {
  let finish: (r: SettleResponse) => void = () => {}
  let started: () => void = () => {}
  const inSettle = new Promise<void>((resolve) => (started = resolve))
  const f = stub({
    settle: () =>
      new Promise<SettleResponse>((resolve) => {
        finish = resolve
        started()
      }),
  })
  const s = await site({ facilitator: f.client })
  try {
    const payment = await paymentFor(s)
    const first = get(s, '/weather', payment)
    await inSettle
    const second = await get(s, '/weather', payment)
    assert.equal(second.status, 503)
    assert.equal(second.body.error, 'settlement_in_progress')
    assertNotServed(second)
    finish({ success: true, transaction: TX, network: 'stellar:testnet', payer: PAYER })
    assert.equal((await first).status, 200)
    assert.equal(f.calls.settle, 1)
  } finally {
    await s.close()
  }
})

test('TRUST HOOK: ALLOW and WARN are served and written on the receipt, DENY is refused before settlement', async () => {
  let answer: unknown = { verdict: 'ALLOW', reasons: [] }
  const seen: unknown[] = []
  const f = stub()
  const s = await site({
    facilitator: f.client,
    trust: {
      check: (context) => {
        seen.push(context)
        return answer as { verdict: 'ALLOW' }
      },
    },
  })
  try {
    const allowed = await get(s, '/weather', await paymentFor(s, '/weather', 'ONE'))
    assert.equal(allowed.status, 200)
    assert.deepEqual(decodeReceipt(allowed.headers.get('x-paywall-receipt') ?? '').trust, { verdict: 'ALLOW', reasons: [] })
    assert.deepEqual(seen[0], { payer: PAYER, network: 'stellar:testnet', payTo: PAY_TO, amount: '100000', asset: (seen[0] as { asset: string }).asset })

    answer = { verdict: 'WARN', reasons: ['account is 2 days old'] }
    const warned = await get(s, '/weather', await paymentFor(s, '/weather', 'TWO'))
    assert.equal(warned.status, 200)
    assert.deepEqual(decodeReceipt(warned.headers.get('x-paywall-receipt') ?? '').trust, { verdict: 'WARN', reasons: ['account is 2 days old'] })

    answer = { verdict: 'DENY', reasons: ['no USDC trustline'] }
    const denied = await get(s, '/weather', await paymentFor(s, '/weather', 'THREE'))
    assert.equal(denied.status, 403)
    assert.equal(denied.body.error, 'payer_refused')
    assert.equal(denied.body.verdict, 'DENY')
    assert.deepEqual(denied.body.reasons, ['no USDC trustline'])
    assert.equal(denied.headers.get('payment-required'), null)
    assertNotServed(denied)
    assert.equal(f.calls.settle, 2)
    assert.equal(s.handlerRuns(), 2)
  } finally {
    await s.close()
  }
})

test('TRUST HOOK: blockOn WARN refuses a WARN', async () => {
  const f = stub()
  const s = await site({ facilitator: f.client, trust: { check: () => ({ verdict: 'WARN', reasons: ['new account'] }), blockOn: 'WARN' } })
  try {
    const r = await get(s, '/weather', await paymentFor(s))
    assert.equal(r.status, 403)
    assert.equal(r.body.verdict, 'WARN')
    assertNotServed(r)
    assert.equal(f.calls.settle, 0)
  } finally {
    await s.close()
  }
})

test('TRUST HOOK FAIL CLOSED: a hook that throws, stalls, answers nonsense or has no payer refuses with 503', async () => {
  const cases: [string, StellarPaywallConfig['trust'], Partial<Stub>][] = [
    ['throws', { check: () => { throw new Error('trust service down') } }, {}],
    ['rejects', { check: async () => { throw new Error('HTTP 502') } }, {}],
    ['stalls', { check: () => new Promise(() => {}), timeoutMs: 40 }, {}],
    ['nonsense', { check: () => ({ verdict: 'FINE' }) as never }, {}],
    ['null', { check: () => null as never }, {}],
    ['no payer', { check: () => ({ verdict: 'ALLOW' }) }, { verify: async () => ({ isValid: true }) }],
  ]
  for (const [name, trust, over] of cases) {
    const f = stub(over)
    const s = await site({ facilitator: f.client, trust })
    try {
      const r = await get(s, '/weather', await paymentFor(s))
      assert.equal(r.status, 503, name)
      assert.equal(r.body.error, 'trust_hook_failed', name)
      assert.equal(r.headers.get('retry-after'), '5', name)
      assertNotServed(r)
      assert.equal(f.calls.settle, 0, name)
      assert.equal(s.handlerRuns(), 0, name)
    } finally {
      await s.close()
    }
  }
})

test('a path variant of a paid route never returns the paid content without payment', async () => {
  const s = await site({ facilitator: stub().client })
  try {
    for (const path of ['/weather/', '/WEATHER', '/weather?x=1', '/%77eather', '//weather', '/weather/.']) {
      const r = await get(s, path)
      assertNotServed(r)
      assert.notEqual(r.status, 200, path)
    }
    assert.equal(s.handlerRuns(), 0)
  } finally {
    await s.close()
  }
})
