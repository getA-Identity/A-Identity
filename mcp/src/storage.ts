/**
 * Durable state storage.
 *
 * When DATABASE_URL is set (production / ephemeral hosts like Render free tier)
 * the whole state is persisted to Postgres as a single JSONB blob. Otherwise it
 * falls back to a local JSON file (dev). Writes are debounced; there is no mock
 * data - an empty store simply starts empty.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Where the state and every log are kept as files when there is no database: the data folder
 * beside this module's own (mcp/data), or the folder A_IDENTITY_DATA_DIR names. Production does
 * not set it. A test that starts the backend as a process of its own points it at an empty
 * temporary folder, so the run neither reads nor writes what the checkout it runs in has there.
 */
const DATA_DIR = process.env.A_IDENTITY_DATA_DIR || join(dirname(fileURLToPath(import.meta.url)), '..', 'data')
const DATA_FILE = join(DATA_DIR, 'platform.json')
const DB_URL = process.env.DATABASE_URL

/**
 * What a failure says went wrong. A connect that every address of a host refused is an
 * AggregateError whose message is empty; its code (ECONNREFUSED) is the reason then.
 */
const reasonOf = (e: unknown): string => (e instanceof Error ? e.message || String((e as NodeJS.ErrnoException).code ?? e.name) : String(e))

/** The database pool, or the attempt to open it while that is running (see getPool). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let pool: Promise<any> | null = null

/**
 * TLS options for a remote Postgres.
 *
 * This was `{ rejectUnauthorized: false }`, unconditionally. That does not turn TLS off, it
 * turns off the part of TLS that tells you WHO you are talking to: the connection is still
 * encrypted, and encrypted to whoever answered. Anything that can answer for the database
 * host can present a self-signed certificate and read and rewrite everything that crosses,
 * which for this process is the entire platform state blob: agents, wallets, instructions,
 * spend policy.
 *
 * Verification is now the default. Neon, which is what this deploys against, serves a
 * publicly-trusted certificate, so Node's own CA bundle is enough and no bundled root is
 * needed here.
 *
 * The escape hatch is deliberately explicit and deliberately awkward to set by accident. It
 * exists for a self-hosted Postgres with a private CA, where the honest answer is to point
 * PGSSLROOTCERT at that CA rather than to stop checking. Turning verification off is logged
 * loudly every boot, because a security property nobody is reminded of is one nobody
 * revisits: this file already carried the unsafe setting for months without comment.
 */
export function sslOptions(env: NodeJS.ProcessEnv = process.env): Record<string, unknown> {
  const ca = env.PGSSLROOTCERT?.trim()
  if (ca) return { rejectUnauthorized: true, ca: readFileSync(ca, 'utf8') }
  if (env.PGSSL_ALLOW_UNVERIFIED === 'true') {
    console.warn(
      '[storage] PGSSL_ALLOW_UNVERIFIED=true: the database certificate is NOT being checked. ' +
        'The connection is encrypted to whoever answered, which is not the same as encrypted to the database. ' +
        'Point PGSSLROOTCERT at your CA instead, or unset this on any host you did not deliberately choose it for.',
    )
    return { rejectUnauthorized: false }
  }
  return { rejectUnauthorized: true }
}

/**
 * How long opening a database connection may take, and how long a query may wait for a pooled
 * one (pg's default pool holds ten), before it fails. Without it a database that accepts the TCP
 * connection and then says nothing held the caller forever. Ten seconds leaves room for a TLS
 * handshake to a serverless Postgres that is waking from suspend, which normally takes well under
 * that; a connect still waiting after it is not going to answer. The one connect a whole start
 * depends on, the first read of the state at boot, is tried more than once (bootRead).
 */
export const PG_CONNECT_TIMEOUT_MS = 10_000

/**
 * How long one statement may run before the client gives up on it and fails it. Every statement
 * here stands alone, with no transaction around it, and there are two kinds.
 *
 * Work of a fixed size gets PG_QUERY_TIMEOUT_MS, the pool's default: a read, an insert or a
 * conditional update of one row, a CREATE TABLE IF NOT EXISTS, a trim, and the full read of a
 * settlement log, each log trimmed to at most 2,500 rows when a row is added
 * (X402_SETTLEMENTS_CAP and its siblings; the Stellar and Gateway logs keep a second, shorter
 * list beside it). On a healthy database each takes well under a second. Thirty seconds is six
 * times the five a durable save waits for (DURABLE_FLUSH_MS), so no write a caller is still
 * waiting on is cut.
 *
 * Work that grows with the data gets PG_LONG_QUERY_TIMEOUT_MS, statement by statement
 * (longQuery): the read and the upsert of the state document, which is one JSONB value holding
 * every agent, wallet, instruction, task and audit entry, and the reads that take a whole table
 * with no cap on its rows (spent_payments, both reads of vtp_flows, arc_admitted_vaults). Thirty
 * seconds would start cutting those once the data is large enough, and a cut state write fails
 * every save after it as well, since each save writes the whole document. A JSONB value cannot
 * be larger than 256 MB, and two minutes moves that much at a little over 2 MB a second, far
 * below what a database connection that works at all carries; so two minutes cuts a statement
 * that has stalled, not one that is large. What the longer bound costs: a state write that
 * stalls holds the flush chain, and with it every later save, for two minutes instead of thirty
 * seconds. A save that money waits on still gives up after DURABLE_FLUSH_MS and is refused, and
 * the last flush before an exit has a bound of its own (http/shutdown.ts).
 *
 * Both are pg's client-side query_timeout, not the server's statement_timeout: statement_timeout
 * would travel as a startup parameter, which a connection pooler in front of the database can
 * refuse, and a refused startup is a backend with no database. The trade is that a statement the
 * client gave up on may still complete on the server. For the state document that is harmless:
 * the next flush writes the newer state after it. For an insert into a settlement log it can
 * leave a row whose writer was told the write failed, the same as a write whose answer was lost
 * on the way back; at thirty seconds that only happens on a database that is already failing.
 */
export const PG_QUERY_TIMEOUT_MS = 30_000
export const PG_LONG_QUERY_TIMEOUT_MS = 120_000

/**
 * A statement that runs under PG_LONG_QUERY_TIMEOUT_MS instead of the pool's default. pg reads
 * the bound from the statement's own config when there is one, and a zero there falls back to
 * the pool's default, so one statement can be given a longer bound but not "no bound". A new
 * object each time, so that no two calls ever share one: older pg releases wrote the values and
 * the callback onto the config they were handed. The installed one (8.23.1) copies the config
 * first (pg/lib/utils.js normalizeQueryConfig), so with it a shared object would work as well.
 */
export function longQuery(text: string): { text: string; query_timeout: number } {
  return { text, query_timeout: PG_LONG_QUERY_TIMEOUT_MS }
}

/**
 * The options the pool is built with: the connection string, TLS (off for a local database,
 * verified otherwise, see sslOptions), and the two timeouts above.
 */
export function poolOptions(
  dbUrl: string,
  env: NodeJS.ProcessEnv = process.env,
  timeouts: { connectMs: number; queryMs: number } = { connectMs: PG_CONNECT_TIMEOUT_MS, queryMs: PG_QUERY_TIMEOUT_MS },
): Record<string, unknown> {
  const local = dbUrl.includes('localhost') || dbUrl.includes('127.0.0.1')
  return {
    connectionString: dbUrl,
    ssl: local ? false : sslOptions(env),
    connectionTimeoutMillis: timeouts.connectMs,
    query_timeout: timeouts.queryMs,
  }
}

/**
 * Build a pool and send the statement every database needs first. The pool is handed out only
 * once that statement has been answered. When it fails the pool is ended, so that none of its
 * connections stays open, and how that ends changes nothing: the failure is the first one.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function openPool(dbUrl: string): Promise<any> {
  // Variable specifier so tsc doesn't require pg's types at build time.
  const spec = 'pg'
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pgMod: any = await import(spec)
  const Pool = pgMod.default?.Pool ?? pgMod.Pool
  const opened = new Pool(poolOptions(dbUrl))
  // A connection dropped while idle in the pool emits this, and with no listener it ends the process.
  opened.on('error', (e: Error) => console.error('[storage] idle database connection lost:', reasonOf(e)))
  try {
    await opened.query('CREATE TABLE IF NOT EXISTS app_state (id text PRIMARY KEY, data jsonb NOT NULL)')
    return opened
  } catch (e) {
    opened.end().catch(() => {})
    throw e
  }
}

/**
 * The one pool of this process, or null when there is no database. Callers that come while it is
 * being opened wait for that same attempt. An attempt that fails is forgotten, so the failure
 * goes to everyone who waited for it and the next call starts over with a new pool and the
 * CREATE TABLE. A pool kept from a failed attempt would leave a new database without its table:
 * every later call would fail for the missing table and not for the first cause.
 */
async function getPool() {
  if (!DB_URL) return null
  if (!pool) {
    const attempt = openPool(DB_URL)
    pool = attempt
    // Registered before anyone waits for the attempt, so it is forgotten before they hear of it.
    attempt.catch(() => {
      pool = null
    })
  }
  return pool
}

/** Load the persisted state blob, or null if none yet. */
export async function loadState<T>(): Promise<T | null> {
  const p = await getPool()
  if (p) {
    const r = await p.query(longQuery('SELECT data FROM app_state WHERE id = $1'), ['platform'])
    return (r.rows[0]?.data as T) ?? null
  }
  try {
    return JSON.parse(readFileSync(DATA_FILE, 'utf8')) as T
  } catch {
    return null
  }
}

/**
 * How often the backend tries its first read of the state at boot, and the pause between two
 * tries. A serverless Postgres that is waking from suspend can refuse or outlast one connection
 * attempt; the process then exited, and on a deploy an exit at boot fails the deploy. What three
 * tries two seconds apart cover depends on how it fails: about half a minute when each connect
 * runs out of time (three connect bounds of PG_CONNECT_TIMEOUT_MS and two pauses, 34 seconds),
 * and about four seconds, the two pauses, when each is refused at once. A database that is really
 * down still ends the boot, 24 or 4 seconds later than one try did.
 */
export const BOOT_READ_ATTEMPTS = 3
export const BOOT_READ_PAUSE_MS = 2_000

/**
 * A try that took longer than this to fail is not followed by another. It is the connect bound
 * and five seconds of slack for a busy machine, so the time a try took says which kind of
 * failure it was: a refused connection, or an answer that the database is starting up, comes in
 * milliseconds, and a connect that runs out of time after PG_CONNECT_TIMEOUT_MS, while a
 * statement that is never answered takes PG_QUERY_TIMEOUT_MS at least. A database that connects
 * and then says nothing has been given its time, and no port is open meanwhile: the exit tells
 * the host so at once, where two more tries would tell it the same thing minutes later.
 *
 * What a boot that cannot read its state costs: 34 seconds when the database never connects
 * (three tries), one PG_QUERY_TIMEOUT_MS (30 seconds) when the CREATE TABLE is not answered, and
 * one PG_LONG_QUERY_TIMEOUT_MS (120 seconds) when the read is not. Tries that failed quickly
 * before such a stall come on top, with their pauses: 24 seconds for two connects that ran out
 * of time.
 */
export const BOOT_RETRY_WITHIN_MS = PG_CONNECT_TIMEOUT_MS + 5_000

/**
 * Run the first read of the state at boot, trying again when it fails quickly, as described
 * above. Each failed try but the last is logged with its reason and with what follows, and the
 * failure that ends the boot is thrown as it is. Nothing is served in between: the server does
 * not listen until this has returned. `now` is the clock the tries are timed with, in
 * milliseconds.
 */
export async function bootRead<T>(
  read: () => Promise<T>,
  opts: { attempts?: number; pauseMs?: number; log?: (line: string) => void; sleep?: (ms: number) => Promise<void>; now?: () => number } = {},
): Promise<T> {
  const attempts = opts.attempts ?? BOOT_READ_ATTEMPTS
  const pauseMs = opts.pauseMs ?? BOOT_READ_PAUSE_MS
  const log = opts.log ?? ((line: string) => console.error(line))
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const now = opts.now ?? (() => performance.now())
  for (let attempt = 1; ; attempt++) {
    const started = now()
    try {
      return await read()
    } catch (e) {
      const took = Math.round(now() - started)
      if (attempt >= attempts) throw e
      const failed = `[storage] the state could not be read at boot (try ${attempt} of ${attempts}): ${reasonOf(e)}`
      if (took > BOOT_RETRY_WITHIN_MS) {
        log(`${failed}; not trying again, because this try took ${took} ms to fail and only one that fails within ${BOOT_RETRY_WITHIN_MS} ms is repeated`)
        throw e
      }
      log(`${failed}; trying again in ${pauseMs} ms`)
      await sleep(pauseMs)
    }
  }
}

