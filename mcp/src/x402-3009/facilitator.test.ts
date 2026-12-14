import { test } from 'node:test'
import { fakeSigningWallet } from './signing-wallet.fake.js'
import assert from 'node:assert/strict'
import { privateKeyToAccount } from 'viem/accounts'
import { supported, verify, settle, resolveNetwork, facilitatorChains } from './facilitator.js'
import { railStatus, railLimits } from './rail.js'
import { eip712DomainSeparator, clearDomainCache, type TokenReader } from './domain.js'
import { getChainById, type EveryRpcOptions } from '../chains/index.js'
import { jsonbHoldsExactly, type X402SettlementRecord } from '../storage.js'

const chain = getChainById('rhchain')!
const token = chain.settlementTokens![0]
const PAY_TO = '0x000000000000000000000000000000000000dEaD'
const OTHER_PAYTO = '0x1111111111111111111111111111111111111111'
const DOMAIN = { name: 'Global Dollar', version: '1', chainId: 4663, verifyingContract: token.address as `0x${string}` }
const SEPARATOR = eip712DomainSeparator(DOMAIN)
const buyer = privateKeyToAccount('0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d')

const TYPES = {
  TransferWithAuthorization: [
    { name: 'from', type: 'address' }, { name: 'to', type: 'address' }, { name: 'value', type: 'uint256' },
    { name: 'validAfter', type: 'uint256' }, { name: 'validBefore', type: 'uint256' }, { name: 'nonce', type: 'bytes32' },
  ],
} as const

const NOW = new Date('2026-08-13T12:00:00.000Z')
const env = { X402_3009_NETWORK: chain.caip2, X402_3009_PAYTO: PAY_TO } as NodeJS.ProcessEnv

function reader(over: Partial<Record<string, unknown>> = {}): TokenReader {
  const answers: Record<string, unknown> = {
    DOMAIN_SEPARATOR: SEPARATOR, name: 'Global Dollar', symbol: 'USDG', decimals: 6, authorizationState: false, ...over,
  }
  return async (fn) => {
    if (!(fn in answers)) throw new Error(`${fn} reverted`)
    return answers[fn]
  }
}

function publicClient(writes: { count: number }) {
  return {
    readContract: async (args: Record<string, unknown>) =>
      args.functionName === 'authorizationState' ? false : 10_000_000n,
    simulateContract: async () => ({ request: {} }),
    estimateContractGas: async () => 85_000n,
    getGasPrice: async () => 50_578_000n,
    _writes: writes,
  }
}

/** One fake RPC host holding a mined receipt that carries no Transfer log. */
const HOST_WITH_EMPTY_RECEIPT: EveryRpcOptions = {
  urls: ['https://a.rpc.test'],
  call: async (_url, method, params) =>
    method === 'eth_blockNumber'
      ? '0xffffff'
      : { transactionHash: params[0], blockNumber: '0x1', status: '0x1', gasUsed: '0x14c08', logs: [] },
}

async function body(payTo = PAY_TO) {
  const authorization = {
    from: buyer.address, to: payTo as `0x${string}`, value: 25_000n,
    validAfter: 0n, validBefore: BigInt(Math.floor(NOW.getTime() / 1000) + 600),
    nonce: `0x${'ab'.repeat(32)}` as `0x${string}`,
  }
  const signature = await buyer.signTypedData({ domain: DOMAIN, types: TYPES, primaryType: 'TransferWithAuthorization', message: authorization })
  return {
    x402Version: 2,
    paymentRequirements: {
      scheme: 'exact', network: chain.caip2, asset: token.address, payTo,
      maxAmountRequired: '25000', resource: '/api/facilitator/settle',
    },
    paymentPayload: {
      x402Version: 2, scheme: 'exact', network: chain.caip2,
      payload: {
        signature,
        authorization: {
          from: authorization.from, to: authorization.to, value: '25000',
          validAfter: '0', validBefore: authorization.validBefore.toString(), nonce: authorization.nonce,
        },
      },
    },
  }
}

