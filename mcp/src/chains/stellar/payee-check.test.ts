import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { LookupAddress } from 'node:dns'
import { Keypair } from '@stellar/stellar-sdk'

import { safeHttpsGet } from '../../evm-pay-check/safe-get.js'
import { CHAINS } from '../registry.js'
import type { ChainDescriptor } from '../types.js'
import {
  PAYEE_RULES,
  PAYEE_THRESHOLDS,
  checkStellarPayee,
  circleUsdc,
  decide,
  inboundOf,
  tomlListsAccount,
  tomlUrlFor,
  type PayeeCheckDeps,
  type PayeeHttpFetch,
  type TomlGet,
} from './payee-check.js'

/**
 * The Stellar payee check, rule by rule, with the network replaced by an injected fetcher and
 * an injected toml reader. Nothing here goes online. The two contract fixtures are real
 * ledger entries read from pubnet RPC on 2026-12-24 (the Circle USDC asset contract instance
 * and our v0.1.0 vault instance), so the decoder is tested against what RPC really returns.
 */

const pubnet = CHAINS.find((c) => c.caip2 === 'stellar:pubnet') as ChainDescriptor
const testnet = CHAINS.find((c) => c.caip2 === 'stellar:testnet') as ChainDescriptor
const HORIZON = pubnet.horizonUrls?.[0] as string
const USDC = circleUsdc(pubnet)
const NOW = new Date('2026-12-24T12:00:00Z')
const DAY = 86_400_000
const daysAgo = (n: number) => new Date(NOW.getTime() - n * DAY).toISOString()
const key = () => Keypair.random().publicKey()

const SAC_INSTANCE_XDR =
  'AAAABgAAAAAAAAABre/OWa7lKWj3YGHUlMJSW3Vln6QpamX0me8p5WR35JYAAAAUAAAAAQAAABMAAAABAAAAAQAAAAMAAAAPAAAACE1FVEFEQVRBAAAAEQAAAAEAAAADAAAADwAAAAdkZWNpbWFsAAAAAAMAAAAHAAAADwAAAARuYW1lAAAADgAAAD1VU0RDOkdBNVpTRUpZQjM3SlJDNUFWQ0lBNU1PUDRSSFRNMzM1WDJLR1gzSUhPSkFQUDVSRTM0SzRLWlZOAAAAAAAADwAAAAZzeW1ib2wAAAAAAA4AAAAEVVNEQwAAABAAAAABAAAAAQAAAA8AAAAFQWRtaW4AAAAAAAASAAAAAZ601+BSioJxdy1pbNxo0dqyC/TYoHAyo14PApmGrMUeAAAAEAAAAAEAAAABAAAADwAAAAlBc3NldEluZm8AAAAAAAAQAAAAAQAAAAIAAAAPAAAACUFscGhhTnVtNAAAAAAAABEAAAABAAAAAgAAAA8AAAAKYXNzZXRfY29kZQAAAAAADgAAAARVU0RDAAAADwAAAAZpc3N1ZXIAAAAAAA0AAAAgO5kROA7+mIugqJAOsc/kTzZvfb6Ua+0HckD39iTfFcU='
const VAULT_INSTANCE_XDR =
  'AAAABgAAAAAAAAABerxcqlTUMchM8l3hcM2MKFCaS8DJP0O+S0qYSYFR/KsAAAAUAAAAAQAAABMAAAAAFV6zHBhnJU6svxt6R1UWTRXMa2+TlkRwWra432FXkjkAAAABAAAACQAAABAAAAABAAAAAQAAAA8AAAAQQWxsb3dsaXN0RW5hYmxlZAAAAAAAAAAAAAAAEAAAAAEAAAABAAAADwAAAA5BdXRvQXBwcm92ZU1heAAAAAAACgAAAAAAAAAAAAAAAAAmJaAAAAAQAAAAAQAAAAEAAAAPAAAACERhaWx5Q2FwAAAACgAAAAAAAAAAAAAAAACYloAAAAAQAAAAAQAAAAEAAAAPAAAACERlY2ltYWxzAAAAAwAAAAcAAAAQAAAAAQAAAAEAAAAPAAAABkZyb3plbgAAAAAAAAAAAAAAAAAQAAAAAQAAAAEAAAAPAAAACE9wZXJhdG9yAAAAEgAAAAAAAAAA1gSzXcQjNGXVy+pGaMny9I46eTY2cFr7OZj6/kzcMuYAAAAQAAAAAQAAAAEAAAAPAAAABU93bmVyAAAAAAAAEgAAAAAAAAAAIi+4oQwFlPW7WJHzznhOmMeMBRtMg8oMz8j09IC0E9gAAAAQAAAAAQAAAAEAAAAPAAAAEFNlc3Npb25LZXlFeHBpcnkAAAAFAAAAAAAAAAAAAAAQAAAAAQAAAAEAAAAPAAAABVRva2VuAAAAAAAAEgAAAAGt785ZruUpaPdgYdSUwlJbdWWfpClqZfSZ7ynlZHfklg=='