let pending: unknown = null
let timer: ReturnType<typeof setTimeout> | null = null

/** Persist the full state blob (debounced ~300ms). Callers stay synchronous. */
export function saveState(state: unknown): void {
  pending = state
  if (timer) return
  timer = setTimeout(() => {
    timer = null
    void flush()
  }, 300)
}

// Serialize flushes so two overlapping persists (e.g. a debounced flush racing the
// SIGTERM flush) never interleave writes to the same row/file. Each flush awaits the
// previous one, then persists the LATEST pending snapshot.
let flushChain: Promise<void> = Promise.resolve()

/**
 * What one flush did: the state was written, nothing was waiting to be written, or the state
 * this process holds is not in storage and why.
 */
export type FlushOutcome = { ok: true; written: boolean } | { ok: false; reason: string }

/**
 * Why the latest write of the state failed, or null when it was written or none was tried.
 * Writes run one after another on the flush chain, so "the latest" is well defined. A flush
 * that finds nothing waiting reads it: nothing waiting after a failed write means the state in
 * memory is still not in storage, which is not the same as having nothing to write.
 */
let lastWriteFailure: string | null = null

function flush(getPoolFn: () => Promise<unknown> = getPool): Promise<FlushOutcome> {
  const run = (): Promise<FlushOutcome> => doFlush(getPoolFn)
  const attempt = flushChain.then(run, run)
  flushChain = attempt.then(
    () => {},
    () => {},
  )
  return attempt
}

/**
 * Write the pending state now, in turn with any write already running, and say what happened:
 * the same flush the SIGTERM handler at the bottom of this file runs. Never rejects: a failed
 * write is logged inside it and comes back as { ok: false }. The backend entry calls it once,
 * as the last flush before an exit (http/shutdown.ts, http/guard.ts), and logs the outcome.
 * The debounced flush and this module's own handlers do not read the outcome, so they behave
 * as before.
 */
export function flushState(getPoolFn: () => Promise<unknown> = getPool): Promise<FlushOutcome> {
  return flush(getPoolFn)
}

async function doFlush(getPoolFn: () => Promise<unknown>): Promise<FlushOutcome> {
  const data = pending
  pending = null
  if (data == null) {
    if (lastWriteFailure === null) return { ok: true, written: false }
    return { ok: false, reason: `the latest write of the state failed and nothing newer was waiting: ${lastWriteFailure}` }
  }
  try {
    await writeTracked(data, getPoolFn)
    return { ok: true, written: true }
  } catch (e) {
    const reason = reasonOf(e)
    console.error('[storage] persist failed:', reason)
    return { ok: false, reason }
  }
}

/**
 * JSON text a jsonb column accepts.
 *
 * Postgres refuses two things JSON.stringify writes: the escape for U+0000, and the escape for
 * half of a surrogate pair. Both are ordinary in stored text: a request can carry either, and
 * cutting a string at a fixed length (as every bounded field here is cut) leaves half a pair
 * behind whenever the cut lands inside an emoji. The state is one document, so one such
 * character anywhere in it would fail that write and every write after it. Each is written as
 * U+FFFD, the replacement character, instead; nothing else in the text changes, and the value
 * in memory is untouched. Two keys that differ only in such a character become one key.
 *
 * JSON.stringify writes U+0000 only as its lowercase six-character escape, and writes a
 * surrogate as an escape only when it has no partner, so those two escapes are all there is to
 * find. An escaped backslash is matched first and kept, so text that merely spells out one of
 * the escapes is left alone.
 *
 * A value JSON has no text for (undefined, a function) throws, so the write fails and the row
 * already stored stays as it is, as it did when the column refused the missing text itself.
 */
export function jsonbText(value: unknown): string {
  const text: string | undefined = JSON.stringify(value)
  if (typeof text !== 'string') throw new TypeError('a value JSON has no text for cannot be written')
  if (!text.includes('\\u0000') && !text.includes('\\ud')) return text
  return text.replace(/\\(?:\\|u(?:0000|d[89a-f][0-9a-f]{2}))/g, (found) => (found === '\\\\' ? found : '\\ufffd'))
}

/**
 * Whether a jsonb column holds this text exactly as given: true unless jsonbText would replace
 * something in it (U+0000, or half of a surrogate pair). It is defined by jsonbText itself, so
 * the two cannot disagree about what is replaced. A door whose stored text is later compared
 * with the text a request sends asks this before anything is stored, because a replaced
 * character would make the stored copy differ from every later request.
 */
export function jsonbHoldsExactly(text: string): boolean {
  return JSON.parse(jsonbText(text)) === text
}

async function writeState(data: unknown, getPoolFn: () => Promise<unknown>): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const p = (await getPoolFn()) as any
  if (p) {
    await p.query(
      longQuery('INSERT INTO app_state (id, data) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET data = $2'),
      ['platform', jsonbText(data)],
    )
  } else {
    mkdirSync(DATA_DIR, { recursive: true })
    writeFileSync(DATA_FILE, JSON.stringify(data, null, 2))
  }
}

/** writeState, with its outcome kept in lastWriteFailure. Every write of the state goes through it. */
async function writeTracked(data: unknown, getPoolFn: () => Promise<unknown>): Promise<void> {
  try {
    await writeState(data, getPoolFn)
    lastWriteFailure = null
  } catch (e) {
    lastWriteFailure = reasonOf(e)
    throw e
  }
}

/** How long a save that money is waiting on may take. A stalled database is a failed save. */
const DURABLE_FLUSH_MS = 5_000

/**
 * Write the state now and say whether it was written. saveState is a debounce that logs a failure
 * and moves on, which is right for most writes and wrong for the hash of a payment about to be
 * sent: a restart inside the debounce, or one failed write, loses the hash and the next execute
 * pays again. This writes THIS snapshot rather than whatever is pending, in turn with any flush
 * already running, so a failure of an earlier flush cannot read as success here. Never throws.
 */
export async function flushStateDurably(
  state: unknown,
  getPoolFn: () => Promise<unknown> = getPool,
  waitMs: number = DURABLE_FLUSH_MS,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  // This write covers what the debounce was holding when that is this same live state.
  if (pending === state) {
    pending = null
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
  }
  const attempt = flushChain.then(() => writeTracked(state, getPoolFn))
  flushChain = attempt.catch(() => {})
  let deadline: ReturnType<typeof setTimeout> | undefined
  const gaveUp = new Promise<never>((_, reject) => {
    deadline = setTimeout(() => reject(new Error(`the save did not finish within ${waitMs} ms`)), waitMs)
  })
  try {
    await Promise.race([attempt, gaveUp])
    return { ok: true }
  } catch (e) {
    const reason = reasonOf(e)
    console.error('[storage] durable save failed:', reason)
    return { ok: false, reason }
  } finally {
    if (deadline) clearTimeout(deadline)
  }
}

// ── durable spent-payment set (x402 replay protection) ───────────────────────────
//
// x402 unlocks a resource with a real USDC tx hash exactly once. If that "already
// spent" set lives only in memory, a restart (Render cold-start / redeploy) resets
// it and a previously-used payment could be replayed. So we persist spent hashes:
// Postgres when DATABASE_URL is set, else a local JSON file alongside the state.

// Two rails share this one table, and they never collide because their keys live in
// disjoint namespaces by construction: the Arc rail writes a 66-character tx hash
// (0x + 64 hex), while the EIP-3009 rail writes a structured key that starts with its
// CAIP-2 chain id ("eip155:4663/erc20:0x.../3009/0x.../0x..."). Namespacing was chosen
// over adding a `network` column deliberately: this table gates replay protection, and a
// schema migration on it is the one failure mode we cannot accept, since a half-applied
// migration fails OPEN. See x402-3009/engine.ts paymentKey().

const SPENT_FILE = join(DATA_DIR, 'spent-payments.json')

/** Load every spent payment key (lowercase) recorded so far.
 *
 *  Rethrows on a database failure, deliberately and unlike the settlement log: this set IS
 *  the replay guard, and continuing with an empty one would let a previously redeemed
 *  payment through. Callers must treat a failure as a refusal. */
export async function loadSpentPayments(): Promise<string[]> {
  const p = await getPool()
  if (p) {
    await p.query('CREATE TABLE IF NOT EXISTS spent_payments (hash text PRIMARY KEY)')
    const r = await p.query(longQuery('SELECT hash FROM spent_payments'))
    return r.rows.map((row: { hash: string }) => row.hash)
  }
  try {
    return JSON.parse(readFileSync(SPENT_FILE, 'utf8')) as string[]
  } catch {
    return []
  }
}

/** Durably record one spent payment hash (idempotent). */
export async function persistSpentPayment(hash: string): Promise<void> {
  const h = hash.toLowerCase()
  try {
    const p = await getPool()
    if (p) {
      await p.query('CREATE TABLE IF NOT EXISTS spent_payments (hash text PRIMARY KEY)')
      await p.query('INSERT INTO spent_payments (hash) VALUES ($1) ON CONFLICT DO NOTHING', [h])
      return
    }
    let arr: string[] = []
    try {
      arr = JSON.parse(readFileSync(SPENT_FILE, 'utf8')) as string[]
    } catch {
      /* first write */
    }
    if (!arr.includes(h)) {
      arr.push(h)
      mkdirSync(DATA_DIR, { recursive: true })
      writeFileSync(SPENT_FILE, JSON.stringify(arr))
    }
  } catch (e) {
    console.error('[storage] spent-payment persist failed:', reasonOf(e))
  }
}

// ── durable Celo settlement log (x402 facilitator proof) ─────────────────────────
//
// Every settled Celo x402 call is recorded so GET /api/celo/proof can show real,
// restart-surviving traction instead of an in-memory counter that a redeploy resets.
// Same dual pattern as spent_payments: Postgres when DATABASE_URL is set, else a local
// JSON file. Append-only with a hard cap (the newest CELO_SETTLEMENTS_CAP survive), so
// the log can't grow unbounded; the proof endpoint says its totals cover this window.

export type CeloSettlementRecord = {
  /** ISO timestamp of the settlement. */
  ts: string
  /** Tool that was served (e.g. 'verify_agent'). */
  tool: string
  /** Price actually charged, in USD. */
  amountUsd: number
  /** Paying wallet (the EIP-3009 authorization's `from`), when known. */
  payer?: string
  /** On-chain settlement transaction hash, when the facilitator reports it. */
  tx?: string
  /** CAIP-2 network the payment settled on (e.g. 'eip155:42220'). */
  network: string
  /** Credits figure returned by the facilitator's settle response, when present. */
  facilitatorCredits?: number
}

const CELO_SETTLEMENTS_FILE = join(DATA_DIR, 'celo-settlements.json')
export const CELO_SETTLEMENTS_CAP = 2000

/** Load the retained Celo settlement records, oldest first. */
export async function loadCeloSettlements(): Promise<CeloSettlementRecord[]> {
  const p = await getPool()
  if (p) {
    await p.query('CREATE TABLE IF NOT EXISTS celo_settlements (id bigserial PRIMARY KEY, data jsonb NOT NULL)')
    const r = await p.query('SELECT data FROM celo_settlements ORDER BY id ASC')
    return r.rows.map((row: { data: CeloSettlementRecord }) => row.data)
  }
  try {
    return JSON.parse(readFileSync(CELO_SETTLEMENTS_FILE, 'utf8')) as CeloSettlementRecord[]
  } catch {
    return []
  }
}

/** Durably record one settled Celo call, trimming past the cap. Never throws: the
 *  settlement already happened at the facilitator, so a logging hiccup must not turn
 *  a paid, served call into an error for the buyer. The row is written as jsonbText: its
 *  `payer` is the `from` the buyer's payment named and its `tx` is the facilitator's word,
 *  neither held to a shape here. `getPoolFn` is injectable only so that write can be tested. */
export async function persistCeloSettlement(rec: CeloSettlementRecord, getPoolFn: () => Promise<unknown> = getPool): Promise<void> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const p = (await getPoolFn()) as any
    if (p) {
      await p.query('CREATE TABLE IF NOT EXISTS celo_settlements (id bigserial PRIMARY KEY, data jsonb NOT NULL)')
      await p.query('INSERT INTO celo_settlements (data) VALUES ($1)', [jsonbText(rec)])
      await p.query(
        'DELETE FROM celo_settlements WHERE id NOT IN (SELECT id FROM celo_settlements ORDER BY id DESC LIMIT $1)',
        [CELO_SETTLEMENTS_CAP],
      )
      return
    }
    let arr: CeloSettlementRecord[] = []
    try {
      arr = JSON.parse(readFileSync(CELO_SETTLEMENTS_FILE, 'utf8')) as CeloSettlementRecord[]
    } catch {
      /* first write */
    }
    arr.push(rec)
    if (arr.length > CELO_SETTLEMENTS_CAP) arr = arr.slice(-CELO_SETTLEMENTS_CAP)
    mkdirSync(DATA_DIR, { recursive: true })
    writeFileSync(CELO_SETTLEMENTS_FILE, JSON.stringify(arr))
  } catch (e) {
    console.error('[storage] celo settlement persist failed:', reasonOf(e))
  }
}