test('both x402 network spellings resolve, and an unknown one does not', () => {
  assert.equal(resolveNetwork('eip155:4663')?.id, 'rhchain')
  assert.equal(resolveNetwork('rhchain')?.id, 'rhchain')
  assert.equal(resolveNetwork('robinhood'), null)
  assert.equal(resolveNetwork(''), null)
})

test('the facilitator serves exactly the chains that declare an EIP-3009 token', () => {
  // Derived, never listed: a chain joins this set by declaring a settlement token whose
  // signed-transfer support was observed, which is the only gate that should exist.
  const ids = facilitatorChains({} as NodeJS.ProcessEnv).map((c) => c.id).sort()
  // arc-mainnet joined 2026-09-16 on a USDC domain proven against the live separator. Being in
  // this set means the facilitator CAN serve it; it sells there only once X402_3009_NETWORKS
  // names eip155:5042, and no settlement fee is declared until one has been measured.
  assert.deepEqual(ids, ['arbitrum', 'arc-mainnet', 'base', 'rhchain', 'rhchain-testnet'])
})

test('/supported publishes both wire versions with the proven domain', async () => {
  clearDomainCache()
  const out = await supported(railStatus(env), { reader: reader(), env })
  assert.equal(out.httpStatus, 200)
  const kinds = out.body.kinds as Record<string, unknown>[]
  const v2 = kinds.find((k) => k.x402Version === 2 && k.network === chain.caip2)
  const v1 = kinds.find((k) => k.x402Version === 1 && k.network === 'rhchain')
  assert.ok(v2, 'a v2 CAIP-2 kind must be published')
  assert.ok(v1, 'a v1 slug kind must be published for older clients')
  const extra = v2!.extra as Record<string, unknown>
  assert.equal(extra.domainVerified, true)
  assert.equal(String(extra.domainSeparator).toLowerCase(), SEPARATOR.toLowerCase())
  assert.equal((out.body.facilitator as Record<string, unknown>).selfHosted, true)
})

test('a chain whose domain cannot be proven is reported unavailable, never advertised', async () => {
  clearDomainCache()
  const out = await supported(railStatus(env), { reader: reader({ DOMAIN_SEPARATOR: `0x${'99'.repeat(32)}` }), env })
  assert.deepEqual(out.body.kinds, [])
  const unavailable = out.body.unavailable as { network: string; reason: string }[]
  assert.ok(unavailable.length >= 1)
  assert.match(unavailable[0].reason, /DOMAIN_SEPARATOR/)
})

test('/verify reads the x402 v2 `amount`, which a stock v2 client sends instead of maxAmountRequired', async () => {
  clearDomainCache()
  const b = await body()
  const reqs = b.paymentRequirements as Record<string, unknown>
  const v2 = { ...b, paymentRequirements: { ...reqs, amount: reqs.maxAmountRequired, maxAmountRequired: undefined } }
  const out = await verify(v2, { reader: reader(), publicClient: publicClient({ count: 0 }), now: () => NOW, loadSpent: async () => [], env })
  assert.equal(out.body.isValid, true, JSON.stringify(out.body))
})

test('/verify refuses requirements with no amount, or two amounts that disagree, instead of assuming zero', async () => {
  clearDomainCache()
  const b = await body()
  const reqs = b.paymentRequirements as Record<string, unknown>
  const none = await verify({ ...b, paymentRequirements: { ...reqs, maxAmountRequired: undefined } }, { reader: reader(), env })
  assert.equal(none.body.code, 'malformed_payload')
  const both = await verify({ ...b, paymentRequirements: { ...reqs, amount: '1' } }, { reader: reader(), env })
  assert.equal(both.body.code, 'requirements_mismatch')
})

