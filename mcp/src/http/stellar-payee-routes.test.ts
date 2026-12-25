import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Keypair } from '@stellar/stellar-sdk'

import { CHAINS } from '../chains/index.js'
import type { ChainDescriptor } from '../chains/types.js'
import { circleUsdc, type PayeeHttpFetch } from '../chains/stellar/payee-check.js'
import { rateBudget } from '../lib/rate-budget.js'
import { __clearStellarPayeeCacheForTests, createStellarPayeeRoutes } from './stellar-payee-routes.js'
import type { RouteCtx } from './shared.js'

/**
 * GET /api/stellar/payee-check at the boundary a caller codes against: which requests are
 * refused before any read, that a verdict is 200 whatever it says, that the answer carries the
 * published shape, and what is and is not cached. The network is an injected fetcher, so
 * nothing here goes online. The rules themselves are tested in
 * ../chains/stellar/payee-check.test.ts.
 */

const testnet = CHAINS.find((c) => c.id === 'stellar-testnet') as ChainDescriptor
const NOW = new Date('2026-12-24T12:00:00Z')
const key = () => Keypair.random().publicKey()

function fakeRes() {
  const out: { status?: number; body?: Record<string, any>; headers: Record<string, string> } = { headers: {} }
  return {
    out,
    res: {
      setHeader: (k: string, v: string) => {
        out.headers[k.toLowerCase()] = v
      },
      writeHead(status: number) {
        out.status = status
        return this
      },
      end: (payload?: string) => {
        if (payload) out.body = JSON.parse(payload) as Record<string, any>
      },
    } as never,
  }
}

/** Horizon for one established account; `paymentsStatus` lets the history read fail. */
function horizon(id: string, paymentsStatus = 200) {
  const calls: string[] = []
  const records = (r: unknown[]) => ({ _embedded: { records: r } })
  const fetch: PayeeHttpFetch = async (url) => {
    calls.push(url)
    assert.ok(url.startsWith(testnet.horizonUrls?.[0] as string), 'only the registry Horizon host of the named network is read')
    if (url.endsWith(`/accounts/${id}`)) {
      const balances = [{ asset_code: 'USDC', asset_issuer: circleUsdc(testnet).issuer, balance: '1.0000000', is_authorized: true }]
      return { status: 200, json: async () => ({ id, account_id: id, sequence: '1', balances }) }
    }
    if (url.includes('/operations?')) return { status: 200, json: async () => records([{ type: 'create_account', account: id, funder: key(), created_at: '2026-06-01T00:00:00Z' }]) }
    if (url.includes('/payments?')) return { status: paymentsStatus, json: async () => records([{ type: 'payment', from: key(), to: id, created_at: '2026-07-01T00:00:00Z' }]) }
    return { status: 404, json: async () => ({}) }
  }
  return { fetch, calls }
}

async function get(path: string, fetch: PayeeHttpFetch, method = 'GET') {
  const { out, res } = fakeRes()
  const ctx: RouteCtx = { req: { method, headers: {} } as never, res, url: new URL(`http://localhost${path}`), caller: null, callerId: undefined }
  const handled = await createStellarPayeeRoutes({ fetch, env: {} as NodeJS.ProcessEnv, now: () => NOW, tomlGet: async () => ({ status: 404, body: '' }) })(ctx)
  return { handled, ...out }
}