/**
 * One settlement on the self-facilitated EIP-3009 rail (see x402-3009/).
 *
 * A separate type from CeloSettlementRecord on purpose, because the two record different
 * KINDS of evidence. The Celo record is a facilitator receipt: its distinguishing field
 * is `facilitatorCredits`, a third party's assertion that the money moved. This one is a
 * CHAIN receipt: we broadcast the transfer ourselves, so we hold the tx, the block, the
 * gas and the matching Transfer log. Merging them into one union would leave every field
 * optional and let a weaker provenance be displayed as if it were a stronger one.
 */
export type X402SettlementRecord = {
  ts: string
  /** 'settled' = receipt status success AND a matching Transfer log. 'reverted' = mined
   *  and failed. 'ambiguous' = signed and written down before the send, with no receipt yet on
   *  any RPC. 'dropped' = it went nowhere and never will: a node refused it and no RPC has it, or
   *  its signer nonce was used by another transaction and no RPC has it. Only 'settled' is
   *  revenue, the others are shown rather than hidden, and only a mined row costs gas. An
   *  ambiguous row is updated in place when its answer turns up (see resolveX402Settlement), and
   *  `reconciledAt` says it happened that way. */
  outcome: 'settled' | 'reverted' | 'ambiguous' | 'dropped'
  tool: string
  resource: string
  /** CAIP-2 network the payment settled on. */
  network: string
  /** The ERC-20 that actually moved. Mandatory here: without it a proof page cannot say
   *  WHAT was paid, which is the gap in the Celo record. */
  asset: string
  assetSymbol: string
  assetDecimals: number
  /** Base units, exactly as the Transfer log reported them. */
  value: string
  amountUsd: number
  baseUsd: number
  feeUsd: number
  payer: string
  payTo: string
  /** The EIP-3009 nonce. A retry of the same authorization finds its earlier broadcast by this
   *  (with the payer, asset and network), and the row's `tx` is what gets re-read. */
  authNonce: string
  tx?: string
  blockNumber?: string
  explorerUrl?: string
  /** What the settlement cost US, in native units only. This chain has no price feed we
   *  verify, so a USD gas figure would be a fabricated number. */
  gasUsed?: string
  gasWei?: string
  /** Present when we facilitated for a third-party payTo rather than for ourselves. */
  facilitatedFor?: string
  /** When an ambiguous row was resolved from a receipt read later. `ts` stays the broadcast's
   *  time, so the gas lands on the day it was spent. */
  reconciledAt?: string
  /** A hash of the paid request (tool and input), taken at broadcast. The signature that
   *  authenticates a retry is public calldata, so it proves nothing about who is retrying; a
   *  retry is served only for this same request. Never published. A row without it (written
   *  before this field existed) cannot be redeemed. */
  requestHash?: string
  /** When a serve attempt claimed the one call this settlement pays for. A claim can be given
   *  back (the tool failed, the response never reached the socket) and goes stale if the
   *  process died holding it, so it is not the record of a call being served: `servedAt` is. */
  redeemedAt?: string
  /** When the paid call's response was written out. Only this ends the buyer's claim. */
  servedAt?: string
  /** The signer and its nonce, as signed. Once that nonce is used and no RPC has this hash, the
   *  transaction can never land (see canNeverLand). Absent on rows from before the row was written
   *  ahead of the send, which then stay ambiguous until a receipt or the authorization's expiry. */
  signer?: string
  signerNonce?: number
}

const X402_SETTLEMENTS_FILE = join(DATA_DIR, 'x402-settlements.json')
export const X402_SETTLEMENTS_CAP = 2000

/** What a receipt read later adds to an ambiguous row. */
export type X402SettlementResolution = Pick<X402SettlementRecord, 'outcome' | 'reconciledAt'> &
  Partial<Pick<X402SettlementRecord, 'blockNumber' | 'gasUsed' | 'gasWei' | 'redeemedAt' | 'servedAt'>>

/** A conditional update of the log. `updated: false` means no row was in the state the update
 *  asks for; `ok: false` means the log could not be written, so nothing is known to have changed. */
export type X402SettlementUpdate = { ok: true; updated: boolean } | { ok: false; reason: string }

const SAME_TX = "lower(data->>'tx') = $1"
const AMBIGUOUS_ROW = (r: X402SettlementRecord) => r.outcome === 'ambiguous'
const UNSERVED_ROW = (r: X402SettlementRecord) => r.outcome === 'settled' && !r.servedAt

/** Apply a patch to the rows carrying `tx` that `when` admits. Exported for its tests. */
export function patchX402Rows(
  rows: X402SettlementRecord[],
  tx: string,
  patch: Partial<X402SettlementRecord>,
  when: (r: X402SettlementRecord) => boolean,
): boolean {
  let touched = false
  for (const r of rows) {
    if (r.tx?.toLowerCase() === tx && when(r)) {
      Object.assign(r, patch)
      touched = true
    }
  }
  return touched
}

async function updateX402Rows(
  tx: string,
  patch: Partial<X402SettlementRecord>,
  guardSql: string,
  when: (r: X402SettlementRecord) => boolean,
  getPoolFn: () => Promise<unknown>,
  guardParams: unknown[] = [],
): Promise<X402SettlementUpdate> {
  const hash = tx.toLowerCase()
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const p = (await getPoolFn()) as any
    if (p) {
      await p.query('CREATE TABLE IF NOT EXISTS x402_settlements (id bigserial PRIMARY KEY, data jsonb NOT NULL)')
      // jsonbText, as the insert is: every write of this table is text the column accepts.
      const r = await p.query(`UPDATE x402_settlements SET data = data || $2::jsonb WHERE ${SAME_TX} AND ${guardSql}`, [hash, jsonbText(patch), ...guardParams])
      return { ok: true, updated: Number(r.rowCount ?? 0) > 0 }
    }
    let rows: X402SettlementRecord[]
    try {
      rows = JSON.parse(readFileSync(X402_SETTLEMENTS_FILE, 'utf8')) as X402SettlementRecord[]
    } catch (e) {
      if ((e as NodeJS.ErrnoException)?.code === 'ENOENT') return { ok: true, updated: false }
      throw e
    }
    const updated = patchX402Rows(rows, hash, patch, when)
    if (updated) writeFileSync(X402_SETTLEMENTS_FILE, JSON.stringify(rows))
    return { ok: true, updated }
  } catch (e) {
    const reason = reasonOf(e)
    console.error('[storage] x402 settlement update failed:', reason)
    return { ok: false, reason }
  }
}

/**
 * Resolve an ambiguous row from a receipt read later, keyed by the transaction hash the way
 * updateGatewaySettlement is keyed by nonce and payer. Only a row still ambiguous is touched, so a
 * settled or reverted row cannot be rewritten, and two readers racing each other cannot do
 * anything the first one did not. Never throws.
 */
export function resolveX402Settlement(
  tx: string,
  resolution: X402SettlementResolution,
  getPoolFn: () => Promise<unknown> = getPool,
): Promise<X402SettlementUpdate> {
  return updateX402Rows(tx, resolution, "data->>'outcome' = 'ambiguous'", AMBIGUOUS_ROW, getPoolFn)
}

/**
 * Claim the one call a settlement pays for. Reports `updated: true` to exactly one caller: the
 * WHERE clause is the claim, so two retries of the same authorization cannot both be served,
 * however many processes they reach. A claim older than `staleBefore` with no `servedAt` was
 * left by a process that died holding it, so it can be taken again. `servedAt` is for a caller
 * with nothing to serve after the claim. Never throws.
 */
export function redeemX402Settlement(
  tx: string,
  at: string,
  opts: { staleBefore: string; servedAt?: string },
  getPoolFn: () => Promise<unknown> = getPool,
): Promise<X402SettlementUpdate> {
  return updateX402Rows(
    tx,
    { redeemedAt: at, ...(opts.servedAt ? { servedAt: opts.servedAt } : {}) },
    "data->>'outcome' = 'settled' AND NOT data ? 'servedAt' AND (NOT data ? 'redeemedAt' OR data->>'redeemedAt' < $3)",
    (r) => UNSERVED_ROW(r) && (!r.redeemedAt || r.redeemedAt < opts.staleBefore),
    getPoolFn,
    [opts.staleBefore],
  )
}

/**
 * Record that the paid call's response was written out. This is what ends the claim, and only the
 * claim that served it can: an attempt that outlived its lease cannot end a newer one's. Never throws.
 */
export function markX402SettlementServed(tx: string, at: string, claimedAt: string, getPoolFn: () => Promise<unknown> = getPool): Promise<X402SettlementUpdate> {
  return updateX402Rows(
    tx,
    { servedAt: at },
    "data->>'outcome' = 'settled' AND NOT data ? 'servedAt' AND data->>'redeemedAt' = $3",
    (r) => UNSERVED_ROW(r) && r.redeemedAt === claimedAt,
    getPoolFn,
    [claimedAt],
  )
}

/**
 * Give a claim back: the tool failed, or the response never reached the socket, so the buyer
 * has paid and has nothing. Only this claim is released, so a late release cannot free a newer
 * attempt's claim. Never throws.
 */
export async function releaseX402SettlementClaim(tx: string, claimedAt: string, getPoolFn: () => Promise<unknown> = getPool): Promise<X402SettlementUpdate> {
  const hash = tx.toLowerCase()
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const p = (await getPoolFn()) as any
    if (p) {
      await p.query('CREATE TABLE IF NOT EXISTS x402_settlements (id bigserial PRIMARY KEY, data jsonb NOT NULL)')
      const r = await p.query(
        `UPDATE x402_settlements SET data = data - 'redeemedAt' WHERE ${SAME_TX} AND data->>'outcome' = 'settled' AND NOT data ? 'servedAt' AND data->>'redeemedAt' = $2`,
        [hash, claimedAt],
      )
      return { ok: true, updated: Number(r.rowCount ?? 0) > 0 }
    }
    let rows: X402SettlementRecord[]
    try {
      rows = JSON.parse(readFileSync(X402_SETTLEMENTS_FILE, 'utf8')) as X402SettlementRecord[]
    } catch (e) {
      if ((e as NodeJS.ErrnoException)?.code === 'ENOENT') return { ok: true, updated: false }
      throw e
    }
    let updated = false
    for (const r of rows) {
      if (r.tx?.toLowerCase() === hash && UNSERVED_ROW(r) && r.redeemedAt === claimedAt) {
        delete r.redeemedAt
        updated = true
      }
    }
    if (updated) writeFileSync(X402_SETTLEMENTS_FILE, JSON.stringify(rows))
    return { ok: true, updated }
  } catch (e) {
    const reason = reasonOf(e)
    console.error('[storage] x402 settlement release failed:', reason)
    return { ok: false, reason }
  }
}

/**
 * The x402-3009 settlement log, with "empty" and "unreadable" told apart.
 *
 * The EVM twin of `loadStellarSettlementsResult`, and it exists for the same reason: the
 * daily gas budget in x402-3009/engine.ts is a guard on money we spend, and a guard that
 * cannot read its own ledger must stop rather than assume zero. `loadX402Settlements`
 * below returns `[]` on a read error, which a budget can only read as "nothing spent
 * today", so an unreachable Postgres turned the gas ceiling off completely. That is the
 * same fail-open the Stellar rail fixed; this is the fix arriving on this side.
 *
 * A missing FILE is genuinely empty: that is a first run, not a failure.
 *
 * `getPool` is injectable only so the failure branch can be tested against the real
 * function rather than a reimplementation of it.
 */
export type X402SettlementsRead =
  | { ok: true; rows: X402SettlementRecord[] }
  | { ok: false; reason: string }

export async function loadX402SettlementsResult(
  getPoolFn: () => Promise<unknown> = getPool,
): Promise<X402SettlementsRead> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const p = (await getPoolFn()) as any
    if (p) {
      await p.query('CREATE TABLE IF NOT EXISTS x402_settlements (id bigserial PRIMARY KEY, data jsonb NOT NULL)')
      const r = await p.query('SELECT data FROM x402_settlements ORDER BY id ASC')
      return { ok: true, rows: r.rows.map((row: { data: X402SettlementRecord }) => row.data) }
    }
  } catch (e) {
    const reason = reasonOf(e)
    console.error('[storage] x402 settlement read failed:', reason)
    return { ok: false, reason }
  }
  try {
    return { ok: true, rows: JSON.parse(readFileSync(X402_SETTLEMENTS_FILE, 'utf8')) as X402SettlementRecord[] }
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === 'ENOENT') return { ok: true, rows: [] }
    const reason = reasonOf(e)
    console.error('[storage] x402 settlement file unreadable:', reason)
    return { ok: false, reason }
  }
}

