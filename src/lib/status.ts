/**
 * /status: the questions the page asks our service, and how each answer is read.
 *
 * Pure and typed, no React and no fetch of its own: the page hands in one GET. Every value is one
 * read made while the page is open and carries the time it was read. Nothing is tried a second
 * time and nothing is kept: a status page that tries until it works reports the try, not the
 * state. A read that fails is a failed read, and a value that was not read is never an answer.
 *
 * For each way to pay the page asks three separate questions, because one answer does not imply
 * the others: does its own status answer (reachable), does a request without a payment draw
 * HTTP 402, the status of a payment challenge (selling), and when did its log last record a
 * settled payment. The second question carries no payment, so it pays and settles nothing, and
 * only the status code is read, never the price in the answer.
 */
import type { LogKey } from './settlement-logs.ts'

export type Read<T> = { state: 'loading' } | { state: 'ok'; data: T; at: number } | { state: 'failed'; error: string; at: number }

export const LOADING = { state: 'loading' } as const

/** One GET of our service. The page passes `apiFetch` with no retry. */
export type Get = (path: string) => Promise<Response>

/** One read, no retry. */
export const ONE_READ = { retries: 0, timeoutMs: 12_000 } as const

const why = (e: unknown) => (e instanceof Error ? e.message : String(e))
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** A JSON answer. Anything but a 2xx with a JSON object is a failed read. */
export async function readJson<T>(get: Get, path: string): Promise<Read<T>> {
  try {
    const res = await get(path)
    if (!res.ok) return { state: 'failed', error: `HTTP ${res.status}`, at: Date.now() }
    const body: unknown = await res.json()
    if (!isObj(body)) return { state: 'failed', error: 'the answer has another shape', at: Date.now() }
    return { state: 'ok', data: body as T, at: Date.now() }
  } catch (e) {
    return { state: 'failed', error: why(e), at: Date.now() }
  }
}

/** The HTTP status a request drew. Any status is an answer; only a request that got none is a failure. */
export async function probe(get: Get, path: string): Promise<Read<number>> {
  try {
    const res = await get(path)
    return { state: 'ok', data: res.status, at: Date.now() }
  } catch (e) {
    return { state: 'failed', error: why(e), at: Date.now() }
  }
}

// ── the service itself ─────────────────────────────────────────────────────────────

export const HEALTH_PATH = '/health'
export const GUARDRAIL_PATH = '/api/guardrail-status'

export type Health = { status?: string; commit?: string; commitShort?: string; branch?: string; startedAt?: string; node?: string; version?: string }

/** What the self-check said, and the HTTP status it said it with. */
export type Guardrail = { enforcing: boolean; checkedAt?: string; code: number }

/**
 * The self-check of the limits. It answers 200 when they hold and 503 when they do not, and both
 * are answers: a 503 that carries `enforcing: false` is "not enforcing", never a failed read.
 * A 503 without that field comes from something in front of our service (a host that is waking
 * up, a proxy), says nothing about the limits, and stays a failed read. An answer that
 * contradicts its own status is not trusted either way.
 */
export async function readGuardrail(get: Get): Promise<Read<Guardrail>> {
  try {
    const res = await get(GUARDRAIL_PATH)
    const body: unknown = await res.json().catch(() => null)
    const said = isObj(body) && typeof body.enforcing === 'boolean' ? body.enforcing : null
    const checkedAt = isObj(body) && typeof body.checkedAt === 'string' ? body.checkedAt : undefined
    if (said === true && res.status === 200) return { state: 'ok', data: { enforcing: true, checkedAt, code: res.status }, at: Date.now() }
    if (said === false && (res.status === 503 || res.status === 200)) return { state: 'ok', data: { enforcing: false, checkedAt, code: res.status }, at: Date.now() }
    return { state: 'failed', error: said === null ? `HTTP ${res.status}` : `HTTP ${res.status} with enforcing ${String(said)}`, at: Date.now() }
  } catch (e) {
    return { state: 'failed', error: why(e), at: Date.now() }
  }
}

/** A commit hash, so a service that reports none is never turned into a link. */
export const isCommit = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{7,40}$/.test(v)

// ── the ways to pay ───────────────────────────────────────────────────────────────

export type RailStatus = { configured?: boolean; reason?: string; network?: string; networks?: { network?: string; configured?: boolean }[] }
export type RailProof = { recent?: { ts?: string; outcome?: string; network?: string }[] }
export type RailReads = { status: Read<RailStatus>; paywall: Read<number>; proof: Read<RailProof> }

export const RAIL_LOADING: RailReads = { status: LOADING, paywall: LOADING, proof: LOADING }

