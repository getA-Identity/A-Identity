/**
 * The payment document a paid call carries in a header is read with the nesting limit.
 *
 * A request body is bounded where it is read (http/shared.ts readBody). A paid call carries a
 * second JSON document, base64 in PAYMENT-SIGNATURE or X-PAYMENT. Node allows 16 KiB for the
 * request line and every header together, which is room for a document about 6,000 levels
 * deep, and what handles a parsed value afterwards gives up far below that (json-text.ts
 * MAX_JSON_DEPTH has the numbers). So each rail reads its document with parseJsonBounded, and
 * answers a document nested deeper than the limit the way it answers any header it cannot
 * read: its own message, its own status, nothing settled.
 *
 * Each test sends one document twice, as deep as the limit allows and one level deeper. The
 * document names something the rail refuses by name (a network it does not sell on), so the
 * first answer shows that the document was read, field by field, and the second that it was
 * not. Nothing here is signed or settled, and no test reaches a host.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import algosdk from 'algosdk'
import { KeyPair } from '@near-js/crypto'
import { Keypair } from '@stellar/stellar-sdk'
import { MAX_JSON_DEPTH } from './json-text.js'
import { ARC_CHAIN, getChainById } from './chains/index.js'
import { railServeTool as eip3009ServeTool, railStatus as eip3009Status } from './x402-3009/rail.js'
import { clearDomainCache, eip712DomainSeparator, type TokenReader } from './x402-3009/domain.js'
import { stellarRailServeTool, stellarRailStatus } from './x402-stellar/rail.js'
import { algorandRailServeTool, algorandRailStatus } from './x402-algorand/rail.js'
import { railServeTool as gatewayServeTool, railStatus as gatewayStatus } from './x402-gateway/rail.js'
import { clearKindCache, type GatewayDeps, type GatewayKind } from './x402-gateway/facilitator.js'
import { celoServeTool, celoToolRequirements, celoX402Status } from './celo-x402.js'
import { __resetNearX402ForTests, NEAR_X402_PAY_TO, nearX402Check, type NearX402Deps } from './near-x402/rail.js'
import { __resetRelayForTests } from './near-x402/relay.js'
import { fakeNear } from './near-x402/fake-near.js'
import type { NearCheckAnswer } from './near-check/check.js'
import { decodePayment } from './verify-then-pay/core.js'
import { settleNano } from './nanopay.js'

const PAY_TO = '0x000000000000000000000000000000000000dEaD'
const PAYER = `0x${'11'.repeat(20)}`
const SIGNATURE = `0x${'11'.repeat(65)}`
const NONCE = `0x${'ab'.repeat(32)}`

/** `levels` arrays inside each other. */
function nested(levels: number): unknown {
  let value: unknown = []
  for (let i = 1; i < levels; i++) value = [value]
  return value
}

/** How deep a value is nested, counted on the value itself and not on its text. */
function depthOf(value: unknown): number {
  if (value === null || typeof value !== 'object') return 0
  return 1 + Math.max(0, ...Object.values(value).map(depthOf))
}

/** A document as a header carries it: base64 of its JSON. */
const carried = (text: string) => Buffer.from(text).toString('base64')

/** The document with one more field, nested so that the whole document is `depth` levels deep. */
function atDepth(document: Record<string, unknown>, depth: number): string {
  const whole = { ...document, note: nested(depth - 1) }
  assert.equal(depthOf(whole), depth)
  return carried(JSON.stringify(whole))
}

/**
 * One rail, one document, three headers: the document at the limit, the document one level
 * past it, and text that is not JSON. `read` is the answer that shows the document was read;
 * `unreadable` is the rail's answer for a header it cannot read, and the last two get it alike.
 */
async function holds<A>(serve: (header: string) => Promise<A>, document: Record<string, unknown>, expected: { read: A; unreadable: A }): Promise<void> {
  assert.deepEqual(await serve(atDepth(document, MAX_JSON_DEPTH)), expected.read, 'a document at the limit is read')
  assert.deepEqual(await serve(atDepth(document, MAX_JSON_DEPTH + 1)), expected.unreadable, 'a document one level past the limit is not read')
  assert.deepEqual(await serve(carried('this is not JSON')), expected.unreadable, 'the same answer as for a header that is not JSON')
}