/** Load the retained x402-3009 settlement records, oldest first.
 *
 *  Never throws, and never says why. This is the REPORTING loader: a database hiccup must
 *  cost a proof page its history, not the service its life. Do NOT use it to feed a spend
 *  guard, because an unreadable log is indistinguishable here from an empty one. Use
 *  `loadX402SettlementsResult` for that. */
export async function loadX402Settlements(): Promise<X402SettlementRecord[]> {
  try {
    const p = await getPool()
    if (p) {
      await p.query('CREATE TABLE IF NOT EXISTS x402_settlements (id bigserial PRIMARY KEY, data jsonb NOT NULL)')
      const r = await p.query('SELECT data FROM x402_settlements ORDER BY id ASC')
      return r.rows.map((row: { data: X402SettlementRecord }) => row.data)
    }
  } catch (e) {
    console.error('[storage] x402 settlement read failed:', reasonOf(e))
    return []
  }
  try {
    return JSON.parse(readFileSync(X402_SETTLEMENTS_FILE, 'utf8')) as X402SettlementRecord[]
  } catch {
    return []
  }
}

/** Durably record one settlement attempt, trimming past the cap. Never throws, and reports a
 *  failure instead: the engine writes this row before it sends the transaction, and if the row was
 *  not written it does not send. `ok: true` means the row is there, whatever became of the trim.
 *  The row is written as jsonbText, as every write of this table is. Its `resource` is the text a
 *  /api/facilitator/settle request named: that door refuses text the column could not keep as
 *  sent (jsonbHoldsExactly), because a /settle sent again is held to this stored copy. */
export async function persistX402Settlement(
  rec: X402SettlementRecord,
  getPoolFn: () => Promise<unknown> = getPool,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const p = (await getPoolFn()) as any
    if (p) {
      await p.query('CREATE TABLE IF NOT EXISTS x402_settlements (id bigserial PRIMARY KEY, data jsonb NOT NULL)')
      await p.query('INSERT INTO x402_settlements (data) VALUES ($1)', [jsonbText(rec)])
      // The row exists from here on. A trim that fails is only a table a little over its cap, and
      // the next write trims it. Reporting it as a failed write would tell the engine this row is
      // missing and have it refuse a good payment or write the row twice.
      try {
        await p.query(
          'DELETE FROM x402_settlements WHERE id NOT IN (SELECT id FROM x402_settlements ORDER BY id DESC LIMIT $1)',
          [X402_SETTLEMENTS_CAP],
        )
      } catch (e) {
        console.error('[storage] x402 settlement trim failed, the row was written:', reasonOf(e))
      }
      return { ok: true }
    }
    let arr: X402SettlementRecord[] = []
    try {
      arr = JSON.parse(readFileSync(X402_SETTLEMENTS_FILE, 'utf8')) as X402SettlementRecord[]
    } catch {
      /* first write */
    }
    arr.push(rec)
    if (arr.length > X402_SETTLEMENTS_CAP) arr = arr.slice(-X402_SETTLEMENTS_CAP)
    mkdirSync(DATA_DIR, { recursive: true })
    writeFileSync(X402_SETTLEMENTS_FILE, JSON.stringify(arr))
    return { ok: true }
  } catch (e) {
    const reason = reasonOf(e)
    console.error('[storage] x402 settlement persist failed:', reason)
    return { ok: false, reason }
  }
}

/**
 * One settlement on the Stellar rail (see x402-stellar/).
 *
 * A THIRD record type, and the reason is the same reason the first two are separate: they
 * record different kinds of evidence, and a union with everything optional would let the
 * weakest provenance render as if it were the strongest.
 *
 *   CeloSettlementRecord    a facilitator receipt. A third party asserts the money moved.
 *   X402SettlementRecord    a chain receipt. We broadcast it, so we hold the log ourselves.
 *   StellarSettlementRecord someone broadcast it, and we read the ledger to confirm.
 *
 * The third is genuinely its own thing. On this rail the broadcaster may be us or it may be
 * OpenZeppelin Channels, and the record says which. What does NOT vary is who decided it
 * settled: `confirmedBy` is always our own read of the transfer event, never the
 * broadcaster's word. That is the field a proof page should show, because it is the one
 * that makes "settled" mean something when a third party moved the money.
 */
export type StellarSettlementRecord = {
  ts: string
  /** 'settled' = we found the transfer event ourselves. 'reverted' = it landed and failed.
   *  'ambiguous' = broadcast but not in the ledger inside the window, which may still land
   *  and so is neither a sale nor a refusal. Only 'settled' is a sale. */
  outcome: 'settled' | 'reverted' | 'ambiguous'
  tool: string
  resource: string
  /** CAIP-2, so stellar:testnet and stellar:pubnet can never be summed into one figure. */
  network: string
  /** The SEP-41 contract that actually moved. A C... StrKey, never a 0x address. */
  asset: string
  assetSymbol: string
  /** 7 on Stellar, not the 6 every EVM USDC uses. Recorded per row so a decimals change
   *  cannot silently reprice history. */
  assetDecimals: number
  /** Base units, exactly as the transfer event reported them. */
  value: string
  amountUsd: number
  baseUsd: number
  payer: string
  payTo: string
  tx?: string
  /** Ledger sequence, the Stellar analogue of a block number. */
  ledger?: number
  explorerUrl?: string
  /** Who assembled the transaction and paid the network fee. 'buyer' means it arrived
   *  already made, which is the vault path: the agent broadcast it and paid for it. */
  broadcaster: 'self' | 'oz' | 'buyer'
  /** Always our own ledger read. Present as a field rather than assumed, so a future path
   *  that trusted a facilitator's word would have to write something else here and would
   *  be visible on the proof page for doing it. */
  confirmedBy: 'soroban-rpc'
  /** The MAXIMUM FEE WE BID, in stroops: the assembled envelope's own fee, and what the
   *  daily budget reserves against. It is deliberately not what we paid. Stellar runs an
   *  auction and charges the clearing fee, so the bid is a ceiling we offer rather than a
   *  price: our first pubnet sale bid 34035 and was charged 23479. Reserving against the
   *  bid is the conservative direction, because it is the most a settlement could cost.
   *  Stroops and not USD, because a row is a record of what happened and the USD value of
   *  an XLM fee keeps changing after the row is written. It IS priceable: the XLM/USDC
   *  order book is on the ledger we settle on. Pricing belongs to whoever reads the row,
   *  at the time they read it, not baked in here. */
  feeStroops?: string
  /** What the LEDGER actually charged, in stroops, read from the transaction result by our
   *  own confirmation. Present only on rows whose confirmation could read it, which is why
   *  it is optional rather than defaulted: rows written before this field existed carry the
   *  bid alone, and a zero here would be a claim about the ledger we cannot make. */
  feeChargedStroops?: string
  /** Present when we broadcast for a third-party payTo rather than for ourselves. */
  facilitatedFor?: string
  /** Whose sale this was: ours, or one our facilitator moved to another payTo. Written by the
   *  facilitator since 2026-12-24. A row without it is read by x402-stellar/accounting.ts
   *  (facilitated when `facilitatedFor` is set, an own sale otherwise), so no old row needs
   *  rewriting. */
  kind?: 'own-sale' | 'facilitated'
  /** The name a seller kit gave itself on the settle request (a request header), for example
   *  a package name and version. Self-reported, so it is a label and never evidence. */
  kit?: string
}

const STELLAR_SETTLEMENTS_FILE = join(DATA_DIR, 'stellar-settlements.json')
/** How many settlement rows the log keeps, apart from the ones STELLAR_UNSEEN_CAP counts. */
export const STELLAR_SETTLEMENTS_CAP = 2000
/**
 * How many rows the log keeps beside those for a payment a buyer named and we could not see in
 * the ledger (outcome 'ambiguous', broadcaster 'buyer'). Such a row holds the hash and the payer
 * as sent, so it is counted on its own: it never takes the place of a settlement, nor of a row
 * whose fee the daily budget adds up (feeSpentOnDay in x402-stellar/settle.ts). 500 is twenty
 * times the 25 rows the proof lists, and it keeps a full read of the log at 2,500 rows.
 */
export const STELLAR_UNSEEN_CAP = 500
const isUnseenStellarRow = (r: StellarSettlementRecord) => r.outcome === 'ambiguous' && r.broadcaster === 'buyer'

/**
 * The rows a log of two lists keeps: the newest `apartCap` of the rows `apart` names, and the
 * newest `cap` of the others. Neither list can shorten the other, and the order does not change.
 */
function newestOfEach<T>(rows: T[], apart: (r: T) => boolean, apartCap: number, cap: number): T[] {
  const kept = { apart: 0, rest: 0 }
  const keep = new Array<boolean>(rows.length)
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    keep[i] = apart(rows[i]) ? (kept.apart += 1) <= apartCap : (kept.rest += 1) <= cap
  }
  return rows.filter((_, i) => keep[i])
}

/**
 * The settlement log, with "empty" and "unreadable" told apart.
 *
 * They used to be the same value, and that was a real fail-open. `feeSpentOnDay` in
 * x402-stellar/settle.ts guards the daily fee budget and documents itself as fail-closed:
 * an unreadable log means we do not know what we have spent, so stop broadcasting. It
 * implemented that by catching a throw. Nothing ever threw, because this function caught
 * its own read error and returned `[]`, which the caller could only read as "nothing spent
 * today". An unreachable Postgres therefore turned the fee ceiling off completely.
 *
 * A missing FILE is still genuinely empty: that is a first run, not a failure. A file that
 * exists and will not parse is unreadable, and says so.
 */
export type StellarSettlementsRead =
  | { ok: true; rows: StellarSettlementRecord[] }
  | { ok: false; reason: string }

/**
 * `getPool` is injectable ONLY so the failure branch below can be tested against the real
 * function rather than a reimplementation of it. Without a seam here the only way to
 * exercise "the database is unreachable" is to have a database that is unreachable, and a
 * guard that spends real money should not be covered by a test nobody runs.
 *
 * The seam is external I/O, not logic: everything that decides `ok` stays under test.
 */
export async function loadStellarSettlementsResult(
  getPoolFn: () => Promise<unknown> = getPool,
): Promise<StellarSettlementsRead> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const p = (await getPoolFn()) as any
    if (p) {
      await p.query('CREATE TABLE IF NOT EXISTS stellar_settlements (id bigserial PRIMARY KEY, data jsonb NOT NULL)')
      const r = await p.query('SELECT data FROM stellar_settlements ORDER BY id ASC')
      return { ok: true, rows: r.rows.map((row: { data: StellarSettlementRecord }) => row.data) }
    }
  } catch (e) {
    const reason = reasonOf(e)
    console.error('[storage] stellar settlement read failed:', reason)
    return { ok: false, reason }
  }
  try {
    return { ok: true, rows: JSON.parse(readFileSync(STELLAR_SETTLEMENTS_FILE, 'utf8')) as StellarSettlementRecord[] }
  } catch (e) {
    // ENOENT is a first run and is genuinely empty. Anything else is a file we cannot read.
    if ((e as NodeJS.ErrnoException)?.code === 'ENOENT') return { ok: true, rows: [] }
    const reason = reasonOf(e)
    console.error('[storage] stellar settlement file unreadable:', reason)
    return { ok: false, reason }
  }
}

/** Load the retained Stellar settlement records, oldest first. Never throws, for the same
 *  reason loadX402Settlements does not: this is read on the settlement path, and an
 *  exception there is an unhandled rejection that takes the process down.
 *
 *  Lenient by design: an unreadable log reads as empty here. That is correct for display
 *  surfaces such as /api/x402/stellar/proof, where showing nothing beats a 500. It is NOT
 *  correct for a spending guard, and any caller deciding whether to spend money must use
 *  `loadStellarSettlementsResult` instead. */
export async function loadStellarSettlements(): Promise<StellarSettlementRecord[]> {
  const r = await loadStellarSettlementsResult()
  return r.ok ? r.rows : []
}

