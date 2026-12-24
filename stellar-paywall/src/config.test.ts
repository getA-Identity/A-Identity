import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { Keypair } from '@stellar/stellar-sdk'

import { normalizePrice, validateConfig } from './config.js'
import { AIdentityFacilitatorClient, FacilitatorHttpError } from './facilitator.js'
import { classifySettleError } from './paywall.js'
import { decodeReceipt, encodeReceipt, buildReceipt, explorerTxUrl } from './receipt.js'
import { payeeCheckHook } from './trust.js'
import { KIT_ID, KIT_NAME, KIT_VERSION } from './version.js'

const payTo = Keypair.random().publicKey()
const quiet = () => {}
const base = { network: 'stellar:testnet', payTo, routes: { 'GET /weather': { priceUsd: '0.01' } }, facilitator: 'https://facilitator.example/x402', logger: quiet }

function problems(config: unknown): string[] {
  const r = validateConfig(config)
  return r.ok ? [] : r.problems
}

test('the version a receipt carries is the version of the package', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { name: string; version: string }
  assert.equal(KIT_NAME, pkg.name)
  assert.equal(KIT_VERSION, pkg.version)
})

test('a complete configuration is accepted with its defaults', () => {
  const r = validateConfig(base)
  assert.ok(r.ok)
  assert.equal(r.config.settleTimeoutMs, 30_000)
  assert.equal(r.config.retryAfterSeconds, 5)
  assert.deepEqual(r.config.routes.map((x) => [x.method, x.path, x.priceUsd]), [['GET', '/weather', '0.01']])
})

test('a missing config, payTo, network or route list is a problem, never a default', () => {
  assert.ok(problems(undefined).length >= 4)
  assert.match(problems({ ...base, payTo: undefined }).join(' '), /payTo is missing/)
  assert.match(problems({ ...base, payTo: '   ' }).join(' '), /payTo is missing/)
  assert.match(problems({ ...base, network: 'stellar:mainnet' }).join(' '), /network must be one of/)
  assert.match(problems({ ...base, network: undefined }).join(' '), /network must be one of/)
  assert.match(problems({ ...base, routes: {} }).join(' '), /routes is missing or empty/)
  assert.match(problems({ ...base, routes: undefined }).join(' '), /routes is missing or empty/)
})

test('payTo must be a real account id, and a secret key is named as one without being echoed', () => {
  const broken = `${payTo.slice(0, -1)}${payTo.endsWith('A') ? 'B' : 'A'}`
  assert.match(problems({ ...base, payTo: broken }).join(' '), /not a valid Stellar account id/)
  assert.match(problems({ ...base, payTo: 'CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75' }).join(' '), /not a valid Stellar account id/)
  const secret = Keypair.random().secret()
  const said = problems({ ...base, payTo: secret }).join(' ')
  assert.match(said, /looks like a secret key/)
  assert.ok(!said.includes(secret))
})

test('route keys and prices are strict', () => {
  assert.match(problems({ ...base, routes: { '/weather': { priceUsd: '0.01' } } }).join(' '), /METHOD \/path/)
  assert.match(problems({ ...base, routes: { 'get /weather': { priceUsd: '0.01' } } }).join(' '), /METHOD \/path/)
  for (const bad of ['0', '-1', 'abc', '0.00000001', '', undefined, 0, Number.NaN]) {
    assert.match(problems({ ...base, routes: { 'GET /weather': { priceUsd: bad } } }).join(' '), /needs priceUsd/, String(bad))
  }
  assert.equal(normalizePrice('$0.01'), '0.01')
  assert.equal(normalizePrice(0.0000001), '0.0000001')
  assert.equal(normalizePrice(2), '2')
  assert.equal(normalizePrice('1e-3'), null)
})

test('the facilitator choice is checked, and OpenZeppelin Channels needs its key', () => {
  assert.match(problems({ ...base, facilitator: undefined }).join(' '), /facilitator must be/)
  assert.match(problems({ ...base, facilitator: 'ftp://x' }).join(' '), /facilitator must be/)
  assert.match(problems({ ...base, facilitator: 'openzeppelin-channels' }).join(' '), /facilitatorApiKey is missing.*channels\.openzeppelin\.com\/testnet\/gen/)
  assert.deepEqual(problems({ ...base, facilitator: 'openzeppelin-channels', facilitatorApiKey: 'k' }), [])
  assert.deepEqual(problems({ ...base, facilitator: 'a-identity' }), [])
  assert.deepEqual(problems({ ...base, facilitator: { url: 'http://127.0.0.1:4022' } }), [])
  // Credentials in the URL would travel to buyers in error text and on the receipt.
  for (const facilitator of ['https://seller:hunter2@facilitator.example/x402', { url: 'https://seller:hunter2@facilitator.example/x402' }]) {
    const found = problems({ ...base, facilitator }).join(' ')
    assert.match(found, /must not carry a user name or password/)
    assert.ok(!found.includes('hunter2'))
  }
  const labelled = validateConfig({ ...base, facilitator: 'https://facilitator.example/x402?token=hunter2#frag' })
  assert.ok(labelled.ok)
  assert.equal(labelled.ok && labelled.config.facilitatorLabel, 'https://facilitator.example/x402')
})

