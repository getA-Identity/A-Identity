import { test } from 'node:test'
import assert from 'node:assert/strict'

import { StrKey } from '@stellar/stellar-sdk'

import { CHAINS, txUrl } from '../chains/index.js'
import type { ChainDescriptor } from '../chains/types.js'
import type { HttpFetch } from '../chains/stellar/tx-evidence.js'
import { PASSKEY_SET_POLICY, REFUSED_OVER_LIMIT } from '../chains/stellar/fixtures/tx-evidence-fixtures.js'
import { __clearStellarEvidenceCacheForTests, createStellarEvidenceRoutes } from './stellar-evidence-routes.js'
import type { RouteCtx } from './shared.js'
import type { StellarSettlementRecord, StellarSettlementsRead } from '../storage.js'
import {
  facilitatorRecord,
  kitLabel,
  stellarAccounting,
  stellarSettlementKind,
  stellarSettlementUsd,
} from '../x402-stellar/accounting.js'
import { stellarInternalPayers, stellarRailProof, stellarRailStatus } from '../x402-stellar/rail.js'
import { handleX402StellarRoutes } from './x402-stellar-routes.js'

/**
 * GET /api/stellar/tx/:hash at the boundary a page codes against: which status each outcome
 * carries, that a refusal happens before any network call, that links come from the registry,
 * and that a found transaction is not fetched twice. The network is an injected fetcher
 * answering with committed real transactions, so nothing here goes online.
 */

const testnet = CHAINS.find((c) => c.id === 'stellar-testnet') as ChainDescriptor
const NO_ENV = {} as NodeJS.ProcessEnv

function fakeRes() {
  const out: { status?: number; body?: Record<string, unknown> } = {}
  return {
    out,
    res: {
      setHeader: () => undefined,
      writeHead(status: number) {
        out.status = status
        return this
      },
      end: (payload?: string) => {
        if (payload) out.body = JSON.parse(payload) as Record<string, unknown>
      },
    } as never,
  }
}

/** Every RPC says not found, Horizon answers with `horizon`, the indexer has nothing. */
function fetcher(horizon: { status: number; body?: unknown } | Error) {
  const calls: string[] = []
  const fetch: HttpFetch = async (url) => {
    calls.push(url)
    if (testnet.rpcUrls.some((u) => url.startsWith(u))) {
      return { status: 200, json: async () => ({ jsonrpc: '2.0', id: 1, result: { status: 'NOT_FOUND' } }) }
    }
    if (url.startsWith(testnet.horizonUrls?.[0] as string)) {
      if (horizon instanceof Error) throw horizon
      return { status: horizon.status, json: async () => horizon.body }
    }
    return { status: 404, json: async () => ({}) }
  }
  return { fetch, calls }
}

async function get(path: string, fetch: HttpFetch, method = 'GET') {
  const { out, res } = fakeRes()
  const ctx: RouteCtx = {
    req: { method, headers: {} } as never,
    res,
    url: new URL(`http://localhost${path}`),
    caller: null,
    callerId: undefined,
  }
  const handled = await createStellarEvidenceRoutes({ fetch, env: NO_ENV, retryDelayMs: 0 })(ctx)
  return { handled, ...out }
}

test('a found transaction is 200 with the decoded evidence, and every link derives from the registry', async () => {
  __clearStellarEvidenceCacheForTests()
  const { fetch } = fetcher({ status: 200, body: { ...PASSKEY_SET_POLICY } })
  const r = await get(`/api/stellar/tx/${PASSKEY_SET_POLICY.hash}?network=${testnet.caip2}`, fetch)
  assert.equal(r.handled, true)
  assert.equal(r.status, 200)
  const b = r.body as Record<string, any>
  assert.equal(b.network, testnet.caip2)
  assert.equal(b.chainId, testnet.id)
  assert.equal(b.realMoney, false)
  assert.equal(b.hash, PASSKEY_SET_POLICY.hash)
  assert.equal(b.ledger, PASSKEY_SET_POLICY.ledger)
  assert.equal(b.status, 'success')
  assert.equal(b.feeAccount, PASSKEY_SET_POLICY.fee_account)
  assert.equal(b.fetchedFrom, 'horizon')
  assert.equal(b.auth[0].signers[0].kind, 'webauthn-secp256r1')
  assert.equal(b.auth[0].signers[0].webauthn.authenticatorData.flagsByte, '0x05')
  assert.equal(b.explorer.tx, txUrl(testnet, PASSKEY_SET_POLICY.hash))
  assert.ok(String(b.explorer.feeAccount).startsWith(testnet.explorer as string))
  for (const link of Object.values(b.explorer.contracts as Record<string, string>)) assert.ok(link.startsWith(`${testnet.explorer}/contract/`))
  assert.ok(Array.isArray(b.caveats) && b.caveats.length > 0)
  assert.equal(typeof b.summary, 'string')
})