test('EIP-3009 rail: a payment document one level past the nesting limit is answered as a header that cannot be read, and one at the limit is read', async () => {
  const chain = getChainById('rhchain')!
  const token = chain.settlementTokens![0]
  const elsewhere = getChainById('base')!.caip2
  const env = { X402_3009_NETWORK: chain.caip2, X402_3009_PAYTO: PAY_TO } as NodeJS.ProcessEnv
  // The token's signing domain, proven from these answers the way it is proven from the chain's.
  const domain = { name: 'Global Dollar', version: '1', chainId: chain.evmChainId!, verifyingContract: token.address as `0x${string}` }
  const answers: Record<string, unknown> = { DOMAIN_SEPARATOR: eip712DomainSeparator(domain), name: domain.name, symbol: token.symbol, decimals: token.decimals, authorizationState: false }
  const reader: TokenReader = async (fn) => {
    if (!(fn in answers)) throw new Error(`${fn} reverted`)
    return answers[fn]
  }
  clearDomainCache()
  const serve = async (header: string) => {
    const out = await eip3009ServeTool('risk_check', { agentId: '#0' }, header, eip3009Status(env), { reader, env })
    return { httpStatus: out.httpStatus, reason: (out.body as { verifyError?: unknown }).verifyError }
  }
  await holds(serve, { x402Version: 2, scheme: 'exact', network: elsewhere, payload: { signature: SIGNATURE, authorization: {} } }, {
    read: { httpStatus: 402, reason: `this rail does not sell on '${elsewhere}'. Configured networks: ${chain.caip2}` },
    unreadable: { httpStatus: 402, reason: 'X-PAYMENT is not base64-encoded JSON' },
  })
})

test('Stellar rail: a payment document one level past the nesting limit is answered as a header that cannot be read, and one at the limit is read', async () => {
  const testnet = getChainById('stellar-testnet')!.caip2
  const elsewhere = getChainById('stellar')!.caip2
  const env = { X402_STELLAR_NETWORKS: testnet, X402_STELLAR_PAYTO: Keypair.random().publicKey(), STELLAR_TESTNET_SIGNER_SECRET: Keypair.random().secret() }
  const serve = async (header: string) => {
    const out = await stellarRailServeTool('risk_check', { agentId: '#0' }, header, stellarRailStatus(env), { env })
    return { httpStatus: out.httpStatus, reason: (out.body as { reason?: unknown }).reason }
  }
  await holds(serve, { x402Version: 2, accepted: { scheme: 'exact', network: elsewhere }, payload: { authEntryXdr: 'AAAA' } }, {
    read: { httpStatus: 402, reason: `this rail does not sell on '${elsewhere}'. Configured networks: ${testnet}` },
    unreadable: { httpStatus: 402, reason: 'X-PAYMENT is not base64-encoded JSON' },
  })
})

test('Algorand rail: a payment document one level past the nesting limit is answered as a header that cannot be read, and one at the limit is read', async () => {
  const testnet = getChainById('algorand-testnet')!.caip2
  const elsewhere = getChainById('algorand')!.caip2
  const env = { X402_ALGORAND_NETWORKS: testnet, X402_ALGORAND_PAYTO: algosdk.generateAccount().addr.toString() }
  const serve = async (header: string) => {
    const out = await algorandRailServeTool('verify_agent', { agentId: '#0' }, header, algorandRailStatus(env), { env })
    return { httpStatus: out.httpStatus, reason: (out.body as { reason?: unknown }).reason }
  }
  await holds(serve, { x402Version: 2, network: elsewhere, payload: { paymentGroup: ['AAAA'], paymentIndex: 0 } }, {
    read: { httpStatus: 402, reason: `this rail is not configured to sell on ${elsewhere}; X402_ALGORAND_NETWORKS names [${testnet}].` },
    unreadable: { httpStatus: 402, reason: 'the payment header is not base64-encoded JSON' },
  })
})

