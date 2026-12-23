/**
 * A pre-sign check on every Stellar mainnet transaction this package sends.
 *
 * Two kinds of transaction leave the one-time Stellar wallet (bridge.ts): a payment of XLM to a
 * SideShift deposit address while `buy` runs, and the merge of the wallet into the user's own
 * address while `refund` runs. Before either goes to Horizon it passes two checks:
 *
 *   1. Here, always: the transaction holds exactly one operation, of the kind the flow means,
 *      from the one-time wallet, to the address the flow means (for a payment: native XLM of the
 *      amount recorded, with the memo the exchange gave), with a fee of at most 0.01 XLM and a
 *      time limit of at most 15 minutes. No other operation can ride along, so it cannot merge
 *      the account (unless it is the refund), change its signers or set options.
 *   2. Then Baret (https://baret-docs.vercel.app), a pre-sign transaction firewall run by its own
 *      developers: it decodes the transaction, reads the accounts it touches from Horizon, runs
 *      its detectors under the policy below and answers whether the transaction is safe to send,
 *      with its reasons and finding codes. After check 1, what Baret adds is an independent
 *      decode, its refusal when it cannot judge or the transaction would fail, and its list of
 *      malicious addresses: Baret itself never blocks on that list, so a listed address (medium
 *      or high) is refused here, branching on the code.
 *
 * What Baret receives: the unsigned form of the transaction, the one-time wallet's public
 * address, the policy and a request label. Never a secret and never a signature. The signed form
 * has the same hash and goes to Horizon only after Baret answers safe, so what Baret judged is
 * exactly what goes out, and a transaction Baret refuses is never handed to anyone signed.
 *
 * Fail closed: no answer within 60 seconds, a network error, an HTTP error or an answer without a
 * verdict, and nothing is sent. The one way past Baret is to leave BARET_API_KEY unset; then every
 * transaction that goes out without it says so in one line. Check 1 runs either way.
 */
import { FeeBumpTransaction, Networks, TransactionBuilder } from '@stellar/stellar-base'
import type { FetchLike } from '@a-identity/trust-guard'
import { memoFor } from './stellar.js'

/** Baret's mainnet server, as its docs name it. BARET_API_URL replaces it. */
export const BARET_MAINNET_URL = 'https://baret-api-mainnet.onrender.com'
/** The server can be asleep when idle, and its first answer can then take half a minute. */
export const BARET_TIMEOUT_MS = 60_000

export type BaretConfig = {
  /** BARET_API_KEY. Unset: the Baret check is off, and says so. */
  apiKey?: string
  /** BARET_API_URL. Unset: BARET_MAINNET_URL. */
  url?: string
  /** How long to wait for Baret's answer; BARET_TIMEOUT_MS unless a test sets it. */
  timeoutMs?: number
}

/** The Baret settings from the environment. A blank value counts as unset. */
export function baretConfig(env: NodeJS.ProcessEnv = process.env): BaretConfig {
  return { apiKey: env.BARET_API_KEY?.trim() || undefined, url: env.BARET_API_URL?.trim() || undefined }
}

/** The one transaction a flow means to send from the one-time wallet `from`. */
export type StellarSend = { kind: 'pay'; from: string; to: string; amountXlm: string; memo: string | null } | { kind: 'merge'; from: string; to: string }

/** The highest fee check 1 lets through: 0.01 XLM. bridge.ts pays 0.0001. */
const MAX_FEE_STROOPS = 100_000
/** The latest time limit check 1 lets through. bridge.ts sets 5 minutes. */
const MAX_TIME_LIMIT_S = 15 * 60

/**
 * What Baret is told to block. A payment must not merge the account, change its signers or
 * remove its master key. The refund IS a merge, so for it only that switch is off.
 */
export function baretPolicy(kind: StellarSend['kind']): Record<string, boolean> {
  return {
    blockAccountMerge: kind === 'pay',
    blockSignerChanges: true,
    blockMasterKeyRemoval: true,
    // Not a switch Baret's docs list today (its SET_OPTIONS_RISKY finding never blocks, and an
    // unknown switch is ignored), so this changes nothing there yet. A set-options operation is
    // refused by checkStellarSend in any case.
    blockSetOptions: true,
  }
}

export type BaretFinding = { code: string; severity: string | null }
export type BaretVerdict = { safe: boolean; reasons: string[]; codes: string[]; findings: BaretFinding[] }

/**
 * Findings that mean Baret could not judge the transaction, rather than that it found something
 * wrong in it. Both stop the transaction; the message differs. SIMULATION_FAILED is not one of
 * them: it means the transaction would fail, which is a reason not to send it.
 */
const UNJUDGED = new Set(['SIMULATION_ERROR', 'LOW_CONFIDENCE_INCOMPLETE_DATA'])