test("/supported quotes each chain's own floor, and lists a chain it will not settle as verify-only", async () => {
  clearDomainCache()
  // Arbitrum first, so the DEFAULT status is Arbitrum's: the Robinhood kind must still carry
  // Robinhood's floor, which is what the buyer will actually be held to.
  const two = { X402_3009_NETWORKS: `${getChainById('arbitrum')!.caip2},${chain.caip2}`, X402_3009_PAYTO: PAY_TO } as NodeJS.ProcessEnv
  const out = await supported(railStatus(two), { reader: reader(), env: two })
  const kinds = out.body.kinds as { network: string; minAmountRequired: string }[]
  const rh = kinds.find((k) => k.network === chain.caip2)
  const rhFloor = railLimits({ ...railStatus(two, chain.caip2), token }, two).minValue.toString()
  const arbFloor = railLimits({ ...railStatus(two, getChainById('arbitrum')!.caip2), token: getChainById('arbitrum')!.settlementTokens![0] }, two).minValue.toString()
  assert.notEqual(rhFloor, arbFloor, 'the two chains must have different floors for this test to mean anything')
  assert.equal(rh?.minAmountRequired, rhFloor)
  const verifyOnly = (out.body.verifyOnly ?? []) as { network: string }[]
  assert.ok(verifyOnly.some((v) => v.network === getChainById('rhchain-testnet')!.caip2), 'a chain the rail does not sell on is not advertised as payable')
  assert.ok(!kinds.some((k) => k.network === getChainById('rhchain-testnet')!.caip2))
})

test('/supported never repeats an RPC URL from a failed proof, which can carry a provider key', async () => {
  clearDomainCache()
  const leaky: TokenReader = async (fn) => {
    if (fn === 'DOMAIN_SEPARATOR') throw new Error('HTTP request failed. URL: https://rpc.example/v2/SECRETKEY123')
    return reader()(fn)
  }
  const out = await supported(railStatus(env), { reader: leaky, env })
  assert.doesNotMatch(JSON.stringify(out.body), /SECRETKEY123|rpc\.example/)
})

test('/verify answers the documented shape and performs no writes', async () => {
  clearDomainCache()
  const writes = { count: 0 }
  const out = await verify(await body(), { reader: reader(), publicClient: publicClient(writes), now: () => NOW, loadSpent: async () => [], env })
  assert.equal(out.httpStatus, 200)
  assert.equal(out.body.isValid, true)
  assert.equal(String(out.body.payer).toLowerCase(), buyer.address.toLowerCase())
  assert.equal(writes.count, 0)
})

test('/verify reports an invalid payment without throwing', async () => {
  clearDomainCache()
  const b = await body()
  ;(b.paymentPayload.payload as Record<string, unknown>).signature = `0x${'11'.repeat(65)}`
  const out = await verify(b, { reader: reader(), publicClient: publicClient({ count: 0 }), now: () => NOW, loadSpent: async () => [], env })
  assert.equal(out.httpStatus, 200)
  assert.equal(out.body.isValid, false)
  assert.equal(out.body.code, 'bad_signature')
})

test('/verify rejects a body that names an unknown network', async () => {
  const out = await verify({ paymentRequirements: { network: 'nope', asset: token.address, payTo: PAY_TO }, paymentPayload: {} }, { env })
  assert.equal(out.httpStatus, 400)
  assert.equal(out.body.code, 'unsupported_network')
})

