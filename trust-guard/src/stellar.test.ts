/**
 * The Stellar buyer path, with no network: fetch is injected, the key is a random one made in
 * the test, and the signed payload is decoded and its signature checked the way a seller does.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Address, Keypair, Networks, TransactionBuilder, hash, scValToNative, xdr } from '@stellar/stellar-sdk'
import { PaymentRequiredError, TrustDenyError, TrustOracleError, UnusableVerdictError } from './index.js'
import {
  STELLAR_NETWORKS,
  SpendCapError,
  StellarPayeeDenyError,
  StellarPaymentError,
  checkStellarPayee,
  guardStellarPayee,
  payStellar,
  readStellarQuote,
} from './stellar.js'
import type { StellarPayOptions } from './stellar.js'

const NETWORK = 'stellar:testnet' as const
const USDC = STELLAR_NETWORKS[NETWORK].usdc
const SELLER = 'https://seller.example/paid/report'
const RPC = 'https://rpc.example'
const CHECK_BASE = 'https://check.example'
const LEDGER = 5_000_000
const TX_HASH = 'ab'.repeat(32)

const payTo = Keypair.random().publicKey()
const buyer = Keypair.random()

function accept(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    scheme: 'exact',
    network: NETWORK,
    asset: USDC,
    decimals: 7,
    payTo,
    amount: '2500000',
    maxAmountRequired: '2500000',
    extra: { networkPassphrase: Networks.TESTNET, function: 'transfer' },
    ...over,
  }
}

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
}

type Call = { kind: 'check' | 'seller' | 'paid' | 'rpc'; url: string; init?: RequestInit }

function world(o: {
  verdict?: unknown
  checkStatus?: number
  accepts?: Record<string, unknown>[]
  paid?: () => Response
  first?: () => Response
} = {}) {
  const calls: Call[] = []
  const fetchImpl = async (url: string, init?: RequestInit): Promise<Response> => {
    const headers = (init?.headers ?? {}) as Record<string, string>
    if (url.startsWith(CHECK_BASE)) {
      calls.push({ kind: 'check', url, init })
      if (o.checkStatus && o.checkStatus !== 200) return json(o.checkStatus, { error: 'not found' })
      // Shaped like the hosted answer, which names the account it read in facts.account.
      const account = new URL(url).searchParams.get('account')
      return json(200, { verdict: o.verdict === undefined ? 'ALLOW' : o.verdict, reasons: ['test reason'], facts: { kind: 'account', account }, rules: [], network: NETWORK, checkedAt: '2026-12-24T00:00:00Z', source: 'test', reads: {} })
    }
    if (url === RPC) {
      calls.push({ kind: 'rpc', url, init })
      return json(200, { jsonrpc: '2.0', id: 1, result: { id: 'x', protocolVersion: 27, sequence: LEDGER } })
    }
    if (url === SELLER) {
      if (headers['PAYMENT-SIGNATURE']) {
        calls.push({ kind: 'paid', url, init })
        if (o.paid) return o.paid()
        const receipt = Buffer.from(JSON.stringify({ success: true, transaction: TX_HASH, network: NETWORK, payer: buyer.publicKey(), amount: '2500000' })).toString('base64')
        return json(200, { result: { ok: true }, settlement: { transaction: TX_HASH } }, { 'PAYMENT-RESPONSE': receipt })
      }
      calls.push({ kind: 'seller', url, init })
      if (o.first) return o.first()
      return json(402, { x402Version: 2, error: 'payment required', resource: { url: SELLER }, accepts: o.accepts ?? [accept()] })
    }
    throw new Error(`unexpected request to ${url}`)
  }
  return { calls, fetchImpl, kinds: () => calls.map((c) => c.kind) }
}

function options(w: ReturnType<typeof world>, over: Partial<StellarPayOptions> = {}): StellarPayOptions {
  return { url: SELLER, network: NETWORK, maxAmountUsd: 1, signer: buyer, baseUrl: CHECK_BASE, rpcUrl: RPC, fetch: w.fetchImpl, body: { agentId: '#1' }, ...over }
}

/** Decode the PAYMENT-SIGNATURE header the way a seller does, down to the signed entry. */
function sentPayment(w: ReturnType<typeof world>) {
  const paid = w.calls.find((c) => c.kind === 'paid')
  assert.ok(paid, 'a paid request was sent')
  const header = (paid.init?.headers as Record<string, string>)['PAYMENT-SIGNATURE']
  const payment = JSON.parse(Buffer.from(header, 'base64').toString('utf8'))
  const tx = TransactionBuilder.fromXDR(payment.payload.transaction, Networks.TESTNET)
  assert.equal(tx.operations.length, 1)
  const op = tx.operations[0] as unknown as { type: string; auth: xdr.SorobanAuthorizationEntry[] }
  assert.equal(op.type, 'invokeHostFunction')
  assert.equal(op.auth.length, 1)
  return { payment, entry: op.auth[0], init: paid.init }
}