/** Baret answered, and the answer was: do not send. Nothing was sent. */
export class BaretRefused extends Error {
  readonly reasons: string[]
  readonly codes: string[]
  /** Only a "could not judge" may clear by itself; a refusal stays one. */
  readonly retryable: boolean
  constructor(reasons: string[], codes: string[]) {
    const why = reasons.length ? reasons.join('; ') : 'it gave no reason'
    const found = codes.length ? ` Finding codes: ${codes.join(', ')}.` : ''
    const unjudged = codes.some((c) => UNJUDGED.has(c))
    super(
      unjudged
        ? `Baret could not judge this transaction, so it was not sent: ${why}.${found} Run the same command again later.`
        : `Baret refused this transaction, so it was not sent: ${why}.${found}`,
    )
    this.name = 'BaretRefused'
    this.reasons = reasons
    this.codes = codes
    this.retryable = unjudged
  }
}

/** No usable answer from Baret, so nothing was sent (fail closed). */
export class BaretUnavailable extends Error {
  readonly why: string
  /** False for a setting to fix (the key, the URL): running again cannot help. */
  readonly retryable: boolean
  constructor(why: string, advice?: string) {
    super(`The Baret pre-sign check could not be completed (${why}), so nothing was sent. ${advice ?? 'Run the same command again to retry.'}`)
    this.name = 'BaretUnavailable'
    this.why = why
    this.retryable = advice === undefined
  }
}

/** Whether running the same step again can change the outcome. False: stop and say what to fix. */
export function baretRetryable(e: unknown): boolean {
  if (e instanceof StellarSendMismatch) return false
  if (e instanceof BaretRefused || e instanceof BaretUnavailable) return e.retryable
  return true
}

/** What to do when Baret refuses the key: running again cannot help. */
const NEW_KEY =
  'Make a new key with the command in the trust-mcp README: a key works only on the Baret server that made it, and can stop working when that server restarts. Or unset BARET_API_KEY to send without the Baret check.'

/** The one line `buy` prints about the check, on or off, from the settings it starts with. */
export function baretStatusLine(cfg: BaretConfig): string {
  return cfg.apiKey
    ? 'Baret pre-sign check: on. Every Stellar transaction is checked by Baret before it is sent.'
    : 'Baret pre-sign check: off. BARET_API_KEY is not set, so the Stellar transactions go out without it.'
}

/** The transaction is not the one the flow meant to send. Baret was not asked and nothing was sent. */
export class StellarSendMismatch extends Error {
  readonly code: string
  constructor(code: string, detail: string) {
    super(`This Stellar transaction is not the one meant to be sent, so it was not sent: ${detail}.`)
    this.name = 'StellarSendMismatch'
    this.code = code
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Words from Baret, as plain text: no control characters, at most 200 characters. */
const plain = (s: string) => s.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').trim().slice(0, 200)
/** A finding or error code as Baret writes them, or null. */
const safeCode = (c: unknown) => (typeof c === 'string' && /^[A-Z0-9_]{1,64}$/.test(c) ? c : null)

/** Same amount of XLM, however many decimals each side writes. */
const sameXlm = (a: string, b: string) => Number.isFinite(Number(a)) && Number(a).toFixed(7) === Number(b).toFixed(7)

/**
 * Check 1: the transaction holds exactly the one operation `want` describes. Throws
 * StellarSendMismatch otherwise.
 */
export function checkStellarSend(xdr: string, want: StellarSend): void {
  let parsed: ReturnType<typeof TransactionBuilder.fromXDR>
  try {
    parsed = TransactionBuilder.fromXDR(xdr, Networks.PUBLIC)
  } catch {
    throw new StellarSendMismatch('UNREADABLE', 'it could not be decoded')
  }
  if (parsed instanceof FeeBumpTransaction) throw new StellarSendMismatch('FEE_BUMP', 'it is a fee-bump envelope')
  const tx = parsed
  if (tx.source !== want.from) throw new StellarSendMismatch('SOURCE', `it is sent from ${tx.source}, not from the one-time wallet ${want.from}`)
  if (!(Number(tx.fee) <= MAX_FEE_STROOPS)) throw new StellarSendMismatch('FEE', `its fee is ${Number(tx.fee) / 1e7} XLM, more than ${MAX_FEE_STROOPS / 1e7}`)
  const maxTime = Number(tx.timeBounds?.maxTime ?? 0)
  if (!(maxTime > 0 && maxTime <= Math.floor(Date.now() / 1000) + MAX_TIME_LIMIT_S)) {
    throw new StellarSendMismatch('TIME_LIMIT', maxTime > 0 ? 'it stays valid for more than 15 minutes' : 'it has no time limit')
  }
  if (tx.operations.length !== 1) throw new StellarSendMismatch('OPERATION_COUNT', `it holds ${tx.operations.length} operations, not 1`)
  const op = tx.operations[0]
  if (op.source !== undefined && op.source !== want.from) throw new StellarSendMismatch('OPERATION_SOURCE', `its operation acts for ${op.source}`)
  if (want.kind === 'pay') {
    if (op.type !== 'payment') throw new StellarSendMismatch('OPERATION_TYPE', `it is a ${op.type}, not a payment`)
    if (!op.asset.isNative()) throw new StellarSendMismatch('ASSET', `it pays ${op.asset.getCode()}, not XLM`)
    if (op.destination !== want.to) throw new StellarSendMismatch('DESTINATION', `it pays ${op.destination}, not the deposit address ${want.to}`)
    if (!sameXlm(op.amount, want.amountXlm)) throw new StellarSendMismatch('AMOUNT', `it pays ${op.amount} XLM, not ${want.amountXlm}`)
    if (tx.memo.toXDRObject().toXDR('base64') !== memoFor(want.memo).toXDRObject().toXDR('base64')) {
      throw new StellarSendMismatch('MEMO', `its memo is not the one the exchange gave (${want.memo ?? 'none'})`)
    }
  } else {
    if (op.type !== 'accountMerge') throw new StellarSendMismatch('OPERATION_TYPE', `it is a ${op.type}, not a merge`)
    if (op.destination !== want.to) throw new StellarSendMismatch('DESTINATION', `it merges into ${op.destination}, not into ${want.to}, the address given for the refund`)
  }
}

/** Rejects when `signal` aborts, so a body that stalls after the headers is under the same time limit. */
function untilAborted<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason)
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(signal.reason)
    signal.addEventListener('abort', stop, { once: true })
    p.then(
      (v) => (signal.removeEventListener('abort', stop), resolve(v)),
      (e) => (signal.removeEventListener('abort', stop), reject(e)),
    )
  })
}

