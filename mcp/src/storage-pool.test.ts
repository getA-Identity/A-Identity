/**
 * The database pool cannot hold a caller forever.
 *
 * pg's defaults wait without limit: for a connection to open, for a pooled one to come free,
 * and for a query to answer. A database that accepted the TCP connection and then said nothing
 * held every request that touched storage, and one stalled state write held the flush chain, so
 * no later save ran either. These pin the options the pool is built with, then hold each timeout
 * to account against a local server that behaves exactly that way: one that accepts and never
 * answers, and one that finishes the startup handshake and never answers a query. The statements
 * that grow with the data have a longer bound of their own, a pool is kept only once its first
 * statement was answered, and the first read at boot is tried again when it failed quickly; all
 * three are held here too, and so is the folder the state is kept in without a database.
 *
 * Nothing here leaves 127.0.0.1. Every wait has a bound of its own beside the one under test, so
 * a pool that has lost a bound fails its test and does not keep the run from ending.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import net, { type AddressInfo } from 'node:net'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  BOOT_READ_ATTEMPTS,
  BOOT_READ_PAUSE_MS,
  BOOT_RETRY_WITHIN_MS,
  PG_CONNECT_TIMEOUT_MS,
  PG_LONG_QUERY_TIMEOUT_MS,
  PG_QUERY_TIMEOUT_MS,
  bootRead,
  flushStateDurably,
  handOverShutdown,
  loadAdmittedArcVaults,
  loadCountableVtpFlows,
  loadVtpFlow,
  loadVtpFlowsResult,
  longQuery,
  poolOptions,
} from './storage.js'

const noEnv = {} as NodeJS.ProcessEnv

/** How long any single step here may take, far above every bound under test, before it fails and says what did not come. */
const STEP_WAIT_MS = 10_000

/** The result of `work`, or a failure that says what did not come. */
async function soon<T>(work: Promise<T>, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out waiting for ${what}`)), STEP_WAIT_MS)
  })
  try {
    return await Promise.race([work, late])
  } finally {
    clearTimeout(timer)
  }
}

/** Wait until `ready` holds, checking every few milliseconds. */
async function until(ready: () => boolean, what: string): Promise<void> {
  const started = Date.now()
  while (!ready()) {
    if (Date.now() - started > STEP_WAIT_MS) throw new Error(`timed out waiting until ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

type FakeDb = { port: number; connections: () => number; open: () => number; close: () => Promise<void> }

/** A TCP server on an ephemeral local port, handing each connection to `onSocket`. */
async function fakeDb(onSocket: (socket: net.Socket) => void): Promise<FakeDb> {
  const sockets = new Set<net.Socket>()
  let connections = 0
  const server = net.createServer((socket) => {
    connections += 1
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    socket.on('error', () => {})
    onSocket(socket)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    port: (server.address() as AddressInfo).port,
    connections: () => connections,
    open: () => sockets.size,
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy()
        server.close(() => resolve())
      }),
  }
}

const zeroEnded = (text: string): Buffer => Buffer.from(`${text}\0`, 'utf8')
const textAt = (bytes: Buffer): string => bytes.toString('utf8', 0, bytes.indexOf(0))

/** One message of the Postgres protocol: a type byte, a length that counts itself and the body, the body. */
function message(type: string, ...body: Buffer[]): Buffer {
  const bytes = Buffer.concat(body)
  const head = Buffer.alloc(5)
  head.write(type, 0, 'latin1')
  head.writeInt32BE(4 + bytes.length, 1)
  return Buffer.concat([head, bytes])
}

const authenticationOk = message('R', Buffer.alloc(4))
const readyForQuery = message('Z', Buffer.from('I'))
const done = (tag: string): Buffer => Buffer.concat([message('C', zeroEnded(tag)), readyForQuery])
const refusal = (code: string, reason: string): Buffer => message('E', zeroEnded('SERROR'), zeroEnded(`C${code}`), zeroEnded(`M${reason}`), Buffer.alloc(1))