/** Durably record one settlement attempt, trimming past the caps. Never throws: by the time
 *  we get here the money has already moved, so a logging hiccup must not turn a paid call
 *  into an error for the buyer. The row is written as jsonbText: its `resource` is whatever a
 *  facilitator settle request named, any text at all, and a row that is not written is a fee
 *  the daily budget never sees. The log is trimmed as two lists that share a table, the rows
 *  STELLAR_UNSEEN_CAP counts and all others, and both paths below keep the same rows. The seams
 *  are injectable only so the write and the trim can be tested. */
export async function persistStellarSettlement(
  rec: StellarSettlementRecord,
  getPoolFn: () => Promise<unknown> = getPool,
  file: string = STELLAR_SETTLEMENTS_FILE,
): Promise<void> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const p = (await getPoolFn()) as any
    if (p) {
      await p.query('CREATE TABLE IF NOT EXISTS stellar_settlements (id bigserial PRIMARY KEY, data jsonb NOT NULL)')
      await p.query('INSERT INTO stellar_settlements (data) VALUES ($1)', [jsonbText(rec)])
      await p.query(
        "DELETE FROM stellar_settlements WHERE (data->>'outcome' = 'ambiguous' AND data->>'broadcaster' = 'buyer') IS NOT TRUE AND id NOT IN (SELECT id FROM stellar_settlements WHERE (data->>'outcome' = 'ambiguous' AND data->>'broadcaster' = 'buyer') IS NOT TRUE ORDER BY id DESC LIMIT $1)",
        [STELLAR_SETTLEMENTS_CAP],
      )
      await p.query(
        "DELETE FROM stellar_settlements WHERE data->>'outcome' = 'ambiguous' AND data->>'broadcaster' = 'buyer' AND id NOT IN (SELECT id FROM stellar_settlements WHERE data->>'outcome' = 'ambiguous' AND data->>'broadcaster' = 'buyer' ORDER BY id DESC LIMIT $1)",
        [STELLAR_UNSEEN_CAP],
      )
      return
    }
    let arr: StellarSettlementRecord[] = []
    try {
      arr = JSON.parse(readFileSync(file, 'utf8')) as StellarSettlementRecord[]
    } catch {
      /* first write */
    }
    arr.push(rec)
    arr = newestOfEach(arr, isUnseenStellarRow, STELLAR_UNSEEN_CAP, STELLAR_SETTLEMENTS_CAP)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify(arr))
  } catch (e) {
    console.error('[storage] stellar settlement persist failed:', reasonOf(e))
  }
}

// ── Algorand settlements ─────────────────────────────────────────────────────────────

/** One Algorand x402 settlement attempt. The sibling of StellarSettlementRecord with the
 *  fields that chain actually has: rounds instead of ledgers, an ASA id instead of a
 *  contract address, and a facilitator instead of a broadcaster, because on this rail we
 *  never broadcast - GoPlausible signs the fee payer and submits, and `confirmedBy`
 *  records whether WE read the transfer back before counting it. */
export type AlgorandSettlementRecord = {
  ts: string
  /** 'settled' = our indexer read found the matching transfer. 'ambiguous' = the
   *  facilitator reported submission but we could not read it back inside the window. */
  outcome: 'settled' | 'ambiguous'
  tool: string
  resource: string
  /** Registry CAIP-2 id, so mainnet and testnet can never be summed into one figure. */
  network: string
  /** ASA id as a decimal string, never a 0x address. */
  asset: string
  assetSymbol: string
  /** 6 for Algorand USDC. Recorded per row so a decimals change cannot reprice history. */
  assetDecimals: number
  value: string
  amountUsd: number
  baseUsd: number
  payer: string
  payTo: string
  tx?: string
  /** Confirmed round, the Algorand analogue of a block number. */
  round?: number
  explorerUrl?: string
  /** The facilitator URL that settled the group. */
  facilitator: string
  /** 'algod-indexer' = our own read. 'none' = recorded without confirmation (ambiguous
   *  rows only); a settled row must never carry it. */
  confirmedBy: 'algod-indexer' | 'none'
}

const ALGORAND_SETTLEMENTS_FILE = join(DATA_DIR, 'algorand-settlements.json')
export const ALGORAND_SETTLEMENTS_CAP = 2000

export type AlgorandSettlementsResult =
  | { ok: true; rows: AlgorandSettlementRecord[] }
  | { ok: false; reason: string }

/** Fail-closed loader for the replay guard: an unreadable log must stop a serving, not
 *  read as empty and give one away. */
export async function loadAlgorandSettlementsResult(): Promise<AlgorandSettlementsResult> {
  try {
    const p = await getPool()
    if (p) {
      await p.query('CREATE TABLE IF NOT EXISTS algorand_settlements (id bigserial PRIMARY KEY, data jsonb NOT NULL)')
      const r = await p.query('SELECT data FROM algorand_settlements ORDER BY id ASC')
      return { ok: true, rows: r.rows.map((row: { data: AlgorandSettlementRecord }) => row.data) }
    }
    if (!existsSync(ALGORAND_SETTLEMENTS_FILE)) return { ok: true, rows: [] }
    return { ok: true, rows: JSON.parse(readFileSync(ALGORAND_SETTLEMENTS_FILE, 'utf8')) as AlgorandSettlementRecord[] }
  } catch (e) {
    return { ok: false, reason: reasonOf(e) }
  }
}

/** Lenient loader for display surfaces (the proof route): an unreadable log reads as
 *  empty there, where showing nothing beats a 500. Spending decisions must use
 *  loadAlgorandSettlementsResult instead. */
export async function loadAlgorandSettlements(): Promise<AlgorandSettlementRecord[]> {
  const r = await loadAlgorandSettlementsResult()
  return r.ok ? r.rows : []
}

/** Durably record one settlement attempt, trimming past the cap. Never throws: by the
 *  time we get here the money has already moved. */
export async function persistAlgorandSettlement(rec: AlgorandSettlementRecord): Promise<void> {
  try {
    const p = await getPool()
    if (p) {
      await p.query('CREATE TABLE IF NOT EXISTS algorand_settlements (id bigserial PRIMARY KEY, data jsonb NOT NULL)')
      await p.query('INSERT INTO algorand_settlements (data) VALUES ($1)', [jsonbText(rec)])
      await p.query(
        'DELETE FROM algorand_settlements WHERE id NOT IN (SELECT id FROM algorand_settlements ORDER BY id DESC LIMIT $1)',
        [ALGORAND_SETTLEMENTS_CAP],
      )
      return
    }
    let arr: AlgorandSettlementRecord[] = []
    try {
      arr = JSON.parse(readFileSync(ALGORAND_SETTLEMENTS_FILE, 'utf8')) as AlgorandSettlementRecord[]
    } catch {
      /* first write */
    }
    arr.push(rec)
    if (arr.length > ALGORAND_SETTLEMENTS_CAP) arr = arr.slice(-ALGORAND_SETTLEMENTS_CAP)
    mkdirSync(DATA_DIR, { recursive: true })
    writeFileSync(ALGORAND_SETTLEMENTS_FILE, JSON.stringify(arr))
  } catch (e) {
    console.error('[storage] algorand settlement persist failed:', reasonOf(e))
  }
}

/**
 * Native-unit gas spent on a given UTC day across every settlement attempt, on ONE network
 * when `network` is given.
 *
 * The settlement log IS the gas ledger: no second table, and the daily budget the rail
 * enforces is therefore auditable from the same rows a reviewer can already see.
 *
 * Per network because native units are not one currency: wei of ether on Base and wei of
 * USDC on Arc used to be added into a single total, so a day of Arc settlements would have
 * spent Base's ETH budget and the other way round. Without `network` the old all-rows total
 * is kept for callers that only want a count of activity.
 *
 * Fail-closed: an unreadable log returns GAS_BUDGET_UNKNOWN rather than zero, so the rail
 * stops broadcasting instead of spending against a ceiling it cannot measure.
 */
export const GAS_BUDGET_UNKNOWN = BigInt(Number.MAX_SAFE_INTEGER)

export async function gasSpentOnDay(
  dayIso: string,
  load: () => Promise<X402SettlementsRead> = loadX402SettlementsResult,
  network?: string,
): Promise<bigint> {
  let read: X402SettlementsRead
  try {
    read = await load()
  } catch (e) {
    // The loader is documented not to throw, but a guard that spends money may not rely on
    // a docstring. If it ever does, that is still "we cannot read the log".
    console.error('[storage] gas log read threw; treating the daily budget as spent:', reasonOf(e))
    return GAS_BUDGET_UNKNOWN
  }
  if (!read.ok) {
    console.error('[storage] could not read the gas log; treating the daily budget as spent:', read.reason)
    return GAS_BUDGET_UNKNOWN
  }
  let total = 0n
  for (const r of read.rows) {
    if (!r.gasWei || !r.ts.startsWith(dayIso)) continue
    if (network && r.network !== network) continue
    try {
      total += BigInt(r.gasWei)
    } catch {
      /* a malformed row must not break the budget read */
    }
  }
  return total
}

/**
 * One settlement on the Circle Gateway batched rail (see x402-gateway/).
 *
 * A fourth record type rather than a reuse of X402SettlementRecord, for the reason that
 * type gives: the two record different KINDS of evidence. That one is a chain receipt we
 * produced by broadcasting. This one is a facilitator credit read back from Gateway's own
 * transfers API: the buyer's funds were locked inside the GatewayWallet and the seller's
 * pending balance was credited, and the on-chain batch that applies the net position
 * lands LATER, once, for many payments at a time. So a row here has two moments, the
 * credit (always, or it is not a row) and the batch (eventually, with a hash), and the
 * outcome vocabulary names both instead of collapsing them into "settled".
 */
export type GatewaySettlementRecord = {
  ts: string
  /** 'credited'    = Gateway's transfers API returned a transfer for this authorization,
   *                  to our payTo, for the price, from the payer: the seller balance holds
   *                  it, the on-chain batch has not landed yet.
   *  'completed'   = the same row after the batch landed; `tx` is the batch transaction.
   *  'failed'      = Gateway reported the transfer failed after crediting it.
   *  'unconfirmed' = settle answered success but no transfer could be read back inside
   *                  the window, or the settle call got no usable answer. NOT served, not
   *                  revenue, shown rather than hidden. */
  outcome: 'credited' | 'completed' | 'failed' | 'unconfirmed'
  tool: string
  resource: string
  /** CAIP-2 network the payment settles on. */
  network: string
  asset: string
  assetSymbol: string
  assetDecimals: number
  /** Base units, exactly as Gateway's transfer record reported them. */
  value: string
  amountUsd: number
  payer: string
  payTo: string
  /** The EIP-3009 nonce: the key the transfer is read back by, and the key a later
   *  refresh uses to learn the batch hash. */
  authNonce: string
  /** Gateway's transfer id, from the settle response or the read-back. */
  transferId?: string
  /** Gateway's own status word at the time of the last read (received, batched,
   *  confirmed, completed, failed). Kept verbatim so a reader can compare it to ours. */
  gatewayStatus?: string
  /** The on-chain batch transaction, present once Gateway reports it. One hash covers
   *  many payments, so the same value legitimately appears on several rows. */
  tx?: string
  explorerUrl?: string
  /** Always Gateway's transfers API. Present as a field so a future path that trusted the
   *  settle response alone would have to write something else here and be visible. */
  confirmedBy: 'gateway-transfers-api'
  facilitator: string
}

const GATEWAY_SETTLEMENTS_FILE = join(DATA_DIR, 'gateway-settlements.json')
/** How many rows Gateway answered for (credited, completed or failed) the log keeps. */
export const GATEWAY_SETTLEMENTS_CAP = 2000
/**
 * How many 'unconfirmed' rows the log keeps beside those. An unconfirmed row records an attempt
 * nobody confirmed: the settle call got no usable answer, or it answered and no transfer could be
 * read back. It carries the payer and nonce of the document as sent, so it is counted on its own
 * and never takes the place of a row Gateway answered for. 500 is ten times the 50 rows the proof
 * lists, so an attempt stays on record long after it has left that list, and the two caps
 * together keep a full read of the log at 2,500 rows.
 */
export const GATEWAY_UNCONFIRMED_CAP = 500

export type GatewaySettlementsRead = { ok: true; rows: GatewaySettlementRecord[] } | { ok: false; reason: string }

/**
 * The retained Gateway settlement records, oldest first, with "no rows yet" and "could not
 * read the log" told apart. The season report counts Milestone 1 from this, and a log it
 * cannot read must say so rather than read as zero checks. The seams are injectable so both
 * failures are tested against this function rather than a copy of it.
 */