/** The pubnet vault whose instance entry VAULT_INSTANCE_XDR is. */
const VAULT_ID = 'CB5LYXFKKTKDDSCM6JO6C4GNRQUFBGSLYDET6Q56JNFJQSMBKH6KWSYP'

type Reply = { status: number; body?: unknown } | Error

type World = {
  account?: Reply
  /** Records of operations?order=asc&limit=1. */
  firstOp?: Reply
  /** One reply per payments page, in order. */
  payments?: Reply[]
  ledger?: Reply
  /** entries of getLedgerEntries, or a failure for every RPC host. */
  rpc?: Reply
  toml?: Awaited<ReturnType<TomlGet>> | Error
}

const page = (recs: unknown[]) => ({ _embedded: { records: recs } })

function world(w: World) {
  const calls: string[] = []
  const tomlCalls: string[] = []
  let paymentPage = 0
  const reply = async (r: Reply | undefined) => {
    if (!r) return { status: 404, json: async () => ({}) }
    if (r instanceof Error) throw r
    return { status: r.status, json: async () => r.body }
  }
  const fetch: PayeeHttpFetch = async (url, init) => {
    calls.push(`${init?.method ?? 'GET'} ${url}`)
    if (url.startsWith(HORIZON)) {
      const path = url.slice(HORIZON.length)
      if (/^\/accounts\/[A-Z2-7]{56}$/.test(path)) return reply(w.account)
      if (path.includes('/operations?')) return reply(w.firstOp ?? { status: 200, body: page([]) })
      if (path.includes('/payments?')) return reply(w.payments?.[paymentPage++] ?? { status: 200, body: page([]) })
      if (path.startsWith('/ledgers/')) return reply(w.ledger)
      return reply(undefined)
    }
    if (pubnet.rpcUrls.some((u) => url.startsWith(u))) return reply(w.rpc)
    throw new Error(`unexpected host: ${url}`)
  }
  const tomlGet: TomlGet = async (url) => {
    tomlCalls.push(url)
    if (w.toml instanceof Error) throw w.toml
    return w.toml ?? { status: 404, body: '' }
  }
  const deps: PayeeCheckDeps = { fetch, tomlGet, env: {} as NodeJS.ProcessEnv, now: () => NOW }
  return { deps, calls, tomlCalls }
}

function accountBody(id: string, o: { trustline?: boolean; authorized?: boolean; homeDomain?: string; sequence?: string; issuer?: string } = {}) {
  const balances: unknown[] = [{ asset_type: 'native', balance: '12.0000000' }]
  if (o.trustline !== false) {
    balances.unshift({
      asset_type: 'credit_alphanum4',
      asset_code: 'USDC',
      asset_issuer: o.issuer ?? USDC.issuer,
      balance: '4.2000000',
      is_authorized: o.authorized !== false,
    })
  }
  return { id, account_id: id, sequence: o.sequence ?? '275321976497635343', balances, ...(o.homeDomain ? { home_domain: o.homeDomain } : {}) }
}

const created = (id: string, days: number, funder = key()) => ({ status: 200, body: page([{ type: 'create_account', account: id, funder, created_at: daysAgo(days) }]) })
const paid = (id: string, from: string, days: number) => ({ type: 'payment', from, to: id, asset_code: 'USDC', asset_issuer: USDC.issuer, created_at: daysAgo(days), paging_token: String(1000 - days) })

/** An established payee: old, authorized trustline, paid by two other accounts. */
function established(id: string, extra: Partial<World> = {}, acct: Parameters<typeof accountBody>[1] = {}): World {
  return {
    account: { status: 200, body: accountBody(id, acct) },
    firstOp: created(id, 120),
    payments: [{ status: 200, body: page([paid(id, key(), 100), paid(id, key(), 50)]) }],
    ...extra,
  }
}

const firedOf = (r: { rules: { id: string; fired: boolean }[] }) => r.rules.filter((x) => x.fired).map((x) => x.id)

// ── the table itself ─────────────────────────────────────────────────────────────────

test('the rule table is ordered DENY, WARN, ALLOW, has exactly one ALLOW rule and unique ids, and is published whole', async () => {
  const order = PAYEE_RULES.map((r) => r.verdict)
  assert.deepEqual(order, [...order].sort((a, b) => ['DENY', 'WARN', 'ALLOW'].indexOf(a) - ['DENY', 'WARN', 'ALLOW'].indexOf(b)))
  assert.equal(order.filter((v) => v === 'ALLOW').length, 1)
  assert.equal(new Set(PAYEE_RULES.map((r) => r.id)).size, PAYEE_RULES.length)
  const r = await checkStellarPayee(pubnet, 'nope', world({}).deps)
  assert.deepEqual(r.rules.map((x) => x.id), PAYEE_RULES.map((x) => x.id))
  for (const rule of r.rules) assert.ok(rule.when.length > 20 && !/[\u2014\u2013\u2018\u2019\u201c\u201d\u2192]/.test(rule.when))
})