test('an established payee is 200 ALLOW with the published shape, and the second ask is served from the cache', async () => {
  __clearStellarPayeeCacheForTests()
  const id = key()
  const { fetch, calls } = horizon(id)
  const r = await get(`/api/stellar/payee-check?account=${id}&network=${testnet.caip2}`, fetch)
  assert.equal(r.handled, true)
  assert.equal(r.status, 200)
  const b = r.body as Record<string, any>
  assert.equal(b.verdict, 'ALLOW')
  assert.ok(Array.isArray(b.reasons) && b.reasons.every((x: unknown) => typeof x === 'string') && b.reasons.length > 0)
  assert.equal(typeof b.facts, 'object')
  assert.ok(Array.isArray(b.rules) && b.rules.length > 0)
  assert.ok(b.rules.every((x: Record<string, unknown>) => typeof x.id === 'string' && ['ALLOW', 'WARN', 'DENY'].includes(x.verdict as string) && typeof x.when === 'string' && typeof x.fired === 'boolean'))
  assert.equal(b.network, 'stellar:testnet')
  assert.equal(b.realMoney, false)
  assert.equal(b.checkedAt, NOW.toISOString())
  assert.equal(b.source, 'live')
  assert.deepEqual(Object.keys(b.reads).sort(), ['horizon', 'rpc', 'toml'])
  assert.equal(b.reads.horizon.status, 'ok')
  assert.equal(r.headers['cache-control'], 'public, max-age=60')

  const n = calls.length
  // The same question with its parameters in another order and padded.
  const again = await get(`/api/stellar/payee-check?network=${testnet.caip2}&account=%20${id}%20`, fetch)
  assert.equal(again.status, 200)
  assert.equal(again.body?.verdict, 'ALLOW')
  assert.equal(calls.length, n, 'the same question within 60 s is not read again')
})

test('no network, an unknown network, no account or an oversized account is 400 before any read', async () => {
  __clearStellarPayeeCacheForTests()
  const id = key()
  const { fetch, calls } = horizon(id)
  for (const path of [
    `/api/stellar/payee-check?account=${id}`,
    `/api/stellar/payee-check?account=${id}&network=testnet`,
    `/api/stellar/payee-check?account=${id}&network=eip155:1`,
    `/api/stellar/payee-check?network=${testnet.caip2}`,
    `/api/stellar/payee-check?network=${testnet.caip2}&account=`,
    `/api/stellar/payee-check?network=${testnet.caip2}&account=${'G'.repeat(121)}`,
  ]) {
    const r = await get(path, fetch)
    assert.equal(r.handled, true, path)
    assert.equal(r.status, 400, path)
    assert.equal(r.body?.error, 'bad_request')
    assert.equal(r.body?.verdict, undefined)
  }
  assert.equal(calls.length, 0)
})

test('a malformed address is an answer about the payee: 200 DENY with a reason, and nothing is read', async () => {
  __clearStellarPayeeCacheForTests()
  const { fetch, calls } = horizon(key())
  const r = await get(`/api/stellar/payee-check?network=${testnet.id}&account=not-an-address`, fetch)
  assert.equal(r.status, 200)
  assert.equal(r.body?.verdict, 'DENY')
  assert.match(r.body?.reasons[0], /not a valid Stellar address/)
  assert.equal(calls.length, 0)
})

test('an answer with a failed read is 200 WARN, names the read, and is neither cached here nor cacheable downstream', async () => {
  __clearStellarPayeeCacheForTests()
  const id = key()
  const down = horizon(id, 503)
  const first = await get(`/api/stellar/payee-check?account=${id}&network=${testnet.caip2}`, down.fetch)
  assert.equal(first.status, 200)
  assert.equal(first.body?.verdict, 'WARN')
  assert.equal(first.body?.reads.horizon.status, 'failed')
  assert.equal(first.headers['cache-control'], 'no-store')
  // Horizon is back: asking again really asks again, and the answer changes.
  const up = horizon(id)
  const second = await get(`/api/stellar/payee-check?account=${id}&network=${testnet.caip2}`, up.fetch)
  assert.equal(second.body?.verdict, 'ALLOW')
  assert.ok(up.calls.length > 0)
})

test('only GET on the exact path is handled', async () => {
  const { fetch, calls } = horizon(key())
  for (const [path, method] of [
    ['/api/stellar/payee-check', 'POST'],
    ['/api/stellar/payee-check/', 'GET'],
    ['/api/stellar/payee-check/x', 'GET'],
    ['/api/stellar/payee', 'GET'],
  ] as const) {
    const r = await get(`${path}?network=${testnet.caip2}&account=${key()}`, fetch, method)
    assert.equal(r.handled, false, `${method} ${path}`)
  }
  assert.equal(calls.length, 0)
})

test('the route is rate-budgeted per client like the neighbouring free reads', () => {
  assert.deepEqual(rateBudget('GET', '/api/stellar/payee-check'), { bucket: 'stellar-payee-check', max: 30, windowMs: 60_000 })
  assert.equal(rateBudget('POST', '/api/stellar/payee-check'), null)
})