test('/verify refuses a field with no string form with a reason, where String() used to throw', async () => {
  // JSON can carry {"toString": 1}, and String() throws a TypeError on it. Every field the
  // parsers coerce is refused instead, with the same reason an empty field gets.
  clearDomainCache()
  const noString = { toString: 1 }
  const network = await verify({ paymentRequirements: { network: noString, asset: token.address, payTo: PAY_TO }, paymentPayload: {} }, { env })
  assert.equal(network.httpStatus, 400)
  assert.equal(network.body.code, 'unsupported_network')
  assert.match(String(network.body.invalidReason), /^unknown network '':/)

  const b = await body()
  const reqs = b.paymentRequirements as Record<string, unknown>
  for (const field of ['asset', 'payTo']) {
    const out = await verify({ ...b, paymentRequirements: { ...reqs, [field]: noString } }, { reader: reader(), env })
    assert.equal(out.httpStatus, 400, field)
    assert.equal(out.body.code, 'malformed_payload', field)
  }
  const amount = await verify({ ...b, paymentRequirements: { ...reqs, maxAmountRequired: noString } }, { reader: reader(), env })
  assert.equal(amount.httpStatus, 400)
  assert.match(String(amount.body.invalidReason), /names no amount/)

  // The signed authorization's own fields, read by the engine's payload parser.
  const payload = b.paymentPayload.payload as { authorization: Record<string, unknown> }
  for (const field of ['from', 'to', 'nonce']) {
    const out = await verify(
      { ...b, paymentPayload: { ...b.paymentPayload, payload: { ...payload, authorization: { ...payload.authorization, [field]: noString } } } },
      { reader: reader(), publicClient: publicClient({ count: 0 }), now: () => NOW, loadSpent: async () => [], env },
    )
    assert.equal(out.httpStatus, 200, field)
    assert.equal(out.body.isValid, false, field)
    assert.equal(out.body.code, 'malformed_payload', field)
  }
})

test('/settle refuses an off-allowlist payTo with zero broadcasts', async () => {
  clearDomainCache()
  let broadcasts = 0
  const out = await settle(await body(OTHER_PAYTO), {
    reader: reader(),
    publicClient: publicClient({ count: 0 }),
    walletClient: fakeSigningWallet('0x02aa', { onSend: () => { broadcasts += 1 } }),
    now: () => NOW, loadSpent: async () => [], env,
  })
  assert.equal(out.httpStatus, 403)
  assert.equal(out.body.code, 'payto_not_allowlisted')
  assert.equal(broadcasts, 0)
  // The refusal must say where the open door is, so the endpoint stays useful.
  assert.match(String(out.body.note), /\/verify/)
})

test('/settle accepts an allowlisted third-party payTo when it is configured', async () => {
  clearDomainCache()
  const withAllow = { ...env, X402_3009_ALLOWED_PAYTO: OTHER_PAYTO } as NodeJS.ProcessEnv
  const out = await settle(await body(OTHER_PAYTO), {
    reader: reader(),
    publicClient: publicClient({ count: 0 }),
    walletClient: fakeSigningWallet('0x02bb'),
    signerAddress: PAY_TO as `0x${string}`,
    now: () => NOW, loadSpent: async () => [], persist: async () => {}, persistSpent: async () => {},
    resolveSettlement: async () => ({ ok: true as const, updated: true }),
    gasSpentTodayWei: async () => 0n,
    loadSettlements: async () => ({ ok: true, rows: [] }),
    receipts: HOST_WITH_EMPTY_RECEIPT,
    timeoutMs: 0,
    env: withAllow,
  })
  // The receipt in this stub carries no Transfer log, so it must NOT report success.
  // What matters here is that the allowlist let it through to the engine at all.
  assert.notEqual(out.httpStatus, 403)
  assert.equal(out.body.success, false)
  assert.equal(out.body.code, 'no_transfer_log')
})

test('/settle is 501 when the rail is unconfigured', async () => {
  const out = await settle(await body(), { env: {} as NodeJS.ProcessEnv })
  assert.equal(out.httpStatus, 501)
  assert.equal(out.body.success, false)
})