test('nothing fired is WARN, never ALLOW: an answer no rule explains is not an approval', () => {
  const id = key()
  const facts = {
    kind: 'account', account: id, exists: null, createdAt: null, ageDays: null, ageBasis: null, ageIsLowerBound: false, fundedBy: null,
    usdc: { issuer: USDC.issuer, contract: USDC.contract, trustline: null, authorized: null, balance: null },
    homeDomain: null, toml: { url: null, status: 'skipped', listsAccount: null, detail: null }, payments: null, contract: null, thresholds: PAYEE_THRESHOLDS,
  } as const
  const ok = { status: 'ok', host: null, detail: null } as const
  const d = decide({ facts: { ...facts }, reads: { horizon: ok, rpc: ok, toml: ok } })
  assert.equal(d.verdict, 'WARN')
  assert.deepEqual(d.fired, [])
})

// ── DENY ─────────────────────────────────────────────────────────────────────────────

test('DENY malformed_address: wrong shape, wrong checksum, a secret seed, a muxed address, and nothing is fetched', async () => {
  const good = key()
  const flipped = good.slice(0, 55) + (good.endsWith('A') ? 'B' : 'A')
  for (const bad of ['', 'hello', '0x' + 'ab'.repeat(20), flipped, Keypair.random().secret(), 'M' + good.slice(1), good + good + good]) {
    const w = world({})
    const r = await checkStellarPayee(pubnet, bad, w.deps)
    assert.equal(r.verdict, 'DENY', bad)
    assert.deepEqual(firedOf(r), ['malformed_address'])
    assert.equal(w.calls.length, 0)
    assert.equal(r.facts.kind, 'invalid')
    assert.ok(r.facts.account.length <= 64)
    assert.equal(r.explorer, null)
    for (const k of ['horizon', 'rpc', 'toml'] as const) assert.equal(r.reads[k].status, 'skipped')
  }
})

test('DENY account_not_found: Horizon 404 is an answer, and no further read is made', async () => {
  const id = key()
  const w = world({ account: { status: 404 } })
  const r = await checkStellarPayee(pubnet, id, w.deps)
  assert.equal(r.verdict, 'DENY')
  assert.deepEqual(firedOf(r), ['account_not_found'])
  assert.equal(r.facts.exists, false)
  assert.equal(r.reads.horizon.status, 'ok')
  assert.equal(w.calls.length, 1)
  assert.match(r.reasons[0] as string, /does not exist/)
})

test('DENY no_usdc_trustline: no trustline, and a USDC trustline to another issuer does not count', async () => {
  const id = key()
  for (const acct of [{ trustline: false }, { issuer: key() }]) {
    const r = await checkStellarPayee(pubnet, id, world(established(id, {}, acct)).deps)
    assert.equal(r.verdict, 'DENY')
    assert.deepEqual(firedOf(r), ['no_usdc_trustline'])
    assert.equal(r.facts.usdc.trustline, false)
  }
})

test('DENY usdc_trustline_not_authorized: the trustline exists and the issuer has not authorized it', async () => {
  const id = key()
  const r = await checkStellarPayee(pubnet, id, world(established(id, {}, { authorized: false })).deps)
  assert.equal(r.verdict, 'DENY')
  assert.deepEqual(firedOf(r), ['usdc_trustline_not_authorized'])
  assert.equal(r.facts.usdc.authorized, false)
})

test('DENY payee_is_usdc_issuer: the issuer needs no trustline, and is still not a payee', async () => {
  const id = USDC.issuer as string
  const r = await checkStellarPayee(pubnet, id, world(established(id, {}, { trustline: false })).deps)
  assert.equal(r.verdict, 'DENY')
  assert.deepEqual(firedOf(r), ['payee_is_usdc_issuer'])
})

test('DENY payee_is_usdc_contract: the Circle USDC contract of THIS network, read back as a Stellar asset contract', async () => {
  const w = world({ rpc: { status: 200, body: { result: { entries: [{ xdr: SAC_INSTANCE_XDR, liveUntilLedgerSeq: 69095570 }], latestLedger: 66166899 } } } })
  const r = await checkStellarPayee(pubnet, USDC.contract as string, w.deps)
  assert.equal(r.verdict, 'DENY')
  assert.deepEqual(firedOf(r), ['payee_is_usdc_contract'])
  assert.deepEqual(r.facts.contract, { isCircleUsdc: true, exists: true, executable: 'stellar_asset', wasmHash: null, liveUntilLedger: 69095570 })
  assert.equal(r.reads.rpc.status, 'ok')
  assert.equal(r.reads.horizon.status, 'skipped')
  assert.ok(w.calls.every((c) => c.startsWith('POST ')))
  // Testnet's USDC contract is a different id: on pubnet it is just an unknown address.
  assert.notEqual(circleUsdc(testnet).contract, USDC.contract)
})

