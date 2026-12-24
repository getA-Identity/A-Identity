/**
 * /status reads each answer for what it is: a self-check that says "not enforcing" is an answer
 * and not a failed read, a status in front of our service is not an answer about the limits, and
 * only a payment challenge counts as selling.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lastSettled, networksOf, probe, railsOf, readGuardrail, readJson, sellingOf, summaryOf, LOADING, type Get, type RailReads, type Read } from './status.ts'

const answer = (status: number, body?: unknown): Get => async () =>
  new Response(body === undefined ? 'not json' : JSON.stringify(body), { status, headers: { 'content-type': body === undefined ? 'text/html' : 'application/json' } })
const broken: Get = async () => {
  throw new Error('Failed to fetch')
}

test('the self-check that answers 503 with enforcing false is "not enforcing", not a failed read', async () => {
  const r = await readGuardrail(answer(503, { enforcing: false, checkedAt: '2026-12-24T18:00:00.000Z', vectors: [] }))
  assert.equal(r.state, 'ok')
  assert.deepEqual(r.state === 'ok' && r.data, { enforcing: false, checkedAt: '2026-12-24T18:00:00.000Z', code: 503 })
})

test('the self-check that answers 200 with enforcing true is enforcing', async () => {
  const r = await readGuardrail(answer(200, { enforcing: true, checkedAt: '2026-12-24T18:00:00.000Z' }))
  assert.deepEqual(r.state === 'ok' && r.data, { enforcing: true, checkedAt: '2026-12-24T18:00:00.000Z', code: 200 })
})

test('a 503 that does not come from the self-check says nothing about the limits', async () => {
  for (const get of [answer(503), answer(503, { error: 'service unavailable' }), answer(502), answer(404, { error: 'not found' })]) {
    const r = await readGuardrail(get)
    assert.equal(r.state, 'failed')
  }
  const none = await readGuardrail(broken)
  assert.equal(none.state === 'failed' && none.error, 'Failed to fetch')
})

test('a self-check that contradicts its own status is never shown as enforcing', async () => {
  const odd = await readGuardrail(answer(503, { enforcing: true }))
  assert.equal(odd.state, 'failed')
  const strict = await readGuardrail(answer(200, { enforcing: false }))
  assert.equal(strict.state === 'ok' && strict.data.enforcing, false)
  const shapeless = await readGuardrail(answer(200, { ok: true }))
  assert.equal(shapeless.state, 'failed')
})

test('only a payment challenge counts as selling', () => {
  assert.equal(sellingOf(402), 'selling')
  assert.equal(sellingOf(429), 'asked-too-often')
  assert.equal(sellingOf(501), 'not-set-up')
  for (const code of [200, 404, 500, 502, 503]) assert.equal(sellingOf(code), 'not-selling')
})

test('any status is an answer to the unpaid request, and no answer is a failed read', async () => {
  const paid = await probe(answer(402, { x402Version: 2 }), '/api/x402/stellar/tools/verify_agent')
  assert.equal(paid.state === 'ok' && paid.data, 402)
  const none = await probe(broken, '/api/x402/stellar/tools/verify_agent')
  assert.equal(none.state, 'failed')
})

test('a JSON read fails on a refused status and on a body that is not an object', async () => {
  assert.equal((await readJson(answer(500, { error: 'x' }), '/health')).state, 'failed')
  assert.equal((await readJson(answer(200), '/health')).state, 'failed')
  assert.equal((await readJson(answer(200, [1, 2]), '/health')).state, 'failed')
  const ok = await readJson<{ status: string }>(answer(200, { status: 'ok' }), '/health')
  assert.equal(ok.state === 'ok' && ok.data.status, 'ok')
})

test('the last payment is the newest settled row, and a reverted row is never one', () => {
  const last = lastSettled({
    recent: [
      { ts: '2026-12-20T10:00:00.000Z', outcome: 'settled', network: 'stellar:pubnet' },
      { ts: '2026-12-24T10:00:00.000Z', outcome: 'reverted', network: 'stellar:pubnet' },
      { ts: '2026-12-22T10:00:00.000Z', network: 'stellar:testnet' },
      { ts: 'not a time', outcome: 'settled' },
    ],
  })
  assert.deepEqual(last, { ts: '2026-12-22T10:00:00.000Z', network: 'stellar:testnet' })
  assert.equal(lastSettled({}), null)
  assert.equal(lastSettled({ recent: [{ ts: '2026-12-24T10:00:00.000Z', outcome: 'ambiguous' }] }), null)
})

test('the networks of a way to pay come from its own answer, in either shape', () => {
  assert.deepEqual(networksOf({ network: 'eip155:42220', configured: true }), [{ network: 'eip155:42220', configured: true }])
  assert.deepEqual(networksOf({ networks: [{ network: 'stellar:pubnet', configured: true }, { configured: false }] }), [{ network: 'stellar:pubnet', configured: true }])
  assert.deepEqual(networksOf({}), [])
})

test('a way to pay is asked only where it has a log and an address of its own', () => {
  const rails = railsOf([
    { key: 'stellar', label: 'Stellar x402', path: '/api/x402/stellar/proof' },
    { key: 'xlayer', label: 'X Layer (record)' },
  ])
  assert.deepEqual(rails.map((r) => r.key), ['stellar'])
  assert.equal(rails[0].log, '/api/x402/stellar/proof')
  assert.equal(rails[0].page, '/proof/stellar')
})

test('the first line says only what was read', () => {
  const at = 1_800_000_000_000
  const ok = <T>(data: T): Read<T> => ({ state: 'ok', data, at })
  const failed: Read<never> = { state: 'failed', error: 'HTTP 502', at }
  const rail = (paywall: Read<number>): RailReads => ({ status: LOADING, paywall, proof: LOADING })
  const holds = ok({ enforcing: true, code: 200 })

  assert.deepEqual(summaryOf(LOADING, LOADING, []), { kind: 'reading' })
  assert.deepEqual(summaryOf(failed, holds, []), { kind: 'no-answer', at })
  assert.deepEqual(summaryOf(ok({ status: 'ok' }), ok({ enforcing: false, code: 503 }), []), { kind: 'limits-down', at })
  assert.deepEqual(summaryOf(ok({ status: 'ok' }), failed, []), { kind: 'limits-unread', at })
  // A way to pay whose read failed, or that did not draw a payment challenge, is not counted as open.
  assert.deepEqual(summaryOf(ok({ status: 'ok' }), holds, [rail(ok(402)), rail(ok(501)), rail(failed), rail(LOADING)]), { kind: 'answering', at, selling: 1, asked: 3 })
})