/** The answer to a read of one jsonb column named data that finds one row. */
function oneRow(data: unknown): Buffer {
  const one = Buffer.from([0, 1])
  const column = Buffer.alloc(18)
  column.writeInt32BE(3802, 6) // the number of the type jsonb, by which pg knows to parse the value
  const value = Buffer.from(JSON.stringify(data), 'utf8')
  const length = Buffer.alloc(4)
  length.writeInt32BE(value.length)
  return Buffer.concat([message('T', one, zeroEnded('data'), column), message('D', one, length, value), done('SELECT 1')])
}

/**
 * Just enough of the Postgres protocol to finish a startup and take statements: once the startup
 * message is in, answer AuthenticationOk ('R', 0) and ReadyForQuery ('Z', idle), then hand the
 * text of every statement to `onStatement` with the function that sends its answer. A statement
 * without parameters is one message ('Q'); one with parameters gives its text in a Parse ('P')
 * and is answered at the Sync ('S') that ends it, after the two messages that say it was parsed
 * and its values were taken.
 */
function speaksPostgres(onStatement: (text: string, answer: (bytes: Buffer) => void) => void): (socket: net.Socket) => void {
  return (socket) => {
    let received = Buffer.alloc(0)
    let started = false
    let parsed = ''
    const send = (bytes: Buffer): void => {
      if (!socket.destroyed) socket.write(bytes)
    }
    socket.on('data', (chunk: Buffer) => {
      received = Buffer.concat([received, chunk])
      if (!started) {
        if (received.length < 4 || received.length < received.readInt32BE(0)) return
        received = received.subarray(received.readInt32BE(0))
        started = true
        send(Buffer.concat([authenticationOk, readyForQuery]))
      }
      // After the startup every message is a type byte, then a length that counts itself and the rest.
      while (received.length >= 5 && received.length >= 1 + received.readInt32BE(1)) {
        const type = String.fromCharCode(received[0])
        const body = received.subarray(5, 1 + received.readInt32BE(1))
        received = received.subarray(1 + received.readInt32BE(1))
        if (type === 'Q') onStatement(textAt(body), send)
        if (type === 'P') parsed = textAt(body.subarray(body.indexOf(0) + 1)) // after the name of the statement
        if (type === 'S') onStatement(parsed, (bytes) => send(Buffer.concat([message('1'), message('2'), bytes])))
      }
    })
  }
}

/** Finishes the startup, and every statement after that is read and never answered. */
const startsThenSaysNothing = speaksPostgres(() => {})

/** The same startup, and then every statement is answered `delayMs` later with an empty result. */
const answersAfter = (delayMs: number): ((socket: net.Socket) => void) =>
  speaksPostgres((_text, answer) => {
    setTimeout(() => answer(done('SELECT 0')), delayMs)
  })

// storage.ts builds without pg's types, so a pool has none here either.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Pool = any

/** The module storage.ts takes Pool from. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function pg(): Promise<any> {
  // The same variable specifier storage.ts uses, so tsc does not need pg's types.
  const spec = 'pg'
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const mod: any = await import(spec)
  return mod.default ?? mod
}

async function poolFor(port: number, timeouts: { connectMs: number; queryMs: number }): Promise<Pool> {
  const pool = new (await pg()).Pool(poolOptions(`postgres://u:p@127.0.0.1:${port}/db`, noEnv, timeouts))
  pool.on('error', () => {})
  return pool
}

/**
 * End the pools and close the stand-in. A pool has ended once every client was given back, and a
 * statement nobody answers keeps its client until the connection is gone, so the connections are
 * closed while the pools are ending, not after.
 */
async function closeAll(db: FakeDb, ...pools: Pool[]): Promise<void> {
  const ended = Promise.all(pools.filter((pool) => !pool.ending).map((pool) => pool.end()))
  await soon(db.close(), 'the stand-in database to close')
  await soon(ended, 'the pools to end')
}

type Storage = typeof import('./storage.js')
let copies = 0

/**
 * A copy of the storage module that was loaded with these two variables set this way. The module
 * reads them once, when it is loaded, and keeps its pool for the life of the process, so what it
 * does before it has one can only be seen in a copy of its own.
 */