test('DENY contract_not_found: RPC answers with no entry', async () => {
  const r = await checkStellarPayee(pubnet, VAULT_ID, world({ rpc: { status: 200, body: { result: { entries: [], latestLedger: 1 } } } }).deps)
  assert.equal(r.verdict, 'DENY')
  assert.deepEqual(firedOf(r), ['contract_not_found'])
  assert.equal(r.facts.contract?.exists, false)
})

// ── WARN ─────────────────────────────────────────────────────────────────────────────

test('WARN unknown_contract: a live contract that is not USDC is never ALLOW, and its wasm hash is read from the entry', async () => {
  const r = await checkStellarPayee(pubnet, VAULT_ID, world({ rpc: { status: 200, body: { result: { entries: [{ xdr: VAULT_INSTANCE_XDR, liveUntilLedgerSeq: 69144633 }], latestLedger: 66166899 } } } }).deps)
  assert.equal(r.verdict, 'WARN')
  assert.deepEqual(firedOf(r), ['unknown_contract'])
  assert.equal(r.facts.contract?.executable, 'wasm')
  assert.equal(r.facts.contract?.wasmHash, '155eb31c1867254eacbf1b7a4755164d15cc6b6f939644705ab6b8df61579239')
  assert.equal(r.facts.contract?.isCircleUsdc, false)
})

test('WARN account_too_young: an account below the threshold, even with history and a matching toml', async () => {
  const id = key()
  const w = world(established(id, { firstOp: created(id, PAYEE_THRESHOLDS.minAccountAgeDays - 1), toml: { status: 200, body: `ACCOUNTS=["${id}"]` } }, { homeDomain: 'seller.example.org' }))
  const r = await checkStellarPayee(pubnet, id, w.deps)
  assert.equal(r.verdict, 'WARN')
  assert.deepEqual(firedOf(r), ['account_too_young'])
  assert.equal(r.facts.ageDays, PAYEE_THRESHOLDS.minAccountAgeDays - 1)
  assert.equal(r.facts.ageBasis, 'create_account')
})

test('the age threshold is inclusive: exactly the threshold is old enough', async () => {
  const id = key()
  const r = await checkStellarPayee(pubnet, id, world(established(id, { firstOp: created(id, PAYEE_THRESHOLDS.minAccountAgeDays) })).deps)
  assert.equal(r.verdict, 'ALLOW')
})

test('WARN account_age_unknown: no operation retained and the sequence ledger is not served', async () => {
  const id = key()
  const r = await checkStellarPayee(pubnet, id, world(established(id, { firstOp: { status: 200, body: page([]) }, ledger: { status: 404 } })).deps)
  assert.equal(r.verdict, 'WARN')
  assert.deepEqual(firedOf(r), ['account_age_unknown'])
  assert.equal(r.facts.ageDays, null)
  assert.equal(r.reads.horizon.status, 'ok')
})

test('age lower bounds: the earliest retained operation, then the ledger the sequence number names', async () => {
  const id = key()
  const retained = await checkStellarPayee(pubnet, id, world(established(id, { firstOp: { status: 200, body: page([{ type: 'payment', from: id, to: key(), created_at: daysAgo(400) }]) } })).deps)
  assert.equal(retained.verdict, 'ALLOW')
  assert.equal(retained.facts.ageBasis, 'earliest_retained_operation')
  assert.equal(retained.facts.ageIsLowerBound, true)
  assert.equal(retained.facts.ageDays, 400)
  assert.equal(retained.facts.createdAt, null)
  assert.match(retained.reasons[0] as string, /at least 400 days old/)

  const seqLedger = 64103392n
  const w = world(established(id, { firstOp: { status: 200, body: page([]) }, ledger: { status: 200, body: { closed_at: daysAgo(90) } } }, { sequence: String((seqLedger << 32n) + 7n) }))
  const bySeq = await checkStellarPayee(pubnet, id, w.deps)
  assert.equal(bySeq.facts.ageBasis, 'sequence_ledger')
  assert.equal(bySeq.facts.ageDays, 90)
  assert.ok(w.calls.some((c) => c.endsWith(`/ledgers/${seqLedger}`)))
})

test('a lower-bound age below the threshold is WARN, and the reason does not state it as the account age', async () => {
  const id = key()
  const w = world(established(id, { firstOp: { status: 200, body: page([]) }, ledger: { status: 200, body: { closed_at: daysAgo(3) } } }, { sequence: String((64103392n << 32n) + 7n) }))
  const r = await checkStellarPayee(pubnet, id, w.deps)
  assert.equal(r.verdict, 'WARN')
  assert.deepEqual(firedOf(r), ['account_too_young'])
  assert.equal(r.facts.ageIsLowerBound, true)
  assert.match(r.reasons[0] as string, /at least 3 days old/)
  assert.doesNotMatch(r.reasons[0] as string, /is 3 days old/)
})

