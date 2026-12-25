import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { StrKey } from '@stellar/stellar-sdk'

import { CHAINS } from '../chains/index.js'
import { createDeployBudget, createRelayBudget, createSeedBudget, passkeyCaps } from './stellar-passkey.js'
import { BUDGET_STORE_RETRY_MS, createBudgetPersistence } from './stellar-passkey-budgets.js'
import { loadPasskeyBudgets, savePasskeyBudgets, type PasskeyBudgetsRead, type PasskeyBudgetsWrite } from '../storage.js'

/**
 * The passkey budgets across a restart.
 *
 * What is tested is the claim the readiness view makes ("budget store persistent"): a process
 * that ends and one that starts over the same store count the same day. A "process" here is a
 * fresh set of the three budgets with a fresh persistence over one shared store, which is
 * exactly what a restart is. Offline: the store is a variable, a temp file, or a fake pool.
 */

const pubnet = CHAINS.find((c) => c.id === 'stellar')!
const caps = passkeyCaps(pubnet)
const owner = (): string => StrKey.encodeContract(randomBytes(32))

/** One store, shared by every "process" a test starts. */
function memoryStore(backend: 'postgres' | 'file' = 'postgres') {
  const s = { row: null as unknown, writes: 0, failReads: 0, failWrites: 0 }
  return {
    s,
    load: async (): Promise<PasskeyBudgetsRead> => {
      if (s.failReads > 0) {
        s.failReads -= 1
        return { ok: false, reason: 'connection refused' }
      }
      return { ok: true, backend, data: s.row === null ? null : JSON.parse(JSON.stringify(s.row)) }
    },
    save: async (data: unknown): Promise<PasskeyBudgetsWrite> => {
      if (s.failWrites > 0) {
        s.failWrites -= 1
        return { ok: false, reason: 'disk full' }
      }
      s.row = JSON.parse(JSON.stringify(data))
      s.writes += 1
      return { ok: true, backend }
    },
  }
}

function startProcess(store: ReturnType<typeof memoryStore>) {
  const relay = createRelayBudget()
  const seed = createSeedBudget()
  const deploy = createDeployBudget()
  const persistence = createBudgetPersistence({ relay, seed, deploy, load: store.load, save: store.save })
  return { relay, seed, deploy, persistence }
}

test('RESTART: what one process counted, the next one starts from', async () => {
  const store = memoryStore()
  const now = Date.now()
  const a = startProcess(store)
  await a.persistence.ready(now)
  assert.equal(a.persistence.status().hydrated, true, 'an empty store is an answer: there was nothing to carry')

  const o = owner()
  assert.ok(a.relay.admit(now).ok)
  assert.ok(a.relay.reserve(now).ok)
  assert.ok(a.relay.reserve(now).ok)
  assert.ok(a.seed.charge(pubnet.caip2, caps.seedUsdDefault, caps, now).ok)
  assert.ok(a.deploy.charge(pubnet.caip2, o, caps, now).ok)
  await a.persistence.flush()
  assert.ok(store.s.writes >= 1, 'a change is written without anyone asking')

  // The process ends here. Nothing of `a` is handed to `b` except the store.
  const b = startProcess(store)
  assert.equal(b.relay.snapshot(now).fee.relaysForwarded, 0, 'before the store is read, a new process knows nothing')
  await b.persistence.ready(now + 1_000)
  assert.equal(b.relay.snapshot(now + 1_000).fee.relaysForwarded, 2)
  assert.equal(b.relay.snapshot(now + 1_000).fee.reservedStroops, a.relay.snapshot(now).fee.reservedStroops)
  assert.equal(b.seed.snapshot(pubnet.caip2, caps, now + 1_000).seedsPaid, 1)
  assert.equal(b.seed.snapshot(pubnet.caip2, caps, now + 1_000).spentUsd, caps.seedUsdDefault)
  const again = b.deploy.charge(pubnet.caip2, o, caps, now + 1_000)
  assert.equal(!again.ok && again.code, 'deploy_owner_served', 'one vault per owner per day holds across the restart')
  const st = b.persistence.status()
  assert.equal(st.backend, 'postgres')
  assert.equal(st.persistent, true)
  assert.match(st.note, /a restart does not reset them/)
})

test('a store that does not answer does not stop the budgets, is not called persistent, and is asked again', async () => {
  const store = memoryStore()
  const now = Date.now()
  const a = startProcess(store)
  await a.persistence.ready(now)
  assert.ok(a.relay.reserve(now).ok)
  await a.persistence.flush()

  store.s.failReads = 1
  const b = startProcess(store)
  await b.persistence.ready(now + 1_000)
  let st = b.persistence.status()
  assert.equal(st.hydrated, false)
  assert.equal(st.persistent, false, 'a store that was never read cannot be reported as carrying the day')
  assert.match(st.note, /the last read of the store failed/)
  assert.doesNotMatch(st.note, /connection refused/, 'the driver\'s own words can name a host or a user, and this note is public')
  assert.match(String(st.lastError), /connection refused/, 'the reason is kept for the operator, outside the published note')
  // The endpoints keep working on this process's own count.
  assert.ok(b.relay.reserve(now + 1_000).ok)
  await b.persistence.flush()
  assert.equal((store.s.row as { relay: { day: { forwarded: number } } }).relay.day.forwarded, 1, 'nothing is written over a day that was never read')

  // Inside the pause the store is not asked again; after it, it is, and the counts are added.
  await b.persistence.ready(now + 2_000)
  assert.equal(b.persistence.status().hydrated, false)
  await b.persistence.ready(now + 1_000 + BUDGET_STORE_RETRY_MS)
  st = b.persistence.status()
  assert.equal(st.hydrated, true)
  assert.equal(b.relay.snapshot(now + 1_000 + BUDGET_STORE_RETRY_MS).fee.relaysForwarded, 2, 'the stored broadcast and the one made meanwhile were both paid for')
  await b.persistence.flush()
  assert.equal((store.s.row as { relay: { day: { forwarded: number } } }).relay.day.forwarded, 2, 'and the total is what gets stored')
})