async function storageWith(env: { DATABASE_URL?: string; A_IDENTITY_DATA_DIR?: string }): Promise<Storage> {
  const names = ['DATABASE_URL', 'A_IDENTITY_DATA_DIR'] as const
  const before = names.map((name) => process.env[name])
  const set = (values: (string | undefined)[]): void => {
    for (const [i, name] of names.entries()) {
      if (values[i] === undefined) delete process.env[name]
      else process.env[name] = values[i]
    }
  }
  set(names.map((name) => env[name]))
  try {
    copies += 1
    const storage = (await import(`./storage.js?copy=${copies}`)) as Storage
    storage.handOverShutdown() // the copy imported above has the handler for SIGTERM already
    return storage
  } finally {
    set(before)
  }
}

const CREATE_TABLE = 'CREATE TABLE IF NOT EXISTS app_state (id text PRIMARY KEY, data jsonb NOT NULL)'
const READ_STATE = 'SELECT data FROM app_state WHERE id = $1'
const STATE = { marker: 'the state document' }

/**
 * A copy of the storage module on a new database: no table is there until a CREATE TABLE went
 * through, and a read before that is refused the way Postgres refuses it. The first connections
 * go wrong as `trouble` says, one entry each: the database is still starting up and refuses the
 * connection, or it takes the connection and refuses the CREATE TABLE. `statements` is what the
 * database was sent, and `pools` every pool the module built, each in order.
 */
async function onNewDatabase(
  trouble: ('starting up' | 'read-only')[],
  use: (on: { storage: Storage; db: FakeDb; statements: string[]; pools: Pool[] }) => Promise<void>,
): Promise<void> {
  const statements: string[] = []
  let table = false
  const db = await fakeDb((socket) => {
    const wrong = trouble.shift()
    if (wrong === 'starting up') {
      socket.once('data', () => socket.end(refusal('57P03', 'the database system is starting up')))
      return
    }
    speaksPostgres((text, answer) => {
      statements.push(text)
      if (text !== CREATE_TABLE) {
        answer(table ? oneRow(STATE) : Buffer.concat([refusal('42P01', 'relation "app_state" does not exist'), readyForQuery]))
      } else if (wrong === 'read-only') {
        answer(Buffer.concat([refusal('25006', 'cannot execute CREATE TABLE in a read-only transaction'), readyForQuery]))
      } else {
        table = true
        answer(done('CREATE TABLE'))
      }
    })(socket)
  })
  const pools: Pool[] = []
  const exported = await pg()
  const real = exported.Pool
  exported.Pool = class extends real {
    constructor(options: unknown) {
      super(options)
      pools.push(this)
    }
  }
  try {
    const storage = await storageWith({ DATABASE_URL: `postgres://u:p@127.0.0.1:${db.port}/db` })
    await use({ storage, db, statements, pools })
  } finally {
    exported.Pool = real
    await closeAll(db, ...pools)
  }
}

test('the pool is built with a connect timeout and a query timeout, and with no server-side setting', () => {
  assert.deepEqual(poolOptions('postgres://u:p@127.0.0.1:5432/db', noEnv), {
    connectionString: 'postgres://u:p@127.0.0.1:5432/db',
    ssl: false,
    connectionTimeoutMillis: 10_000,
    query_timeout: 30_000,
  })
  const remote = poolOptions('postgres://u:p@db.example:5432/db', noEnv)
  assert.deepEqual(remote.ssl, { rejectUnauthorized: true }, 'a remote database is still verified')
  assert.equal('statement_timeout' in remote, false, 'nothing a pooler could refuse at startup')
  assert.equal(PG_CONNECT_TIMEOUT_MS, 10_000)
  assert.equal(PG_QUERY_TIMEOUT_MS, 30_000)
  assert.ok(PG_QUERY_TIMEOUT_MS >= 6 * 5_000, 'six times the wait of a durable save, so no write a caller waits on is cut')
})

test('a statement that grows with the data carries a longer bound of its own, sized to the largest document there can be', () => {
  assert.equal(PG_LONG_QUERY_TIMEOUT_MS, 120_000)
  assert.deepEqual(longQuery('SELECT 1'), { text: 'SELECT 1', query_timeout: 120_000 })
  assert.notEqual(longQuery('SELECT 1'), longQuery('SELECT 1'), 'a new config each time: pg releases before the installed one wrote the values onto the one they were handed')
  // A JSONB value cannot be larger than 256 MB. At the long bound that much passes at a little
  // over 2 MB a second; at the default bound it would need more than 8.
  const megabytesPerSecond = (ms: number) => 256 / (ms / 1000)
  assert.ok(megabytesPerSecond(PG_LONG_QUERY_TIMEOUT_MS) < 2.2)
  assert.ok(megabytesPerSecond(PG_QUERY_TIMEOUT_MS) > 8)
})