export async function loadGatewaySettlementsResult(io: { getPool?: () => Promise<unknown>; file?: string } = {}): Promise<GatewaySettlementsRead> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const p = (await (io.getPool ?? getPool)()) as any
    if (p) {
      await p.query('CREATE TABLE IF NOT EXISTS gateway_settlements (id bigserial PRIMARY KEY, data jsonb NOT NULL)')
      const r = await p.query('SELECT data FROM gateway_settlements ORDER BY id ASC')
      return { ok: true, rows: r.rows.map((row: { data: GatewaySettlementRecord }) => row.data) }
    }
  } catch (e) {
    const reason = reasonOf(e)
    console.error('[storage] gateway settlement read failed:', reason)
    return { ok: false, reason }
  }
  const file = io.file ?? GATEWAY_SETTLEMENTS_FILE
  try {
    const rows = JSON.parse(readFileSync(file, 'utf8')) as unknown
    if (!Array.isArray(rows)) return { ok: false, reason: `${file} does not hold a list of settlements` }
    return { ok: true, rows: rows as GatewaySettlementRecord[] }
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === 'ENOENT') return { ok: true, rows: [] }
    const reason = reasonOf(e)
    console.error('[storage] gateway settlement file unreadable:', reason)
    return { ok: false, reason }
  }
}

/** The retained Gateway settlement records, oldest first. Never throws: this feeds a proof
 *  page, where showing nothing beats a 500. Nothing here guards spending, because this rail
 *  spends nothing per call. Where an unreadable log must not read as an empty one (the season
 *  report), use loadGatewaySettlementsResult. */
export async function loadGatewaySettlements(): Promise<GatewaySettlementRecord[]> {
  const r = await loadGatewaySettlementsResult()
  return r.ok ? r.rows : []
}

/** Durably record one settlement attempt, trimming past the caps. Never throws: by the time
 *  we get here Gateway has already locked the buyer's funds, so a logging hiccup must not
 *  turn a paid call into an error for the buyer. The seams are injectable so a test can run
 *  the real file store in a folder of its own.
 *
 *  The log is trimmed as two lists that share a table: the rows Gateway answered for keep their
 *  newest GATEWAY_SETTLEMENTS_CAP among themselves, and the unconfirmed rows their newest
 *  GATEWAY_UNCONFIRMED_CAP among themselves. Every row is in exactly one of the two (a row with
 *  no outcome counts with the first), so neither list can shorten the other, and both paths
 *  below keep the same rows in the same order. */
export async function persistGatewaySettlement(rec: GatewaySettlementRecord, io: { getPool?: () => Promise<unknown>; file?: string } = {}): Promise<void> {
  const file = io.file ?? GATEWAY_SETTLEMENTS_FILE
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const p = (await (io.getPool ?? getPool)()) as any
    if (p) {
      await p.query('CREATE TABLE IF NOT EXISTS gateway_settlements (id bigserial PRIMARY KEY, data jsonb NOT NULL)')
      await p.query('INSERT INTO gateway_settlements (data) VALUES ($1)', [jsonbText(rec)])
      await p.query(
        "DELETE FROM gateway_settlements WHERE data->>'outcome' IS DISTINCT FROM 'unconfirmed' AND id NOT IN (SELECT id FROM gateway_settlements WHERE data->>'outcome' IS DISTINCT FROM 'unconfirmed' ORDER BY id DESC LIMIT $1)",
        [GATEWAY_SETTLEMENTS_CAP],
      )
      await p.query(
        "DELETE FROM gateway_settlements WHERE data->>'outcome' = 'unconfirmed' AND id NOT IN (SELECT id FROM gateway_settlements WHERE data->>'outcome' = 'unconfirmed' ORDER BY id DESC LIMIT $1)",
        [GATEWAY_UNCONFIRMED_CAP],
      )
      return
    }
    let arr: GatewaySettlementRecord[] = []
    try {
      arr = JSON.parse(readFileSync(file, 'utf8')) as GatewaySettlementRecord[]
    } catch {
      /* first write */
    }
    arr.push(rec)
    arr = newestOfEach(arr, (r) => r.outcome === 'unconfirmed', GATEWAY_UNCONFIRMED_CAP, GATEWAY_SETTLEMENTS_CAP)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify(arr))
  } catch (e) {
    console.error('[storage] gateway settlement persist failed:', reasonOf(e))
  }
}

/**
 * Upgrade a credited row once Gateway reports its batch: outcome, Gateway's status word, the
 * batch hash and its explorer link. Only a credited row with this nonce and this payer. The
 * nonce is the value both we and Gateway hold for the same payment, and it is unique per
 * payer, not across payers. An unconfirmed row under the same nonce is another attempt, and one
 * written while settle had no answer holds whatever `from` the caller sent, with nothing verified,
 * so moving it to credited or completed would count a check nobody paid for. Never throws; a
 * refresh that fails leaves the row as it was, which is still true.
 */
export async function updateGatewaySettlement(
  authNonce: string,
  payer: string,
  patch: Pick<GatewaySettlementRecord, 'outcome'> & Partial<Pick<GatewaySettlementRecord, 'gatewayStatus' | 'tx' | 'explorerUrl' | 'transferId'>>,
  io: { getPool?: () => Promise<unknown>; file?: string } = {},
): Promise<void> {
  const file = io.file ?? GATEWAY_SETTLEMENTS_FILE
  const samePayer = payer.toLowerCase()
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const p = (await (io.getPool ?? getPool)()) as any
    if (p) {
      await p.query('CREATE TABLE IF NOT EXISTS gateway_settlements (id bigserial PRIMARY KEY, data jsonb NOT NULL)')
      await p.query("UPDATE gateway_settlements SET data = data || $2::jsonb WHERE data->>'authNonce' = $1 AND data->>'outcome' = 'credited' AND lower(data->>'payer') = $3", [authNonce, jsonbText(patch), samePayer])
      return
    }
    let arr: GatewaySettlementRecord[] = []
    try {
      arr = JSON.parse(readFileSync(file, 'utf8')) as GatewaySettlementRecord[]
    } catch {
      return
    }
    let touched = false
    for (const r of arr) {
      if (r.authNonce === authNonce && r.outcome === 'credited' && String(r.payer).toLowerCase() === samePayer) {
        Object.assign(r, patch)
        touched = true
      }
    }
    if (touched) writeFileSync(file, JSON.stringify(arr))
  } catch (e) {
    console.error('[storage] gateway settlement update failed:', reasonOf(e))
  }
}

// ── verify-then-pay flows (see verify-then-pay/) ──────────────────────────────────────
//
// One row per paid check bought through POST /api/x402/gateway/verify-then-pay, keyed by the
// check's Gateway authorization nonce, which is also the key the check's settlement row and
// the Arc Acceleration Season report use. A row records what was checked, what the verdict
// was, and what the server prepared; only the server moves it on, and only after reading the
// payment's receipt from the chain itself. Rows are milestone evidence, so there is no cap:
// the Gateway log keeps the newest 2000 rows Gateway answered for, this keeps every flow, and
// the season report links a flow whose Gateway row has aged out by the settlement this row
// recorded.

/** Where a flow stands. The audit vocabulary (executed, blocked, awaiting_human, abandoned)
 *  plus three of its own: opening, a nonce reserved before its check is bought, which is
 *  nothing yet to any reader; pending, a verdict that allowed the payment and a receipt nobody
 *  has shown us yet; and failed, a prepared call that reverted for a reason other than the
 *  vault's policy, which is neither a payment nor a refusal. */
export type VtpFlowOutcome = 'opening' | 'pending' | 'executed' | 'blocked' | 'failed' | 'awaiting_human' | 'abandoned'

/** Why it stands there. */
export type VtpFlowDetail =
  | 'opening' // the nonce is reserved and its check is being bought; no verdict yet
  | 'rail_failed' // the rail gave no verdict and no paid failure, so no flow opened under this nonce
  | 'agent_will_pay' // ALLOW (or WARN with payOnWarn): pay() was prepared for the operator
  | 'agent_paid' // the vault's Paid(byOwner = false) and the USDC Transfer were read back
  | 'owner_paid' // the same, from ownerPay(): the owner settled it
  | 'deny' // the verdict was DENY; nothing was prepared
  | 'verdict_unusable' // the check was paid but its answer failed our checks; treated as DENY
  | 'verdict_unavailable' // the check was paid and the tool failed after settlement
  | 'verdict_block_unreadable' // the check was paid and answered, but the chain did not answer for its latest block after the verdict, so nothing was prepared
  | 'reverted_onchain' // the prepared call was sent and the vault's policy refused it: payment.revertReason names the typed error
  | 'reverted_not_policy' // the prepared call was sent and reverted for another reason (out of gas, a sender's mistake): payment.revertReason says which
  | 'warn_handoff' // WARN without payOnWarn: ownerPay() was prepared for the owner
  | 'owner_only_handoff' // a usable ALLOW or WARN on a payment the operator cannot make (above the ceiling, or off the allowlist): ownerPay() was prepared for the owner, whatever payOnWarn says
  | 'warn_no_human_gate' // WARN, and the vault's owner and operator are one key: there is no human to hand it to, so nothing was prepared
  | 'expired' // reserved: a pending flow nobody completed

export type VtpDecision = 'ALLOW' | 'WARN' | 'DENY'

export type VtpFlowRecord = {
  v: 1
  /** The check's authorization nonce, lowercase. The primary key. */
  flowId: string
  /** CAIP-2 network of both the check and the payment. */
  network: string
  createdAt: string
  updatedAt: string
  /** The vault and its two keys as read at check time, lowercase. */
  vault: string
  owner: string
  operator: string
  /** The address checked and the address paid: one address, so the verdict matches the Paid event. */
  payee: string
  payeeAgentId: string | null
  /** The registry's USDC, which the vault's usdc() matched. */
  asset: string
  /** USDC base units (6 decimals) as a decimal string, and the same amount in USD as sent to risk_check. */
  amount: string
  amountUsd: number
  check: {
    authNonce: string
    transferId: string | null
    /** none only on a row that was never settled here: opening, or abandoned on a rail failure. */
    gatewayOutcome: 'credited' | 'completed' | 'none'
    payer: string
    /** The price, in the settlement token's base units. */
    value: string
    tool: 'risk_check'
    /** The settlement row's timestamp. */
    checkedAt: string
    /** The latest block the free preflight read before the check was bought. */
    checkedAtBlock: string
    /** The latest block read after the verdict came back, never below checkedAtBlock. A
     *  payment answers this check only when it lands in a later block: a pay() sent while the
     *  check was still running lands after checkedAtBlock too. null when there was no verdict,
     *  or the chain did not answer for its latest block after it; such a flow takes no receipt. */
    verdictBlock: string | null
  }
  verdict: null | {
    decision: VtpDecision | null
    effective: VtpDecision
    risk: string | null
    reasons: string[]
    reputationScore: number | null
    agentId: string | null
    checkedAt: string | null
    /** Set when our own checks overrode the decision; names the check that failed. */
    overriddenBecause?: string
  }
  payOnWarn: boolean
  /** The call the server prepared, built from the request's own inputs. Nothing was signed. */
  prepared: null | { from: string; to: string; data: string; function: 'pay(address,uint256)' | 'ownerPay(address,uint256)'; args: [string, string] }
  /** On owner_only_handoff, the gate in pay() that stops the operator. Absent everywhere else, and on every older row. */
  ownerOnly?: 'PayeeNotAllowed' | 'AboveAutoApprove'
  outcome: VtpFlowOutcome
  detail: VtpFlowDetail
  /** Present once the server read a receipt that proves what happened. */
  payment?: {
    txHash: string
    blockNumber: string
    /** The payment block's own timestamp, ISO, read from the block whose hash the receipt
     *  names: when the chain says the payment happened, not when the server read it. */
    minedAt: string
    status: 'success' | 'reverted'
    /** On a revert, what made it revert, recovered by replaying the call at the block before:
     *  the vault's typed error name, the token's message, or why no reason could be recovered. */
    revertReason?: string
    /** From the vault's Paid event, or for a revert from which call was sent. */
    byOwner: boolean | null
    from: string
    to: string | null
    gasUsed: string
    /** Wei, 18 decimals (Arc's gas is native USDC). */
    effectiveGasPrice: string
    /** gasUsed x effectiveGasPrice in USDC, 6 decimals. */
    costUsdc: string
    readBackAt: string
    /** The host the receipt was read from: a registry host, never an env override's URL. */
    readBackFrom: string
    explorerUrl: string
  }
}

const VTP_FLOWS_FILE = join(DATA_DIR, 'vtp-flows.json')

/** The seams a vtp_flows call reads through. Injectable so the failure branches are tested
 *  against these functions rather than a reimplementation of them. */
export type VtpStoreIo = { getPool?: () => Promise<unknown>; file?: string }