test('WARN no_identity_evidence: no home_domain and nobody else has paid it, even though USDC could be sent', async () => {
  const id = key()
  // The account's own funding and its own outbound and self payments are not inbound history.
  const own = [
    { type: 'create_account', account: id, funder: key(), created_at: daysAgo(120) },
    { type: 'payment', from: id, to: key(), created_at: daysAgo(10) },
    { type: 'payment', from: id, to: id, created_at: daysAgo(9) },
  ]
  const r = await checkStellarPayee(pubnet, id, world(established(id, { payments: [{ status: 200, body: page(own) }] })).deps)
  assert.equal(r.verdict, 'WARN')
  assert.deepEqual(firedOf(r), ['no_identity_evidence'])
  assert.equal(r.facts.payments?.received, 0)
  assert.equal(r.facts.payments?.operationsScanned, 3)
  assert.match(r.reasons[0] as string, /names no home_domain/)
  assert.equal(r.reads.toml.status, 'skipped')
})

test('WARN no_identity_evidence: a home_domain whose toml is missing, or does not list the account, with no history', async () => {
  const id = key()
  for (const [toml, status, words] of [
    [{ status: 404, body: '' }, 'not_found', /serves no stellar\.toml/],
    [{ status: 200, body: `ACCOUNTS=["${key()}"]` }, 'not_listed', /does not list it/],
  ] as const) {
    const w = world(established(id, { payments: [], toml }, { homeDomain: 'seller.example.org' }))
    const r = await checkStellarPayee(pubnet, id, w.deps)
    assert.equal(r.verdict, 'WARN')
    assert.deepEqual(firedOf(r), ['no_identity_evidence'])
    assert.equal(r.facts.toml.status, status)
    assert.match(r.reasons[0] as string, words)
    assert.deepEqual(w.tomlCalls, ['https://seller.example.org/.well-known/stellar.toml'])
  }
})

test('WARN read_failed: a Horizon account read that fails is never ALLOW and never DENY, and reads says so', async () => {
  const id = key()
  for (const account of [{ status: 500 }, { status: 429 }, new Error('socket hang up'), { status: 200, body: accountBody(key()) }] as Reply[]) {
    const r = await checkStellarPayee(pubnet, id, world({ account }).deps)
    assert.equal(r.verdict, 'WARN')
    assert.deepEqual(firedOf(r), ['read_failed'])
    assert.equal(r.reads.horizon.status, 'failed')
    assert.ok(r.reads.horizon.detail)
    assert.equal(r.facts.exists, null, 'nothing is claimed about an account that was not read')
    assert.match(r.reasons[0] as string, /horizon/)
  }
})

test('WARN read_failed: a failed history or age read caps an otherwise established payee at WARN', async () => {
  const id = key()
  const paymentsDown = await checkStellarPayee(pubnet, id, world(established(id, { payments: [{ status: 503 }] })).deps)
  assert.equal(paymentsDown.verdict, 'WARN')
  assert.ok(firedOf(paymentsDown).includes('read_failed'))
  assert.equal(paymentsDown.facts.payments, null)
  assert.match(paymentsDown.reads.horizon.detail as string, /payments: HTTP 503/)

  const ageDown = await checkStellarPayee(pubnet, id, world(established(id, { firstOp: new Error('timeout') })).deps)
  assert.equal(ageDown.verdict, 'WARN')
  assert.deepEqual(firedOf(ageDown), ['read_failed'])
})

test('a completed read that proves the payment would fail is still DENY when another read failed', async () => {
  const id = key()
  const r = await checkStellarPayee(pubnet, id, world(established(id, { payments: [new Error('reset')] }, { trustline: false })).deps)
  assert.equal(r.verdict, 'DENY')
  assert.deepEqual(firedOf(r), ['no_usdc_trustline'])
  assert.equal(r.reads.horizon.status, 'failed')
})

test('WARN read_failed: every RPC host failing for a contract is WARN with reads.rpc failed', async () => {
  for (const rpc of [{ status: 502 }, new Error('ECONNRESET'), { status: 200, body: { error: { code: -32000 } } }] as Reply[]) {
    const w = world({ rpc })
    const r = await checkStellarPayee(pubnet, VAULT_ID, w.deps)
    assert.equal(r.verdict, 'WARN')
    assert.deepEqual(firedOf(r), ['read_failed'])
    assert.equal(r.reads.rpc.status, 'failed')
    assert.equal(w.calls.length, pubnet.rpcUrls.length, 'each registry RPC host is asked once')
  }
})

test('an RPC url from the environment that does not parse is never echoed in the answer', async () => {
  const w = world({ rpc: { status: 502 } })
  const override = 'rpc.example.org/v1/SECRET-KEY-123 not a url'
  const r = await checkStellarPayee(pubnet, VAULT_ID, { ...w.deps, env: { [pubnet.rpcEnvVar as string]: override } as NodeJS.ProcessEnv })
  assert.equal(r.verdict, 'WARN')
  assert.equal(r.reads.rpc.status, 'failed')
  assert.ok(w.calls.some((c) => c.includes('SECRET-KEY-123')), 'the override was tried')
  assert.ok(!JSON.stringify(r).includes('SECRET-KEY-123'))
})