test('the registry id is accepted as the network too, and a found answer is served from cache the second time', async () => {
  __clearStellarEvidenceCacheForTests()
  const { fetch, calls } = fetcher({ status: 200, body: { ...REFUSED_OVER_LIMIT } })
  const first = await get(`/api/stellar/tx/${REFUSED_OVER_LIMIT.hash}?network=${testnet.id}`, fetch)
  assert.equal(first.status, 200)
  assert.equal((first.body as Record<string, any>).resultCode.tx, 'txFailed')
  const n = calls.length
  const second = await get(`/api/stellar/tx/${REFUSED_OVER_LIMIT.hash.toUpperCase()}?network=${testnet.caip2}`, fetch)
  assert.equal(second.status, 200)
  assert.equal(calls.length, n, 'a transaction in a ledger never changes, so it is not fetched again')
})

test('no network, an unknown network or a malformed hash is 400 before any fetch', async () => {
  const { fetch, calls } = fetcher({ status: 500 })
  for (const path of [
    `/api/stellar/tx/${PASSKEY_SET_POLICY.hash}`,
    `/api/stellar/tx/${PASSKEY_SET_POLICY.hash}?network=eip155:1`,
    `/api/stellar/tx/${PASSKEY_SET_POLICY.hash}?network=testnet`,
    `/api/stellar/tx/xyz?network=${testnet.caip2}`,
    `/api/stellar/tx/${PASSKEY_SET_POLICY.hash}00?network=${testnet.caip2}`,
  ]) {
    const r = await get(path, fetch)
    assert.equal(r.status, 400, path)
    assert.equal((r.body as Record<string, unknown>).error, 'bad_request')
  }
  assert.equal(calls.length, 0)
})

test('not found on every source is 404, and no source answering is 502 with a timestamp', async () => {
  __clearStellarEvidenceCacheForTests()
  const missing = await get(`/api/stellar/tx/${'cd'.repeat(32)}?network=${testnet.caip2}`, fetcher({ status: 404 }).fetch)
  assert.equal(missing.status, 404)
  assert.equal((missing.body as Record<string, unknown>).error, 'not_found')

  const down: HttpFetch = async () => {
    throw new Error('fetch failed')
  }
  const failed = await get(`/api/stellar/tx/${'cd'.repeat(32)}?network=${testnet.caip2}`, down)
  assert.equal(failed.status, 502)
  const b = failed.body as Record<string, unknown>
  assert.equal(b.error, 'read_failed')
  assert.equal(typeof b.at, 'string')
})

test('paths and methods this group does not own are passed on', async () => {
  const { fetch } = fetcher({ status: 500 })
  assert.equal((await get('/api/stellar/vaults', fetch)).handled, false)
  assert.equal((await get(`/api/stellar/tx/${PASSKEY_SET_POLICY.hash}/extra?network=${testnet.caip2}`, fetch)).handled, false)
  assert.equal((await get(`/api/stellar/tx/${PASSKEY_SET_POLICY.hash}?network=${testnet.caip2}`, fetch, 'POST')).handled, false)
})

// ── seller receipts and the accounting behind them ───────────────────────────────────