function timedOut(e: unknown): boolean {
  const name = isRecord(e) || e instanceof Error ? (e as { name?: unknown }).name : undefined
  return name === 'TimeoutError' || name === 'AbortError'
}

/** Why a non-200 answer is not a verdict, in a few words, and what to do about it. */
function httpProblem(status: number, body: unknown, headers: Headers): BaretUnavailable {
  const err = isRecord(body) && isRecord(body.error) ? body.error : null
  const code = err ? safeCode(err.code) : null
  if (status === 401) return new BaretUnavailable('Baret did not accept the key in BARET_API_KEY (HTTP 401)', NEW_KEY)
  if (status === 400 && code === 'WRONG_NETWORK') {
    return new BaretUnavailable('the Baret server at BARET_API_URL is not a Stellar mainnet server (HTTP 400 WRONG_NETWORK)', "Point BARET_API_URL at Baret's mainnet server, or unset it.")
  }
  if (status === 429) {
    const details = err && isRecord(err.details) ? err.details : null
    const wait = Number(details?.retryAfterSeconds) || Number(headers.get('retry-after')) || 0
    return new BaretUnavailable(`Baret is limiting requests from this key${wait > 0 ? ` for ${Math.min(Math.round(wait), 86_400)} s` : ''} (HTTP 429)`)
  }
  const what = `Baret answered HTTP ${status}${code ? ` ${code}` : ''}`
  // Anything else under 500 is about this request or this setup, not a passing glitch.
  if (status >= 400 && status < 500) return new BaretUnavailable(what, 'Running it again will not help: check BARET_API_KEY and BARET_API_URL, or unset BARET_API_KEY to send without the Baret check.')
  return new BaretUnavailable(what)
}

/**
 * The verdict in a 200 answer. Baret's docs put it at the top level, and the top level is what
 * counts whenever it holds a verdict; a `verdict` object is read only when it does not.
 */
function readVerdict(body: unknown): BaretVerdict {
  if (!isRecord(body)) throw new BaretUnavailable('its answer was not a JSON object')
  const v = typeof body.safe !== 'boolean' && isRecord(body.verdict) ? body.verdict : body
  if (typeof v.safe !== 'boolean') throw new BaretUnavailable('its answer had no verdict')
  const meta = isRecord(body.meta) ? body.meta : null
  if (meta && typeof meta.network === 'string' && meta.network !== 'pubnet') {
    throw new BaretUnavailable(`it answered for ${/^[a-z]{1,20}$/.test(meta.network) ? meta.network : 'another network'}, not for mainnet`)
  }
  const reasons = Array.isArray(v.reasons) ? v.reasons.flatMap((r) => (typeof r === 'string' && plain(r) ? [plain(r)] : [])).slice(0, 5) : []
  const findings = Array.isArray(v.riskFindings)
    ? v.riskFindings.flatMap((f) => {
        const code = isRecord(f) ? safeCode(f.code) : null
        return code ? [{ code, severity: isRecord(f) && typeof f.severity === 'string' && /^[a-z]{1,10}$/.test(f.severity) ? f.severity : null }] : []
      })
    : []
  return { safe: v.safe, reasons, codes: findings.map((f) => f.code), findings }
}