test('WARN read_failed: a toml that cannot be fetched caps an established payee at WARN', async () => {
  const id = key()
  for (const toml of [{ refused: 'That link resolves to a private network, so it is not read.' }, { status: 500, body: '' }, { status: 302, body: '' }, new Error('boom')] as World['toml'][]) {
    const r = await checkStellarPayee(pubnet, id, world(established(id, { toml }, { homeDomain: 'seller.example.org' })).deps)
    assert.equal(r.verdict, 'WARN')
    assert.deepEqual(firedOf(r), ['read_failed'])
    assert.equal(r.reads.toml.status, 'failed')
    assert.equal(r.facts.toml.status, 'unreadable')
  }
})

// ── ALLOW ────────────────────────────────────────────────────────────────────────────

test('ALLOW established_account on payment history alone, and the reason says no domain stands behind it', async () => {
  const id = key()
  const w = world(established(id))
  const r = await checkStellarPayee(pubnet, id, w.deps)
  assert.equal(r.verdict, 'ALLOW')
  assert.deepEqual(firedOf(r), ['established_account'])
  assert.equal(r.facts.payments?.received, 2)
  assert.equal(r.facts.payments?.usdcReceived, 2)
  assert.equal(r.facts.payments?.distinctSenders, 2)
  assert.equal(r.facts.payments?.firstReceivedAt, daysAgo(100))
  assert.equal(r.facts.payments?.capped, false)
  assert.equal(r.facts.ageDays, 120)
  assert.match(r.reasons[0] as string, /names no home_domain/)
  assert.equal(r.source, 'live')
  assert.equal(r.network, 'stellar:pubnet')
  assert.equal(r.realMoney, true)
  assert.equal(r.checkedAt, NOW.toISOString())
  assert.ok(r.explorer?.startsWith(pubnet.explorer as string))
  assert.ok(r.caveats.length > 0)
  assert.equal(w.tomlCalls.length, 0)
  assert.ok(w.calls.every((c) => c.startsWith(`GET ${HORIZON}/`)), 'an account check reads Horizon and nothing else')
})

test('ALLOW established_account on a matching stellar.toml alone, with no inbound payment', async () => {
  const id = key()
  const toml = `# our accounts\nVERSION="2.0.0"\nACCOUNTS=[\n  "${key()}", # treasury\n  '${id}'\n]\n[[CURRENCIES]]\ncode="USDC"\n`
  const r = await checkStellarPayee(pubnet, id, world(established(id, { payments: [], toml: { status: 200, body: toml } }, { homeDomain: 'Seller.Example.org' })).deps)
  assert.equal(r.verdict, 'ALLOW')
  assert.deepEqual(firedOf(r), ['established_account'])
  assert.equal(r.facts.toml.status, 'listed')
  assert.equal(r.facts.toml.url, 'https://seller.example.org/.well-known/stellar.toml')
  assert.equal(r.reads.toml.status, 'ok')
  assert.match(r.reasons[0] as string, /lists it/)
})

test('ALLOW with a home_domain that does not confirm the account still needs history, and says the domain does not confirm it', async () => {
  const id = key()
  const r = await checkStellarPayee(pubnet, id, world(established(id, { toml: { status: 200, body: 'ACCOUNTS=[]' } }, { homeDomain: 'seller.example.org' })).deps)
  assert.equal(r.verdict, 'ALLOW')
  assert.match(r.reasons[0] as string, /does not confirm it/)
})

test('the payment scan follows the cursor, stops at the page cap, and says the counts are lower bounds', async () => {
  const id = key()
  const sender = key()
  const full = (base: number) => Array.from({ length: PAYEE_THRESHOLDS.paymentPageLimit }, (_, i) => ({ ...paid(id, sender, 100), paging_token: String(base + i) }))
  const w = world(established(id, { payments: [{ status: 200, body: page(full(1000)) }, { status: 200, body: page(full(2000)) }, { status: 200, body: page(full(3000)) }] }))
  const r = await checkStellarPayee(pubnet, id, w.deps)
  const pages = w.calls.filter((c) => c.includes('/payments?'))
  assert.equal(pages.length, PAYEE_THRESHOLDS.paymentMaxPages)
  assert.ok(!(pages[0] as string).includes('cursor='))
  assert.ok((pages[1] as string).includes(`cursor=${1000 + PAYEE_THRESHOLDS.paymentPageLimit - 1}`))
  assert.equal(r.facts.payments?.capped, true)
  assert.equal(r.facts.payments?.received, PAYEE_THRESHOLDS.paymentPageLimit * PAYEE_THRESHOLDS.paymentMaxPages)
  assert.equal(r.facts.payments?.distinctSenders, 1)
  assert.match(r.reasons[0] as string, /at least 400 payments/)
})

