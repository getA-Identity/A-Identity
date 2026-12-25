import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import {
  railStatus,
  railPaywallGate,
  railNetworks,
  railChallenge,
  railServeTool,
  railProof,
  railPaymentHeader,
  railPaidNetwork,
  railInputError,
  refreshCreditedRows,
  openApiDocument,
  toolPriceUsd,
  internalPayers,
  railResource,
  resourceUrl,
  GATEWAY_TOOLS,
  GATEWAY_FREE_TOOL,
  GATEWAY_TOOL_CARDS,
  GATEWAY_SIGNATURE_MIN_BYTES,
  GATEWAY_SIGNATURE_MAX_BYTES,
  type GatewayToolName,
} from './rail.js'
import { provenKind, clearKindCache, readBackTransfer, settleWithDeadline, type GatewayDeps, type GatewayKind, type GatewayRequirements, type GatewayTransfer, type GatewaySettleResponse } from './facilitator.js'
import { getChainById, CHAINS } from '../chains/index.js'
import { PRICES } from '../asp/payment.js'
import { RAIL_BASE_PRICES_USD } from '../x402-3009/rail.js'
import { loadGatewaySettlementsResult, persistGatewaySettlement, updateGatewaySettlement, GATEWAY_SETTLEMENTS_CAP, GATEWAY_UNCONFIRMED_CAP, type GatewaySettlementRecord } from '../storage.js'
import { sendChallenge } from '../http/shared.js'
import { arcSeasonReport } from '../arc/arc-season.js'
import { RETIRED_COMPROMISED, retiredAddresses } from '../chains/retired.js'

const base = getChainById('base')!
const PAY_TO = '0x000000000000000000000000000000000000dEaD'
const PAYER = '0x1111111111111111111111111111111111111111'
const NONCE = '0x' + 'ab'.repeat(32)
const BATCH_TX = '0x' + 'cd'.repeat(32)

const configured = { X402_GATEWAY_NETWORKS: base.caip2, X402_GATEWAY_PAYTO: PAY_TO } as NodeJS.ProcessEnv

/** The kind Gateway advertised for Base on 2026-09-10, shaped as the live response is. */
function liveKind(over: Partial<GatewayKind['extra']> = {}): GatewayKind {
  return {
    x402Version: 2,
    scheme: 'exact',
    network: base.caip2,
    extra: {
      name: 'GatewayWalletBatched',
      version: '1',
      verifyingContract: base.gateway!.wallet.toLowerCase(),
      minValiditySeconds: 604800,
      assets: [{ symbol: 'USDC', address: (base.contracts.usdc as string).toLowerCase(), decimals: 6 }],
      ...over,
    },
  }
}

type Spy = { settleCalls: unknown[]; searchCalls: unknown[]; persisted: GatewaySettlementRecord[]; updates: [string, unknown, string][] }

function deps(
  over: {
    kinds?: GatewayKind[]
    settle?: GatewaySettleResponse | Error
    transfers?: GatewayTransfer[] | Error
    handler?: (i: unknown) => Promise<unknown>
    rows?: GatewaySettlementRecord[]
    env?: NodeJS.ProcessEnv
  } = {},
): { d: GatewayDeps & Record<string, unknown>; spy: Spy } {
  const spy: Spy = { settleCalls: [], searchCalls: [], persisted: [], updates: [] }
  const d = {
    env: over.env ?? configured,
    origin: 'https://seller.example',
    now: () => Date.parse('2026-09-10T12:00:00Z'),
    sleep: async () => {},
    getSupported: async () => ({ kinds: over.kinds ?? [liveKind()] }),
    settle: async (_u: string, payload: unknown) => {
      spy.settleCalls.push(payload)
      if (over.settle instanceof Error) throw over.settle
      return over.settle ?? { success: true, transaction: 'tr-1', network: base.caip2, payer: PAYER }
    },
    searchTransfers: async (_u: string, params: unknown) => {
      spy.searchCalls.push(params)
      if (over.transfers instanceof Error) throw over.transfers
      return over.transfers ?? []
    },
    handlers: over.handler ? Object.fromEntries(GATEWAY_TOOLS.map((t) => [t, over.handler!])) : Object.fromEntries(GATEWAY_TOOLS.map((t) => [t, async () => ({ ok: true, tool: t })])),
    load: async () => over.rows ?? spy.persisted,
    persist: async (r: GatewaySettlementRecord) => {
      spy.persisted.push(r)
    },
    update: async (n: string, payer: string, patch: unknown) => {
      spy.updates.push([n, patch, payer])
    },
  }
  return { d, spy }
}

function transfer(over: Partial<GatewayTransfer> = {}): GatewayTransfer {
  return { id: 'tr-1', status: 'received', token: 'USDC', sendingNetwork: base.caip2, recipientNetwork: base.caip2, fromAddress: PAYER, toAddress: PAY_TO.toLowerCase(), amount: '1000', nonce: NONCE, ...over }
}

function header(over: Record<string, unknown> = {}, auth: Record<string, unknown> = {}): string {
  return Buffer.from(
    JSON.stringify({
      x402Version: 2,
      accepted: { scheme: 'exact', network: base.caip2, payTo: PAY_TO, amount: '1000' },
      payload: { signature: '0x' + '11'.repeat(65), authorization: { from: PAYER, to: PAY_TO, value: '1000', validAfter: '0', validBefore: '9999999999', nonce: NONCE, ...auth } },
      ...over,
    }),
  ).toString('base64')
}

test('the Gateway rail is fail-closed with an empty environment, and names what is missing', () => {
  const s = railStatus({} as NodeJS.ProcessEnv)
  assert.equal(s.configured, false)
  assert.match(s.reason ?? '', /X402_GATEWAY_NETWORKS/)
  const gate = railPaywallGate(s)
  assert.equal(gate.ok, false)
  if (!gate.ok) assert.equal(gate.httpStatus, 501)
})

test('a chain that declares no Circle Gateway cannot host the rail', () => {
  const s = railStatus({ X402_GATEWAY_NETWORKS: 'eip155:4663', X402_GATEWAY_PAYTO: PAY_TO } as NodeJS.ProcessEnv)
  assert.equal(s.configured, false)
  assert.match(s.reason ?? '', /no Circle Gateway/)
})

test('a payTo is required and never inferred', () => {
  const s = railStatus({ X402_GATEWAY_NETWORKS: base.caip2 } as NodeJS.ProcessEnv)
  assert.equal(s.configured, false)
  assert.match(s.reason ?? '', /X402_GATEWAY_PAYTO/)
})

test('the rail resolves Base by CAIP-2 and by slug, and refuses a network it was not configured for', () => {
  assert.equal(railStatus(configured).chain, 'base')
  assert.equal(railStatus(configured).facilitator, 'https://gateway-api.circle.com')
  assert.equal(railStatus({ ...configured, X402_GATEWAY_NETWORKS: 'base' }).chain, 'base')
  assert.deepEqual(railNetworks({ X402_GATEWAY_NETWORKS: ' eip155:8453, eip155:5042002 ,eip155:8453' } as NodeJS.ProcessEnv), ['eip155:8453', 'eip155:5042002'])
  const other = railStatus(configured, 'eip155:5042002')
  assert.equal(other.configured, false)
  assert.match(other.reason ?? '', /does not sell on/)
})

test('prices are read from the shared price list, not restated, and agree with the EIP-3009 rail', () => {
  for (const t of GATEWAY_TOOLS) {
    assert.equal(toolPriceUsd(t), Number(PRICES[`POST /tools/${t}`].replace('$', '')))
  }
  assert.equal(toolPriceUsd('verify_agent'), RAIL_BASE_PRICES_USD.verify_agent)
  assert.equal(toolPriceUsd('reputation_score'), RAIL_BASE_PRICES_USD.reputation_score)
  assert.equal(toolPriceUsd('risk_check'), RAIL_BASE_PRICES_USD.risk_check)
  assert.equal(toolPriceUsd('agent_passport'), RAIL_BASE_PRICES_USD.agent_passport)
  // Six paid tools, one free one, and every card names its required inputs.
  assert.equal(GATEWAY_TOOLS.length, 6)
  assert.equal(GATEWAY_TOOL_CARDS[GATEWAY_FREE_TOOL].required[0], 'agentId')
  assert.deepEqual(GATEWAY_TOOL_CARDS.counterparty_check.required, ['from', 'to'])
})

test('the kind is proven against the registry: a different verifyingContract or a missing USDC is refused', async () => {
  clearKindCache()
  const wrongWallet = await provenKind(base, deps({ kinds: [liveKind({ verifyingContract: '0x' + '99'.repeat(20) })] }).d)
  assert.equal(wrongWallet.ok, false)
  if (!wrongWallet.ok) assert.match(wrongWallet.reason, /registry expects/)
  clearKindCache()
  const noAsset = await provenKind(base, deps({ kinds: [liveKind({ assets: [{ symbol: 'USDC', address: '0x' + '77'.repeat(20), decimals: 6 }] })] }).d)
  assert.equal(noAsset.ok, false)
  if (!noAsset.ok) assert.match(noAsset.reason, /canonical USDC/)
  clearKindCache()
  const absent = await provenKind(base, deps({ kinds: [] }).d)
  assert.equal(absent.ok, false)
  if (!absent.ok) assert.match(absent.reason, /not advertising/)
  clearKindCache()
  const unreachable = await provenKind(base, { ...deps().d, getSupported: async () => { throw new Error('boom') } })
  assert.equal(unreachable.ok, false)
  if (!unreachable.ok) assert.match(unreachable.reason, /boom/)
})