/** Where each way to pay answers: its own status, one paid check asked without a payment, and its page. */
export const RAIL_ENDPOINTS: Partial<Record<LogKey, { status: string; paywall: string; page: string }>> = {
  stellar: { status: '/api/x402/stellar/status', paywall: '/api/x402/stellar/tools/verify_agent', page: '/proof/stellar' },
  facilitator: { status: '/api/facilitator/status', paywall: '/api/x402/tools/verify_agent', page: '/proof' },
  gateway: { status: '/api/x402/gateway/status', paywall: '/api/x402/gateway/tools/verify_agent', page: '/proof' },
  celo: { status: '/api/celo/status', paywall: '/api/celo/tools/verify_agent', page: '/celo-proof' },
  algorand: { status: '/api/x402/algorand/status', paywall: '/api/x402/algorand/tools/verify_agent', page: '/proof/algorand' },
}

export type Rail = { key: LogKey; label: string; log: string; status: string; paywall: string; page: string }

/** The ways to pay this page asks, out of the one list of settlement logs, so each has one name and one log. */
export function railsOf(logs: readonly { key: LogKey; label: string; path?: string }[]): Rail[] {
  return logs.flatMap((spec) => {
    const at = RAIL_ENDPOINTS[spec.key]
    return at && spec.path ? [{ key: spec.key, label: spec.label, log: spec.path, ...at }] : []
  })
}

export async function readRail(get: Get, rail: Rail): Promise<RailReads> {
  const [status, paywall, proof] = await Promise.all([readJson<RailStatus>(get, rail.status), probe(get, rail.paywall), readJson<RailProof>(get, rail.log)])
  return { status, paywall, proof }
}

/**
 * What the status of a request without a payment means. 402 is a payment challenge: it sells.
 * 429 says this caller asked too often, which is no answer about selling. 501 is our service's own
 * "not configured". Every other status is not selling.
 */
export type Selling = 'selling' | 'asked-too-often' | 'not-set-up' | 'not-selling'

export const sellingOf = (code: number): Selling => (code === 402 ? 'selling' : code === 429 ? 'asked-too-often' : code === 501 ? 'not-set-up' : 'not-selling')

/** The networks a status answer names, each with whether it is set up there. */
export function networksOf(status: RailStatus): { network: string; configured?: boolean }[] {
  const list = status.networks?.length ? status.networks : [{ network: status.network, configured: status.configured }]
  return list.filter((n): n is { network: string; configured?: boolean } => typeof n.network === 'string' && n.network.length > 0)
}

/** Rows a log counts as paid. A log whose rows carry no outcome lists settled rows only. */
const SETTLED = new Set(['settled', 'completed', 'credited'])

/** The newest settled row among the recent rows a log publishes, or null. */
export function lastSettled(proof: RailProof): { ts: string; network?: string } | null {
  let best: { ts: string; network?: string } | null = null
  for (const r of Array.isArray(proof.recent) ? proof.recent : []) {
    if (!isObj(r) || typeof r.ts !== 'string' || Number.isNaN(new Date(r.ts).getTime())) continue
    if (r.outcome !== undefined && !SETTLED.has(r.outcome as string)) continue
    if (!best || new Date(r.ts).getTime() > new Date(best.ts).getTime()) best = { ts: r.ts, network: typeof r.network === 'string' ? r.network : undefined }
  }
  return best
}

// ── the vault path on Stellar ──────────────────────────────────────────────────────

export type Passkey = {
  network?: string
  realMoney?: boolean
  served?: boolean
  readiness?: { relay?: boolean; operator?: boolean; allSteps?: boolean; note?: string }
  checkedAt?: string
}

export const passkeyPath = (caip2: string) => `/api/stellar/passkey/status?network=${encodeURIComponent(caip2)}`

// ── the whole page in one line ──────────────────────────────────────────────────────

export type Summary =
  | { kind: 'reading' }
  | { kind: 'no-answer'; at: number }
  | { kind: 'limits-down'; at: number }
  | { kind: 'limits-unread'; at: number }
  | { kind: 'answering'; at: number; selling: number; asked: number }

/**
 * The first thing a visitor reads. It says only what was read: `selling` counts the ways to pay
 * that drew a payment challenge, out of the ones whose answer has arrived, and a way to pay
 * whose read failed is not counted as open.
 */
export function summaryOf(health: Read<Health>, guardrail: Read<Guardrail>, rails: readonly RailReads[]): Summary {
  if (health.state === 'loading' || guardrail.state === 'loading') return { kind: 'reading' }
  if (health.state === 'failed') return { kind: 'no-answer', at: health.at }
  if (guardrail.state === 'failed') return { kind: 'limits-unread', at: guardrail.at }
  if (!guardrail.data.enforcing) return { kind: 'limits-down', at: guardrail.at }
  const asked = rails.filter((r) => r.paywall.state !== 'loading')
  const selling = asked.filter((r) => r.paywall.state === 'ok' && sellingOf(r.paywall.data) === 'selling').length
  return { kind: 'answering', at: health.at, selling, asked: asked.length }
}

// ── times ───────────────────────────────────────────────────────────────────────

/** "21:04:11 UTC": the moment this page read something, in one zone for every reader. */
export const clock = (ms: number) => `${new Date(ms).toISOString().slice(11, 19)} UTC`

/** A time our service reported. One that does not parse is shown as sent, never thrown on. */
export const stamp = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`
}