const pubnet = CHAINS.find((c) => c.id === 'stellar') as ChainDescriptor
// Our own published buyer accounts, read from the list rather than typed here.
const [OUR_BUYER] = stellarInternalPayers({})
const OUR_PAYTO = 'GBMRWLL7FTWNQZFVWXTC3PCHHU4LJASDGWADDU4UXYCK2WF6SEJAN6TI'
const OUTSIDE_SELLER = 'GBLHNAL57WLA5GKTIGPBHCJTQDNEZFX2CVH53EDUOGWIERNKECRENHQ5'
const STRANGER = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 3))
// The payTo is ours by configuration, the way a deployment adds an account to the list.
const RECEIPT_ENV = { X402_STELLAR_INTERNAL_PAYERS: OUR_PAYTO } as NodeJS.ProcessEnv

let seq = 0
const settlement = (over: Partial<StellarSettlementRecord> = {}): StellarSettlementRecord => {
  seq += 1
  return {
    ts: `2026-12-24T10:00:${String(seq).padStart(2, '0')}.000Z`,
    outcome: 'settled',
    tool: 'verify_agent',
    resource: '/api/x402/stellar/tools/verify_agent',
    network: testnet.caip2,
    asset: (testnet.settlementTokens?.[0]?.address ?? 'C') as string,
    assetSymbol: 'USDC',
    assetDecimals: 7,
    value: '10000',
    amountUsd: 0.001,
    baseUsd: 0.001,
    payer: STRANGER,
    payTo: OUR_PAYTO,
    tx: seq.toString(16).padStart(64, 'a'),
    broadcaster: 'self',
    confirmedBy: 'soroban-rpc',
    ...over,
  }
}

/** A facilitated row exactly as the facilitator wrote it before 2026-12-24: 0 USD, no kind. */
const oldFacilitated = (over: Partial<StellarSettlementRecord> = {}) =>
  settlement({ tool: 'facilitator', value: '2500000', amountUsd: 0, baseUsd: 0, payTo: OUTSIDE_SELLER, facilitatedFor: OUTSIDE_SELLER, ...over })

async function receipts(query: string, rows: StellarSettlementRecord[] | StellarSettlementsRead, path = '/api/x402/stellar/receipts') {
  const { out, res } = fakeRes()
  const read: StellarSettlementsRead = Array.isArray(rows) ? { ok: true, rows } : rows
  const ctx: RouteCtx = {
    req: { method: 'GET', headers: {} } as never,
    res,
    url: new URL(`http://localhost${path}${query}`),
    caller: null,
    callerId: undefined,
  }
  const handled = await createStellarEvidenceRoutes({ env: RECEIPT_ENV, loadSettlements: async () => read })(ctx)
  return { handled, ...out }
}

type ReceiptRow = Record<string, unknown>
type Split = { count: number; usd: number }
type Accounting = { ownSales: Split & { internalPayer: Split; externalPayer: Split }; facilitated: Split & { outsideSeller: Split; ourSeller: Split; outsideSellerAccounts: number } }

test('a row says whose sale it was, and an old row is read by what it recorded', () => {
  assert.equal(stellarSettlementKind({}), 'own-sale', 'a row with neither field is an own sale')
  assert.equal(stellarSettlementKind({ facilitatedFor: OUTSIDE_SELLER }), 'facilitated', 'an old row that names the third party it was broadcast for')
  assert.equal(stellarSettlementKind({ kind: 'own-sale', facilitatedFor: OUTSIDE_SELLER }), 'own-sale', 'what the row says about itself wins')
  assert.equal(stellarSettlementKind({ kind: 'nonsense' as never }), 'own-sale')
})

test('the USD value is what the row recorded, or what its transfer moved, and never a guess', () => {
  assert.equal(stellarSettlementUsd(settlement()), 0.001)
  // The facilitator used to write 0 USD. The transfer still says what moved.
  assert.equal(stellarSettlementUsd(oldFacilitated()), 0.25)
  assert.equal(stellarSettlementUsd(oldFacilitated({ value: '1' })), 0.0000001)
  // An asset we do not count at 1 USD has no USD value here, whatever its units say.
  assert.equal(stellarSettlementUsd(oldFacilitated({ assetSymbol: 'XLM' })), 0)
  assert.equal(stellarSettlementUsd(oldFacilitated({ value: 'not-a-number' })), 0)
  assert.equal(stellarSettlementUsd(oldFacilitated({ value: '-5' })), 0)
  assert.equal(stellarSettlementUsd(oldFacilitated({ assetDecimals: 400 })), 0)
})