test('a proven kind is cached, and a chain without a gateway is refused before any network call', async () => {
  clearKindCache()
  let reads = 0
  const d = { ...deps().d, getSupported: async () => { reads += 1; return { kinds: [liveKind()] } } }
  const first = await provenKind(base, d)
  const second = await provenKind(base, d)
  assert.equal(first.ok, true)
  assert.equal(second.ok, true)
  assert.equal(reads, 1)
  if (first.ok) {
    assert.equal(first.proven.asset.decimals, 6)
    assert.equal(first.proven.facilitator, base.gateway!.facilitator)
  }
  const rh = await provenKind(getChainById('rhchain')!, d)
  assert.equal(rh.ok, false)
  assert.equal(reads, 1)
})

test('the challenge is x402 v2 with one proven accepts entry, the exact price in units, and an absolute resource URL', async () => {
  clearKindCache()
  const c = await railChallenge('risk_check', railStatus(configured), deps().d)
  assert.equal(c.httpStatus, 402)
  const body = c.body as { x402Version: number; accepts: Record<string, unknown>[]; resource: { url: string }; tool: { price: { totalUsd: number; settlementFeeUsd: number } } }
  assert.equal(body.x402Version, 2)
  assert.equal(body.accepts.length, 1)
  const a = body.accepts[0]
  assert.equal(a.scheme, 'exact')
  assert.equal(a.network, base.caip2)
  assert.equal(a.amount, '5000')
  assert.equal(a.maxAmountRequired, '5000')
  assert.equal(a.payTo, PAY_TO.toLowerCase())
  assert.equal(a.asset, (base.contracts.usdc as string).toLowerCase())
  const extra = a.extra as Record<string, unknown>
  assert.equal(extra.name, 'GatewayWalletBatched')
  assert.equal(extra.version, '1')
  assert.equal(extra.verifyingContract, base.gateway!.wallet.toLowerCase())
  assert.equal(extra.domainVerified, true)
  assert.equal(body.resource.url, 'https://seller.example/api/x402/gateway/tools/risk_check')
  assert.equal(body.tool.price.totalUsd, 0.005)
  assert.equal(body.tool.price.settlementFeeUsd, 0)
})

test('no proven kind means 503 and no challenge, never a challenge nobody can settle', async () => {
  clearKindCache()
  const c = await railChallenge('verify_agent', railStatus(configured), deps({ kinds: [liveKind({ verifyingContract: '0x' + '99'.repeat(20) })] }).d)
  assert.equal(c.httpStatus, 503)
  assert.match((c.body as { reason: string }).reason, /registry expects/)
  clearKindCache()
})

test('missing input is a 400 BEFORE settle is called, so no money moves for a call that cannot run', async () => {
  clearKindCache()
  const { d, spy } = deps()
  const out = await railServeTool('counterparty_check', { from: '#1' }, header(), railStatus(configured), d)
  assert.equal(out.httpStatus, 400)
  assert.equal(spy.settleCalls.length, 0)
  assert.equal(railInputError('counterparty_check', { from: '#1' }), 'to is required')
  assert.equal(railInputError('verify_agent', { agentId: '#1' }), null)
})

test('wrong recipient, wrong amount, a bad nonce and a malformed header are all refused locally with a fresh challenge', async () => {
  clearKindCache()
  const { d, spy } = deps()
  const status = railStatus(configured)
  const cases: [string, string][] = [
    [header({}, { to: PAYER }), 'authorization.to must be'],
    [header({}, { value: '999' }), 'authorization.value must be exactly 1000'],
    [header({}, { nonce: '0x1234' }), 'nonce must be a 32-byte'],
    ['not-base64-json', 'not base64-encoded JSON'],
  ]
  for (const [h, why] of cases) {
    const out = await railServeTool('verify_agent', { agentId: '#73232' }, h, status, d)
    assert.equal(out.httpStatus, 402, why)
    assert.match((out.body as { verifyError: string }).verifyError, new RegExp(why))
  }
  assert.equal(spy.settleCalls.length, 0)
  assert.equal(spy.persisted.length, 0)
})

test('an authorization field of the wrong type is refused before the settle call; the same document with strings, or with its value as a whole number, is credited', async () => {
  const status = railStatus(configured)
  const serve = async (paymentHeader: string) => {
    clearKindCache()
    let served = 0
    // The stand-in settles and reads back the credit, so whatever reaches Gateway here is served.
    const { d, spy } = deps({ transfers: [transfer()], handler: async () => { served += 1; return { verdict: 'ALLOW' } } })
    const out = await railServeTool('verify_agent', { agentId: '#73232' }, paymentHeader, status, d)
    return { out, spy, served }
  }
  // Each field once as a one-element array holding the value a buyer would send, and once as a
  // number. A pattern or a string comparison reads the first as the string inside it. The value
  // is the one field a whole number is a second form of (further down), so its number cases
  // here are the numbers that are no whole amount.
  const cases: [string, Record<string, unknown>, RegExp][] = [
    ['to as a one-element array', { to: [PAY_TO] }, /authorization\.to must be/],
    ['to as a number', { to: 5 }, /authorization\.to must be/],
    ['to as an object', { to: { address: PAY_TO } }, /authorization\.to must be/],
    ['value as a one-element array', { value: ['1000'] }, /authorization\.value must be exactly 1000/],
    ['value as an object', { value: { amount: '1000' } }, /authorization\.value must be exactly 1000/],
    ['value as true', { value: true }, /authorization\.value must be exactly 1000/],
    ['value as a fraction', { value: 1000.5 }, /authorization\.value must be exactly 1000/],
    ['value as a negative number', { value: -1000 }, /authorization\.value must be exactly 1000/],
    ['value as another whole number', { value: 999 }, /authorization\.value must be exactly 1000/],
    ['nonce as a one-element array', { nonce: [NONCE] }, /nonce must be a 32-byte/],
    ['nonce as a number', { nonce: 7 }, /nonce must be a 32-byte/],
    ['from as a one-element array', { from: [PAYER] }, /authorization\.from must be a 0x address/],
    ['from as a number', { from: 7 }, /authorization\.from must be a 0x address/],
  ]
  for (const [label, auth, why] of cases) {
    const { out, spy, served } = await serve(header({}, auth))
    assert.equal(out.httpStatus, 402, label)
    assert.match((out.body as { verifyError: string }).verifyError, why, label)
    assert.equal(spy.settleCalls.length, 0, `${label}: nothing is sent to Gateway`)
    assert.equal(spy.searchCalls.length, 0, label)
    assert.equal(spy.persisted.length, 0, `${label}: no row`)
    assert.equal(served, 0, label)
  }
  // A header that is JSON null is no document: the same refusal as any other non-document.
  for (const text of ['null', '7', '"text"']) {
    const { out, spy } = await serve(Buffer.from(text).toString('base64'))
    assert.equal(out.httpStatus, 402, text)
    assert.match((out.body as { verifyError: string }).verifyError, /payload\.authorization and payload\.signature are required/, text)
    assert.equal(spy.settleCalls.length, 0, text)
    assert.equal(spy.persisted.length, 0, text)
  }
  // The same document with every field a string goes through: one settle call, one credited row.
  const { out, spy, served } = await serve(header())
  assert.equal(out.httpStatus, 200)
  assert.equal(served, 1)
  assert.equal(spy.settleCalls.length, 1)
  assert.equal(spy.persisted.length, 1)
  assert.equal(spy.persisted[0].outcome, 'credited')
  assert.equal(spy.persisted[0].payer, PAYER)
  assert.equal(spy.persisted[0].authNonce, NONCE)
  // The price as a whole number is the same price, as it always was: a client that signs with a
  // number sends that number. It goes to Gateway as sent and the row records the price.
  const whole = await serve(header({}, { value: 1000 }))
  assert.equal(whole.out.httpStatus, 200)
  assert.equal(whole.served, 1)
  assert.equal(whole.spy.settleCalls.length, 1)
  assert.equal((whole.spy.settleCalls[0] as { payload: { authorization: { value: unknown } } }).payload.authorization.value, 1000)
  assert.equal(whole.spy.persisted.length, 1)
  assert.equal(whole.spy.persisted[0].outcome, 'credited')
  assert.equal(whole.spy.persisted[0].value, '1000')
})

// -- the fields the rail only forwards --------------------------------------------------

/** The document header() writes, as an object a case can change one field of. */
type PaymentDocument = { [key: string]: unknown; payload: { [key: string]: unknown; authorization: Record<string, unknown> } }
const plainDocument = (): PaymentDocument => JSON.parse(Buffer.from(header(), 'base64').toString('utf8')) as PaymentDocument
const asHeader = (doc: unknown): string => Buffer.from(JSON.stringify(doc)).toString('base64')
const withSignature = (signature: unknown): string => {
  const doc = plainDocument()
  doc.payload.signature = signature
  return asHeader(doc)
}
const withTime = (field: 'validAfter' | 'validBefore', value: unknown): string => {
  const doc = plainDocument()
  doc.payload.authorization[field] = value
  return asHeader(doc)
}
const withTop = (field: string, value: unknown): string => asHeader({ ...plainDocument(), [field]: value })
const without = (remove: (doc: PaymentDocument) => void): string => {
  const doc = plainDocument()
  remove(doc)
  return asHeader(doc)
}
const hexBytes = (bytes: number): string => '0x' + 'ab'.repeat(bytes)

/** One paid call against stand-ins that settle and read the credit back: whatever reaches the settle call is served. */
async function servePaid(paymentHeader: string) {
  clearKindCache()
  let served = 0
  const { d, spy } = deps({ transfers: [transfer()], handler: async () => { served += 1; return { verdict: 'ALLOW' } } })
  const out = await railServeTool('verify_agent', { agentId: '#73232' }, paymentHeader, railStatus(configured), d)
  return { out, spy, served }
}