function signatureVerifies(entry: xdr.SorobanAuthorizationEntry, passphrase: string): boolean {
  const creds = entry.credentials
  const v2 = creds.type === 'sorobanCredentialsAddressV2'
  const ca = creds.type === 'sorobanCredentialsAddressV2' ? creds.addressV2 : creds.type === 'sorobanCredentialsAddress' ? creds.address : null
  assert.ok(ca, 'the entry carries an address credential')
  const networkId = hash(Buffer.from(passphrase))
  const preimage = v2
    ? xdr.HashIdPreimage.envelopeTypeSorobanAuthorizationWithAddress(
        new xdr.HashIdPreimageSorobanAuthorizationWithAddress({ networkId, nonce: ca.nonce, signatureExpirationLedger: ca.signatureExpirationLedger, address: ca.address, invocation: entry.rootInvocation }),
      )
    : xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
        new xdr.HashIdPreimageSorobanAuthorization({ networkId, nonce: ca.nonce, signatureExpirationLedger: ca.signatureExpirationLedger, invocation: entry.rootInvocation }),
      )
  const sigs = scValToNative(ca.signature) as { public_key: Uint8Array; signature: Uint8Array }[]
  assert.equal(sigs.length, 1)
  const payer = Address.fromScAddress(ca.address).toString()
  return Keypair.fromPublicKey(payer).verify(Buffer.from(hash(preimage.toXDR())), Buffer.from(sigs[0].signature))
}

test('pays after an ALLOW: checks the payee before signing and returns a receipt', async () => {
  const w = world()
  const out = await payStellar(options(w))
  assert.deepEqual(w.kinds(), ['seller', 'check', 'rpc', 'paid'])
  assert.match(w.calls[1].url, new RegExp(`/api/stellar/payee-check\\?account=${payTo}&network=stellar%3Atestnet$`))
  assert.equal(out.paid, true)
  assert.equal(out.check?.verdict, 'ALLOW')
  assert.deepEqual(out.receipt, {
    status: 'reported',
    transaction: TX_HASH,
    explorerUrl: `${STELLAR_NETWORKS[NETWORK].explorer}/tx/${TX_HASH}`,
    network: NETWORK,
    asset: USDC,
    amountUnits: '2500000',
    amountUsd: 0.25,
    payee: payTo,
    payer: buyer.publicKey(),
    validUntilLedger: LEDGER + 100,
    credential: 'address',
  })
  assert.deepEqual(await out.response.json(), { result: { ok: true }, settlement: { transaction: TX_HASH } })
})

test('the signed entry is one USDC transfer from the buyer to payTo, valid on this network only', async () => {
  const w = world()
  await payStellar(options(w))
  const { payment, entry, init } = sentPayment(w)
  assert.equal(payment.x402Version, 2)
  assert.equal(payment.scheme, 'exact')
  assert.equal(payment.network, NETWORK)
  assert.equal(payment.accepted.payTo, payTo)
  assert.deepEqual(Object.keys(payment.payload), ['transaction'])
  assert.equal(init?.method, 'POST')
  assert.equal(init?.body, JSON.stringify({ agentId: '#1' }))

  const creds = entry.credentials
  assert.equal(creds.type, 'sorobanCredentialsAddress')
  assert.ok(creds.type === 'sorobanCredentialsAddress')
  assert.equal(Address.fromScAddress(creds.address.address).toString(), buyer.publicKey())
  assert.equal(creds.address.signatureExpirationLedger, LEDGER + 100)
  const fn = entry.rootInvocation.function
  assert.ok(fn.type === 'sorobanAuthorizedFunctionTypeContractFn')
  assert.equal(entry.rootInvocation.subInvocations.length, 0)
  assert.equal(Address.fromScAddress(fn.contractFn.contractAddress).toString(), USDC)
  assert.equal(fn.contractFn.functionName.toString(), 'transfer')
  assert.equal(fn.contractFn.args.length, 3)
  assert.equal(Address.fromScVal(fn.contractFn.args[0]).toString(), buyer.publicKey())
  assert.equal(Address.fromScVal(fn.contractFn.args[1]).toString(), payTo)
  assert.equal(scValToNative(fn.contractFn.args[2]), 2500000n)

  assert.equal(signatureVerifies(entry, Networks.TESTNET), true)
  assert.equal(signatureVerifies(entry, Networks.PUBLIC), false)
})