test('a trust hook that cannot run is a configuration problem', () => {
  assert.match(problems({ ...base, trust: {} }).join(' '), /trust must be/)
  assert.match(problems({ ...base, trust: { check: () => ({ verdict: 'ALLOW' }), blockOn: 'MAYBE' } }).join(' '), /blockOn/)
  assert.match(problems({ ...base, settleTimeoutMs: 0 }).join(' '), /settleTimeoutMs/)
})

test('a thrown settle error is read as pending, refused or failed', () => {
  assert.deepEqual(classifySettleError(new TypeError('fetch failed')), { kind: 'pending' })
  assert.deepEqual(classifySettleError(Object.assign(new Error('x'), { name: 'FacilitatorTimeoutError' })), { kind: 'pending' })
  assert.deepEqual(classifySettleError(new FacilitatorHttpError(202, 'x', { ambiguous: true, transaction: 'abc' })), { kind: 'pending', transaction: 'abc' })
  assert.deepEqual(classifySettleError(new FacilitatorHttpError(403, 'x')), { kind: 'refused', status: 403 })
  assert.deepEqual(classifySettleError(new Error('Facilitator settle failed (502): bad gateway')), { kind: 'pending' })
  assert.deepEqual(classifySettleError(new Error('Facilitator settle failed (401): no')), { kind: 'refused', status: 401 })
  assert.deepEqual(classifySettleError(Object.assign(new Error('x'), { statusCode: 400 })), { kind: 'failed' })
  assert.deepEqual(classifySettleError(new Error('anything else')), { kind: 'failed' })
})

test('a receipt survives its header encoding and links to the right explorer', () => {
  const receipt = buildReceipt({ network: 'stellar:pubnet', transaction: 'ab'.repeat(32), payer: payTo, payTo, amount: '100000', asset: 'C', priceUsd: '0.01', resource: 'GET /weather', facilitator: 'x', settledAt: '2026-12-24T00:00:00.000Z' })
  assert.deepEqual(decodeReceipt(encodeReceipt(receipt)), receipt)
  assert.equal(receipt.explorerUrl, `https://stellar.expert/explorer/public/tx/${'ab'.repeat(32)}`)
  assert.equal(explorerTxUrl('stellar:testnet', 'ff'), 'https://stellar.expert/explorer/testnet/tx/ff')
  assert.deepEqual(receipt.kit, { name: KIT_NAME, version: KIT_VERSION })
})

function fakeFetch(answer: (url: string, init?: RequestInit) => { status: number; body: unknown }) {
  const seen: { url: string; body: unknown; headers: Headers }[] = []
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    seen.push({ url, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null, headers: new Headers(init?.headers) })
    const a = answer(url, init)
    return new Response(JSON.stringify(a.body), { status: a.status, headers: { 'content-type': 'application/json' } })
  }) as typeof fetch
  return { f, seen }
}

test('payeeCheckHook asks the payee check about the payer and refuses to guess', async () => {
  const good = fakeFetch(() => ({ status: 200, body: { verdict: 'WARN', reasons: ['account is 2 days old'] } }))
  const hook = payeeCheckHook({ baseUrl: 'https://trust.example/', fetch: good.f })
  const verdict = await hook({ payer: payTo, network: 'stellar:pubnet', payTo, amount: '1', asset: 'C' })
  assert.equal(verdict.verdict, 'WARN')
  assert.equal(good.seen[0]?.url, `https://trust.example/api/stellar/payee-check?account=${payTo}&network=stellar%3Apubnet`)
  const down = payeeCheckHook({ fetch: fakeFetch(() => ({ status: 404, body: {} })).f })
  await assert.rejects(() => Promise.resolve(down({ payer: payTo, network: 'stellar:pubnet', payTo, amount: '1', asset: 'C' })), /HTTP 404/)
  const odd = payeeCheckHook({ fetch: fakeFetch(() => ({ status: 200, body: { verdict: 'FINE' } })).f })
  await assert.rejects(() => Promise.resolve(odd({ payer: payTo, network: 'stellar:pubnet', payTo, amount: '1', asset: 'C' })), /without a verdict/)
})

