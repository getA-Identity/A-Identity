/**
 * Interoperability with the stock x402 packages, held to their own rules.
 *
 * Read against @x402/stellar 2.35.0, @x402/express 2.35.0 and @x402/core 2.35.0 as published
 * on npm on 2026-12-24. Each test names the line of stock behaviour it answers:
 *
 *  - the stock CLIENT (@x402/stellar exact/client) throws "Exact scheme requires
 *    areFeesSponsored to be true" unless the entry it picked carries extra.areFeesSponsored;
 *  - it validates `amount` as a positive integer string and never reads maxAmountRequired;
 *  - the core client pays the FIRST entry it has a scheme for, so the order of `accepts` is
 *    which network a `stellar:*` client pays on;
 *  - the stock SERVER (@x402/express over @x402/core) copies areFeesSponsored off the
 *    facilitator's /supported kind, and forwards the x402 v2 shapes to /verify and /settle:
 *    the authorization nested at paymentPayload.payload.transaction, the network at
 *    paymentPayload.accepted.network, the price as paymentRequirements.amount.
 *
 * No network. The payments are the same recorded bytes the facilitator suite uses. What
 * actually pays a running server with the stock packages is
 * mcp/scripts/x402-stellar-stock-client.mjs, which a workflow runs on testnet.
 */
import assert from 'node:assert/strict'
import test from 'node:test'

import { Keypair } from '@stellar/stellar-sdk'

import { stellarFacilitatorPayload, stellarSettle, stellarSupported, stellarVerify } from './facilitator.js'
import { stellarChallengeOrder, stellarRailChallenge, stellarRailStatus } from './rail.js'
import type { StellarSettleDeps } from './settle.js'
import { AUTH_V2_FACTS, V2_TRANSFER } from '../chains/stellar/fixtures/auth-v2-fixtures.js'
import { getChain } from '../chains/index.js'
import { feePayerEnvVar } from '../chains/stellar/client.js'
import { sendChallenge } from '../http/shared.js'
import type http from 'node:http'

const ENTRY =
  'AAAAAQAAAAAAAAAAYqjQeFYdIx+QRgBXNfa5RFF9XQYOiqRtwkGd7CTuJMlXBYVzLZQr7AA/TJUAAAAQAAAAAQAAAAEAAAARAAAAAQAAAAIAAAAPAAAACnB1YmxpY19rZXkAAAAAAA0AAAAgYqjQeFYdIx+QRgBXNfa5RFF9XQYOiqRtwkGd7CTuJMkAAAAPAAAACXNpZ25hdHVyZQAAAAAAAA0AAABAjn7CW0+QUgPtXwm1MafD+9JMISgUJ9J2efq4vnp+3LPGoq0CJ2dnTEw7NmDX/ftrPq4S3G9li7qF1FPX1lTCCwAAAAAAAAABUEXNXsBymnaP1a0CUFhS308Cjc6DDlrFIgm6SEg7LwEAAAAIdHJhbnNmZXIAAAADAAAAEgAAAAAAAAAAYqjQeFYdIx+QRgBXNfa5RFF9XQYOiqRtwkGd7CTuJMkAAAASAAAAAAAAAABZGy1/LOzYZLW15i28Rz04tIJDNYAx05S+BK1YvpESBgAAAAoAAAAAAAAAAAAAAAAAJiWgAAAAAA=='
const BUYER = 'GBRKRUDYKYOSGH4QIYAFONPWXFCFC7K5AYHIVJDNYJAZ33BE5YSMTS6R'
const SELLER = 'GBMRWLL7FTWNQZFVWXTC3PCHHU4LJASDGWADDU4UXYCK2WF6SEJAN6TI'
const NONCE = '6270564785915702252'
const EXPIRES_AT = 4_148_373
const TX = '3da74634e2b09b3e1c15c53a1a0e6d1c1e3f3b2a5d4c6e7f8a9b0c1d2e3f4a5b'

const TESTNET = getChain('stellar:testnet')!
const PUBNET = getChain('stellar:pubnet')!
const SAC = TESTNET.settlementTokens!.find((t) => t.authorization === 'soroban-auth')!.address

// Generated per run: real StrKeys with valid checksums, never funded, nothing seed-shaped
// in the source.
const FEE_PAYER = Keypair.random().secret()