/**
 * Asks Baret about one Stellar mainnet transaction. Returns its verdict, or throws
 * BaretUnavailable when there is no usable answer.
 */
export async function analyzeWithBaret(
  xdr: string,
  opts: { kind: StellarSend['kind']; userWallet: string; purpose: 'buy' | 'refund'; apiKey: string; url?: string; fetchImpl?: FetchLike; timeoutMs?: number },
): Promise<BaretVerdict> {
  const base = (opts.url ?? BARET_MAINNET_URL).replace(/\/+$/, '')
  let url: URL
  try {
    url = new URL(`${base}/v1/analyze`)
  } catch {
    throw new BaretUnavailable('BARET_API_URL is not a web address', 'Fix BARET_API_URL, or unset it.')
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]'
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
    throw new BaretUnavailable('BARET_API_URL does not start with https://, and the key must not travel in the clear', 'Fix BARET_API_URL, or unset it.')
  }
  // A key holds printable characters only. A line break from a wrapped paste would otherwise make
  // the request fail with the whole key in the error text.
  if (!/^[\x21-\x7e]{1,512}$/.test(opts.apiKey)) {
    throw new BaretUnavailable('BARET_API_KEY holds a character a key cannot have, such as a space or a line break', 'Set BARET_API_KEY again, on one line, or unset it.')
  }
  const ms = opts.timeoutMs ?? BARET_TIMEOUT_MS
  const f = opts.fetchImpl ?? fetch
  const signal = AbortSignal.timeout(ms)
  let status: number
  let headers: Headers
  let text: string
  try {
    const res = await f(url.toString(), {
      method: 'POST',
      headers: { Authorization: `Bearer ${opts.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        network: 'pubnet',
        transactionXdr: xdr,
        userWallet: opts.userWallet,
        policy: baretPolicy(opts.kind),
        integratorRequestId: `a-identity-trust-mcp:${opts.purpose}`,
      }),
      signal,
      // Baret documents no redirect: another host, or a GET that never saw the transaction,
      // must not answer for it.
      redirect: 'error',
    })
    status = res.status
    headers = res.headers
    text = await untilAborted(res.text(), signal)
  } catch (e) {
    const limit = ms >= 1000 ? `${Math.round(ms / 1000)} s` : `${ms} ms`
    const detail = (e instanceof Error ? e.message : String(e)).split(opts.apiKey).join('[key]')
    throw new BaretUnavailable(timedOut(e) ? `no answer within ${limit}` : `the request failed: ${plain(detail)}`)
  }
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    body = undefined
  }
  if (status !== 200) throw httpProblem(status, body, headers)
  return readVerdict(body)
}

/**
 * The gate in front of submitStellar: check 1, then Baret. Returns only when the transaction may
 * be sent, and throws otherwise. Takes the UNSIGNED transaction.
 */
export async function preSignCheck(
  unsignedXdr: string,
  want: StellarSend,
  ctx: { baret: BaretConfig; fetchImpl?: FetchLike; out: (line: string) => void },
): Promise<void> {
  checkStellarSend(unsignedXdr, want)
  if (!ctx.baret.apiKey) {
    ctx.out('Baret pre-sign check is off: BARET_API_KEY is not set, so this transaction goes out without it.')
    return
  }
  const v = await analyzeWithBaret(unsignedXdr, {
    kind: want.kind,
    userWallet: want.from,
    purpose: want.kind === 'pay' ? 'buy' : 'refund',
    apiKey: ctx.baret.apiKey,
    url: ctx.baret.url,
    fetchImpl: ctx.fetchImpl,
    timeoutMs: ctx.baret.timeoutMs,
  })
  if (!v.safe) throw new BaretRefused(v.reasons, v.codes)
  // Baret reports a listed address and never blocks on it; for money leaving a wallet it is the
  // finding that matters most, so a listing of medium or high severity is a refusal here.
  if (v.findings.some((x) => x.code === 'KNOWN_MALICIOUS_ADDRESS' && (x.severity === 'high' || x.severity === 'medium'))) {
    throw new BaretRefused(['an address in this transaction is on Baret\'s list of malicious addresses', ...v.reasons], v.codes)
  }
  ctx.out(`Baret pre-sign check: safe to send${v.codes.length ? ` (noted, not blocking: ${v.codes.join(', ')})` : ''}.`)
}