test('Circle Gateway rail: a payment document one level past the nesting limit is answered as a header that cannot be read, and one at the limit is read', async () => {
  const base = getChainById('base')!
  const elsewhere = ARC_CHAIN.caip2
  const env = { X402_GATEWAY_NETWORKS: base.caip2, X402_GATEWAY_PAYTO: PAY_TO } as NodeJS.ProcessEnv
  // The kind Gateway advertises for Base, shaped as its live answer is, so a challenge can be served.
  const kind: GatewayKind = {
    x402Version: 2,
    scheme: 'exact',
    network: base.caip2,
    extra: {
      name: 'GatewayWalletBatched',
      version: '1',
      verifyingContract: base.gateway!.wallet.toLowerCase(),
      minValiditySeconds: 604800,
      assets: [{ symbol: 'USDC', address: (base.contracts.usdc as string).toLowerCase(), decimals: 6 }],
    },
  }
  let settleCalls = 0
  const deps: GatewayDeps & Record<string, unknown> = {
    env,
    origin: 'https://seller.example',
    getSupported: async () => ({ kinds: [kind] }),
    settle: async () => {
      settleCalls += 1
      return { success: false, errorReason: 'nothing settles in this test' }
    },
    searchTransfers: async () => [],
    load: async () => [],
    persist: async () => {},
    update: async () => {},
  }
  clearKindCache()
  const serve = async (header: string) => {
    const out = await gatewayServeTool('verify_agent', { agentId: '#73232' }, header, gatewayStatus(env), deps)
    return { httpStatus: out.httpStatus, reason: (out.body as { verifyError?: unknown }).verifyError }
  }
  await holds(serve, { x402Version: 2, accepted: { scheme: 'exact', network: elsewhere }, payload: { signature: SIGNATURE, authorization: {} } }, {
    read: { httpStatus: 402, reason: `this rail does not sell on '${elsewhere}'. Configured networks: ${base.caip2}` },
    unreadable: { httpStatus: 402, reason: 'PAYMENT-SIGNATURE is not base64-encoded JSON' },
  })
  assert.equal(settleCalls, 0)
  clearKindCache()
})

test('Celo rail: a payment document one level past the nesting limit is answered as a header that cannot be read, and one at the limit is read', async () => {
  const env = { CELO_PAYTO: `0x${'ab'.repeat(20)}`, CELO_X402_API_KEY: 'test-key' } as NodeJS.ProcessEnv
  const status = celoX402Status(env)
  const offer = celoToolRequirements('verify_agent', status)
  const elsewhere = getChainById('base')!.caip2
  const facilitatorCalls: string[] = []
  const fetchImpl = (async (url: unknown) => {
    facilitatorCalls.push(String(url))
    throw new Error('the facilitator is not asked in this test')
  }) as unknown as typeof fetch
  const serve = async (header: string) => {
    const out = await celoServeTool('verify_agent', { agentId: '#1' }, header, status, { fetchImpl, env, persist: async () => {}, handlers: { verify_agent: async () => ({}) } })
    return { httpStatus: out.httpStatus, reason: (out.body as { verifyError?: unknown }).verifyError }
  }
  await holds(serve, { x402Version: 2, accepted: { ...offer, network: elsewhere }, payload: { signature: SIGNATURE, authorization: {} } }, {
    read: { httpStatus: 402, reason: `accepted.network is ${JSON.stringify(elsewhere)}, and this resource asks for exactly ${JSON.stringify(offer.network)}` },
    unreadable: { httpStatus: 402, reason: 'malformed payment header (PAYMENT-SIGNATURE or X-PAYMENT): expected base64 of an x402 v2 payment payload in JSON' },
  })
  assert.deepEqual(facilitatorCalls, [])
})

test('NEAR rail: a payment document one level past the nesting limit is answered as a header that cannot be read, and one at the limit is read', async () => {
  __resetNearX402ForTests()
  __resetRelayForTests()
  const relayer = 'x402-relayer.a-identity.testnet'
  const relayerKey = KeyPair.fromRandom('ed25519')
  // A NEAR testnet that answers the reads a challenge needs: the relayer, its key, and the token.
  const chain = fakeNear({
    token: getChainById('near-testnet')!.documentedTokens!.find((t) => t.symbol === 'USDC')!.address,
    accounts: {
      [relayer]: { amount: '2000000000000000000000000', keys: { [relayerKey.getPublicKey().toString()]: { nonce: 100n, permission: 'FullAccess' } } },
      [NEAR_X402_PAY_TO]: {},
    },
    registered: [NEAR_X402_PAY_TO],
  })
  const deps: NearX402Deps = {
    env: { NEAR_X402_RELAYER_ACCOUNT: relayer, NEAR_X402_RELAYER_KEY: relayerKey.toString() },
    fetchImpl: chain.fetch,
    check: async (account) => ({ account, verdict: 'WARN' }) as unknown as NearCheckAnswer,
    loadSpent: async () => [],
    persistSpent: async () => {},
    log: () => {},
    sleep: async () => {},
    pollMs: 0,
    lookupMs: 0,
  }
  const serve = async (header: string) => {
    const out = await nearX402Check({ account: 'aid-demo-merchant.testnet', paymentHeader: header }, deps)
    return { httpStatus: out.httpStatus, refused: out.body.refused }
  }
  await holds(serve, { x402Version: 2, accepted: { scheme: 'exact', network: 'near:mainnet' }, payload: { signedDelegateAction: 'AAAA' } }, {
    read: { httpStatus: 402, refused: { code: 'wrong_network', reason: 'accepted.network is "near:mainnet", and this resource asks for exactly "near:testnet"' } },
    unreadable: { httpStatus: 402, refused: { code: 'malformed_payload', reason: 'PAYMENT-SIGNATURE is not base64 of an x402 v2 payment payload ({ x402Version, accepted, payload })' } },
  })
  assert.equal(chain.calls.filter((c) => c.method === 'send_tx').length, 0)
})