test('the long bound is the statement\'s own: it outlasts the pool default, and a plain statement is still cut at the default', async () => {
  const db = await fakeDb(answersAfter(400))
  const pool = await poolFor(db.port, { connectMs: 2_000, queryMs: 150 })
  try {
    await assert.rejects(soon(pool.query('SELECT 1'), 'the plain statement to be cut'), /Query read timeout/, 'the default bound still cuts an answer that takes longer than it')
    const started = Date.now()
    const answered = await soon<{ rows: unknown[] }>(pool.query(longQuery('SELECT 1')), 'the answer to the statement with the long bound')
    const took = Date.now() - started
    assert.deepEqual(answered.rows, [])
    assert.ok(took >= 390, `the answer came after the pool default had passed (${took} ms)`)
  } finally {
    await closeAll(db, pool)
  }

  // pg reads the bound from the statement in the other direction too, which is what shows the
  // statement's own number is the one in force.
  const silent = await fakeDb(startsThenSaysNothing)
  const patient = await poolFor(silent.port, { connectMs: 2_000, queryMs: 10_000 })
  try {
    const started = Date.now()
    await assert.rejects(soon(patient.query({ ...longQuery('SELECT 1'), query_timeout: 150 }), 'the statement to be cut'), /Query read timeout/)
    const took = Date.now() - started
    assert.ok(took >= 140 && took < 5_000, `cut at the statement's bound, not the pool's (${took} ms)`)
  } finally {
    await closeAll(silent, patient)
  }
})

const LONG_STATEMENTS = [
  'INSERT INTO app_state (id, data) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET data = $2',
  'SELECT data FROM app_state WHERE id = $1',
  "SELECT data FROM arc_admitted_vaults ORDER BY data->>'admittedAt' ASC, address ASC",
  "SELECT data FROM vtp_flows ORDER BY data->>'createdAt' ASC, flow_id ASC",
  "SELECT data FROM vtp_flows WHERE data->>'outcome' NOT IN ('opening', 'abandoned') ORDER BY data->>'createdAt' ASC, flow_id ASC",
  'SELECT hash FROM spent_payments',
]