test('an exhausted daily gas budget answers 503 and broadcasts nothing', async () => {
  clearDomainCache()
  let broadcasts = 0
  const out = await settle(await body(), {
    reader: reader(),
    publicClient: publicClient({ count: 0 }),
    walletClient: fakeSigningWallet('0x02cc', { onSend: () => { broadcasts += 1 } }),
    signerAddress: PAY_TO as `0x${string}`,
    now: () => NOW, loadSpent: async () => [], persist: async () => {}, persistSpent: async () => {},
    resolveSettlement: async () => ({ ok: true as const, updated: true }),
    gasSpentTodayWei: async () => 500_000_000_000_000n,
    loadSettlements: async () => ({ ok: true, rows: [] }),
    env,
  })
  assert.equal(out.httpStatus, 503)
  assert.equal(out.body.code, 'gas_budget_exhausted')
  assert.equal(broadcasts, 0)
})

// -- the value floor belongs to the chain being paid on ---------------------------

/**
 * railStatus() with no network answers for the FIRST configured chain, and the limits it
 * carries are chain-specific: minValueUsd is `cheapest tool + settlementFeeUsd`, and that
 * fee is the gas cost MEASURED ON THAT CHAIN. verify() and settle() were both calling it
 * that way, so a payment on Arbitrum was judged against Robinhood Chain's floor.
 *
 * The numbers are not close. Robinhood Chain measured $0.02 a settlement and Arbitrum One
 * $0.005, a 4x gap, which puts the two floors at $0.021 and $0.006. So every Arbitrum
 * payment between those two numbers was refused as below_minimum for a gas cost that
 * chain does not have, and had the order of X402_3009_NETWORKS been the other way round we
 * would instead have accepted Robinhood Chain payments that do not cover the gas we spend
 * broadcasting them.
 *
 * railStatus already refuses to make exactly this mistake with the fee override, and says
 * so in a comment: "a single global fee across chains whose gas differs by an order of
 * magnitude would charge one chain's measured cost on another". The facilitator was doing
 * the thing that comment describes.
 */
const arb = getChainById('arbitrum')!
const arbToken = arb.settlementTokens![0]
const ARB_DOMAIN = { name: 'USD Coin', version: '2', chainId: 42161, verifyingContract: arbToken.address as `0x${string}` }
const ARB_SEPARATOR = eip712DomainSeparator(ARB_DOMAIN)

/** Both chains configured, Robinhood Chain FIRST. That order is what made the bug visible:
 *  the default answer is the expensive chain's, and the payment below is on the cheap one. */
const bothChains = {
  X402_3009_NETWORKS: `${chain.caip2},${arb.caip2}`,
  X402_3009_PAYTO: PAY_TO,
} as NodeJS.ProcessEnv

function arbReader(): TokenReader {
  const answers: Record<string, unknown> = {
    DOMAIN_SEPARATOR: ARB_SEPARATOR, name: 'USD Coin', symbol: 'USDC', decimals: 6, version: '2', authorizationState: false,
  }
  return async (fn) => {
    if (!(fn in answers)) throw new Error(`${fn} reverted`)
    return answers[fn]
  }
}

/** 0.010 USDC: comfortably above Arbitrum's own floor of $0.006, and below Robinhood
 *  Chain's $0.021. The whole test lives in that gap. */
async function arbBody(value = 10_000n) {
  const authorization = {
    from: buyer.address, to: PAY_TO as `0x${string}`, value,
    validAfter: 0n, validBefore: BigInt(Math.floor(NOW.getTime() / 1000) + 600),
    nonce: `0x${'cd'.repeat(32)}` as `0x${string}`,
  }
  const signature = await buyer.signTypedData({ domain: ARB_DOMAIN, types: TYPES, primaryType: 'TransferWithAuthorization', message: authorization })
  return {
    x402Version: 2,
    paymentRequirements: {
      scheme: 'exact', network: arb.caip2, asset: arbToken.address, payTo: PAY_TO,
      maxAmountRequired: value.toString(), resource: '/api/facilitator/settle',
    },
    paymentPayload: {
      x402Version: 2, scheme: 'exact', network: arb.caip2,
      payload: {
        signature,
        authorization: {
          from: authorization.from, to: authorization.to, value: authorization.value.toString(),
          validAfter: authorization.validAfter.toString(), validBefore: authorization.validBefore.toString(),
          nonce: authorization.nonce,
        },
      },
    },
  }
}