test('the fields this rail only forwards are held to what a buyer client writes: any other form is refused before the settle call, and no row is written', async () => {
  assert.equal(GATEWAY_SIGNATURE_MIN_BYTES, 65)
  assert.equal(GATEWAY_SIGNATURE_MAX_BYTES, 8192)
  const SIGNATURE = /^payload\.signature must be 0x hex of 65 to 8192 bytes$/
  const TIMES = /^authorization\.validAfter and authorization\.validBefore must each be a whole number of seconds, as at most 78 digits$/
  const ACCEPTED = /^accepted must be the offer this payment answers, as an object, or be left out$/
  const VERSION = /^x402Version must be the number 1 or 2, or be left out$/
  const REQUIRED = /^payload\.authorization and payload\.signature are required$/
  // A number larger than any double holds is written as JSON text: JSON.stringify has no form for it.
  const pastAnyDouble = (field: 'validAfter' | 'validBefore') => Buffer.from(JSON.stringify(plainDocument()).replace(`"${field}":"${field === 'validAfter' ? '0' : '9999999999'}"`, `"${field}":1e400`)).toString('base64')
  assert.notEqual(pastAnyDouble('validAfter'), header())
  assert.notEqual(pastAnyDouble('validBefore'), header())

  const cases: [string, string, RegExp][] = [
    ['signature: empty', withSignature(''), SIGNATURE],
    ['signature: one letter', withSignature('x'), SIGNATURE],
    ['signature: the prefix alone', withSignature('0x'), SIGNATURE],
    ['signature: 9,002 characters that are not hex', withSignature('0x' + 'z'.repeat(9000)), SIGNATURE],
    ['signature: one U+0000', withSignature(String.fromCharCode(0)), SIGNATURE],
    ['signature: half a surrogate pair', withSignature(String.fromCharCode(0xd800)), SIGNATURE],
    ['signature: 64 bytes', withSignature(hexBytes(64)), SIGNATURE],
    ['signature: 65 bytes and one digit more', withSignature(hexBytes(65) + 'a'), SIGNATURE],
    ['signature: an upper-case prefix', withSignature('0X' + 'ab'.repeat(65)), SIGNATURE],
    ['signature: no prefix', withSignature('ab'.repeat(66)), SIGNATURE],
    ['signature: one digit that is not hex', withSignature(hexBytes(64) + 'zz'), SIGNATURE],
    ['signature: one byte over the bound', withSignature(hexBytes(8193)), SIGNATURE],
    ['signature: a number', withSignature(5), REQUIRED],
    ['signature: a one-element array', withSignature([hexBytes(65)]), REQUIRED],
    ['signature: null', withSignature(null), REQUIRED],
    ['accepted: a number', withTop('accepted', 5), ACCEPTED],
    ['accepted: zero', withTop('accepted', 0), ACCEPTED],
    ['accepted: true', withTop('accepted', true), ACCEPTED],
    ['accepted: false', withTop('accepted', false), ACCEPTED],
    ['accepted: a string', withTop('accepted', 'x'), ACCEPTED],
    ['accepted: an empty string', withTop('accepted', ''), ACCEPTED],
    ['accepted: a list', withTop('accepted', []), ACCEPTED],
    ['accepted: a list holding an offer', withTop('accepted', [{ network: base.caip2 }]), ACCEPTED],
    ['x402Version: the digit as a string', withTop('x402Version', '2'), VERSION],
    ['x402Version: the older digit as a string', withTop('x402Version', '1'), VERSION],
    ['x402Version: 0', withTop('x402Version', 0), VERSION],
    ['x402Version: 3', withTop('x402Version', 3), VERSION],
    ['x402Version: 99', withTop('x402Version', 99), VERSION],
    ['x402Version: 2.5', withTop('x402Version', 2.5), VERSION],
    ['x402Version: null', withTop('x402Version', null), VERSION],
    ['x402Version: true', withTop('x402Version', true), VERSION],
    ['x402Version: an object', withTop('x402Version', {}), VERSION],
    ['x402Version: a list', withTop('x402Version', []), VERSION],
  ]
  for (const field of ['validAfter', 'validBefore'] as const) {
    const forms: [string, unknown][] = [
      ['-1', -1],
      ['1.5', 1.5],
      ['a whole number no double holds exactly', 2 ** 53],
      ['true', true],
      ['null', null],
      ['an object', {}],
      ['a nested object', { a: { b: [1, 2, 3] } }],
      ['a list', []],
      ['a one-element list', ['0']],
      ['a word', 'x'],
      ['an empty string', ''],
      ['a signed string', '-1'],
      ['a fraction as a string', '1.5'],
      ['a string with a space', ' 1'],
      ['an exponent as a string', '1e3'],
      ['hex as a string', '0x10'],
      ['79 digits', '9'.repeat(79)],
      ['4,002 digits', '9'.repeat(4002)],
    ]
    for (const [label, value] of forms) cases.push([`${field}: ${label}`, withTime(field, value), TIMES])
    cases.push([`${field}: a number past any double`, pastAnyDouble(field), TIMES])
    cases.push([`${field}: left out`, without((doc) => delete doc.payload.authorization[field]), TIMES])
  }
  // These come last: a document that was always refused is refused in the same words as before.
  const both = plainDocument()
  both.payload.authorization.nonce = 'x'
  delete both.payload.authorization.validAfter
  cases.push(['a nonce and a time no client writes: the older reason', asHeader(both), /^authorization\.nonce must be a 32-byte hex value$/])
  for (const [label, paymentHeader, why] of cases) {
    const { out, spy, served } = await servePaid(paymentHeader)
    assert.equal(out.httpStatus, 402, label)
    assert.match((out.body as { verifyError: string }).verifyError, why, label)
    assert.ok(Array.isArray((out.body as { accepts: unknown[] }).accepts), `${label}: the refusal is the rail's own challenge`)
    assert.equal(spy.settleCalls.length, 0, `${label}: nothing is sent to Gateway`)
    assert.equal(spy.searchCalls.length, 0, label)
    assert.equal(spy.persisted.length, 0, `${label}: no row`)
    assert.equal(served, 0, label)
  }
})

test('every form a buyer client writes for those fields still settles, and goes to Gateway as sent', async () => {
  const settles = async (label: string, paymentHeader: string) => {
    const { out, spy, served } = await servePaid(paymentHeader)
    assert.equal(out.httpStatus, 200, label)
    assert.equal(served, 1, label)
    assert.equal(spy.settleCalls.length, 1, label)
    assert.equal(spy.persisted.length, 1, label)
    assert.equal(spy.persisted[0].outcome, 'credited', label)
    return spy.settleCalls[0] as PaymentDocument
  }
  for (const [label, signature] of [
    ['65 bytes, the lower bound', hexBytes(65)],
    ['66 bytes', hexBytes(66)],
    ['upper-case digits', '0x' + 'AB'.repeat(65)],
    ['8,192 bytes, the upper bound', hexBytes(8192)],
  ] as const) {
    assert.equal((await settles(`signature: ${label}`, withSignature(signature))).payload.signature, signature, label)
  }
  for (const field of ['validAfter', 'validBefore'] as const) {
    for (const value of ['0', '00012', '9'.repeat(78), 0, 5, Number.MAX_SAFE_INTEGER]) {
      assert.equal((await settles(`${field}: ${String(value).slice(0, 20)}`, withTime(field, value))).payload.authorization[field], value, field)
    }
  }
  // An offer object goes out as the document holds it, another amount included: the rail's own
  // requirements travel beside the document, and Gateway holds the payment to those.
  for (const offer of [{}, { scheme: 'exact', network: base.caip2, payTo: PAYER, amount: '5' }]) {
    assert.deepEqual((await settles('accepted: an object', withTop('accepted', offer))).accepted, offer)
  }
  // No offer in the document, or null: the rail states its own.
  for (const [label, paymentHeader] of [
    ['accepted: null', withTop('accepted', null)],
    ['accepted: left out', without((doc) => delete doc.accepted)],
  ] as const) {
    const ours = (await settles(label, paymentHeader)).accepted as GatewayRequirements
    assert.deepEqual([ours.scheme, ours.network, ours.amount, ours.payTo], ['exact', base.caip2, '1000', PAY_TO.toLowerCase()], label)
  }
  assert.equal((await settles('x402Version: 2', withTop('x402Version', 2))).x402Version, 2)
  // Version 1 goes on as sent, with its network at the top as that version writes it.
  const older = await settles('x402Version: 1', without((doc) => {
    doc.x402Version = 1
    doc.scheme = 'exact'
    doc.network = base.caip2
    delete doc.accepted
  }))
  assert.deepEqual([older.x402Version, older.scheme, older.network], [1, 'exact', base.caip2])
  assert.equal((await settles('x402Version: 1 with an offer', withTop('x402Version', 1))).x402Version, 1)
  assert.equal('x402Version' in (await settles('x402Version: left out', without((doc) => delete doc.x402Version))), false)
})

test('the settle call is handed our own resource, whatever resource the document names, and every other field as sent', async () => {
  const ours = { url: 'https://seller.example/api/x402/gateway/tools/verify_agent', description: GATEWAY_TOOL_CARDS.verify_agent.description, mimeType: 'application/json' }
  for (const named of [{ url: 'https://other.example/x', description: 5 }, 'https://other.example/x', 7, null, ['https://other.example/x'], ours]) {
    const plain = plainDocument()
    const sent: Record<string, unknown> = { x402Version: 2, resource: named, accepted: plain.accepted, payload: plain.payload, extensions: { note: 'kept' }, anything: 'x'.repeat(50) }
    const { out, spy } = await servePaid(asHeader(sent))
    assert.equal(out.httpStatus, 200)
    const forwarded = spy.settleCalls[0] as Record<string, unknown>
    assert.deepEqual(forwarded.resource, ours, `a document naming ${JSON.stringify(named)}`)
    // The keys go out in the order they always did: the resource first, then the document's own.
    assert.deepEqual(Object.keys(forwarded), ['resource', 'x402Version', 'accepted', 'payload', 'extensions', 'anything'])
    for (const key of ['x402Version', 'accepted', 'payload', 'extensions', 'anything']) {
      assert.equal(JSON.stringify(forwarded[key]), JSON.stringify(sent[key]), `${key} goes out as sent`)
    }
  }
})