export type VtpFlowsRead = { ok: true; rows: VtpFlowRecord[] } | { ok: false; reason: string }
export type VtpFlowRead = { ok: true; row: VtpFlowRecord | null } | { ok: false; reason: string }
export type VtpFlowInsert = { ok: true; inserted: boolean } | { ok: false; reason: string }
/** What a compare-and-set may write: any field of the record. The row is found by its id, so
 *  a patch that carries the id carries the same one. */
export type VtpFlowPatch = Partial<VtpFlowRecord>
export type VtpFlowUpdate =
  | { ok: true; updated: true; row: VtpFlowRecord }
  /** The row is missing, or its outcome had already moved: nothing was written. */
  | { ok: true; updated: false; row: VtpFlowRecord | null }
  | { ok: false; reason: string; conflict?: 'tx_linked' }
export type VtpFlowByTx = { ok: true; flowId: string | null } | { ok: false; reason: string }
/** One vault, payee and amount: the calls that pay them are byte-identical, whichever check
 *  they followed. Addresses lowercase, the amount in base units as a decimal string. */
export type VtpFlowMatch = { vault: string; payee: string; amount: string }

const vtpReady = new WeakSet<object>()

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function vtpPool(io: VtpStoreIo): Promise<any> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const p = (await (io.getPool ?? getPool)()) as any
  if (!p) return null
  if (!vtpReady.has(p)) {
    await p.query('CREATE TABLE IF NOT EXISTS vtp_flows (flow_id text PRIMARY KEY, data jsonb NOT NULL)')
    // One payment transaction links to at most one flow. Rows without a payment have a NULL
    // key, and NULLs never collide in a unique index.
    await p.query("CREATE UNIQUE INDEX IF NOT EXISTS vtp_flows_payment_tx ON vtp_flows ((data->'payment'->>'txHash'))")
    // The public list of flows waiting on one vault reads only these, and they are few.
    await p.query("CREATE INDEX IF NOT EXISTS vtp_flows_waiting_by_vault ON vtp_flows ((data->>'vault')) WHERE data->>'outcome' = 'awaiting_human'")
    vtpReady.add(p)
  }
  return p
}

/** The file fallback, with "empty" (no file yet) and "unreadable" told apart. */
function readVtpFile(file: string): VtpFlowsRead {
  try {
    const rows = JSON.parse(readFileSync(file, 'utf8')) as unknown
    if (!Array.isArray(rows)) return { ok: false, reason: `${file} does not hold a list of flows` }
    return { ok: true, rows: rows as VtpFlowRecord[] }
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === 'ENOENT') return { ok: true, rows: [] }
    return { ok: false, reason: reasonOf(e) }
  }
}

function writeVtpFile(file: string, rows: VtpFlowRecord[]): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(rows))
}

/**
 * Every recorded flow, oldest first, with "no flows" and "could not read the flows" told
 * apart. The season report counts from this, and a log it cannot read must say so rather than
 * read as zero flows.
 */
export async function loadVtpFlowsResult(io: VtpStoreIo = {}): Promise<VtpFlowsRead> {
  try {
    const p = await vtpPool(io)
    if (p) {
      const r = await p.query(longQuery("SELECT data FROM vtp_flows ORDER BY data->>'createdAt' ASC, flow_id ASC"))
      return { ok: true, rows: r.rows.map((row: { data: VtpFlowRecord }) => row.data) }
    }
  } catch (e) {
    const reason = reasonOf(e)
    console.error('[storage] vtp flow read failed:', reason)
    return { ok: false, reason }
  }
  const read = readVtpFile(io.file ?? VTP_FLOWS_FILE)
  if (!read.ok) console.error('[storage] vtp flow file unreadable:', read.reason)
  return read
}

/**
 * The flows that can count for anything: every row but a reservation still opening and an
 * abandoned attempt, which read as nothing wherever they are met. Those are the rows an
 * unsigned request can add, so the report that is read on every season request leaves them out
 * in the query rather than loading them to throw them away.
 */
export async function loadCountableVtpFlows(io: VtpStoreIo = {}): Promise<VtpFlowsRead> {
  try {
    const p = await vtpPool(io)
    if (p) {
      const r = await p.query(longQuery("SELECT data FROM vtp_flows WHERE data->>'outcome' NOT IN ('opening', 'abandoned') ORDER BY data->>'createdAt' ASC, flow_id ASC"))
      return { ok: true, rows: r.rows.map((row: { data: VtpFlowRecord }) => row.data) }
    }
  } catch (e) {
    const reason = reasonOf(e)
    console.error('[storage] vtp flow read failed:', reason)
    return { ok: false, reason }
  }
  const read = readVtpFile(io.file ?? VTP_FLOWS_FILE)
  if (!read.ok) {
    console.error('[storage] vtp flow file unreadable:', read.reason)
    return read
  }
  return { ok: true, rows: read.rows.filter((r) => r.outcome !== 'opening' && r.outcome !== 'abandoned') }
}

/**
 * Remove attempts the rail refused, once they are old enough that the authorization cannot still
 * matter. Such a row costs its sender nothing, since a refused signature needs no money, and it
 * proves nothing: no check was bought. Only abandoned/rail_failed: an `opening` row left by a
 * crash may stand for a check that was paid, so it stays. Bounded per call. Never throws.
 */
export async function pruneAbandonedVtpFlows(olderThan: string, io: VtpStoreIo = {}): Promise<{ ok: true; removed: number } | { ok: false; reason: string }> {
  const stale = (r: VtpFlowRecord) => r.outcome === 'abandoned' && r.detail === 'rail_failed' && r.updatedAt < olderThan
  try {
    const p = await vtpPool(io)
    if (p) {
      const r = await p.query(
        "DELETE FROM vtp_flows WHERE flow_id IN (SELECT flow_id FROM vtp_flows WHERE data->>'outcome' = 'abandoned' AND data->>'detail' = 'rail_failed' AND data->>'updatedAt' < $1 LIMIT 500)",
        [olderThan],
      )
      return { ok: true, removed: Number(r.rowCount ?? 0) }
    }
    const file = io.file ?? VTP_FLOWS_FILE
    const read = readVtpFile(file)
    if (!read.ok) return read
    const kept = read.rows.filter((r) => !stale(r))
    if (kept.length !== read.rows.length) writeFileSync(file, JSON.stringify(kept))
    return { ok: true, removed: read.rows.length - kept.length }
  } catch (e) {
    return { ok: false, reason: reasonOf(e) }
  }
}

/** One flow by id (the check nonce, any case). */
export async function loadVtpFlow(flowId: string, io: VtpStoreIo = {}): Promise<VtpFlowRead> {
  const id = flowId.toLowerCase()
  try {
    const p = await vtpPool(io)
    if (p) {
      const r = await p.query('SELECT data FROM vtp_flows WHERE flow_id = $1', [id])
      return { ok: true, row: (r.rows[0]?.data as VtpFlowRecord | undefined) ?? null }
    }
  } catch (e) {
    return { ok: false, reason: reasonOf(e) }
  }
  const read = readVtpFile(io.file ?? VTP_FLOWS_FILE)
  if (!read.ok) return read
  return { ok: true, row: read.rows.find((r) => r.flowId === id) ?? null }
}

/** The flow a payment transaction is already linked to, if any. */
export async function findVtpFlowByTx(txHash: string, io: VtpStoreIo = {}): Promise<VtpFlowByTx> {
  const hash = txHash.toLowerCase()
  try {
    const p = await vtpPool(io)
    if (p) {
      const r = await p.query("SELECT flow_id FROM vtp_flows WHERE data->'payment'->>'txHash' = $1 LIMIT 1", [hash])
      return { ok: true, flowId: (r.rows[0]?.flow_id as string | undefined) ?? null }
    }
  } catch (e) {
    return { ok: false, reason: reasonOf(e) }
  }
  const read = readVtpFile(io.file ?? VTP_FLOWS_FILE)
  if (!read.ok) return read
  return { ok: true, flowId: read.rows.find((r) => r.payment?.txHash === hash)?.flowId ?? null }
}

const OPEN_OUTCOMES: VtpFlowOutcome[] = ['pending', 'awaiting_human']

/**
 * The flows on one vault, payee and amount that are still open (pending, or waiting for the
 * owner), oldest first: every check a payment on that vault, payee and amount could answer.
 * The receipt route reads these to decide which one a payment answers, so a log it cannot
 * read is an error and never an empty list. Never throws.
 */
export async function loadOpenVtpFlows(match: VtpFlowMatch, io: VtpStoreIo = {}): Promise<VtpFlowsRead> {
  const want = { vault: match.vault.toLowerCase(), payee: match.payee.toLowerCase(), amount: match.amount }
  try {
    const p = await vtpPool(io)
    if (p) {
      const r = await p.query(
        "SELECT data FROM vtp_flows WHERE data->>'vault' = $1 AND data->>'payee' = $2 AND data->>'amount' = $3 AND data->>'outcome' = ANY($4::text[]) ORDER BY data->>'createdAt' ASC, flow_id ASC",
        [want.vault, want.payee, want.amount, OPEN_OUTCOMES],
      )
      return { ok: true, rows: r.rows.map((row: { data: VtpFlowRecord }) => row.data) }
    }
  } catch (e) {
    return { ok: false, reason: reasonOf(e) }
  }
  const read = readVtpFile(io.file ?? VTP_FLOWS_FILE)
  if (!read.ok) return read
  return {
    ok: true,
    rows: read.rows.filter((r) => r.vault === want.vault && r.payee === want.payee && r.amount === want.amount && OPEN_OUTCOMES.includes(r.outcome)),
  }
}

/** What the list of flows waiting on one vault reads. */
export type VtpWaitingFlows = {
  /** Waiting flows whose check was paid by the key that was the vault's operator at the check, newest first, at most `limit`. */
  rows: VtpFlowRecord[]
  /** Waiting flows whose check some other key paid, counted up to `othersCap`. Anyone can buy a check naming any vault. */
  others: number
}

/**
 * The flows waiting for one vault's owner: public by id already, so listing them publishes nothing
 * new. The two kinds are read apart, and each is bounded, because a check costs a stranger 0.005 USDC
 * and names any vault: a flood of those must neither crowd out the operator's requests nor make this
 * read long. Never throws, and a log it cannot read is an error and never an empty list.
 */