const requirements = { scheme: 'exact', network: 'stellar:testnet' as const, asset: 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA', amount: '100000', payTo, maxTimeoutSeconds: 60, extra: { areFeesSponsored: true } }
const payload = { x402Version: 2, resource: { url: 'https://seller.example/weather' }, accepted: requirements, payload: { transaction: 'AAAA' } }

test('the A-Identity adapter sends both wire shapes and states fee sponsorship', async () => {
  const net = fakeFetch((url) => {
    if (url.endsWith('/supported')) return { status: 200, body: { kinds: [{ x402Version: 2, scheme: 'exact', network: 'stellar:testnet', extra: { payTo } }, { x402Version: 1, scheme: 'exact', network: 'stellar-testnet', extra: {} }] } }
    if (url.endsWith('/verify')) return { status: 200, body: { isValid: true, payer: payTo } }
    return { status: 200, body: { success: true, transaction: 'ab'.repeat(32), payer: payTo } }
  })
  const client = new AIdentityFacilitatorClient({ baseUrl: 'https://backend.example', fetch: net.f })
  const supported = await client.getSupported()
  assert.deepEqual(supported.kinds, [{ x402Version: 2, scheme: 'exact', network: 'stellar:testnet', extra: { payTo, areFeesSponsored: true } }])
  assert.deepEqual(await client.verify(payload, requirements), { isValid: true, payer: payTo })
  const sent = net.seen[1]?.body as { paymentPayload: { transaction: string; payload: { transaction: string } }; paymentRequirements: { amount: string; maxAmountRequired: string } }
  assert.equal(net.seen[1]?.url, 'https://backend.example/api/x402/stellar/facilitator/verify')
  assert.equal(sent.paymentPayload.transaction, 'AAAA')
  assert.equal(sent.paymentPayload.payload.transaction, 'AAAA')
  assert.equal(sent.paymentRequirements.maxAmountRequired, '100000')
  assert.equal(sent.paymentRequirements.amount, '100000')
  const settled = await client.settle(payload, requirements)
  assert.deepEqual(settled, { success: true, transaction: 'ab'.repeat(32), network: 'stellar:testnet', payer: payTo })
  // The settle call names the released kit, in the form the facilitator accepts as a label
  // (its rule: one of A-Z a-z 0-9 @, then up to 63 of A-Z a-z 0-9 @ / . _ -).
  assert.equal(net.seen[2]?.url, 'https://backend.example/api/x402/stellar/facilitator/settle')
  assert.equal(net.seen[2]?.headers.get('x-a-identity-kit'), KIT_ID)
  assert.equal(KIT_ID, `${KIT_NAME}@${KIT_VERSION}`)
  assert.match(KIT_ID, /^[A-Za-z0-9@][A-Za-z0-9@/._-]{0,63}$/)
})

test('the A-Identity adapter keeps unconfirmed, refused and failed apart', async () => {
  const answer = (status: number, body: unknown) => new AIdentityFacilitatorClient({ fetch: fakeFetch(() => ({ status, body })).f })
  await assert.rejects(
    () => answer(202, { success: false, code: 'unconfirmed', errorReason: 'not read yet', ambiguous: true, transaction: 'cd'.repeat(32) }).settle(payload, requirements),
    (e: unknown) => e instanceof FacilitatorHttpError && e.ambiguous && e.transaction === 'cd'.repeat(32),
  )
  await assert.rejects(
    () => answer(403, { success: false, code: 'payto_not_allowlisted', errorReason: 'settle is allowlisted' }).settle(payload, requirements),
    (e: unknown) => e instanceof FacilitatorHttpError && e.statusCode === 403 && !e.ambiguous,
  )
  const failed = await answer(502, { success: false, code: 'settlement_failed', errorReason: 'the ledger refused it' }).settle(payload, requirements)
  assert.equal(failed.success, false)
  assert.equal(failed.errorReason, 'settlement_failed')
  // A success that carries no transaction hash is an unknown outcome, not a success.
  await assert.rejects(
    () => answer(200, { success: true }).settle(payload, requirements),
    (e: unknown) => e instanceof FacilitatorHttpError && e.ambiguous,
  )
  const invalid = await answer(200, { isValid: false, code: 'expired', invalidReason: 'the signature expired' }).verify(payload, requirements)
  assert.deepEqual(invalid, { isValid: false, invalidReason: 'expired', invalidMessage: 'the signature expired' })
})