test('a capped scan that found no inbound payment says how far it read, not that nobody ever paid', async () => {
  const id = key()
  const out = (base: number) => Array.from({ length: PAYEE_THRESHOLDS.paymentPageLimit }, (_, i) => ({ type: 'payment', from: id, to: key(), created_at: daysAgo(100), paging_token: String(base + i) }))
  const w = world(established(id, { payments: [{ status: 200, body: page(out(1000)) }, { status: 200, body: page(out(2000)) }, { status: 200, body: page([paid(id, key(), 10)]) }] }))
  const r = await checkStellarPayee(pubnet, id, w.deps)
  assert.equal(r.verdict, 'WARN')
  assert.deepEqual(firedOf(r), ['no_identity_evidence'])
  assert.equal(r.facts.payments?.capped, true)
  assert.equal(r.facts.payments?.received, 0)
  assert.match(r.reasons[0] as string, /in the first 400 payment operations read/)
  assert.doesNotMatch(r.reasons[0] as string, /in the history Horizon keeps/)
})

test('inboundOf: classic payments, path payments, merges and Soroban transfers to the account count; everything else does not', () => {
  const id = key()
  const from = key()
  const issuer = USDC.issuer
  assert.deepEqual(inboundOf({ type: 'payment', from, to: id, asset_code: 'USDC', asset_issuer: issuer, created_at: 't' }, id, issuer), [{ from, at: 't', usdc: true }])
  assert.deepEqual(inboundOf({ type: 'payment', from, to: id, asset_code: 'USDC', asset_issuer: key(), created_at: 't' }, id, issuer), [{ from, at: 't', usdc: false }])
  assert.equal(inboundOf({ type: 'path_payment_strict_receive', from, to: id, asset_type: 'native' }, id, issuer).length, 1)
  assert.equal(inboundOf({ type: 'account_merge', account: from, into: id }, id, issuer).length, 1)
  const soroban = { type: 'invoke_host_function', created_at: 't', asset_balance_changes: [{ type: 'transfer', from, to: id, asset_code: 'USDC', asset_issuer: issuer }, { type: 'transfer', from: id, to: from }] }
  assert.deepEqual(inboundOf(soroban, id, issuer), [{ from, at: 't', usdc: true }])
  assert.deepEqual(inboundOf({ type: 'create_account', account: id, funder: from }, id, issuer), [])
  assert.deepEqual(inboundOf({ type: 'payment', from: id, to: from }, id, issuer), [])
  assert.deepEqual(inboundOf({ type: 'payment', from: id, to: id }, id, issuer), [])
  assert.deepEqual(inboundOf({ type: 'invoke_host_function', asset_balance_changes: 'x' }, id, issuer), [])
  assert.deepEqual(inboundOf({}, id, issuer), [])
})

test('tomlListsAccount reads the top-level ACCOUNTS array and ignores comments and other keys', () => {
  const id = key()
  assert.equal(tomlListsAccount(`ACCOUNTS = [ "${id}" ]`, id), true)
  assert.equal(tomlListsAccount(`ACCOUNTS=[\n"${key()}",\n"${id}",\n]`, id), true)
  assert.equal(tomlListsAccount(`# ACCOUNTS=["${id}"]\nACCOUNTS=["${key()}"]`, id), false)
  assert.equal(tomlListsAccount(`ACCOUNTS=["${key()}"] # "${id}"`, id), false)
  assert.equal(tomlListsAccount(`SIGNING_KEY="${id}"`, id), false)
  assert.equal(tomlListsAccount(`OTHER_ACCOUNTS=["${id}"]`, id), false)
  assert.equal(tomlListsAccount('', id), false)
  assert.equal(tomlListsAccount('<html>not a toml</html>', id), false)
})

// ── the SSRF guards ──────────────────────────────────────────────────────────────────

test('SSRF: a home_domain is fetched only when it is a plain public DNS name, always https on the default port', () => {
  assert.deepEqual(tomlUrlFor('circle.com'), { url: 'https://circle.com/.well-known/stellar.toml' })
  assert.deepEqual(tomlUrlFor('Pay.Seller.Example.ORG'), { url: 'https://pay.seller.example.org/.well-known/stellar.toml' })
  // A last label of hex letters alone is a country or a word, not a number: these are public names.
  for (const good of ['anchor.de', 'seller.ca', 'pay.be', 'shop.ee', 'x.cc', 'bank.ae', 'coffee.cafe', 'xn--mnchen-3ya.de']) {
    assert.deepEqual(tomlUrlFor(good), { url: `https://${good}/.well-known/stellar.toml` }, good)
  }
  for (const bad of [
    '', ' ', 'localhost', 'localhost.', 'intranet', 'metadata',
    '127.0.0.1', '10.0.0.5', '169.254.169.254', '192.168.1.1', '0.0.0.0', '127.1', '2130706433', '0x7f.0.0.1', '0x7f000001', '017700000001', '1.2.3.0x4',
    '[::1]', '::1', '[fe80::1]', 'fe80::1', '::ffff:127.0.0.1',
    'printer.local', 'db.internal', 'router.lan', 'nas.home', 'x.localhost', 'hidden.onion', '1.0.0.127.in-addr.arpa',
    'example.com:8080', 'example.com:22', 'example.com/path', 'example.com/../admin', 'example.com?x=1', 'example.com#frag',
    'user@example.com', 'user:pw@example.com', 'http://example.com', 'https://example.com', '//example.com', 'file:///etc/passwd',
    'example.com\\@evil.org', 'exa mple.com', ' example.com', 'example.com ', 'example.com\n', 'example.com\r\nHost: 10.0.0.1', 'ex\u0430mple.com', 'example..com', '.example.com', '-a.example.com', 'a-.example.com',
    'a'.repeat(70) + '.com',
  ]) {
    const r = tomlUrlFor(bad)
    assert.ok('refused' in r, `must refuse ${JSON.stringify(bad)}`)
  }
})