test('the carrier envelope is not sourced by the buyer', async () => {
  const w = world()
  await payStellar(options(w))
  const { payment } = sentPayment(w)
  const tx = TransactionBuilder.fromXDR(payment.payload.transaction, Networks.TESTNET) as unknown as { source: string }
  assert.notEqual(tx.source, buyer.publicKey())
})

test('a named payee is checked before the seller is contacted', async () => {
  const w = world()
  const out = await payStellar(options(w, { payee: payTo }))
  assert.deepEqual(w.kinds(), ['check', 'seller', 'rpc', 'paid'])
  assert.equal(out.receipt?.payee, payTo)
})

test('a 402 that pays another account than the checked payee is refused, unsigned', async () => {
  const w = world()
  const other = Keypair.random().publicKey()
  await assert.rejects(payStellar(options(w, { payee: other })), (e: unknown) => e instanceof StellarPaymentError && e.code === 'PAYEE_MISMATCH')
  assert.deepEqual(w.kinds(), ['check', 'seller'])
})

test('DENY stops the payment: nothing is signed and nothing is sent', async () => {
  const w = world({ verdict: 'DENY' })
  let signed = 0
  const signer = { publicKey: buyer.publicKey(), sign: (p: Uint8Array) => (signed++, buyer.sign(Buffer.from(p))) }
  await assert.rejects(payStellar(options(w, { signer })), (e: unknown) => {
    assert.ok(e instanceof TrustDenyError)
    assert.ok(e instanceof StellarPayeeDenyError)
    assert.equal(e.verdict.decision, 'DENY')
    assert.equal(e.verdict.agentId, payTo)
    assert.deepEqual(e.check.reasons, ['test reason'])
    assert.match(e.message, /blocked the payment/)
    return true
  })
  assert.deepEqual(w.kinds(), ['seller', 'check'])
  assert.equal(signed, 0)
})

test('DENY stops even when denyOn is empty', async () => {
  const w = world({ verdict: 'DENY' })
  await assert.rejects(payStellar(options(w, { denyOn: [] })), TrustDenyError)
  assert.deepEqual(w.kinds(), ['seller', 'check'])
})

test('WARN stops by default and pays only when the caller says so', async () => {
  const stopped = world({ verdict: 'WARN' })
  await assert.rejects(payStellar(options(stopped)), (e: unknown) => e instanceof StellarPayeeDenyError && e.verdict.decision === 'WARN' && /WARN does not pay by itself/.test(e.message))
  assert.deepEqual(stopped.kinds(), ['seller', 'check'])

  const allowed = world({ verdict: 'WARN' })
  const out = await payStellar(options(allowed, { denyOn: ['DENY'] }))
  assert.equal(out.check?.verdict, 'WARN')
  assert.equal(out.receipt?.status, 'reported')
})

test('a check that does not answer, or answers no verdict, pays nothing', async () => {
  const down = world({ checkStatus: 404 })
  await assert.rejects(payStellar(options(down)), TrustOracleError)
  assert.deepEqual(down.kinds(), ['seller', 'check'])

  const odd = world({ verdict: 'MAYBE' })
  await assert.rejects(payStellar(options(odd)), (e: unknown) => e instanceof UnusableVerdictError && e.code === 'DECISION_UNKNOWN')
  assert.deepEqual(odd.kinds(), ['seller', 'check'])

  const missing = world({ verdict: null })
  await assert.rejects(payStellar(options(missing)), UnusableVerdictError)
})

test('a check about another network is not used', async () => {
  const fetchImpl = async () => json(200, { verdict: 'ALLOW', reasons: [], network: 'stellar:pubnet' })
  await assert.rejects(checkStellarPayee(payTo, NETWORK, { baseUrl: CHECK_BASE, fetch: fetchImpl }), (e: unknown) => e instanceof UnusableVerdictError && e.code === 'CONTEXT_MISMATCH')
})