test("a document written by the SDK's own client reaches the settle call byte for byte as it did before, for every tool", async () => {
  clearKindCache()
  const { GatewayClient } = await import('@circle-fin/x402-batching/client')
  // A key made for this test, holding nothing. The RPC it is given is a loopback port nothing
  // listens on: paying reads no chain, and no read could leave this machine.
  const buyerKey = generatePrivateKey()
  const buyer = privateKeyToAccount(buyerKey).address
  const status = railStatus(configured)
  type Seen = { sent: PaymentDocument; forwarded: unknown; requirements: GatewayRequirements }
  const seen: Seen[] = []
  let sent = plainDocument()
  const { d, spy } = deps({ handler: async () => ({ verdict: 'ALLOW' }) })
  Object.assign(d, {
    settle: async (_u: string, forwarded: unknown, requirements: GatewayRequirements) => {
      seen.push({ sent, forwarded, requirements })
      return { success: true, transaction: 'tr-sdk', network: base.caip2, payer: buyer }
    },
    // Gateway's transfer for the authorization the client just signed.
    searchTransfers: async () => {
      const last = seen[seen.length - 1]
      return [transfer({ id: 'tr-sdk', fromAddress: buyer, nonce: last.sent.payload.authorization.nonce as string, amount: last.requirements.amount })]
    },
  })
  // The two answers of the tool route (http/x402-gateway-routes.ts): the challenge for a request
  // with no payment header, the rail's answer for one that carries it.
  const server = http.createServer((req, res) => {
    void (async () => {
      const tool = new URL(req.url ?? '/', 'http://localhost').pathname.split('/').pop() as GatewayToolName
      const rail = { ...d, origin: `http://${req.headers.host}` }
      const paymentHeader = railPaymentHeader(req.headers)
      if (!paymentHeader) {
        const challenge = await railChallenge(tool, status, rail)
        sendChallenge(res, challenge.httpStatus, challenge.body)
        return
      }
      sent = JSON.parse(Buffer.from(paymentHeader, 'base64').toString('utf8')) as PaymentDocument
      const out = await railServeTool(tool, { agentId: '#73232', from: '#1', to: '#2' }, paymentHeader, status, rail)
      for (const [k, v] of Object.entries(out.headers ?? {})) res.setHeader(k, v)
      sendChallenge(res, out.httpStatus, out.body)
    })().catch((e) => {
      res.statusCode = 500
      res.end(String(e))
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  try {
    const client = new GatewayClient({ chain: 'base', privateKey: buyerKey, rpcUrl: 'http://127.0.0.1:9' })
    for (const tool of GATEWAY_TOOLS) {
      const paid = await client.pay<{ verdict: string }>(`${origin}${railResource(tool)}`)
      assert.equal(paid.status, 200, tool)
      assert.equal(paid.data.verdict, 'ALLOW', tool)
      assert.equal(paid.transaction, 'tr-sdk', tool)
      const last = seen[seen.length - 1]
      assert.equal(paid.amount, BigInt(last.requirements.amount), tool)

      // What the client wrote. The checks before the settle call are sized to this.
      assert.deepEqual(Object.keys(last.sent), ['x402Version', 'payload', 'resource', 'accepted'], tool)
      assert.deepEqual(Object.keys(last.sent.payload), ['authorization', 'signature'], tool)
      const auth = last.sent.payload.authorization
      assert.deepEqual(Object.keys(auth), ['from', 'to', 'value', 'validAfter', 'validBefore', 'nonce'], tool)
      assert.equal(last.sent.x402Version, 2, tool)
      assert.match(last.sent.payload.signature as string, /^0x[0-9a-f]{130}$/, `${tool}: a plain key signs 65 bytes`)
      for (const time of [auth.validAfter, auth.validBefore]) {
        assert.equal(typeof time, 'string', tool)
        assert.match(time as string, /^[0-9]{1,78}$/, tool)
      }
      assert.equal(auth.from, buyer, tool)

      // The client echoes the resource of the challenge it answered, which is the one the rail
      // builds for the paid request, so the settle call is handed the same text either way.
      const ours = { url: resourceUrl(tool, origin), description: GATEWAY_TOOL_CARDS[tool].description, mimeType: 'application/json' }
      assert.equal(JSON.stringify(last.sent.resource), JSON.stringify(ours), `${tool}: the document names our own resource`)
      // What the settle call was handed before our resource was placed over the document's: the
      // resource first, then the document's own keys, its own resource and offer among them.
      const before = { resource: ours, ...last.sent, accepted: last.sent.accepted ?? last.requirements }
      assert.equal(JSON.stringify(last.forwarded), JSON.stringify(before), `${tool}: not one byte of the document differs`)
    }
    assert.equal(seen.length, GATEWAY_TOOLS.length, 'one settle call per paid request')
    assert.deepEqual(spy.persisted.map((r) => [r.tool, r.outcome, r.payer]), GATEWAY_TOOLS.map((t) => [t, 'credited', buyer.toLowerCase()]))
  } finally {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
})

test('a payment on a network the seller did not configure is refused, never redirected', async () => {
  clearKindCache()
  const { d, spy } = deps()
  const out = await railServeTool('verify_agent', { agentId: '#73232' }, header({ accepted: { network: 'eip155:5042002' } }), railStatus(configured), d)
  assert.equal(out.httpStatus, 402)
  assert.match((out.body as { verifyError: string }).verifyError, /does not sell on/)
  assert.equal(spy.settleCalls.length, 0)
  assert.equal(railPaidNetwork({ accepted: { network: 'eip155:1' } }), 'eip155:1')
  assert.equal(railPaidNetwork({ network: 'eip155:2', accepted: { network: 'eip155:1' } }), 'eip155:2')
  assert.equal(railPaidNetwork({}), undefined)
})

test('Gateway refusing the payment is a 402 with its reason, and nothing is recorded', async () => {
  clearKindCache()
  const { d, spy } = deps({ settle: { success: false, errorReason: 'insufficient balance' } })
  const out = await railServeTool('verify_agent', { agentId: '#73232' }, header(), railStatus(configured), d)
  assert.equal(out.httpStatus, 402)
  assert.match((out.body as { verifyError: string }).verifyError, /insufficient balance/)
  assert.equal(spy.settleCalls.length, 1)
  assert.equal(spy.persisted.length, 0)
})

for (const [label, settle] of [
  ['that throws', new Error('gateway down')],
  ['with no usable answer', { success: false, unknown: true, errorReason: 'gateway down' }],
] as const) {
  test(`a settle call ${label} is unknown, not refused: 502, no challenge, an unconfirmed row, nothing served`, async () => {
    clearKindCache()
    let served = 0
    const { d, spy } = deps({ settle, handler: async () => { served += 1; return {} } })
    const out = await railServeTool('verify_agent', { agentId: '#73232' }, header(), railStatus(configured), d)
    assert.equal(out.httpStatus, 502)
    const body = out.body as { error: string; reason: string; accepts?: unknown }
    assert.equal(body.error, 'settlement unknown')
    assert.match(body.reason, /gateway down/)
    assert.equal(body.accepts, undefined, 'a challenge would invite a second signature')
    assert.equal(served, 0)
    assert.equal(spy.searchCalls.length, 0)
    assert.equal(spy.persisted.length, 1)
    assert.equal(spy.persisted[0].outcome, 'unconfirmed')
    assert.equal(spy.persisted[0].authNonce, NONCE.toLowerCase())
  })
}

test('an unknown settle whose row cannot be written is still 502 unknown, and says the row is missing', async () => {
  clearKindCache()
  const { d } = deps({ settle: new Error('gateway down') })
  const out = await railServeTool('verify_agent', { agentId: '#73232' }, header(), railStatus(configured), { ...d, persist: async () => { throw new Error('db down') } })
  assert.equal(out.httpStatus, 502)
  assert.match((out.body as { note: string }).note, /could not be written/)
})

test('a stalled settle is labeled unknown at its deadline; an answer in time and a throw pass through', async () => {
  const stalled = await settleWithDeadline(new Promise(() => {}), 5)
  assert.equal(stalled.success, false)
  assert.equal(stalled.unknown, true)
  assert.match(stalled.errorReason ?? '', /did not answer within 5 ms/)
  const refused = await settleWithDeadline(Promise.resolve({ success: false, errorReason: 'insufficient balance' }), 1000)
  assert.equal(refused.unknown, undefined, "Gateway's own refusal is a refusal")
  await assert.rejects(settleWithDeadline(Promise.reject(new Error('boom')), 1000), /boom/)
})

test('a credited payment is read back, recorded as credited, served, and receipted in PAYMENT-RESPONSE', async () => {
  clearKindCache()
  let served = 0
  const { d, spy } = deps({ transfers: [transfer()], handler: async () => { served += 1; return { verdict: 'ALLOW' } } })
  const out = await railServeTool('verify_agent', { agentId: '#73232' }, header(), railStatus(configured), d)
  assert.equal(out.httpStatus, 200)
  assert.equal(served, 1)
  assert.equal(spy.persisted.length, 1)
  const rec = spy.persisted[0]
  assert.equal(rec.outcome, 'credited')
  assert.equal(rec.value, '1000')
  assert.equal(rec.amountUsd, 0.001)
  assert.equal(rec.payer, PAYER)
  assert.equal(rec.payTo, PAY_TO.toLowerCase())
  assert.equal(rec.authNonce, NONCE)
  assert.equal(rec.transferId, 'tr-1')
  assert.equal(rec.gatewayStatus, 'received')
  assert.equal(rec.confirmedBy, 'gateway-transfers-api')
  assert.equal(rec.tx, undefined)
  const body = out.body as { verdict: string; settlement: GatewaySettlementRecord }
  assert.equal(body.verdict, 'ALLOW')
  assert.equal(body.settlement.outcome, 'credited')
  const receipt = JSON.parse(Buffer.from(out.headers!['PAYMENT-RESPONSE'], 'base64').toString()) as { success: boolean; transaction: string; payer: string; amount: string }
  assert.equal(receipt.success, true)
  assert.equal(receipt.transaction, 'tr-1')
  assert.equal(receipt.payer, PAYER)
  assert.equal(receipt.amount, '1000')
  // The settle call carried the resource Gateway requires and the buyer's own payload.
  const sent = spy.settleCalls[0] as { resource: { url: string }; payload: { authorization: { nonce: string } } }
  assert.equal(sent.resource.url, 'https://seller.example/api/x402/gateway/tools/verify_agent')
  assert.equal(sent.payload.authorization.nonce, NONCE)
})

test('settle success without a readable transfer is NOT served: 502, recorded as unconfirmed', async () => {
  clearKindCache()
  let served = 0
  const { d, spy } = deps({ transfers: [], handler: async () => { served += 1; return {} } })
  const out = await railServeTool('verify_agent', { agentId: '#73232' }, header(), railStatus(configured), d)
  assert.equal(out.httpStatus, 502)
  assert.equal(served, 0)
  assert.equal(spy.persisted[0].outcome, 'unconfirmed')
  assert.equal(spy.persisted[0].transferId, 'tr-1')
  // Four attempts by nonce, plus the fall-back lookup by id on each empty round.
  assert.ok(spy.searchCalls.length >= 4)
  assert.match((out.body as { note: string }).note, /Nothing was served/)
})

test('a transfer to the wrong recipient or for the wrong amount does not confirm the payment', async () => {
  clearKindCache()
  const { d, spy } = deps({ transfers: [transfer({ toAddress: PAYER }), transfer({ amount: '2000' })] })
  const out = await railServeTool('verify_agent', { agentId: '#73232' }, header(), railStatus(configured), d)
  assert.equal(out.httpStatus, 502)
  assert.match((out.body as { reason: string }).reason, /none to/)
  assert.equal(spy.persisted[0].outcome, 'unconfirmed')
})

test('a transfer already completed carries the batch hash and a Base explorer link derived from the registry', async () => {
  clearKindCache()
  const { d, spy } = deps({ transfers: [transfer({ status: 'completed', txHash: BATCH_TX, amount: '10000' })] })
  const out = await railServeTool('agent_passport', { agentId: '#73232' }, header({}, { value: '10000' }), railStatus(configured), d)
  assert.equal(out.httpStatus, 200)
  const rec = spy.persisted[0]
  assert.equal(rec.outcome, 'completed')
  assert.equal(rec.tx, BATCH_TX)
  assert.equal(rec.explorerUrl, `${base.explorer}/tx/${BATCH_TX}`)
  assert.equal(rec.amountUsd, 0.01)
})

test('a transfer Gateway reports as failed is recorded as failed and not served', async () => {
  clearKindCache()
  let served = 0
  const { d, spy } = deps({ transfers: [transfer({ status: 'failed' })], handler: async () => { served += 1; return {} } })
  const out = await railServeTool('verify_agent', { agentId: '#73232' }, header(), railStatus(configured), d)
  assert.equal(out.httpStatus, 502)
  assert.equal(served, 0)
  assert.equal(spy.persisted[0].outcome, 'failed')
})

test('a handler failure after the credit is a 500 that still carries the settlement', async () => {
  clearKindCache()
  const { d, spy } = deps({ transfers: [transfer()], handler: async () => { throw new Error('rpc timeout') } })
  const out = await railServeTool('verify_agent', { agentId: '#73232' }, header(), railStatus(configured), d)
  assert.equal(out.httpStatus, 500)
  assert.equal(spy.persisted.length, 1)
  const body = out.body as { reason: string; settlement: GatewaySettlementRecord }
  assert.match(body.reason, /rpc timeout/)
  assert.equal(body.settlement.outcome, 'credited')
})

test('the read-back retries with the injected sleep and falls back to the transfer id when the nonce search is empty', async () => {
  let calls = 0
  const d: GatewayDeps = {
    env: configured,
    sleep: async () => {},
    searchTransfers: async (_u, p) => {
      calls += 1
      if ('id' in p && p.id === 'tr-9') return [transfer({ id: 'tr-9', nonce: undefined })]
      return []
    },
  }
  const r = await readBackTransfer(base, { nonce: NONCE, payTo: PAY_TO, value: '1000', payer: PAYER, transferId: 'tr-9' }, d, { attempts: 3, delayMs: 1 })
  assert.ok(r.transfer)
  assert.equal(r.transfer?.id, 'tr-9')
  assert.equal(calls, 2)
  const miss = await readBackTransfer(base, { nonce: NONCE, payTo: PAY_TO, value: '1000' }, { ...d, searchTransfers: async () => { throw new Error('503') } }, { attempts: 2, delayMs: 1 })
  assert.equal(miss.transfer, null)
  if (!miss.transfer) assert.match(miss.reason, /503/)
})

test('the payment header is read under both names, v2 first', () => {
  assert.equal(railPaymentHeader({ 'payment-signature': ' abc ' }), 'abc')
  assert.equal(railPaymentHeader({ 'x-payment': 'v1' }), 'v1')
  assert.equal(railPaymentHeader({ 'payment-signature': 'v2', 'x-payment': 'v1' }), 'v2')
  assert.equal(railPaymentHeader({}), '')
})

test('the proof counts credits, separates on-chain batches, labels internal payers and shows failures', async () => {
  const rows: GatewaySettlementRecord[] = [
    { ts: '2026-09-10T00:00:00Z', outcome: 'credited', tool: 'verify_agent', resource: '/r', network: base.caip2, asset: 'a', assetSymbol: 'USDC', assetDecimals: 6, value: '1000', amountUsd: 0.001, payer: PAYER, payTo: PAY_TO, authNonce: '0x1', confirmedBy: 'gateway-transfers-api', facilitator: 'f' },
    { ts: '2026-09-10T00:00:01Z', outcome: 'completed', tool: 'risk_check', resource: '/r', network: base.caip2, asset: 'a', assetSymbol: 'USDC', assetDecimals: 6, value: '5000', amountUsd: 0.005, payer: '0x2222222222222222222222222222222222222222', payTo: PAY_TO, authNonce: '0x2', tx: BATCH_TX, confirmedBy: 'gateway-transfers-api', facilitator: 'f' },
    { ts: '2026-09-10T00:00:02Z', outcome: 'unconfirmed', tool: 'risk_check', resource: '/r', network: base.caip2, asset: 'a', assetSymbol: 'USDC', assetDecimals: 6, value: '5000', amountUsd: 0.005, payer: PAYER, payTo: PAY_TO, authNonce: '0x3', confirmedBy: 'gateway-transfers-api', facilitator: 'f' },
    { ts: '2026-09-10T00:00:03Z', outcome: 'failed', tool: 'risk_check', resource: '/r', network: base.caip2, asset: 'a', assetSymbol: 'USDC', assetDecimals: 6, value: '5000', amountUsd: 0.005, payer: PAYER, payTo: PAY_TO, authNonce: '0x4', confirmedBy: 'gateway-transfers-api', facilitator: 'f' },
  ]
  const env = { ...configured, X402_GATEWAY_INTERNAL_PAYERS: PAYER } as NodeJS.ProcessEnv
  const p = await railProof(railStatus(env), { env, load: async () => rows })
  assert.equal(p.credited, 2)
  assert.equal(p.onChain, 1)
  assert.equal(p.totalUsd, 0.006)
  assert.equal(p.internalSettlements, 1)
  assert.equal(p.internalUsd, 0.001)
  assert.equal(p.externalSettlements, 1)
  assert.equal(p.externalUsd, 0.005)
  assert.equal(p.unconfirmed, 1)
  assert.equal(p.failed, 1)
  assert.deepEqual(p.byTool.risk_check, { count: 1, usd: 0.005 })
  assert.equal(p.byNetwork[base.caip2].assetSymbol, 'USDC')
  assert.equal(p.recent[0].authNonce, '0x4')
  assert.match(p.note, /not revenue/)
  const mine = internalPayers({ X402_GATEWAY_INTERNAL_PAYERS: `${PAYER}, nope` } as NodeJS.ProcessEnv)
  assert.ok(mine.includes('0x8c8d9cd12d8896a40cf2115ee731258bb4983349'), 'the buyer wallet is always labeled internal')
  assert.ok(mine.includes(PAYER))
  assert.ok(!mine.includes('nope'))
  for (const retired of retiredAddresses()) assert.ok(!mine.includes(retired), `${retired} is retired and never ours`)
})

test('a retired address is never ours: dropped from the env list, published apart, and what it paid still never counts as external', async () => {
  // In any case, and listed the way the live env listed them before they were retired.
  const listed = RETIRED_COMPROMISED.map((r) => r.checksum).join(',')
  assert.deepEqual(internalPayers({ X402_GATEWAY_INTERNAL_PAYERS: `${listed},${PAYER}` } as NodeJS.ProcessEnv).filter((a) => retiredAddresses().includes(a)), [])
  const row = (payer: string, n: number): GatewaySettlementRecord => ({ ts: '2026-11-08T00:00:00Z', outcome: 'credited', tool: 'risk_check', resource: '/r', network: base.caip2, asset: 'a', assetSymbol: 'USDC', assetDecimals: 6, value: '5000', amountUsd: 0.005, payer, payTo: PAY_TO, authNonce: '0x' + String(n).padStart(64, '0'), confirmedBy: 'gateway-transfers-api', facilitator: 'f' })
  const rows = [row(RETIRED_COMPROMISED[0].checksum, 1), row(RETIRED_COMPROMISED[1].address, 2), row(PAYER, 3), row('0x2222222222222222222222222222222222222222', 4)]
  // Before: the env listed the retired addresses as ours. After: it does not, and the module keeps them out of the external count.
  const before = { ...configured, X402_GATEWAY_INTERNAL_PAYERS: `${listed},${PAYER}` } as NodeJS.ProcessEnv
  const after = { ...configured, X402_GATEWAY_INTERNAL_PAYERS: PAYER } as NodeJS.ProcessEnv
  const [b, a] = await Promise.all([railProof(railStatus(before), { env: before, load: async () => rows }), railProof(railStatus(after), { env: after, load: async () => rows })])
  const numbers = (p: typeof a) => ({ credited: p.credited, totalUsd: p.totalUsd, internalSettlements: p.internalSettlements, internalUsd: p.internalUsd, externalSettlements: p.externalSettlements, externalUsd: p.externalUsd, byNetwork: p.byNetwork, byTool: p.byTool })
  assert.deepEqual(numbers(a), numbers(b), 'no published number moves')
  assert.equal(a.internalSettlements, 3)
  assert.equal(a.externalSettlements, 1)
  assert.deepEqual(a.internalPayers, b.internalPayers)
  assert.ok(!a.internalPayers.some((p) => retiredAddresses().includes(p)))
  assert.deepEqual(a.retiredPayers.map((r) => r.address), retiredAddresses())
  assert.ok(a.retiredPayers.every((r) => r.retiredOn === '2026-11-11' && r.label.length > 10))
  assert.match(a.note, /retiredPayers/)
})

test('a retired pay-to fails closed as not configured, in any case, and is never named as the pay-to', async () => {
  for (const r of RETIRED_COMPROMISED) {
    for (const spelled of [r.checksum, r.address, r.address.toUpperCase().replace('0X', '0x')]) {
      const status = railStatus({ X402_GATEWAY_NETWORKS: base.caip2, X402_GATEWAY_PAYTO: spelled } as NodeJS.ProcessEnv)
      assert.equal(status.configured, false)
      assert.equal(status.payTo, null)
      assert.match(status.reason ?? '', new RegExp(`X402_GATEWAY_PAYTO names ${r.label}`))
      const gate = railPaywallGate(status)
      assert.ok(!gate.ok && gate.httpStatus === 501)
      const challenge = await railChallenge('verify_agent', status)
      assert.equal(challenge.httpStatus, 501)
      assert.ok(!JSON.stringify(challenge.body).toLowerCase().includes(r.address), 'the 501 never names the address')
    }
  }
})

test('each network says how many settled rows came from our own wallets, so a headline can show the split', async () => {
  const row = (payer: string, usd: number, n: number): GatewaySettlementRecord => ({ ts: '2026-09-10T00:00:00Z', outcome: 'credited', tool: 'risk_check', resource: '/r', network: base.caip2, asset: 'a', assetSymbol: 'USDC', assetDecimals: 6, value: '1', amountUsd: usd, payer, payTo: PAY_TO, authNonce: '0x' + String(n).padStart(64, '0'), confirmedBy: 'gateway-transfers-api', facilitator: 'f' })
  const env = { ...configured } as NodeJS.ProcessEnv
  const ours = '0x8c8d9cd12d8896a40cf2115ee731258bb4983349'
  const p = await railProof(railStatus(env), { env, load: async () => [row(ours, 0.005, 1), row(ours, 0.005, 2), row(PAYER, 0.005, 3)] })
  assert.deepEqual(p.byNetwork[base.caip2], { count: 3, usd: 0.015, assetSymbol: 'USDC', internal: 2, internalUsd: 0.01 })
  // A retired payer is not ours and still keeps the internal count where it was.
  const retired = await railProof(railStatus(env), { env, load: async () => [row(RETIRED_COMPROMISED[0].address, 0.005, 1), row(ours, 0.005, 2), row(PAYER, 0.005, 3)] })
  assert.deepEqual(retired.byNetwork[base.caip2], { count: 3, usd: 0.015, assetSymbol: 'USDC', internal: 2, internalUsd: 0.01 })
})

test('the refresh upgrades a credited row to completed once Gateway reports the batch, and leaves the rest alone', async () => {
  const credited: GatewaySettlementRecord = { ts: '2026-09-10T00:00:00Z', outcome: 'credited', tool: 'verify_agent', resource: '/r', network: base.caip2, asset: 'a', assetSymbol: 'USDC', assetDecimals: 6, value: '1000', amountUsd: 0.001, payer: PAYER, payTo: PAY_TO, authNonce: NONCE, gatewayStatus: 'received', confirmedBy: 'gateway-transfers-api', facilitator: 'f' }
  const still: GatewaySettlementRecord = { ...credited, authNonce: '0x' + 'ee'.repeat(32) }
  const done: GatewaySettlementRecord = { ...credited, authNonce: '0x' + 'ff'.repeat(32), outcome: 'completed', tx: BATCH_TX }
  const { d, spy } = deps({ rows: [credited, still, done] })
  d.searchTransfers = async (_u: string, p: { nonce?: string }) => {
    if (p.nonce === NONCE) return [transfer({ status: 'completed', txHash: BATCH_TX })]
    if (p.nonce === still.authNonce) return [transfer({ status: 'batched', toAddress: PAY_TO })]
    throw new Error('should not be asked about a completed row')
  }
  const r = await refreshCreditedRows(d)
  assert.equal(r.checked, 2)
  assert.equal(r.upgraded, 1)
  const up = spy.updates.find(([n]) => n === NONCE)![1] as { outcome: string; tx: string; explorerUrl: string }
  assert.equal(up.outcome, 'completed')
  assert.equal(up.tx, BATCH_TX)
  assert.equal(up.explorerUrl, `${base.explorer}/tx/${BATCH_TX}`)
  const moved = spy.updates.find(([n]) => n === still.authNonce)![1] as { outcome: string; gatewayStatus: string }
  assert.equal(moved.outcome, 'credited')
  assert.equal(moved.gatewayStatus, 'batched')
  for (const [, , payer] of spy.updates) assert.equal(payer, PAYER, 'each update names the payer of the row it is for')
})

// ── one paid check counts once ────────────────────────────────────────────────────

const arc = getChainById('arc-mainnet')!
const onArc = { X402_GATEWAY_NETWORKS: arc.caip2, X402_GATEWAY_PAYTO: PAY_TO } as NodeJS.ProcessEnv
const arcKind: GatewayKind = {
  x402Version: 2,
  scheme: 'exact',
  network: arc.caip2,
  extra: { name: 'GatewayWalletBatched', version: '1', verifyingContract: arc.gateway!.wallet.toLowerCase(), minValiditySeconds: 604800, assets: [{ symbol: 'USDC', address: (arc.contracts.usdc as string).toLowerCase(), decimals: 6 }] },
}
const arcHeader = (from: string = PAYER) => header({ accepted: { scheme: 'exact', network: arc.caip2, payTo: PAY_TO, amount: '1000' } }, { from })
const arcTransfer = (over: Partial<GatewayTransfer> = {}) => transfer({ sendingNetwork: arc.caip2, recipientNetwork: arc.caip2, ...over })

/** The rail on Arc Mainnet against the real file store, in a folder of its own, with Gateway stubbed. */
function arcRail() {
  clearKindCache()
  const io = { getPool: async () => null, file: join(mkdtempSync(join(tmpdir(), 'gateway-retry-')), 'gateway-settlements.json') }
  const rows = async () => {
    const read = await loadGatewaySettlementsResult(io)
    assert.ok(read.ok)
    return read.rows
  }
  const gateway: { settle: () => Promise<GatewaySettleResponse>; transfers: GatewayTransfer[] } = {
    settle: async () => ({ success: true, transaction: 'tr-1', network: arc.caip2, payer: PAYER }),
    transfers: [arcTransfer()],
  }
  const { d } = deps({ kinds: [arcKind], env: onArc })
  Object.assign(d, {
    settle: () => gateway.settle(),
    searchTransfers: async () => gateway.transfers,
    load: rows,
    persist: (rec: GatewaySettlementRecord) => persistGatewaySettlement(rec, io),
    update: (nonce: string, payer: string, patch: Parameters<typeof updateGatewaySettlement>[2]) => updateGatewaySettlement(nonce, payer, patch, io),
  })
  const status = railStatus(onArc, arc.caip2)
  /** What the public numbers say of the log as it stands. */
  const counted = async () => {
    const r = await arcSeasonReport({ gatewayRows: rows, facilitatorRows: async () => [], internalPayers: { gateway: [], facilitator: [] }, now: () => Date.parse('2026-09-11T12:00:00Z'), partners: [], vaults: [], refusals: [], flows: [] })
    const proof = await railProof(status, { env: onArc, load: rows })
    return { checks: r.milestone2.externalChecks.count, usd: r.usage.external.usd, wallets: r.usage.external.wallets, credited: proof.credited, externalOnProof: proof.externalSettlements, unconfirmed: proof.unconfirmed }
  }
  return { d, gateway, rows, counted, status, serve: (from?: string) => railServeTool('verify_agent', { agentId: '#1' }, arcHeader(from), status, d) }
}

test('a settle call with no answer, then the same header paid: one check on every number, before and after the refresh', async () => {
  const rail = arcRail()
  rail.gateway.settle = async () => {
    throw new Error('socket hang up')
  }
  assert.equal((await rail.serve()).httpStatus, 502)
  rail.gateway.settle = async () => ({ success: true, transaction: 'tr-1', network: arc.caip2, payer: PAYER })
  assert.equal((await rail.serve()).httpStatus, 200)
  assert.deepEqual((await rail.rows()).map((r) => r.outcome), ['unconfirmed', 'credited'])
  const once = { checks: 1, usd: 0.001, wallets: [PAYER], credited: 1, externalOnProof: 1, unconfirmed: 1 }
  assert.deepEqual(await rail.counted(), once)

  // A new status word moves the credited row and leaves the other as it was.
  rail.gateway.transfers = [arcTransfer({ status: 'batched' })]
  assert.deepEqual(await refreshCreditedRows(rail.d), { checked: 1, upgraded: 0 })
  assert.deepEqual((await rail.rows()).map((r) => [r.outcome, r.gatewayStatus]), [['unconfirmed', undefined], ['credited', 'batched']])
  assert.deepEqual(await rail.counted(), once)

  // The batch lands: the same.
  rail.gateway.transfers = [arcTransfer({ status: 'completed', txHash: BATCH_TX })]
  assert.deepEqual(await refreshCreditedRows(rail.d), { checked: 1, upgraded: 1 })
  const rows = await rail.rows()
  assert.deepEqual(rows.map((r) => r.outcome), ['unconfirmed', 'completed'])
  assert.equal(rows[0].tx, undefined, 'the attempt with no answer takes no batch hash')
  assert.equal(rows[1].tx, BATCH_TX)
  assert.deepEqual(await rail.counted(), once)
})

test('rows anyone wrote under a nonce while settle had no answer stay unconfirmed when one real payment settles it', async () => {
  const rail = arcRail()
  const strangers = ['0x' + '21'.repeat(20), '0x' + '22'.repeat(20), '0x' + '23'.repeat(20)]
  rail.gateway.settle = async () => {
    throw new Error('socket hang up')
  }
  for (const from of strangers) assert.equal((await rail.serve(from)).httpStatus, 502)
  rail.gateway.settle = async () => ({ success: true, transaction: 'tr-1', network: arc.caip2, payer: PAYER })
  assert.equal((await rail.serve()).httpStatus, 200)
  rail.gateway.transfers = [arcTransfer({ status: 'completed', txHash: BATCH_TX })]
  assert.deepEqual(await refreshCreditedRows(rail.d), { checked: 1, upgraded: 1 })
  assert.deepEqual((await rail.rows()).map((r) => [r.payer, r.outcome]), [[strangers[0], 'unconfirmed'], [strangers[1], 'unconfirmed'], [strangers[2], 'unconfirmed'], [PAYER, 'completed']])
  assert.deepEqual(await rail.counted(), { checks: 1, usd: 0.001, wallets: [PAYER], credited: 1, externalOnProof: 1, unconfirmed: 3 })
})

test('two payers on one nonce: each credited row reads its own transfer and moves alone', async () => {
  const rail = arcRail()
  const other = '0x' + '31'.repeat(20)
  const otherBatch = '0x' + 'ef'.repeat(32)
  rail.gateway.transfers = [arcTransfer({ fromAddress: other, id: 'tr-other' }), arcTransfer({ id: 'tr-1' })]
  assert.equal((await rail.serve(other)).httpStatus, 200)
  assert.equal((await rail.serve()).httpStatus, 200)
  assert.deepEqual((await rail.rows()).map((r) => [r.payer, r.outcome]), [[other, 'credited'], [PAYER, 'credited']])

  // Gateway lists the other payer's landed transfer first: this payer's row does not take it.
  rail.gateway.transfers = [arcTransfer({ fromAddress: other, id: 'tr-other', status: 'completed', txHash: otherBatch }), arcTransfer({ id: 'tr-1', status: 'batched' })]
  assert.deepEqual(await refreshCreditedRows(rail.d), { checked: 2, upgraded: 1 })
  const [theirs, ours] = await rail.rows()
  assert.deepEqual([theirs.outcome, theirs.tx, theirs.transferId], ['completed', otherBatch, 'tr-other'])
  assert.deepEqual([ours.outcome, ours.tx, ours.gatewayStatus, ours.transferId], ['credited', undefined, 'batched', 'tr-1'])
})

test('the update names the same rows in Postgres as in the file: a credited row of that nonce and that payer, whatever the case', async () => {
  const seen: { text: string; params: unknown[] }[] = []
  const pool = {
    query: async (text: string, params: unknown[] = []) => {
      seen.push({ text, params })
      return { rows: [] }
    },
  }
  const patch = { outcome: 'completed' as const, tx: BATCH_TX }
  await updateGatewaySettlement(NONCE, '0x' + 'AB'.repeat(20), patch, { getPool: async () => pool })
  const writes = seen.filter((q) => q.text.startsWith('UPDATE'))
  assert.equal(writes.length, 1)
  assert.equal(writes[0].text, "UPDATE gateway_settlements SET data = data || $2::jsonb WHERE data->>'authNonce' = $1 AND data->>'outcome' = 'credited' AND lower(data->>'payer') = $3")
  assert.deepEqual(writes[0].params, [NONCE, JSON.stringify(patch), '0x' + 'ab'.repeat(20)])

  // The file path, against the same three rows the WHERE tells apart.
  const file = join(mkdtempSync(join(tmpdir(), 'gateway-update-')), 'gateway-settlements.json')
  const io = { getPool: async () => null, file }
  const row = (over: Partial<GatewaySettlementRecord>) => ({ outcome: 'credited', authNonce: NONCE, payer: '0x' + 'ab'.repeat(20), ...over }) as GatewaySettlementRecord
  writeFileSync(file, JSON.stringify([row({ payer: '0x' + 'AB'.repeat(20) }), row({ outcome: 'unconfirmed' }), row({ payer: '0x' + 'cd'.repeat(20) }), row({ authNonce: '0x' + 'ee'.repeat(32) })]))
  await updateGatewaySettlement(NONCE, '0x' + 'ab'.repeat(20), patch, io)
  const read = await loadGatewaySettlementsResult(io)
  assert.ok(read.ok)
  assert.deepEqual(read.rows.map((r) => r.outcome), ['completed', 'unconfirmed', 'credited', 'credited'])
})

// -- the two lists of the log -----------------------------------------------------------

const logRow = (i: number, outcome: GatewaySettlementRecord['outcome']): GatewaySettlementRecord => ({
  ts: new Date(Date.UTC(2026, 10, 1) + i * 1000).toISOString(),
  outcome,
  tool: 'verify_agent',
  resource: '/api/x402/gateway/tools/verify_agent',
  network: base.caip2,
  asset: 'usdc',
  assetSymbol: 'USDC',
  assetDecimals: 6,
  value: '1000',
  amountUsd: 0.001,
  payer: PAYER,
  payTo: PAY_TO.toLowerCase(),
  authNonce: '0x' + i.toString(16).padStart(64, '0'),
  confirmedBy: 'gateway-transfers-api',
  facilitator: 'https://gateway.example',
})

const TRIM_ANSWERED = "DELETE FROM gateway_settlements WHERE data->>'outcome' IS DISTINCT FROM 'unconfirmed' AND id NOT IN (SELECT id FROM gateway_settlements WHERE data->>'outcome' IS DISTINCT FROM 'unconfirmed' ORDER BY id DESC LIMIT $1)"
const TRIM_UNCONFIRMED = "DELETE FROM gateway_settlements WHERE data->>'outcome' = 'unconfirmed' AND id NOT IN (SELECT id FROM gateway_settlements WHERE data->>'outcome' = 'unconfirmed' ORDER BY id DESC LIMIT $1)"

/**
 * A Postgres-shaped pool for the gateway_settlements statements of storage.ts, for these tests.
 * It holds rows under ids and applies what each statement states: a trim keeps the newest
 * `LIMIT` rows of the list its WHERE names and deletes that list's other rows, and a trim with no
 * WHERE takes the whole table as one list. A statement it does not know throws, so rewording one
 * in storage.ts fails here instead of passing against a stand-in that no longer means the same.
 * Rows go through JSON both ways, as jsonb does.
 */
function gatewayPool(seed: GatewaySettlementRecord[] = []) {
  type Held = { id: number; data: GatewaySettlementRecord }
  let nextId = 1
  let held: Held[] = seed.map((data) => ({ id: nextId++, data: JSON.parse(JSON.stringify(data)) as GatewaySettlementRecord }))
  const sql: { text: string; params: unknown[] }[] = []
  const lists: Record<string, (r: Held) => boolean> = {
    "data->>'outcome' = 'unconfirmed'": (r) => r.data.outcome === 'unconfirmed',
    "data->>'outcome' IS DISTINCT FROM 'unconfirmed'": (r) => r.data.outcome !== 'unconfirmed',
  }
  const query = async (text: string, params: unknown[] = []): Promise<{ rows: unknown[] }> => {
    sql.push({ text, params })
    if (text === 'CREATE TABLE IF NOT EXISTS gateway_settlements (id bigserial PRIMARY KEY, data jsonb NOT NULL)') return { rows: [] }
    if (text === 'INSERT INTO gateway_settlements (data) VALUES ($1)') {
      assert.equal(typeof params[0], 'string', 'the row is handed over as text')
      held.push({ id: nextId++, data: JSON.parse(params[0] as string) as GatewaySettlementRecord })
      return { rows: [] }
    }
    if (text === 'SELECT data FROM gateway_settlements ORDER BY id ASC') return { rows: held.map((r) => ({ data: JSON.parse(JSON.stringify(r.data)) as GatewaySettlementRecord })) }
    const trim = /^DELETE FROM gateway_settlements WHERE (?:(.+) AND )?id NOT IN \(SELECT id FROM gateway_settlements (?:WHERE (.+) )?ORDER BY id DESC LIMIT \$1\)$/.exec(text)
    if (trim && trim[1] === trim[2] && (trim[1] === undefined || trim[1] in lists)) {
      const inList = trim[1] === undefined ? () => true : lists[trim[1]]
      const limit = params[0] as number
      assert.ok(Number.isInteger(limit) && limit > 0)
      const newest = new Set(held.filter(inList).slice(-limit).map((r) => r.id))
      held = held.filter((r) => !inList(r) || newest.has(r.id))
      return { rows: [] }
    }
    throw new Error(`the stand-in does not know this statement: ${text}`)
  }
  return { query, sql }
}

/** The two stores persistGatewaySettlement writes, each started from the rows a log already holds. */
const gatewayStores: Record<string, (seed: GatewaySettlementRecord[]) => { io: { getPool: () => Promise<unknown>; file?: string } }> = {
  'its file': (seed) => {
    const file = join(mkdtempSync(join(tmpdir(), 'gateway-trim-')), 'gateway-settlements.json')
    if (seed.length) writeFileSync(file, JSON.stringify(seed))
    return { io: { getPool: async () => null, file } }
  },
  Postgres: (seed) => {
    const pool = gatewayPool(seed)
    return { io: { getPool: async () => pool } }
  },
}

async function logRows(io: { getPool: () => Promise<unknown>; file?: string }): Promise<GatewaySettlementRecord[]> {
  const read = await loadGatewaySettlementsResult(io)
  assert.ok(read.ok)
  return read.rows
}

const isUnconfirmed = (r: GatewaySettlementRecord) => r.outcome === 'unconfirmed'

for (const [name, open] of Object.entries(gatewayStores)) {
  test(`an unconfirmed row never takes the place of a row Gateway answered for: the log in ${name}`, async () => {
    assert.equal(GATEWAY_SETTLEMENTS_CAP, 2000)
    assert.equal(GATEWAY_UNCONFIRMED_CAP, 500)
    // A full log as the build before this one could leave it: three rows Gateway answered for and
    // one that names no outcome, which counts with them, then unconfirmed attempts up to that
    // build's one cap.
    const unnamed = JSON.parse(JSON.stringify({ ...logRow(3, 'credited'), outcome: undefined })) as GatewaySettlementRecord
    assert.equal('outcome' in unnamed, false)
    const answered = [logRow(0, 'completed'), logRow(1, 'credited'), logRow(2, 'failed'), unnamed]
    const seed = [...answered, ...Array.from({ length: GATEWAY_SETTLEMENTS_CAP - 4 }, (_, n) => logRow(4 + n, 'unconfirmed'))]
    const { io } = open(seed)
    const more = [0, 1, 2, 3].map((n) => logRow(GATEWAY_SETTLEMENTS_CAP + n, 'unconfirmed'))
    for (const rec of more) await persistGatewaySettlement(rec, io)

    const rows = await logRows(io)
    assert.deepEqual(rows.filter((r) => !isUnconfirmed(r)), answered, 'every row that is not unconfirmed is still there')
    const unconfirmed = rows.filter(isUnconfirmed)
    assert.equal(unconfirmed.length, GATEWAY_UNCONFIRMED_CAP)
    // The newest of them, oldest first: the four just written are the last four.
    const newestFrom = GATEWAY_SETTLEMENTS_CAP + more.length - GATEWAY_UNCONFIRMED_CAP
    assert.deepEqual(unconfirmed.map((r) => r.authNonce), Array.from({ length: GATEWAY_UNCONFIRMED_CAP }, (_, n) => logRow(newestFrom + n, 'unconfirmed').authNonce))
    assert.deepEqual(rows.slice(0, 4), answered, 'in the order they were written')
    assert.equal(rows.length, 4 + GATEWAY_UNCONFIRMED_CAP)
  })

  test(`the rows Gateway answered for are trimmed at their cap as before, among themselves: the log in ${name}`, async () => {
    const outcomes = ['credited', 'completed', 'failed'] as const
    const full = Array.from({ length: GATEWAY_SETTLEMENTS_CAP }, (_, i) => logRow(i, outcomes[i % 3]))

    // One below the cap: the row is added and none is deleted.
    const below = open(full.slice(1))
    await persistGatewaySettlement(logRow(GATEWAY_SETTLEMENTS_CAP, 'credited'), below.io)
    assert.deepEqual((await logRows(below.io)).map((r) => r.authNonce), [...full.slice(1), logRow(GATEWAY_SETTLEMENTS_CAP, 'credited')].map((r) => r.authNonce))

    // At the cap: the oldest goes, as it always did.
    const at = open(full)
    await persistGatewaySettlement(logRow(GATEWAY_SETTLEMENTS_CAP, 'credited'), at.io)
    const kept = await logRows(at.io)
    assert.equal(kept.length, GATEWAY_SETTLEMENTS_CAP)
    assert.deepEqual(kept[0], full[1])
    assert.deepEqual(kept[kept.length - 1], logRow(GATEWAY_SETTLEMENTS_CAP, 'credited'))

    // The same log with unconfirmed attempts among its rows: one answered row goes for the one
    // added, the oldest, and no attempt is counted with them or deleted for them.
    const attempts = [5, 6, 7, 8, 9].map((n) => logRow(GATEWAY_SETTLEMENTS_CAP + n, 'unconfirmed'))
    const mixed = open([attempts[0], ...full.slice(0, 1000), attempts[1], attempts[2], ...full.slice(1000), attempts[3], attempts[4]])
    await persistGatewaySettlement(logRow(GATEWAY_SETTLEMENTS_CAP + 20, 'completed'), mixed.io)
    const after = await logRows(mixed.io)
    assert.deepEqual(after.filter(isUnconfirmed), attempts)
    assert.deepEqual(after.filter((r) => !isUnconfirmed(r)).map((r) => r.authNonce), [...full.slice(1), logRow(GATEWAY_SETTLEMENTS_CAP + 20, 'completed')].map((r) => r.authNonce))
    assert.deepEqual(after[0], attempts[0], 'the order of the rows that stay is the order they were written in')
  })
}

test('in Postgres the trim is one statement per list, after the row went in as JSON text', async () => {
  const pool = gatewayPool()
  const rec = logRow(1, 'unconfirmed')
  await persistGatewaySettlement(rec, { getPool: async () => pool })
  assert.deepEqual(pool.sql, [
    { text: 'CREATE TABLE IF NOT EXISTS gateway_settlements (id bigserial PRIMARY KEY, data jsonb NOT NULL)', params: [] },
    { text: 'INSERT INTO gateway_settlements (data) VALUES ($1)', params: [JSON.stringify(rec)] },
    { text: TRIM_ANSWERED, params: [GATEWAY_SETTLEMENTS_CAP] },
    { text: TRIM_UNCONFIRMED, params: [GATEWAY_UNCONFIRMED_CAP] },
  ])
})

test('the proof says which rows its totals cover: the newest of each list, by its own cap', async () => {
  const rows = [logRow(0, 'completed'), logRow(1, 'unconfirmed'), logRow(2, 'unconfirmed'), logRow(3, 'failed')]
  const proof = await railProof(railStatus(configured), { env: configured, load: async () => rows })
  assert.match(proof.note, /Totals cover the retained window: the last 2000 rows Gateway answered for \(credited, completed or failed\) and, counted apart from them, the last 500 unconfirmed attempts\.$/)
  assert.deepEqual([proof.credited, proof.failed, proof.unconfirmed], [1, 1, 2])
})

test('the OpenAPI document names every paid path with its price, the free tool, and the listing contact', () => {
  const doc = openApiDocument(railStatus(configured), 'https://seller.example/') as { servers: { url: string }[]; paths: Record<string, Record<string, Record<string, unknown>>>; info: { contact: { email: string } } }
  assert.equal(doc.servers[0].url, 'https://seller.example')
  for (const t of GATEWAY_TOOLS) {
    const op = doc.paths[`/api/x402/gateway/tools/${t}`]
    assert.ok(op.post && op.get, t)
    assert.equal(op.post['x-price-usd'], toolPriceUsd(t))
  }
  assert.ok(doc.paths[`/api/x402/gateway/tools/${GATEWAY_FREE_TOOL}`].get)
  assert.equal(doc.info.contact.email, 'aybars.dorman@gmail.com')
})

test('every registry gateway declaration is well formed and on the right host for its network', () => {
  const declared = CHAINS.filter((c) => c.gateway)
  assert.ok(declared.some((c) => c.id === 'base'), 'Base carries the mainnet Gateway')
  assert.ok(declared.some((c) => c.id === 'arc'), 'Arc carries the testnet Gateway')
  for (const c of declared) {
    const g = c.gateway!
    assert.match(g.facilitator, /^https:\/\/[^/]+$/, `${c.id}: facilitator is a bare https origin`)
    assert.match(g.wallet, /^0x[0-9a-fA-F]{40}$/, `${c.id}: wallet is an address`)
    assert.ok(g.verified.length > 80, `${c.id}: says how the pair was verified`)
    assert.match(g.verified, /supported/, `${c.id}: verified against the live supported endpoint`)
    assert.equal(g.facilitator.includes('testnet'), c.testnet, `${c.id}: a testnet chain uses the testnet host and a mainnet chain does not`)
    assert.ok(c.contracts.usdc, `${c.id}: Gateway settles USDC, so the chain must declare it`)
    assert.equal(c.ecosystem, 'evm', `${c.id}: Gateway is EVM-only today`)
  }
})

test('the Gateway log tells no rows apart from a log it cannot read, in Postgres and in its file', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'gateway-log-')), 'gateway-settlements.json')
  const fileOnly = { getPool: async () => null, file }
  assert.deepEqual(await loadGatewaySettlementsResult(fileOnly), { ok: true, rows: [] }, 'no file yet is a first run, not a failure')
  writeFileSync(file, '{ not json')
  assert.equal((await loadGatewaySettlementsResult(fileOnly)).ok, false)
  writeFileSync(file, JSON.stringify({ rows: [] }))
  assert.equal((await loadGatewaySettlementsResult(fileOnly)).ok, false, 'a file that is not a list of rows is not an empty log')
  const row = { ts: '2026-11-01T10:00:00Z', outcome: 'credited', authNonce: NONCE } as unknown as GatewaySettlementRecord
  writeFileSync(file, JSON.stringify([row]))
  assert.deepEqual(await loadGatewaySettlementsResult(fileOnly), { ok: true, rows: [row] })

  const down = {
    getPool: async () => ({
      query: async () => {
        throw new Error('connect ECONNREFUSED')
      },
    }),
  }
  assert.deepEqual(await loadGatewaySettlementsResult(down), { ok: false, reason: 'connect ECONNREFUSED' })
})