test('the facilitator row carries its kind and its real value, for us and for another seller', () => {
  const raw = settlement({ tool: 'facilitator', value: '2500000', amountUsd: 0, baseUsd: 0 })
  const ownViaFacilitator = facilitatorRecord(raw, OUR_PAYTO)
  assert.equal(ownViaFacilitator.kind, 'own-sale')
  assert.equal(ownViaFacilitator.amountUsd, 0.25)
  const forAnother = facilitatorRecord({ ...raw, payTo: OUTSIDE_SELLER, facilitatedFor: OUTSIDE_SELLER }, OUR_PAYTO)
  assert.equal(forAnother.kind, 'facilitated')
  assert.equal(forAnother.amountUsd, 0.25)
  assert.equal(forAnother.baseUsd, 0, 'facilitating is not a sale of ours and carries no price of ours')
  // With no payTo of our own configured, nothing can be our own sale.
  assert.equal(facilitatorRecord(raw, null).kind, 'facilitated')
})

test('a kit label is a short plain name or nothing', () => {
  assert.equal(kitLabel('@a-identity/stellar-paywall/0.1.0'), '@a-identity/stellar-paywall/0.1.0')
  assert.equal(kitLabel(['stellar-paywall-v0.1.0', 'second']), 'stellar-paywall-v0.1.0')
  assert.equal(kitLabel('<script>alert(1)</script>'), null)
  assert.equal(kitLabel('a'.repeat(65)), null)
  assert.equal(kitLabel(''), null)
  assert.equal(kitLabel(undefined), null)
})

test('facilitated payments are kept apart from our own revenue and from the external count', () => {
  const ours = new Set([OUR_BUYER, OUR_PAYTO])
  const rows = [
    settlement({ payer: OUR_BUYER }),
    settlement({ payer: STRANGER }),
    oldFacilitated({ payer: STRANGER }),
    facilitatorRecord(settlement({ tool: 'facilitator', value: '5000000', amountUsd: 0, baseUsd: 0, payer: OUR_BUYER, payTo: OUTSIDE_SELLER }), OUR_PAYTO),
    // Never counted: it did not settle.
    oldFacilitated({ outcome: 'ambiguous' }),
    settlement({ outcome: 'reverted' }),
  ]
  const a = stellarAccounting(rows, ours)
  assert.deepEqual(a.ownSales, { count: 2, usd: 0.002, internalPayer: { count: 1, usd: 0.001 }, externalPayer: { count: 1, usd: 0.001 } })
  assert.equal(a.facilitated.count, 2)
  assert.equal(a.facilitated.usd, 0.75)
  assert.deepEqual(a.facilitated.outsideSeller, { count: 2, usd: 0.75 })
  assert.deepEqual(a.facilitated.ourSeller, { count: 0, usd: 0 })
  assert.deepEqual(a.facilitated.externalPayer, { count: 1, usd: 0.25 })
  assert.deepEqual(a.facilitated.internalPayer, { count: 1, usd: 0.5 })
  assert.equal(a.facilitated.outsideSellerAccounts, 1)
})

test('a facilitated payment to another account of ours is not an outside seller', () => {
  const ours = new Set([OUR_PAYTO, OUTSIDE_SELLER])
  const a = stellarAccounting([oldFacilitated()], ours)
  assert.deepEqual(a.facilitated.ourSeller, { count: 1, usd: 0.25 })
  assert.deepEqual(a.facilitated.outsideSeller, { count: 0, usd: 0 })
  assert.equal(a.facilitated.outsideSellerAccounts, 0)
})