test('a check about another account is not used, and pays nothing', async () => {
  const other = Keypair.random().publicKey()
  const hosted = async () => json(200, { verdict: 'ALLOW', reasons: [], network: NETWORK, facts: { kind: 'account', account: other } })
  await assert.rejects(checkStellarPayee(payTo, NETWORK, { baseUrl: CHECK_BASE, fetch: hosted }), (e: unknown) => e instanceof UnusableVerdictError && e.code === 'CONTEXT_MISMATCH')
  const topLevel = async () => json(200, { verdict: 'ALLOW', reasons: [], account: other })
  await assert.rejects(guardStellarPayee(payTo, NETWORK, { baseUrl: CHECK_BASE, fetch: topLevel }), (e: unknown) => e instanceof UnusableVerdictError && e.code === 'CONTEXT_MISMATCH')

  const w = world()
  const fetchImpl = async (url: string, init?: RequestInit) => (url.startsWith(CHECK_BASE) ? hosted() : w.fetchImpl(url, init))
  await assert.rejects(payStellar(options(w, { fetch: fetchImpl })), UnusableVerdictError)
  assert.deepEqual(w.kinds(), ['seller'])
})

test('the check base URL must be https, or http on this machine', async () => {
  const fetchImpl = async () => json(200, { verdict: 'ALLOW', reasons: [] })
  await assert.rejects(checkStellarPayee(payTo, NETWORK, { baseUrl: 'http://check.example', fetch: fetchImpl }), TypeError)
  const ok = await guardStellarPayee(payTo, NETWORK, { baseUrl: 'http://localhost:3399', fetch: fetchImpl })
  assert.equal(ok.verdict, 'ALLOW')
})

test('an asset that is not the USDC contract of the network is refused', async () => {
  const pubnetUsdc = STELLAR_NETWORKS['stellar:pubnet'].usdc
  const w = world({ accepts: [accept({ asset: pubnetUsdc })] })
  await assert.rejects(payStellar(options(w)), (e: unknown) => e instanceof StellarPaymentError && e.code === 'WRONG_ASSET')
  assert.deepEqual(w.kinds(), ['seller'])
})

test('an offer on another network only is not paid', async () => {
  const w = world({ accepts: [accept({ network: 'stellar:pubnet', asset: STELLAR_NETWORKS['stellar:pubnet'].usdc }), { scheme: 'exact', network: 'eip155:8453', asset: '0x0', payTo: '0x0', amount: '1' }] })
  await assert.rejects(payStellar(options(w)), (e: unknown) => e instanceof StellarPaymentError && e.code === 'NO_STELLAR_OFFER')
  assert.deepEqual(w.kinds(), ['seller'])
})

test('an amount above the caller maximum is refused before the check and before signing', async () => {
  const w = world({ accepts: [accept({ amount: '10000001', maxAmountRequired: '10000001' })] })
  await assert.rejects(payStellar(options(w, { maxAmountUsd: 1 })), (e: unknown) => e instanceof SpendCapError && e.capUsd === 1 && e.amountUsd === 1.0000001)
  assert.deepEqual(w.kinds(), ['seller'])

  const exact = world({ accepts: [accept({ amount: '10000000', maxAmountRequired: '10000000' })] })
  const out = await payStellar(options(exact, { maxAmountUsd: 1 }))
  assert.equal(out.receipt?.amountUsd, 1)
})

test('readStellarQuote refuses amounts and payees it cannot stand behind', () => {
  const quote = readStellarQuote({ accepts: [accept()] }, NETWORK)
  assert.equal(quote.amountUnits, '2500000')
  assert.equal(quote.payTo, payTo)
  const code = (a: Record<string, unknown>) => {
    try {
      readStellarQuote({ accepts: [a] }, NETWORK)
      return 'accepted'
    } catch (e) {
      return e instanceof StellarPaymentError ? e.code : 'other'
    }
  }
  assert.equal(code(accept({ amount: '2500000', maxAmountRequired: '2500001' })), 'BAD_AMOUNT')
  assert.equal(code(accept({ amount: '0', maxAmountRequired: '0' })), 'BAD_AMOUNT')
  assert.equal(code(accept({ amount: '1.5', maxAmountRequired: undefined })), 'BAD_AMOUNT')
  assert.equal(code(accept({ amount: undefined, maxAmountRequired: undefined })), 'BAD_AMOUNT')
  assert.equal(code(accept({ decimals: 6 })), 'BAD_AMOUNT')
  assert.equal(code(accept({ payTo: '0x1234' })), 'BAD_PAYEE')
  assert.equal(code(accept({ payTo: undefined })), 'BAD_PAYEE')
  assert.equal(code(accept({ scheme: 'upto' })), 'NO_STELLAR_OFFER')
  assert.equal(code(accept({ amount: undefined })), 'accepted')
})