test('verify-then-pay: a payment document one level past the nesting limit is answered as a header that cannot be read, and one at the limit is read', async () => {
  const network = ARC_CHAIN.caip2
  const authorization = { from: PAYER, to: PAY_TO, value: '1000', validAfter: '0', validBefore: '9999999999', nonce: NONCE }
  await holds(async (header) => decodePayment(header), { x402Version: 2, accepted: { scheme: 'exact', network }, payload: { signature: SIGNATURE, authorization } }, {
    read: { ok: true, networks: [network], nonce: NONCE, from: PAYER, to: PAY_TO, value: '1000', signature: SIGNATURE, forwardedError: null },
    unreadable: { ok: false, reason: 'PAYMENT-SIGNATURE is not base64-encoded JSON' },
  })
})

test('nanopayment demo rail: a payment document one level past the nesting limit is refused before Gateway is asked to settle, and one at the limit reaches it', async () => {
  // settleNano has no injected dependencies: it reads the pay-to from the environment and asks
  // Gateway through fetch. Both are stood in for here and put back afterwards.
  const kind = {
    x402Version: 2,
    scheme: 'exact',
    network: ARC_CHAIN.caip2,
    extra: { name: 'GatewayWalletBatched', version: '1', verifyingContract: `0x${'c3'.repeat(20)}`, assets: [{ symbol: 'USDC', address: ARC_CHAIN.contracts.usdc as string, decimals: 6 }] },
  }
  const asked: { path: string; body: Record<string, any> | null }[] = []
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
  const standIn = (async (input: unknown, init?: { body?: unknown }) => {
    const path = new URL(String(input)).pathname
    asked.push({ path, body: typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, any>) : null })
    if (path.endsWith('/x402/supported')) return json({ kinds: [kind] })
    if (path.endsWith('/x402/settle')) return json({ success: false, errorReason: 'nothing settles in this test' })
    return new Response('not found', { status: 404 })
  }) as unknown as typeof fetch
  const settleRequests = () => asked.filter((a) => a.path.endsWith('/x402/settle'))

  const realFetch = globalThis.fetch
  const realPayTo = process.env.X402_PAY_TO
  globalThis.fetch = standIn
  process.env.X402_PAY_TO = PAY_TO
  try {
    const document = { x402Version: 2, accepted: { scheme: 'exact', network: ARC_CHAIN.caip2 }, payload: { signature: SIGNATURE, authorization: { from: PAYER, to: PAY_TO, value: '1000', nonce: NONCE } } }

    // One level past the limit: the rail's answer for a document it cannot read, and Gateway is not asked.
    assert.deepEqual(await settleNano(atDepth(document, MAX_JSON_DEPTH + 1)), { ok: false, reason: `JSON nested deeper than ${MAX_JSON_DEPTH} levels is not accepted` })
    assert.equal(settleRequests().length, 0)
    // Text that is not JSON gets the same kind of answer: refused with the reader's reason, nothing sent.
    const notJson = await settleNano(carried('this is not JSON'))
    assert.equal(notJson.ok, false)
    assert.equal(settleRequests().length, 0)

    // At the limit the document is read and handed to Gateway whole, whose answer comes back.
    assert.deepEqual(await settleNano(atDepth(document, MAX_JSON_DEPTH)), { ok: false, reason: 'nothing settles in this test' })
    const [sent, ...more] = settleRequests()
    assert.equal(more.length, 0)
    assert.deepEqual(sent.body!.paymentPayload.payload, document.payload)
    assert.deepEqual(sent.body!.paymentPayload.accepted, document.accepted)
    assert.equal(depthOf(sent.body!.paymentPayload), MAX_JSON_DEPTH)
  } finally {
    globalThis.fetch = realFetch
    if (realPayTo === undefined) delete process.env.X402_PAY_TO
    else process.env.X402_PAY_TO = realPayTo
  }
})