test('a failed write is said, and the file fallback is never reported as persistent', async () => {
  const pg = memoryStore('postgres')
  const now = Date.now()
  const a = startProcess(pg)
  await a.persistence.ready(now)
  pg.s.failWrites = 1
  assert.ok(a.relay.reserve(now).ok)
  await a.persistence.flush()
  let st = a.persistence.status()
  assert.equal(st.lastWriteOk, false)
  assert.equal(st.persistent, false)
  assert.match(st.note, /last write failed \(the reason is in the server log\)/)
  assert.doesNotMatch(st.note, /disk full/)
  assert.equal(st.lastError, 'write: disk full')
  // The next change writes the whole state again, so one failed write is not a lost day.
  assert.ok(a.relay.reserve(now).ok)
  await a.persistence.flush()
  st = a.persistence.status()
  assert.equal(st.persistent, true)
  assert.equal((pg.s.row as { relay: { day: { forwarded: number } } }).relay.day.forwarded, 2)

  const file = memoryStore('file')
  const f = startProcess(file)
  await f.persistence.ready(now)
  assert.ok(f.relay.reserve(now).ok)
  await f.persistence.flush()
  st = f.persistence.status()
  assert.equal(st.backend, 'file')
  assert.equal(st.hydrated, true)
  assert.equal(st.persistent, false, 'a file on an ephemeral disk does not survive a redeploy')
  assert.match(st.note, /DATABASE_URL is unset/)
})

test('a stored row of another version, or of no shape at all, is ignored and then replaced', async () => {
  for (const row of [{ v: 99, relay: { day: { reservedStroops: '5', forwarded: 9, reported: 0, resetAt: Date.now() + 60_000 } } }, 'garbage', [1, 2], 7]) {
    const store = memoryStore()
    store.s.row = row
    const p = startProcess(store)
    await p.persistence.ready()
    assert.equal(p.persistence.status().hydrated, true)
    assert.equal(p.relay.snapshot().fee.relaysForwarded, 0, JSON.stringify(row))
    assert.ok(p.relay.reserve().ok)
    await p.persistence.flush()
    assert.equal((store.s.row as { v: number }).v, 1)
  }
})

// ── the storage layer itself ─────────────────────────────────────────────────────

test('storage: the file fallback round-trips, and nothing stored yet is told apart from unreadable', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'passkey-budgets-'))
  try {
    const file = join(dir, 'nested', 'passkey-budgets.json')
    const noPool = { getPool: async () => null, file }
    assert.deepEqual(await loadPasskeyBudgets(noPool), { ok: true, backend: 'file', data: null })
    assert.deepEqual(await savePasskeyBudgets({ v: 1, n: 3 }, noPool), { ok: true, backend: 'file' })
    assert.deepEqual(await loadPasskeyBudgets(noPool), { ok: true, backend: 'file', data: { v: 1, n: 3 } })
    const bad = await loadPasskeyBudgets({ getPool: async () => null, file: dir })
    assert.equal(bad.ok, false, 'a path that cannot be read as a file is a failure, never "nothing stored"')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('storage: with a pool it creates its own table once, upserts one row, and reports a failure instead of throwing', async () => {
  const queries: string[] = []
  let row: unknown = null
  const pool = {
    query: async (q: string | { text: string }, params?: unknown[]) => {
      const text = typeof q === 'string' ? q : q.text
      queries.push(text)
      if (text.startsWith('SELECT')) return { rows: row === null ? [] : [{ data: row }] }
      if (text.startsWith('INSERT')) row = JSON.parse(String(params?.[1]))
      return { rows: [] }
    },
  }
  const io = { getPool: async () => pool }
  assert.deepEqual(await loadPasskeyBudgets(io), { ok: true, backend: 'postgres', data: null })
  assert.deepEqual(await savePasskeyBudgets({ v: 1, relay: { x: 1 } }, io), { ok: true, backend: 'postgres' })
  assert.deepEqual(await loadPasskeyBudgets(io), { ok: true, backend: 'postgres', data: { v: 1, relay: { x: 1 } } })
  const creates = queries.filter((q) => q.startsWith('CREATE TABLE'))
  assert.deepEqual(creates, ['CREATE TABLE IF NOT EXISTS passkey_budgets (id text PRIMARY KEY, data jsonb NOT NULL)'], 'additive: one new table of its own, created once per pool')
  assert.ok(queries.includes('INSERT INTO passkey_budgets (id, data) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET data = $2'), 'one row, replaced whole, the way the state row is written')
  assert.equal(queries.some((q) => /DROP|DELETE|ALTER|TRUNCATE/i.test(q)), false, 'nothing existing is touched')

  const broken = { getPool: async () => ({ query: async () => Promise.reject(new Error('terminating connection')) }) }
  const r = await loadPasskeyBudgets(broken)
  assert.equal(r.ok, false)
  assert.match(!r.ok ? r.reason : '', /terminating connection/)
  const w = await savePasskeyBudgets({ v: 1 }, broken)
  assert.equal(w.ok, false)
})