const ENV = {
  X402_STELLAR_NETWORKS: 'stellar:testnet',
  X402_STELLAR_PAYTO: SELLER,
  [feePayerEnvVar(TESTNET)]: FEE_PAYER,
  // Present so the settle test can take the OpenZeppelin seam through deps. It does not
  // change which broadcaster the rail picks: with a fee payer configured, self wins.
  X402_STELLAR_TESTNET_OZ_KEY: 'test-key',
}

/** Both networks sold on, testnet configured first: the shape production runs today. */
const BOTH = {
  X402_STELLAR_NETWORKS: 'stellar:testnet,stellar:pubnet',
  X402_STELLAR_PAYTO: SELLER,
  [feePayerEnvVar(TESTNET)]: FEE_PAYER,
  [feePayerEnvVar(PUBNET)]: FEE_PAYER,
}

const deps = (over: Partial<StellarSettleDeps> = {}): StellarSettleDeps => ({
  env: ENV,
  server: {
    getLatestLedger: async () => ({ sequence: EXPIRES_AT - 100 }) as never,
    getAccount: async () => ({}) as never,
    simulateTransaction: async () => ({}) as never,
    sendTransaction: async () => ({}) as never,
  },
  loadSpent: async () => [],
  persistSpent: async () => {},
  persist: async () => {},
  ...over,
})

function fakeRes() {
  const headers: Record<string, unknown> = {}
  return {
    headers,
    res: {
      setHeader: (k: string, v: unknown) => { headers[k] = v },
      writeHead: () => {},
      end: () => {},
    } as unknown as http.ServerResponse,
  }
}

type Accept = { network: string; amount: string; maxAmountRequired: string; extra: Record<string, unknown> }
const accepts = (env: NodeJS.ProcessEnv, network?: string, named = false): Accept[] =>
  (stellarRailChallenge('verify_agent', stellarRailStatus(env, network), env, { networkNamed: named }).body as { accepts: Accept[] }).accepts

/**
 * The body a stock @x402/express server POSTs to a facilitator, field for field as
 * HTTPFacilitatorClient builds it: nothing at the top level of paymentPayload but the
 * version, the nested payload, the accepted entry and the resource; and requirements that
 * carry `amount` and no `maxAmountRequired`.
 */
const stockBody = (payload: Record<string, unknown>, req: { payTo: string; amount: string; network?: string }) => {
  const requirements = {
    scheme: 'exact',
    network: req.network ?? 'stellar:testnet',
    asset: SAC,
    amount: req.amount,
    payTo: req.payTo,
    maxTimeoutSeconds: 600,
    extra: { areFeesSponsored: true },
  }
  return {
    x402Version: 2,
    paymentPayload: {
      x402Version: 2,
      payload,
      accepted: { ...requirements, network: 'stellar:testnet' },
      resource: { url: 'https://seller.example/paid', description: 'a paid route', mimeType: 'application/json' },
    },
    paymentRequirements: requirements,
  }
}

// ── the challenge a stock client reads ───────────────────────────────────────────────

test('every entry of the challenge carries the fee sponsorship field the stock client requires', () => {
  const list = accepts(BOTH)
  assert.equal(list.length, 2, 'both configured networks are offered')
  for (const a of list) {
    // The stock check is `if (!extra.areFeesSponsored) throw`, so it must be the boolean.
    assert.equal(a.extra.areFeesSponsored, true, `${a.network} would be refused by the stock client`)
    // Said beside who actually pays, so the flag cannot outlive the fact.
    assert.ok(['self', 'oz'].includes(String(a.extra.broadcaster)))
  }
})

test('the field survives the header a stock client actually reads, decoded by the reference code', async () => {
  const { decodePaymentRequiredHeader } = await import('@x402/core/http')
  const { parsePaymentRequired } = await import('@x402/core/schemas')
  const ch = stellarRailChallenge('verify_agent', stellarRailStatus(BOTH), BOTH)
  const f = fakeRes()
  sendChallenge(f.res, ch.httpStatus, ch.body)
  const parsed = parsePaymentRequired(decodePaymentRequiredHeader(String(f.headers['PAYMENT-REQUIRED'])))
  assert.ok(parsed.success, 'the reference schema reads our challenge')
  if (!parsed.success) return
  for (const a of parsed.data.accepts) {
    assert.equal((a.extra as Record<string, unknown>).areFeesSponsored, true)
  }
})