export async function loadWaitingVtpFlows(vault: string, bounds: { limit: number; othersCap: number }, io: VtpStoreIo = {}): Promise<{ ok: true; waiting: VtpWaitingFlows } | { ok: false; reason: string }> {
  const want = vault.toLowerCase()
  try {
    const p = await vtpPool(io)
    if (p) {
      const rows = await p.query(
        "SELECT data FROM vtp_flows WHERE data->>'vault' = $1 AND data->>'outcome' = 'awaiting_human' AND lower(data->'check'->>'payer') = data->>'operator' ORDER BY data->>'createdAt' DESC, flow_id DESC LIMIT $2",
        [want, bounds.limit],
      )
      const others = await p.query(
        "SELECT count(*)::int AS n FROM (SELECT 1 FROM vtp_flows WHERE data->>'vault' = $1 AND data->>'outcome' = 'awaiting_human' AND lower(data->'check'->>'payer') IS DISTINCT FROM data->>'operator' LIMIT $2) AS others",
        [want, bounds.othersCap],
      )
      return { ok: true, waiting: { rows: rows.rows.map((row: { data: VtpFlowRecord }) => row.data), others: Number(others.rows[0]?.n ?? 0) } }
    }
  } catch (e) {
    return { ok: false, reason: reasonOf(e) }
  }
  const read = readVtpFile(io.file ?? VTP_FLOWS_FILE)
  if (!read.ok) return read
  const waiting = read.rows.filter((r) => r.vault === want && r.outcome === 'awaiting_human')
  const byOperator = (r: VtpFlowRecord) => r.check?.payer?.toLowerCase() === r.operator
  const newestFirst = (a: VtpFlowRecord, b: VtpFlowRecord) => (a.createdAt === b.createdAt ? (a.flowId < b.flowId ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1)
  return {
    ok: true,
    waiting: {
      rows: waiting.filter(byOperator).sort(newestFirst).slice(0, bounds.limit),
      others: Math.min(waiting.filter((r) => !byOperator(r)).length, bounds.othersCap),
    },
  }
}

/**
 * Reserve a flow's nonce. Insert-only, and the one atomic step between two requests carrying
 * one signed payment: a row that already exists is never overwritten, so exactly one of them
 * sees inserted: true and goes on to settle it. Never throws; a failure is returned, so the
 * caller can refuse before anything is bought. Written as jsonbText, as every write of this
 * table is.
 */
export async function persistVtpFlow(rec: VtpFlowRecord, io: VtpStoreIo = {}): Promise<VtpFlowInsert> {
  const row: VtpFlowRecord = { ...rec, flowId: rec.flowId.toLowerCase() }
  try {
    const p = await vtpPool(io)
    if (p) {
      const r = await p.query('INSERT INTO vtp_flows (flow_id, data) VALUES ($1, $2::jsonb) ON CONFLICT (flow_id) DO NOTHING RETURNING flow_id', [
        row.flowId,
        jsonbText(row),
      ])
      return { ok: true, inserted: r.rows.length === 1 }
    }
    const file = io.file ?? VTP_FLOWS_FILE
    const read = readVtpFile(file)
    if (!read.ok) return read
    if (read.rows.some((r) => r.flowId === row.flowId)) return { ok: true, inserted: false }
    writeVtpFile(file, [...read.rows, row])
    return { ok: true, inserted: true }
  } catch (e) {
    const reason = reasonOf(e)
    console.error('[storage] vtp flow persist failed:', reason)
    return { ok: false, reason }
  }
}

/**
 * Move a flow on, compare-and-set: the patch lands only while the row's outcome is one of
 * `fromOutcomes`, so a reservation closes once, two receipts racing for one flow cannot both
 * win, and a flow that already ended stays ended. A payment transaction already linked to another flow is refused
 * (the unique index in Postgres, a scan in the file fallback). Never throws. The patch is written
 * as jsonbText: the reason a reverted payment carries is text the contract a request named as its
 * vault returned on chain, cut at a fixed length.
 */
export async function updateVtpFlow(
  flowId: string,
  patch: VtpFlowPatch,
  fromOutcomes: VtpFlowOutcome[],
  io: VtpStoreIo = {},
): Promise<VtpFlowUpdate> {
  const id = flowId.toLowerCase()
  const clean = patch.payment ? { ...patch, payment: { ...patch.payment, txHash: patch.payment.txHash.toLowerCase() } } : patch
  try {
    const p = await vtpPool(io)
    if (p) {
      try {
        const r = await p.query(
          "UPDATE vtp_flows SET data = data || $2::jsonb WHERE flow_id = $1 AND data->>'outcome' = ANY($3::text[]) RETURNING data",
          [id, jsonbText(clean), fromOutcomes],
        )
        if (r.rows.length === 1) return { ok: true, updated: true, row: r.rows[0].data as VtpFlowRecord }
      } catch (e) {
        if ((e as { code?: string })?.code === '23505') return { ok: false, reason: 'that transaction is already linked to another flow', conflict: 'tx_linked' }
        throw e
      }
      const cur = await p.query('SELECT data FROM vtp_flows WHERE flow_id = $1', [id])
      return { ok: true, updated: false, row: (cur.rows[0]?.data as VtpFlowRecord | undefined) ?? null }
    }
    const file = io.file ?? VTP_FLOWS_FILE
    const read = readVtpFile(file)
    if (!read.ok) return read
    const at = read.rows.findIndex((r) => r.flowId === id)
    if (at < 0) return { ok: true, updated: false, row: null }
    const cur = read.rows[at]
    if (!fromOutcomes.includes(cur.outcome)) return { ok: true, updated: false, row: cur }
    const tx = clean.payment?.txHash
    if (tx && read.rows.some((r, i) => i !== at && r.payment?.txHash === tx)) {
      return { ok: false, reason: 'that transaction is already linked to another flow', conflict: 'tx_linked' }
    }
    const next: VtpFlowRecord = { ...cur, ...clean }
    const rows = read.rows.slice()
    rows[at] = next
    writeVtpFile(file, rows)
    return { ok: true, updated: true, row: next }
  } catch (e) {
    const reason = reasonOf(e)
    console.error('[storage] vtp flow update failed:', reason)
    return { ok: false, reason }
  }
}

// -- admitted Arc Mainnet vaults -------------------------------------------------------

/**
 * A vault that passed every owner-held check at POST /api/arc/vaults (arc-owner-vault-live.ts). A
 * row exists only after an admission, so the table is the list Milestone 1 counts beside the
 * curated ARC_OWNER_HELD_VAULTS. Keyed by vault address, and one deploy transaction names one vault.
 */
export type ArcAdmittedVaultRecord = {
  v: 1
  address: string
  owner: string
  /** The chain cannot say whose wallet this is, and nobody who could was asked. */
  ownerKind: 'unstated'
  /** Lowercase. */
  deployTx: string
  /** Decimal: where a read of the vault's logs starts. */
  deployBlock: string
  /** UTC day of the deployment. */
  deployedAt: string
  admittedAt: string
  note: string
}

const ARC_VAULTS_FILE = join(DATA_DIR, 'arc-admitted-vaults.json')

/** The seams a call reads through, as for vtp_flows. */
export type ArcVaultStoreIo = { getPool?: () => Promise<unknown>; file?: string }
export type ArcVaultsRead = { ok: true; rows: ArcAdmittedVaultRecord[] } | { ok: false; reason: string }
export type ArcVaultByTx = { ok: true; row: ArcAdmittedVaultRecord | null } | { ok: false; reason: string }
export type ArcVaultInsert = { ok: true; inserted: boolean } | { ok: false; reason: string }

const arcVaultsReady = new WeakSet<object>()

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function arcVaultsPool(io: ArcVaultStoreIo): Promise<any> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const p = (await (io.getPool ?? getPool)()) as any
  if (!p) return null
  if (!arcVaultsReady.has(p)) {
    await p.query('CREATE TABLE IF NOT EXISTS arc_admitted_vaults (address text PRIMARY KEY, data jsonb NOT NULL)')
    arcVaultsReady.add(p)
  }
  return p
}

function readArcVaultsFile(file: string): ArcVaultsRead {
  try {
    const rows = JSON.parse(readFileSync(file, 'utf8')) as unknown
    if (!Array.isArray(rows)) return { ok: false, reason: `${file} does not hold a list of vaults` }
    return { ok: true, rows: rows as ArcAdmittedVaultRecord[] }
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === 'ENOENT') return { ok: true, rows: [] }
    return { ok: false, reason: reasonOf(e) }
  }
}

/** Every admitted vault, oldest first, with "none yet" and "could not read the list" told apart. Never throws. */
export async function loadAdmittedArcVaults(io: ArcVaultStoreIo = {}): Promise<ArcVaultsRead> {
  try {
    const p = await arcVaultsPool(io)
    if (p) {
      const r = await p.query(longQuery("SELECT data FROM arc_admitted_vaults ORDER BY data->>'admittedAt' ASC, address ASC"))
      return { ok: true, rows: r.rows.map((row: { data: ArcAdmittedVaultRecord }) => row.data) }
    }
  } catch (e) {
    return { ok: false, reason: reasonOf(e) }
  }
  return readArcVaultsFile(io.file ?? ARC_VAULTS_FILE)
}

/** The vault a deploy transaction already admitted, if any. Never throws. */
export async function findAdmittedArcVaultByTx(deployTx: string, io: ArcVaultStoreIo = {}): Promise<ArcVaultByTx> {
  const hash = deployTx.toLowerCase()
  try {
    const p = await arcVaultsPool(io)
    if (p) {
      const r = await p.query("SELECT data FROM arc_admitted_vaults WHERE data->>'deployTx' = $1 LIMIT 1", [hash])
      return { ok: true, row: (r.rows[0]?.data as ArcAdmittedVaultRecord | undefined) ?? null }
    }
  } catch (e) {
    return { ok: false, reason: reasonOf(e) }
  }
  const read = readArcVaultsFile(io.file ?? ARC_VAULTS_FILE)
  if (!read.ok) return read
  return { ok: true, row: read.rows.find((r) => r.deployTx === hash) ?? null }
}

/** Record an admitted vault. Insert-only: a vault already there is left as it was, and inserted says which. Never throws. */
export async function persistAdmittedArcVault(rec: ArcAdmittedVaultRecord, io: ArcVaultStoreIo = {}): Promise<ArcVaultInsert> {
  const key = rec.address.toLowerCase()
  const row: ArcAdmittedVaultRecord = { ...rec, deployTx: rec.deployTx.toLowerCase() }
  try {
    const p = await arcVaultsPool(io)
    if (p) {
      const r = await p.query('INSERT INTO arc_admitted_vaults (address, data) VALUES ($1, $2::jsonb) ON CONFLICT (address) DO NOTHING RETURNING address', [key, jsonbText(row)])
      return { ok: true, inserted: r.rows.length > 0 }
    }
    const file = io.file ?? ARC_VAULTS_FILE
    const read = readArcVaultsFile(file)
    if (!read.ok) return read
    if (read.rows.some((r) => r.address.toLowerCase() === key)) return { ok: true, inserted: false }
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify([...read.rows, row]))
    return { ok: true, inserted: true }
  } catch (e) {
    const reason = reasonOf(e)
    console.error('[storage] admitted vault insert failed:', reason)
    return { ok: false, reason }
  }
}

// ── passkey relay budgets ─────────────────────────────────────────────────────────
// The counters behind the Stellar passkey endpoints (the relayer fee reserve, the seed
// ceiling and the vault deploy count), kept so a restart does not hand every caller a fresh
// day. One row, replaced whole: the three budgets are small and are read together. Postgres
// when DATABASE_URL is set, else a local JSON file beside the other fallbacks. Additive: a
// new table of its own, created on first use, and nothing else is touched.
const PASSKEY_BUDGETS_FILE = join(DATA_DIR, 'passkey-budgets.json')
const PASSKEY_BUDGETS_ROW = 'stellar-passkey'

export type PasskeyBudgetStoreIo = { getPool?: () => Promise<unknown>; file?: string }
export type PasskeyBudgetsRead = { ok: true; backend: 'postgres' | 'file'; data: unknown | null } | { ok: false; reason: string }
export type PasskeyBudgetsWrite = { ok: true; backend: 'postgres' | 'file' } | { ok: false; reason: string }

const passkeyBudgetsReady = new WeakSet<object>()

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function passkeyBudgetsPool(io: PasskeyBudgetStoreIo): Promise<any> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const p = (await (io.getPool ?? getPool)()) as any
  if (!p) return null
  if (!passkeyBudgetsReady.has(p)) {
    await p.query('CREATE TABLE IF NOT EXISTS passkey_budgets (id text PRIMARY KEY, data jsonb NOT NULL)')
    passkeyBudgetsReady.add(p)
  }
  return p
}

/** The stored counters, with "nothing stored yet" (data null) and "could not read" told apart. Never throws. */
export async function loadPasskeyBudgets(io: PasskeyBudgetStoreIo = {}): Promise<PasskeyBudgetsRead> {
  try {
    const p = await passkeyBudgetsPool(io)
    if (p) {
      const r = await p.query('SELECT data FROM passkey_budgets WHERE id = $1', [PASSKEY_BUDGETS_ROW])
      return { ok: true, backend: 'postgres', data: (r.rows[0]?.data as unknown) ?? null }
    }
  } catch (e) {
    return { ok: false, reason: reasonOf(e) }
  }
  const file = io.file ?? PASSKEY_BUDGETS_FILE
  try {
    return { ok: true, backend: 'file', data: JSON.parse(readFileSync(file, 'utf8')) as unknown }
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === 'ENOENT') return { ok: true, backend: 'file', data: null }
    return { ok: false, reason: reasonOf(e) }
  }
}

/** Replace the stored counters. Never throws; a failed write is reported, not hidden. */
export async function savePasskeyBudgets(data: unknown, io: PasskeyBudgetStoreIo = {}): Promise<PasskeyBudgetsWrite> {
  try {
    const p = await passkeyBudgetsPool(io)
    if (p) {
      await p.query('INSERT INTO passkey_budgets (id, data) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET data = $2', [PASSKEY_BUDGETS_ROW, jsonbText(data)])
      return { ok: true, backend: 'postgres' }
    }
    const file = io.file ?? PASSKEY_BUDGETS_FILE
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify(data))
    return { ok: true, backend: 'file' }
  } catch (e) {
    return { ok: false, reason: reasonOf(e) }
  }
}

// Flush pending state on shutdown, then exit (Render sends SIGTERM on redeploy). The HTTP
// backend hands this handler over (handOverShutdown) and runs its own, which first lets the
// requests in flight finish (http/shutdown.ts); any other process that imports this module keeps
// it as it was.
function flushAndExit(): void {
  void flush().finally(() => process.exit(0))
}
process.on('SIGTERM', flushAndExit)
process.on('beforeExit', () => void flush())

/**
 * Remove this module's SIGTERM handler, for an entry that runs its own shutdown and flushes
 * through flushState: two handlers would each flush, and this one would exit before the
 * requests in flight finished. Calling it again changes nothing. The beforeExit flush stays: a
 * shutdown that ends in process.exit never reaches it, so the state is still flushed once.
 */
export function handOverShutdown(): void {
  process.off('SIGTERM', flushAndExit)
}