test('a challenge naming another network passphrase is refused, unsigned', async () => {
  const w = world({ accepts: [accept({ extra: { networkPassphrase: Networks.PUBLIC } })] })
  await assert.rejects(payStellar(options(w)), (e: unknown) => e instanceof StellarPaymentError && e.code === 'WRONG_PASSPHRASE')
  assert.deepEqual(w.kinds(), ['seller', 'check'])
})

test('a sign callback gets the 32-byte payload and the preimage, and its signature is used', async () => {
  const w = world()
  const seen: { payload: Uint8Array; preimage: string }[] = []
  const signer = {
    publicKey: buyer.publicKey(),
    sign: async (payload: Uint8Array, preimage: string) => {
      seen.push({ payload, preimage })
      return buyer.sign(Buffer.from(payload))
    },
  }
  const out = await payStellar(options(w, { signer }))
  assert.equal(seen.length, 1)
  assert.equal(seen[0].payload.length, 32)
  assert.deepEqual(Buffer.from(hash(Buffer.from(seen[0].preimage, 'base64'))), Buffer.from(seen[0].payload))
  assert.equal(out.receipt?.payer, buyer.publicKey())
  assert.equal(signatureVerifies(sentPayment(w).entry, Networks.TESTNET), true)
})

test('a signature from another key is refused here and nothing is sent', async () => {
  const w = world()
  const stranger = Keypair.random()
  const signer = { publicKey: buyer.publicKey(), sign: (payload: Uint8Array) => stranger.sign(Buffer.from(payload)) }
  await assert.rejects(payStellar(options(w, { signer })), (e: unknown) => e instanceof StellarPaymentError && e.code === 'SIGNER_REFUSED')
  assert.deepEqual(w.kinds(), ['seller', 'check', 'rpc'])
})

test('the CAP-71 arm signs an address-bound payload that verifies', async () => {
  const w = world()
  const out = await payStellar(options(w, { credential: 'address-v2' }))
  const { entry } = sentPayment(w)
  assert.equal(entry.credentials.type, 'sorobanCredentialsAddressV2')
  assert.equal(signatureVerifies(entry, Networks.TESTNET), true)
  assert.equal(out.receipt?.credential, 'address-v2')
})

test('a 202 is reported as unconfirmed, and a 200 with no hash as unreported', async () => {
  const pending = world({ paid: () => json(202, { error: 'broadcast, not confirmed in time' }) })
  const a = await payStellar(options(pending))
  assert.equal(a.receipt?.status, 'unconfirmed')
  assert.equal(a.receipt?.transaction, null)
  assert.equal(a.receipt?.explorerUrl, null)
  assert.equal(a.response.status, 202)

  const silent = world({ paid: () => json(200, { result: { ok: true } }) })
  const b = await payStellar(options(silent))
  assert.equal(b.receipt?.status, 'unreported')
  assert.equal(b.receipt?.transaction, null)

  const bodyOnly = world({ paid: () => json(200, { settlement: { transaction: TX_HASH.toUpperCase() } }) })
  const c = await payStellar(options(bodyOnly))
  assert.equal(c.receipt?.status, 'reported')
  assert.equal(c.receipt?.transaction, TX_HASH)
})

test('a paid request that gets no answer says an authorization is out there', async () => {
  const w = world({
    paid: () => {
      throw new TypeError('fetch failed')
    },
  })
  await assert.rejects(payStellar(options(w)), (e: unknown) => {
    assert.ok(e instanceof StellarPaymentError)
    assert.equal(e.code, 'PAYMENT_UNKNOWN')
    assert.equal(e.validUntilLedger, LEDGER + 100)
    assert.equal(e.status, undefined)
    assert.match(e.message, /fetch failed/)
    assert.match(e.message, /may have reached the seller/)
    return true
  })
  assert.deepEqual(w.kinds(), ['seller', 'check', 'rpc', 'paid'])
})

test('a served call whose body cannot be read still returns its receipt', async () => {
  const broken = () =>
    new Response(
      new ReadableStream({
        start(c) {
          c.error(new Error('connection reset'))
        },
      }),
      { status: 200 },
    )
  const w = world({ paid: broken })
  const out = await payStellar(options(w))
  assert.equal(out.paid, true)
  assert.equal(out.receipt?.status, 'unreported')
  assert.equal(out.receipt?.validUntilLedger, LEDGER + 100)
})