test('the price is the x402 v2 amount, a positive integer string, and equals the v1 name beside it', () => {
  for (const a of accepts(BOTH)) {
    // The stock client's own validation, restated: typeof string, integer, above zero.
    assert.equal(typeof a.amount, 'string')
    assert.ok(Number.isInteger(Number(a.amount)) && Number(a.amount) > 0, `${a.network}: ${a.amount}`)
    // 0.001 USDC at 7 decimals. The fix adds a field to `extra`; it moves no price.
    assert.equal(a.amount, '10000')
    assert.equal(a.maxAmountRequired, a.amount)
  }
})

test('the order of the challenge is unchanged unless the deployment asks for mainnet first', () => {
  assert.equal(stellarChallengeOrder({}), 'configured')
  assert.equal(stellarChallengeOrder({ X402_STELLAR_CHALLENGE_ORDER: 'something-else' }), 'configured', 'an unknown value is the old order, never a guess')
  assert.equal(stellarChallengeOrder({ X402_STELLAR_CHALLENGE_ORDER: ' Mainnet-First ' }), 'mainnet-first')
  // What existing buyers read today: the first configured network first.
  assert.deepEqual(accepts(BOTH).map((a) => a.network), ['stellar:testnet', 'stellar:pubnet'])
})

test('mainnet first lists mainnet first, and changes nothing but the order', () => {
  const first = { ...BOTH, X402_STELLAR_CHALLENGE_ORDER: 'mainnet-first' }
  assert.deepEqual(accepts(first).map((a) => a.network), ['stellar:pubnet', 'stellar:testnet'])
  // Same entries, same prices, same payTo: a reordering and not a second challenge.
  const sort = (l: Accept[]) => [...l].sort((a, b) => a.network.localeCompare(b.network))
  assert.deepEqual(sort(accepts(first)), sort(accepts(BOTH)))
  // The default network for a request that names none is NOT moved by the order.
  assert.equal(stellarRailStatus(first).network, 'stellar:testnet')
})

test('a request that names its network keeps that network first in either mode', () => {
  const first = { ...BOTH, X402_STELLAR_CHALLENGE_ORDER: 'mainnet-first' }
  assert.deepEqual(accepts(first, 'stellar:testnet', true).map((a) => a.network), ['stellar:testnet', 'stellar:pubnet'])
  assert.deepEqual(accepts(first, 'stellar:pubnet', true).map((a) => a.network), ['stellar:pubnet', 'stellar:testnet'])
  assert.deepEqual(accepts(BOTH, 'stellar:pubnet', true).map((a) => a.network), ['stellar:pubnet', 'stellar:testnet'])
})

test('mainnet first on a testnet-only deployment still offers testnet, never an empty challenge', () => {
  const only = { ...ENV, X402_STELLAR_CHALLENGE_ORDER: 'mainnet-first' }
  assert.deepEqual(accepts(only).map((a) => a.network), ['stellar:testnet'])
})

// ── the facilitator a stock server calls ─────────────────────────────────────────────

test('supported hands a stock server the fee sponsorship field in the shape it reads', () => {
  const r = stellarSupported(BOTH)
  const kinds = r.body.kinds as { x402Version: unknown; scheme: unknown; network: unknown; extra: Record<string, unknown> }[]
  assert.ok(kinds.length >= 2)
  for (const k of kinds) {
    // supportedKindSchema in @x402/core: a number, two strings and a record.
    assert.equal(typeof k.x402Version, 'number')
    assert.equal(typeof k.scheme, 'string')
    assert.equal(typeof k.network, 'string')
    // The @x402/stellar server scheme copies it only when it is a boolean.
    assert.equal(k.extra.areFeesSponsored, true, `${String(k.network)} v${String(k.x402Version)}`)
  }
  assert.ok(kinds.some((k) => k.x402Version === 2 && k.network === 'stellar:pubnet'))
  assert.ok(kinds.some((k) => k.x402Version === 2 && k.network === 'stellar:testnet'))
})

test('verify reads the body a stock server forwards: nested payload, v2 amount, accepted network', async () => {
  const v2 = AUTH_V2_FACTS.V2_TRANSFER
  const r = await stellarVerify(stockBody({ transaction: V2_TRANSFER.envelopeXdr }, { payTo: v2.payTo, amount: v2.amount }), deps())
  assert.equal(r.httpStatus, 200)
  assert.equal(r.body.isValid, true, String(r.body.invalidReason ?? ''))
  assert.equal(r.body.payer, v2.payer)
  assert.equal(r.body.network, 'stellar:testnet')
})