test('the rail proof counts own sales alone in its totals and reports facilitated payments beside them', async () => {
  const rows = [settlement({ payer: OUR_BUYER }), settlement({ payer: STRANGER }), oldFacilitated({ payer: STRANGER, broadcaster: 'oz' })]
  const p = await stellarRailProof(stellarRailStatus(RECEIPT_ENV), { load: async () => rows, env: RECEIPT_ENV })
  assert.equal(p.totalSettlements, 2, 'a payment we moved for another seller is not a sale of ours')
  assert.equal(p.totalUsd, 0.002, 'and its value is not revenue of ours')
  assert.equal(p.internalSettlements, 1)
  assert.equal(p.externalSettlements, 1, 'nor is its payer an external payer of our checks')
  assert.equal(p.externalUsd, 0.001)
  assert.equal(p.byTool.facilitator, undefined)
  assert.equal(p.facilitated.count, 1)
  assert.equal(p.facilitated.usd, 0.25, 'recorded at the value the transfer moved, not at 0')
  assert.equal(p.settledIncludingFacilitated, 3)
  // Who broadcast is a claim about the facilitator, so it still counts every settled row.
  assert.deepEqual(p.byBroadcaster, { self: 2, oz: 1, buyer: 0 })
  assert.deepEqual(p.recent.map((r) => r.kind), ['facilitated', 'own-sale', 'own-sale'])
})

test('receipts are the settled rows, newest first, each labeled and linked from the registry', async () => {
  const rows = [
    settlement({ payer: OUR_BUYER, network: pubnet.caip2, explorerUrl: 'https://example.invalid/tx/typed' }),
    settlement({ payer: STRANGER }),
    settlement({ outcome: 'reverted' }),
    settlement({ outcome: 'ambiguous' }),
    oldFacilitated({ kit: '@a-identity/stellar-paywall/0.1.0' }),
  ]
  const r = await receipts('', rows)
  assert.equal(r.handled, true)
  assert.equal(r.status, 200)
  assert.equal(r.body?.live, true)
  assert.match(String(r.body?.readAt), /^\d{4}-\d{2}-\d{2}T/)
  assert.equal(r.body?.total, 3)
  assert.deepEqual(r.body?.notSettled, { reverted: 1, ambiguous: 1 })
  const list = r.body?.receipts as ReceiptRow[]
  assert.equal(list.length, 3)
  const [facilitated, external, internal] = list
  assert.equal(facilitated.kind, 'facilitated')
  assert.equal(facilitated.seller, 'outside')
  assert.equal(facilitated.amountUsd, 0.25)
  assert.equal(facilitated.kit, '@a-identity/stellar-paywall/0.1.0')
  assert.equal(external.kind, 'own-sale')
  assert.equal(external.seller, 'ours')
  // An own sale paid our payTo by construction, so it stays ours when that account is no
  // longer on the configured list (a payee rotation), instead of reading as an outside seller.
  const rotated = await receipts('', [settlement({ payTo: OUTSIDE_SELLER })])
  assert.equal((rotated.body?.receipts as ReceiptRow[])[0].seller, 'ours')
  assert.equal((rotated.body?.sellers as { seller: string }[])[0].seller, 'ours')
  assert.equal(external.payerLabel, 'external')
  assert.equal(external.kit, null)
  assert.equal(external.testnet, true)
  assert.equal(external.explorerUrl, txUrl(testnet, external.tx as string))
  assert.equal(internal.payerLabel, 'internal')
  assert.equal(internal.testnet, false)
  assert.equal(internal.explorerUrl, txUrl(pubnet, internal.tx as string), 'derived from the registry, not read off the row')
  const a = r.body?.accounting as Accounting
  assert.equal(a.ownSales.count, 2)
  assert.equal(a.facilitated.count, 1)
})