test('the two chains really do carry different floors, or this test proves nothing', () => {
  const first = railStatus(bothChains)
  const onArb = railStatus(bothChains, arb.caip2)
  assert.equal(first.chain, 'rhchain', 'the default answer must be the FIRST configured chain')
  assert.equal(onArb.chain, 'arbitrum')
  assert.ok(
    onArb.minValueUsd < first.minValueUsd,
    `the floors must differ for this to be a real test: ${onArb.minValueUsd} vs ${first.minValueUsd}`,
  )
})

test('verify judges an Arbitrum payment against Arbitrum, not against the first chain', async () => {
  clearDomainCache()
  const out = await verify(await arbBody(), {
    reader: arbReader(), publicClient: publicClient({ count: 0 }), now: () => NOW,
    loadSpent: async () => [], env: bothChains,
  })
  assert.equal(out.httpStatus, 200)
  assert.equal(out.body.isValid, true, `refused: ${String(out.body.code)} ${String(out.body.invalidReason)}`)
})

test('a payment below the paying chain OWN floor is still refused', async () => {
  clearDomainCache()
  // 0.001 USDC, under Arbitrum's own $0.006. The floor did not go away, it moved to the
  // right chain.
  const out = await verify(await arbBody(1_000n), {
    reader: arbReader(), publicClient: publicClient({ count: 0 }), now: () => NOW,
    loadSpent: async () => [], env: bothChains,
  })
  assert.equal(out.body.isValid, false)
  assert.equal(out.body.code, 'below_minimum')
})

// -- a resource the settlement log cannot keep as sent ---------------------------------

/**
 * The settlement log keeps the resource a /settle request names, and a /settle sent again is
 * held to the stored copy (engine.ts redeem). A jsonb column cannot hold U+0000 or half of a
 * surrogate pair, and the row write puts U+FFFD in their place, so a resource carrying either
 * would be stored as text no later request could equal. The door refuses it, where nothing has
 * been read, sent or stored yet. Every other resource passes as before.
 */
const HALF_A_PAIR = String.fromCharCode(0xd83d)
const THE_OTHER_HALF = String.fromCharCode(0xde00)

/** One fake RPC host holding a mined receipt whose Transfer log is the payment body() signs. */
const HOST_WITH_THE_TRANSFER: EveryRpcOptions = {
  urls: ['https://a.rpc.test'],
  call: async (_url, method, params) => {
    if (method === 'eth_blockNumber') return '0xffffff'
    const word = (address: string) => `0x${address.slice(2).toLowerCase().padStart(64, '0')}`
    return {
      transactionHash: params[0], blockNumber: '0x1', status: '0x1', gasUsed: '0x14c08',
      logs: [{
        address: token.address.toLowerCase(),
        topics: ['0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', word(buyer.address), word(PAY_TO)],
        data: `0x${(25_000).toString(16).padStart(64, '0')}`,
      }],
    }
  },
}

/** Everything /verify and /settle can read, send or store, each counted. */
function countedDeps() {
  const seen = { reads: 0, sends: 0, rows: [] as X402SettlementRecord[] }
  const read = <T>(answer: T): T => {
    seen.reads += 1
    return answer
  }
  const tokenReader = reader()
  const client = publicClient({ count: 0 })
  const deps = {
    reader: (async (fn) => read(await tokenReader(fn))) as TokenReader,
    publicClient: {
      readContract: async (args: Record<string, unknown>) => read(await client.readContract(args)),
      simulateContract: async () => read(await client.simulateContract()),
      estimateContractGas: async () => read(await client.estimateContractGas()),
      getGasPrice: async () => read(await client.getGasPrice()),
    },
    walletClient: fakeSigningWallet('0x02dd', { onSend: () => { seen.sends += 1 } }),
    signerAddress: PAY_TO as `0x${string}`,
    now: () => NOW,
    loadSpent: async () => read([] as string[]),
    loadSettlements: async () => read({ ok: true as const, rows: [] as X402SettlementRecord[] }),
    gasSpentTodayWei: async () => read(0n),
    persist: async (rec: X402SettlementRecord) => { seen.rows.push(rec) },
    persistSpent: async () => {},
    resolveSettlement: async () => ({ ok: true as const, updated: true }),
    receipts: HOST_WITH_THE_TRANSFER,
    timeoutMs: 0,
    env,
  }
  return { seen, deps }
}