test('a refused payment says the authorization is still out there', async () => {
  const w = world({ paid: () => json(402, { error: 'payment required', reason: 'the payer has no USDC trustline' }) })
  await assert.rejects(payStellar(options(w)), (e: unknown) => {
    assert.ok(e instanceof StellarPaymentError)
    assert.ok(!(e instanceof PaymentRequiredError))
    assert.equal(e.code, 'PAYMENT_REFUSED')
    assert.equal(e.status, 402)
    assert.equal(e.validUntilLedger, LEDGER + 100)
    assert.match(e.message, /no USDC trustline/)
    return true
  })
  const broken = world({ paid: () => json(500, { error: 'boom' }) })
  await assert.rejects(payStellar(options(broken)), (e: unknown) => e instanceof StellarPaymentError && e.code === 'SELLER_ERROR' && e.status === 500)
})

test('a resource that asks for no payment is returned unpaid and unsigned', async () => {
  const w = world({ first: () => json(200, { free: true }) })
  const out = await payStellar(options(w))
  assert.equal(out.paid, false)
  assert.equal(out.receipt, null)
  assert.equal(out.check, null)
  assert.deepEqual(w.kinds(), ['seller'])
  assert.deepEqual(await out.response.json(), { free: true })
})

test('the challenge is also read from the PAYMENT-REQUIRED header', async () => {
  const header = Buffer.from(JSON.stringify({ x402Version: 2, accepts: [accept()] })).toString('base64')
  const w = world({ first: () => new Response('', { status: 402, headers: { 'PAYMENT-REQUIRED': header } }) })
  const out = await payStellar(options(w))
  assert.equal(out.receipt?.status, 'reported')
})

test('an unreadable ledger means nothing is signed', async () => {
  const w = world()
  let signed = 0
  const signer = { publicKey: buyer.publicKey(), sign: (p: Uint8Array) => (signed++, buyer.sign(Buffer.from(p))) }
  const fetchImpl = async (url: string, init?: RequestInit) => (url === RPC ? json(503, { error: 'down' }) : w.fetchImpl(url, init))
  await assert.rejects(payStellar(options(w, { signer, fetch: fetchImpl })), (e: unknown) => e instanceof StellarPaymentError && e.code === 'RPC_UNAVAILABLE')
  assert.equal(signed, 0)
  assert.equal(w.kinds().includes('paid'), false)
})

test('options that cannot be honoured are refused before any request', async () => {
  const w = world()
  const code = async (over: Record<string, unknown>) => {
    try {
      await payStellar({ ...options(w), ...over } as StellarPayOptions)
      return 'accepted'
    } catch (e) {
      return e instanceof StellarPaymentError ? e.code : 'other'
    }
  }
  assert.equal(await code({ maxAmountUsd: undefined }), 'BAD_OPTIONS')
  assert.equal(await code({ maxAmountUsd: 0 }), 'BAD_OPTIONS')
  assert.equal(await code({ network: 'stellar:futurenet' }), 'BAD_OPTIONS')
  assert.equal(await code({ signer: { publicKey: payTo.replace(/^G/, 'C'), sign: () => new Uint8Array(64) } }), 'BAD_OPTIONS')
  assert.equal(await code({ signer: {} }), 'BAD_OPTIONS')
  assert.equal(await code({ validForLedgers: 5 }), 'BAD_OPTIONS')
  assert.equal(await code({ credential: 'delegated' }), 'BAD_OPTIONS')
  assert.equal(await code({ payee: 'not-an-address' }), 'BAD_PAYEE')
  assert.deepEqual(w.kinds(), [])
})

test('the generated networks name one USDC contract each, in 7 decimals', () => {
  assert.deepEqual(Object.keys(STELLAR_NETWORKS).sort(), ['stellar:pubnet', 'stellar:testnet'])
  for (const n of Object.values(STELLAR_NETWORKS)) {
    assert.match(n.usdc, /^C[A-Z2-7]{55}$/)
    assert.equal(n.usdcDecimals, 7)
    assert.ok(n.rpcUrls.length > 0)
    assert.match(n.explorer, /^https:\/\//)
  }
  assert.notEqual(STELLAR_NETWORKS['stellar:pubnet'].usdc, STELLAR_NETWORKS['stellar:testnet'].usdc)
})