test('receipts filter by receiving account and by network, exactly', async () => {
  const rows = [
    settlement({ network: pubnet.caip2 }),
    settlement(),
    oldFacilitated(),
    oldFacilitated(),
  ]
  const seller = await receipts(`?payTo=${OUTSIDE_SELLER}`, rows)
  assert.equal(seller.body?.total, 2)
  assert.ok((seller.body?.receipts as ReceiptRow[]).every((x) => x.payTo === OUTSIDE_SELLER))
  const sa = seller.body?.accounting as Accounting
  assert.equal(sa.ownSales.count, 0, 'one seller\'s receipts carry none of our own sales')
  assert.equal(sa.facilitated.usd, 0.5)
  // The sellers list is the whole log's, so a page can offer every account under any filter.
  const sellers = seller.body?.sellers as { payTo: string; seller: string; network: string; count: number }[]
  assert.equal(sellers.length, 3)
  assert.equal(sellers.find((x) => x.payTo === OUTSIDE_SELLER)?.seller, 'outside')
  assert.equal(sellers.filter((x) => x.payTo === OUR_PAYTO).every((x) => x.seller === 'ours'), true)

  const main = await receipts(`?network=${pubnet.caip2}`, rows)
  assert.equal(main.body?.total, 1)
  assert.deepEqual(main.body?.filter, { payTo: null, network: pubnet.caip2 })
  const byId = await receipts(`?network=${pubnet.id}&payTo=${OUR_PAYTO}`, rows)
  assert.equal(byId.body?.total, 1)
  // A StrKey is case-significant: a lowercased account is not that account, and is refused.
  assert.equal((await receipts(`?payTo=${OUTSIDE_SELLER.toLowerCase()}`, rows)).status, 400)
})

test('a filter that is not one is refused, never ignored', async () => {
  const rows = [settlement()]
  for (const q of ['?payTo=0x8c8d9cd12d8896a40cf2115ee731258bb4983349', '?payTo=not-an-account', '?network=eip155:1', '?network=testnet', '?limit=0', '?limit=201', '?limit=abc', '?cursor=-1', '?cursor=1.5']) {
    const r = await receipts(q, rows)
    assert.equal(r.status, 400, q)
    assert.equal(r.body?.error, 'bad_request', q)
  }
})

test('receipts are paginated and bounded', async () => {
  const rows = Array.from({ length: 7 }, () => settlement())
  const first = await receipts('?limit=3', rows)
  assert.equal((first.body?.receipts as ReceiptRow[]).length, 3)
  assert.equal(first.body?.total, 7)
  assert.equal(first.body?.nextCursor, '3')
  const second = await receipts('?limit=3&cursor=3', rows)
  assert.equal(second.body?.nextCursor, '6')
  const last = await receipts('?limit=3&cursor=6', rows)
  assert.equal((last.body?.receipts as ReceiptRow[]).length, 1)
  assert.equal(last.body?.nextCursor, null)
  const seen = [first, second, last].flatMap((p) => (p.body?.receipts as ReceiptRow[]).map((x) => x.tx))
  assert.equal(new Set(seen).size, 7, 'every receipt appears on exactly one page')
  assert.equal(seen[0], rows[6].tx, 'newest first')
  // Past the end is an empty page, not an error.
  const past = await receipts('?cursor=50', rows)
  assert.equal(past.status, 200)
  assert.deepEqual(past.body?.receipts, [])
  // The default page is bounded too.
  const many = await receipts('', Array.from({ length: 60 }, () => settlement()))
  assert.equal((many.body?.receipts as ReceiptRow[]).length, 50)
})

test('an unreadable log is a 503, never an empty list of receipts', async () => {
  const r = await receipts('', { ok: false, reason: 'connection refused' })
  assert.equal(r.status, 503)
  assert.equal(r.body?.error, 'read_failed')
  assert.equal(r.body?.receipts, undefined)
  assert.equal(JSON.stringify(r.body).includes('connection refused'), false, 'the storage error stays in our logs')
})

test('the receipts read answers on both paths, and the rail group steps aside for it', async () => {
  assert.equal((await receipts('', [settlement()], '/api/stellar/receipts')).status, 200)
  assert.equal((await receipts('', [settlement()], '/api/x402/stellar/receipts/extra')).handled, false)
  // handleX402StellarRoutes answers 404 for anything else under its prefix, and it is asked
  // first, so it has to decline this one path for the read above to be reachable.
  const { res } = fakeRes()
  const declined = await handleX402StellarRoutes({
    req: { method: 'GET', headers: {} } as never,
    res,
    url: new URL('http://localhost/api/x402/stellar/receipts'),
    caller: null,
    callerId: undefined,
  })
  assert.equal(declined, false)
})