test('/settle and /verify refuse a resource the settlement log cannot keep as sent, before anything is read, sent or stored', async () => {
  const b = await body()
  const cases: [string, unknown][] = [
    ['U+0000', `https://seller.example/tools/check?note=a${String.fromCharCode(0)}b`],
    ['the first half of a surrogate pair', `https://seller.example/tools/${HALF_A_PAIR}`],
    ['the second half of a surrogate pair', `${THE_OTHER_HALF}/tools/check`],
    ['a pair the wrong way round', `https://seller.example/${THE_OTHER_HALF}${HALF_A_PAIR}/check`],
    // The door reads a one-element array as the text inside it, so that text is held to the rule too.
    ['an array holding such text', [`https://seller.example/tools/${HALF_A_PAIR}`]],
  ]
  for (const [what, resource] of cases) {
    clearDomainCache()
    const sent = { ...b, paymentRequirements: { ...b.paymentRequirements, resource } }
    const { seen, deps } = countedDeps()

    const settled = await settle(sent, deps)
    assert.equal(settled.httpStatus, 400, what)
    assert.deepEqual(
      settled.body,
      { success: false, errorReason: 'paymentRequirements.resource holds a character the settlement log cannot keep as sent: U+0000 or half of a surrogate pair', code: 'malformed_payload' },
      what,
    )
    const verified = await verify(sent, deps)
    assert.equal(verified.httpStatus, 400, what)
    assert.deepEqual([verified.body.isValid, verified.body.code], [false, 'malformed_payload'], what)

    assert.deepEqual([seen.reads, seen.sends, seen.rows.length], [0, 0, 0], `${what}: nothing was read, sent or stored`)
  }
})

test('/verify and /settle take an ordinary resource, and one with an accented letter and a whole emoji, and the log keeps each as sent', async () => {
  const accentedAndEmoji = `https://seller.example/caf${String.fromCharCode(0xe9)}/${HALF_A_PAIR}${THE_OTHER_HALF}?q=na${String.fromCharCode(0xef)}ve`
  for (const resource of ['/api/facilitator/settle', 'https://seller.example/api/tools/risk_check?agent=42', accentedAndEmoji]) {
    clearDomainCache()
    const b = await body()
    const sent = { ...b, paymentRequirements: { ...b.paymentRequirements, resource } }

    const checked = countedDeps()
    const verified = await verify(sent, checked.deps)
    assert.equal(verified.httpStatus, 200, resource)
    assert.equal(verified.body.isValid, true, `${resource}: ${String(verified.body.code)} ${String(verified.body.invalidReason)}`)
    assert.ok(checked.seen.reads > 0, 'a verification reads the token')

    const { seen, deps } = countedDeps()
    const settled = await settle(sent, deps)
    assert.equal(settled.httpStatus, 200, `${resource}: ${JSON.stringify(settled.body)}`)
    assert.equal(settled.body.success, true, resource)
    assert.equal(seen.sends, 1, resource)
    // The row the engine wrote before it sent holds the resource exactly as the request named it,
    // and it is text the column keeps: what a /settle sent again is compared with is what was sent.
    assert.ok(seen.rows.length >= 1, resource)
    for (const row of seen.rows) assert.equal(row.resource, resource)
    assert.equal(jsonbHoldsExactly(resource), true, resource)
  }
})