test('the v2 amount is enforced as the price, not merely tolerated', async () => {
  const v2 = AUTH_V2_FACTS.V2_TRANSFER
  const off = (BigInt(v2.amount) + 1n).toString()
  const r = await stellarVerify(stockBody({ transaction: V2_TRANSFER.envelopeXdr }, { payTo: v2.payTo, amount: off }), deps())
  assert.equal(r.httpStatus, 200)
  assert.equal(r.body.isValid, false)
  assert.equal(r.body.code, 'wrong_amount')
})

test('a body carrying both names of the price is priced by the v1 name, as it always was', async () => {
  const v2 = AUTH_V2_FACTS.V2_TRANSFER
  const b = stockBody({ transaction: V2_TRANSFER.envelopeXdr }, { payTo: v2.payTo, amount: '1' })
  const both = { ...b, paymentRequirements: { ...b.paymentRequirements, maxAmountRequired: v2.amount } }
  const r = await stellarVerify(both, deps())
  assert.equal(r.body.isValid, true, String(r.body.invalidReason ?? ''))
})

test('the bare nested entry is read too, and the top level still wins when both carry one', async () => {
  const nested = await stellarVerify(stockBody({ authEntryXdr: ENTRY }, { payTo: SELLER, amount: '2500000' }), deps())
  assert.equal(nested.body.isValid, true, String(nested.body.invalidReason ?? ''))
  assert.equal(nested.body.payer, BUYER)

  // The shape this facilitator was first called with, unchanged: the top level is the payload.
  const top = { authEntryXdr: ENTRY, payload: { transaction: 'not-xdr' } }
  assert.equal(stellarFacilitatorPayload(top), top)
  const inner = { transaction: 'AAAA' }
  assert.equal(stellarFacilitatorPayload({ x402Version: 2, payload: inner }), inner)
  // Nothing to pay with at either level: handed back whole, so the refusal names what is missing.
  const empty = { x402Version: 2, payload: { note: 'nothing' } }
  assert.equal(stellarFacilitatorPayload(empty), empty)
  const refused = await stellarVerify({ ...stockBody({}, { payTo: SELLER, amount: '2500000' }) }, deps())
  assert.equal(refused.body.isValid, false)
  assert.equal(refused.body.code, 'malformed_payload')
})

test('an accepted network that disagrees with the requirements is refused by name', async () => {
  const v2 = AUTH_V2_FACTS.V2_TRANSFER
  const b = stockBody({ transaction: V2_TRANSFER.envelopeXdr }, { payTo: v2.payTo, amount: v2.amount, network: 'stellar:pubnet' })
  const r = await stellarVerify({ ...b, paymentRequirements: { ...b.paymentRequirements, asset: PUBNET.settlementTokens![0].address } }, deps())
  assert.equal(r.httpStatus, 400)
  assert.equal(r.body.isValid, false)
  assert.equal(r.body.code, 'unsupported_network')
  assert.match(String(r.body.invalidReason), /stellar:testnet.*stellar:pubnet/)
})

test('settle answers a stock server in the shape its response schema requires', async () => {
  const r = await stellarSettle(
    stockBody({ authEntryXdr: ENTRY }, { payTo: SELLER, amount: '2500000' }),
    deps({
      broadcaster: 'oz',
      ozSubmit: async () => ({ ok: true, txHash: TX }),
      confirm: (async () => ({
        confirmed: true, txHash: TX, ledger: 4_147_945, from: BUYER,
        amountRaw: '2500000', asset: SAC, authNonce: NONCE,
      })) as never,
    }),
  )
  assert.equal(r.httpStatus, 200, String(r.body.errorReason ?? ''))
  // settleResponseSchema in @x402/core: success boolean, transaction string, network string.
  assert.equal(r.body.success, true)
  assert.equal(r.body.transaction, TX)
  assert.equal(r.body.network, 'stellar:testnet')
  assert.equal(r.body.payer, BUYER)
  // The v2 name, beside the name this body has always used for the same number.
  assert.equal(r.body.amount, '2500000')
  assert.equal(r.body.value, '2500000')
})