test('the state document and the whole-table reads run under the long bound, and nothing else does (read from source)', () => {
  // This test reads the source of storage.ts; it runs nothing. Two of the six statements (the
  // state read and the spent-payment read) are only reachable through the real pool, so the
  // list is held here once for all of them; the next test runs the other four.
  const source = readFileSync(new URL('../src/storage.ts', import.meta.url), 'utf8')
  const long = [...source.matchAll(/\.query\(\s*longQuery\((['"])(.*?)\1\)/g)].map((m) => m[2])
  assert.deepEqual([...long].sort(), LONG_STATEMENTS)
  // longQuery appears as its own definition and in those six calls, nowhere else.
  assert.equal([...source.matchAll(/\blongQuery\(/g)].length, 1 + LONG_STATEMENTS.length)
  // Every read here that takes a table without a WHERE or a LIMIT is either one of the six or
  // the full read of a log that is trimmed to its cap when a row is added.
  const wholeReads = [...source.matchAll(/\.query\(\s*(?:longQuery\()?(['"])(SELECT (?:(?!\1).)*)\1/g)].map((m) => m[2]).filter((q) => !/\bWHERE\b|\bLIMIT\b/.test(q))
  const capped = wholeReads.filter((q) => !LONG_STATEMENTS.includes(q))
  assert.ok(capped.length >= 1)
  for (const q of capped) assert.match(q, /^SELECT data FROM (?:celo|x402|stellar|algorand|gateway)_settlements ORDER BY /, `an uncapped read without the long bound: ${q}`)
})

test('the state write and the whole-table reads hand the pool the long bound, and a one-row read hands it plain text', async () => {
  const seen: unknown[] = []
  const getPool = async () => ({
    query: async (statement: unknown) => {
      seen.push(statement)
      return { rows: [], rowCount: 1 }
    },
  })
  assert.deepEqual(await flushStateDurably({ a: 1 }, getPool), { ok: true })
  assert.equal((await loadVtpFlowsResult({ getPool })).ok, true)
  assert.equal((await loadCountableVtpFlows({ getPool })).ok, true)
  assert.equal((await loadAdmittedArcVaults({ getPool })).ok, true)
  assert.equal((await loadVtpFlow(`0x${'01'.repeat(32)}`, { getPool })).ok, true)

  const withBound = seen.filter((s): s is { text: string; query_timeout: number } => typeof s === 'object' && s !== null)
  assert.deepEqual(
    withBound.map((s) => s.text),
    [LONG_STATEMENTS[0], LONG_STATEMENTS[3], LONG_STATEMENTS[4], LONG_STATEMENTS[2]],
  )
  for (const s of withBound) assert.equal(s.query_timeout, PG_LONG_QUERY_TIMEOUT_MS)
  const plain = seen.filter((s) => typeof s === 'string')
  assert.equal(plain.length + withBound.length, seen.length)
  assert.ok(plain.includes('SELECT data FROM vtp_flows WHERE flow_id = $1'), 'a read of one row by its key keeps the default bound')
})

test('the first read at boot is tried again when it fails, and a read that keeps failing still ends the boot', async () => {
  assert.equal(BOOT_READ_ATTEMPTS, 3)
  assert.equal(BOOT_READ_PAUSE_MS, 2_000)

  const lines: string[] = []
  const pauses: number[] = []
  const opts = {
    log: (line: string) => lines.push(line),
    sleep: async (ms: number) => {
      pauses.push(ms)
    },
  }

  // A database that answers on the third try.
  let calls = 0
  const waking = async (): Promise<string> => {
    calls += 1
    if (calls < 3) throw new Error('timeout exceeded when trying to connect')
    return 'the state'
  }
  assert.equal(await bootRead(waking, opts), 'the state')
  assert.equal(calls, 3)
  assert.deepEqual(pauses, [2_000, 2_000])
  assert.deepEqual(lines, [
    '[storage] the state could not be read at boot (try 1 of 3): timeout exceeded when trying to connect; trying again in 2000 ms',
    '[storage] the state could not be read at boot (try 2 of 3): timeout exceeded when trying to connect; trying again in 2000 ms',
  ])

  // A failure with no message is named by its code, or by its name: a connect that every address
  // of the host refused is an AggregateError that says nothing itself.
  const silent: Error[] = [Object.assign(new AggregateError([new Error('connect ECONNREFUSED ::1:5432')]), { code: 'ECONNREFUSED' }), new AggregateError([])]
  const refusing = async (): Promise<string> => {
    const failure = silent.shift()
    if (failure) throw failure
    return 'the state'
  }
  const named: string[] = []
  assert.equal(await bootRead(refusing, { log: (line) => named.push(line), sleep: async () => {} }), 'the state')
  assert.deepEqual(named, [
    '[storage] the state could not be read at boot (try 1 of 3): ECONNREFUSED; trying again in 2000 ms',
    '[storage] the state could not be read at boot (try 2 of 3): AggregateError; trying again in 2000 ms',
  ])

  // A database that is down: three tries, and the last failure is the one thrown.
  let tries = 0
  const down = async (): Promise<string> => {
    tries += 1
    throw new Error(`connection refused, try ${tries}`)
  }
  await assert.rejects(bootRead(down, opts), /^Error: connection refused, try 3$/)
  assert.equal(tries, 3)
  assert.equal(pauses.length, 4, 'no pause after the last try')

  // A read that works the first time is not delayed and logs nothing.
  const before = lines.length
  assert.equal(await bootRead(async () => 'at once', opts), 'at once')
  assert.equal(lines.length, before)
  assert.equal(pauses.length, 4)
})

/** A boot whose tries fail one after the other, each after the time it is given, on a clock that only the tries and the pauses move. */
async function failingBoot(failures: { afterMs: number; reason: string }[]): Promise<{ tries: number; tookMs: number; lines: string[]; thrown: unknown; failed: Error[] }> {
  let clock = 0
  const failed: Error[] = []
  const lines: string[] = []
  const read = async (): Promise<never> => {
    const { afterMs, reason } = failures[failed.length]
    clock += afterMs
    failed.push(new Error(reason))
    throw failed[failed.length - 1]
  }
  const ended = bootRead(read, {
    log: (line) => lines.push(line),
    now: () => clock,
    sleep: async (ms) => {
      clock += ms
    },
  })
  const thrown = await ended.then(
    () => assert.fail('a read that never works ends the boot'),
    (e: unknown) => e,
  )
  return { tries: failed.length, tookMs: clock, lines, thrown, failed }
}

test('every failure this module logs or returns goes through reasonOf, so none of them is without a reason (read from source)', () => {
  const source = readFileSync(new URL('../src/storage.ts', import.meta.url), 'utf8')
  const lines = source.split('\n').filter((line) => /\be\w*\.message\b/.test(line))
  assert.equal(lines.length, 1, lines.join('\n'))
  assert.match(lines[0], /^const reasonOf = /)
})

test('a try that took longer than a connect can is not repeated, so a boot waits for a stalled statement once', async () => {
  assert.equal(BOOT_RETRY_WITHIN_MS, 15_000)
  assert.equal(BOOT_RETRY_WITHIN_MS, PG_CONNECT_TIMEOUT_MS + 5_000, 'a connect that ran out of time is within it, on a busy machine too')
  assert.ok(BOOT_RETRY_WITHIN_MS <= PG_QUERY_TIMEOUT_MS / 2, 'and a statement that ran out of time is far beyond it')
  const again = (n: number, reason: string) => `[storage] the state could not be read at boot (try ${n} of 3): ${reason}; trying again in 2000 ms`
  const notAgain = (n: number, reason: string, took: number) =>
    `[storage] the state could not be read at boot (try ${n} of 3): ${reason}; not trying again, because this try took ${took} ms to fail and only one that fails within 15000 ms is repeated`
  const connect = { afterMs: PG_CONNECT_TIMEOUT_MS, reason: 'timeout exceeded when trying to connect' }
  const create = { afterMs: PG_QUERY_TIMEOUT_MS, reason: 'Query read timeout' }
  const read = { afterMs: PG_LONG_QUERY_TIMEOUT_MS, reason: 'Query read timeout' }

  // The three worst cases of the comment on BOOT_RETRY_WITHIN_MS.
  const neverConnects = await failingBoot([connect, connect, connect])
  assert.equal(neverConnects.tookMs, 34_000)
  assert.equal(neverConnects.tries, 3)
  assert.deepEqual(neverConnects.lines, [again(1, connect.reason), again(2, connect.reason)])
  assert.equal(neverConnects.thrown, neverConnects.failed[2])

  const createStalls = await failingBoot([create, create, create])
  assert.equal(createStalls.tookMs, 30_000)
  assert.equal(createStalls.tries, 1)
  assert.deepEqual(createStalls.lines, [notAgain(1, create.reason, 30_000)])
  assert.equal(createStalls.thrown, createStalls.failed[0], 'the failure of that try is thrown as it is')

  const readStalls = await failingBoot([read, read, read])
  assert.equal(readStalls.tookMs, 120_000)
  assert.equal(readStalls.tries, 1)
  assert.deepEqual(readStalls.lines, [notAgain(1, read.reason, 120_000)])
  assert.equal(readStalls.thrown, readStalls.failed[0])

  // A stall after quick failures ends the boot as well, at the try that stalled.
  const wakesThenStalls = await failingBoot([{ afterMs: 4, reason: 'the database system is starting up' }, connect, read])
  assert.equal(wakesThenStalls.tookMs, 4 + 2_000 + 10_000 + 2_000 + 120_000)
  assert.deepEqual(wakesThenStalls.lines, [again(1, 'the database system is starting up'), again(2, connect.reason)], 'the last try has no line of its own: its failure is the one thrown')
  const stallsSecond = await failingBoot([connect, create, connect])
  assert.equal(stallsSecond.tookMs, 10_000 + 2_000 + 30_000)
  assert.deepEqual(stallsSecond.lines, [again(1, connect.reason), notAgain(2, create.reason, 30_000)])
  assert.equal(stallsSecond.thrown, stallsSecond.failed[1])

  // The limit itself still counts as quick.
  assert.equal((await failingBoot([{ afterMs: 15_000, reason: 'slow' }, { afterMs: 15_001, reason: 'slower' }, connect])).tries, 2)
})

test('the tries of a real boot are timed with the clock of the process', async (t) => {
  // No test waits fifteen seconds: the clock of this process is moved instead, and bootRead is
  // called as the entry calls it, without one of its own.
  let clock = 0
  t.mock.method(performance, 'now', () => clock)
  t.mock.method(console, 'error', () => {})
  let tries = 0
  const stalls = async (): Promise<never> => {
    tries += 1
    clock += PG_QUERY_TIMEOUT_MS
    throw new Error('Query read timeout')
  }
  await assert.rejects(bootRead(stalls, { pauseMs: 1 }), /^Error: Query read timeout$/)
  assert.equal(tries, 1)
})

test('a first CREATE TABLE that fails is sent again by the next call, which then reads', async () => {
  await onNewDatabase(['read-only'], async ({ storage, db, statements, pools }) => {
    await assert.rejects(soon(storage.loadState(), 'the first read'), /^error: cannot execute CREATE TABLE in a read-only transaction$/)
    assert.deepEqual(statements, [CREATE_TABLE], 'no read is sent while the table may not be there')
    await until(() => pools[0].ended === true && db.open() === 0, 'the pool that failed has ended and its connection is closed')

    assert.deepEqual(await soon(storage.loadState(), 'the next read'), STATE)
    assert.deepEqual(statements, [CREATE_TABLE, CREATE_TABLE, READ_STATE])
    assert.equal(pools.length, 2, 'a new pool, not the one that failed')

    // That one answered, so it is kept, and its CREATE TABLE is not sent again.
    assert.deepEqual(await soon(storage.loadState(), 'the read after it'), STATE)
    assert.deepEqual(statements, [CREATE_TABLE, CREATE_TABLE, READ_STATE, READ_STATE])
    assert.equal(pools.length, 2)
    assert.equal(pools[1].ending, false)
  })
})

test('a first connect that fails is followed by a CREATE TABLE as well, so a boot on a new database reads the state on a later try, and each line names its own cause', async () => {
  await onNewDatabase(['starting up', 'read-only'], async ({ storage, db, statements, pools }) => {
    const lines: string[] = []
    const state = await soon(bootRead(() => storage.loadState(), { pauseMs: 1, log: (line) => lines.push(line) }), 'the first read at boot')
    assert.deepEqual(state, STATE)
    assert.deepEqual(lines, [
      '[storage] the state could not be read at boot (try 1 of 3): the database system is starting up; trying again in 1 ms',
      '[storage] the state could not be read at boot (try 2 of 3): cannot execute CREATE TABLE in a read-only transaction; trying again in 1 ms',
    ])
    assert.deepEqual(statements, [CREATE_TABLE, CREATE_TABLE, READ_STATE], 'the try that was refused the connection sent nothing')
    assert.equal(pools.length, 3)
    await until(() => pools[0].ended === true && pools[1].ended === true && db.open() === 1, 'the two pools that failed have ended and only the connection of the third is open')
  })
})

test('calls that come while the pool is being opened wait for that one attempt: one pool, one CREATE TABLE, and one failure for all of them', async () => {
  await onNewDatabase(['read-only'], async ({ storage, statements, pools }) => {
    const failed = await soon(Promise.allSettled([storage.loadState(), storage.loadState(), storage.loadState()]), 'the three reads to fail')
    const reasons = failed.map((r) => (r.status === 'rejected' ? (r.reason as unknown) : 'answered'))
    assert.match(String(reasons[0]), /cannot execute CREATE TABLE in a read-only transaction/)
    assert.ok(reasons.every((reason) => reason === reasons[0]), 'the same failure for every call that waited')
    assert.deepEqual(statements, [CREATE_TABLE])
    assert.equal(pools.length, 1)

    assert.deepEqual(await soon(Promise.all([storage.loadState(), storage.loadState(), storage.loadState()]), 'the three reads'), [STATE, STATE, STATE])
    assert.deepEqual(statements, [CREATE_TABLE, CREATE_TABLE, READ_STATE, READ_STATE, READ_STATE])
    assert.equal(pools.length, 2, 'one pool for the three of them')
  })
})

test('a connect that ran out of time does not keep the next try from connecting', async () => {
  let accepted = 0
  const answers = answersAfter(0)
  const db = await fakeDb((socket) => {
    accepted += 1
    // The first connection is accepted and never answered, as a database still waking does.
    if (accepted > 1) answers(socket)
  })
  const pool = await poolFor(db.port, { connectMs: 500, queryMs: 5_000 })
  const lines: string[] = []
  try {
    const answered = await soon(bootRead(() => pool.query('SELECT 1') as Promise<{ rows: unknown[] }>, { pauseMs: 10, log: (line) => lines.push(line) }), 'the second try to read')
    assert.deepEqual(answered.rows, [])
    assert.equal(db.connections(), 2)
    assert.equal(lines.length, 1)
    assert.match(lines[0], /^\[storage\] the state could not be read at boot \(try 1 of 3\): .*timeout.*; trying again in 10 ms$/i)
  } finally {
    await closeAll(db, pool)
  }
})

test('a database that accepts the connection and never answers fails the query at the connect bound', async () => {
  const db = await fakeDb(() => {
    // Accepts, and never writes a byte.
  })
  const pool = await poolFor(db.port, { connectMs: 150, queryMs: 5_000 })
  try {
    const started = Date.now()
    await assert.rejects(soon(pool.query('SELECT 1'), 'the connect to be given up'), /timeout/i)
    const took = Date.now() - started
    assert.ok(took >= 140 && took < 2_000, `failed at the connect bound (${took} ms)`)
  } finally {
    await closeAll(db, pool)
  }
})

test('a query the database never answers fails at the query bound, and its connection is not reused', async () => {
  const db = await fakeDb(startsThenSaysNothing)
  const pool = await poolFor(db.port, { connectMs: 2_000, queryMs: 150 })
  try {
    const started = Date.now()
    await assert.rejects(soon(pool.query('SELECT 1'), 'the statement to be cut'), /Query read timeout/)
    const took = Date.now() - started
    assert.ok(took >= 140 && took < 2_000, `failed at the query bound (${took} ms)`)
    // The next query is not queued behind the stalled one: it gets a connection of its own, and
    // its own bound.
    await assert.rejects(soon(pool.query('SELECT 2'), 'the next statement to be cut'), /Query read timeout/)
    assert.equal(db.connections(), 2, 'the connection that stalled was dropped, not handed on')
  } finally {
    await closeAll(db, pool)
  }
})

test('without a database the state is kept in the folder A_IDENTITY_DATA_DIR names, and an empty value names none', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'a-identity-state-'))
  const startedIn = process.cwd()
  try {
    const named = await storageWith({ A_IDENTITY_DATA_DIR: folder })
    assert.equal(await named.loadState(), null, 'an empty folder holds no state, whatever the checkout has')
    named.saveState(STATE)
    assert.deepEqual(await named.flushState(), { ok: true, written: true })
    assert.deepEqual(readdirSync(folder), ['platform.json'])
    assert.deepEqual(await named.loadState(), STATE)

    // Set to nothing, it is the folder beside the module, and not the one the process runs in.
    process.chdir(folder)
    const unnamed = await storageWith({ A_IDENTITY_DATA_DIR: '' })
    assert.notDeepEqual(await unnamed.loadState(), STATE)
  } finally {
    process.chdir(startedIn)
    rmSync(folder, { recursive: true, force: true })
  }
})

test('the HTTP entry can take SIGTERM over from this module, and asking twice removes nothing else', () => {
  const before = process.listenerCount('SIGTERM')
  handOverShutdown()
  assert.equal(process.listenerCount('SIGTERM'), before - 1, "this module's own handler is gone")
  handOverShutdown()
  assert.equal(process.listenerCount('SIGTERM'), before - 1, 'and a second call changes nothing')
  assert.ok(process.listenerCount('beforeExit') >= 1, 'the beforeExit flush stays')
})