test('SSRF: a refused home_domain is never fetched, and the payee is judged without it', async () => {
  const id = key()
  for (const homeDomain of ['169.254.169.254', 'localhost', 'db.internal', 'example.com:8080', '[::1]']) {
    const w = world(established(id, { payments: [], toml: { status: 200, body: `ACCOUNTS=["${id}"]` } }, { homeDomain }))
    const r = await checkStellarPayee(pubnet, id, w.deps)
    assert.equal(w.tomlCalls.length, 0, homeDomain)
    assert.equal(r.facts.toml.status, 'refused')
    assert.equal(r.facts.toml.url, null)
    assert.equal(r.verdict, 'WARN')
    assert.deepEqual(firedOf(r), ['no_identity_evidence'])
    assert.match(r.reasons[0] as string, /was not read/)
  }
})

test('SSRF: a public-looking name that RESOLVES to a private or link-local address is refused inside the lookup, before any connection', async () => {
  const id = key()
  for (const address of ['10.0.0.5', '127.0.0.1', '169.254.169.254', '192.168.1.10', '172.16.0.1', '100.64.0.1', '::1', 'fe80::1', 'fd00::1', '::ffff:10.0.0.5']) {
    const resolved: string[] = []
    const resolver = (hostname: string, _o: unknown, cb: (err: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void) => {
      resolved.push(hostname)
      // One public address beside the private one: any blocked address refuses the whole name.
      cb(null, [{ address: '93.184.216.34', family: 4 }, { address, family: address.includes(':') ? 6 : 4 }])
    }
    // The REAL screened GET, with only DNS replaced: nothing is connected to.
    const tomlGet: TomlGet = (url) => safeHttpsGet(url, 'text/plain', resolver as never)
    const w = world(established(id, {}, { homeDomain: 'rebind.example.org' }))
    const r = await checkStellarPayee(pubnet, id, { ...w.deps, tomlGet })
    assert.deepEqual(resolved, ['rebind.example.org'], address)
    assert.equal(r.facts.toml.status, 'unreadable')
    assert.match(r.facts.toml.detail as string, /private network/)
    assert.equal(r.reads.toml.status, 'failed')
    assert.equal(r.verdict, 'WARN', 'history alone does not rescue a payee whose named domain could not be read')
  }
})

test('testnet answers are labeled testnet and read testnet hosts and the testnet issuer', async () => {
  const id = key()
  const calls: string[] = []
  const issuer = circleUsdc(testnet).issuer
  const fetch: PayeeHttpFetch = async (url) => {
    calls.push(url)
    if (/\/accounts\/[A-Z2-7]{56}$/.test(url)) return { status: 200, json: async () => accountBody(id, { issuer: issuer as string }) }
    if (url.includes('/operations?')) return { status: 200, json: async () => created(id, 60).body }
    return { status: 200, json: async () => page([{ ...paid(id, key(), 5), asset_issuer: issuer }]) }
  }
  const r = await checkStellarPayee(testnet, id, { fetch, tomlGet: async () => ({ status: 404, body: '' }), env: {} as NodeJS.ProcessEnv, now: () => NOW })
  assert.equal(r.verdict, 'ALLOW')
  assert.equal(r.network, 'stellar:testnet')
  assert.equal(r.realMoney, false)
  assert.equal(r.facts.usdc.issuer, issuer)
  assert.notEqual(issuer, USDC.issuer)
  assert.ok(calls.every((c) => c.startsWith(testnet.horizonUrls?.[0] as string)))
  // The pubnet issuer's trustline is not a testnet USDC trustline.
  const wrong = await checkStellarPayee(testnet, id, { fetch: async (url) => (/\/accounts\/[A-Z2-7]{56}$/.test(url) ? { status: 200, json: async () => accountBody(id) } : { status: 200, json: async () => page([]) }), env: {} as NodeJS.ProcessEnv, now: () => NOW })
  assert.equal(wrong.verdict, 'DENY')
  assert.deepEqual(firedOf(wrong), ['no_usdc_trustline'])
})

test('a non-Stellar chain is refused outright', async () => {
  const evm = CHAINS.find((c) => c.ecosystem === 'evm') as ChainDescriptor
  await assert.rejects(() => checkStellarPayee(evm, key(), world({}).deps), /not a Stellar chain/)
})
