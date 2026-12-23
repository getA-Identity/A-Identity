/**
 * The one spec of the published settlement logs, read by /proof.
 *
 * This module is the single list: a page that wants a settlement number imports it from
 * here, so adding a rail is one edit and no two surfaces can disagree about what exists.
 *
 * Pure and typed, no React: the normalizers turn each log's own shape into one `LogRead`,
 * and the fetch helper reads every log with independent failure. Nothing in here invents a
 * number: a field a log omits is null, never zero, and a log that fails to answer is an
 * error value, never a missing entry.
 */
import { CHAINS } from './chains'
import { ASP_BASE, MCP_BASE } from './mcpBase'

/**
 * What a counted row had to pass, by kind. This is the honest difference between the
 * logs, and it is printed per log rather than flattened into "settled".
 */
export type EvidenceKind =
  | 'chain-receipt'
  | 'facilitator-credit'
  | 'own-event-read'
  | 'facilitator-word'
  | 'fixed-ledger'

export const EVIDENCE_LABEL: Record<EvidenceKind, string> = {
  'chain-receipt': 'Chain receipt',
  'facilitator-credit': 'Facilitator credit, read back',
  'own-event-read': 'Our own event read',
  'facilitator-word': "Facilitator's word",
  'fixed-ledger': 'Fixed ledger',
}

/** One sentence per kind, for a tooltip or a legend. */
export const EVIDENCE_SENTENCE: Record<EvidenceKind, string> = {
  'chain-receipt': 'We broadcast the transfer ourselves and counted it from the receipt carrying the matching Transfer log.',
  'facilitator-credit': "The facilitator settled it; we counted it only after reading the credit back from the facilitator's own API.",
  'own-event-read': 'Whoever broadcast it, we counted it only after reading the transfer event back from the chain ourselves.',
  'facilitator-word': 'Counted when the facilitator answered settled; we do not read it back from the chain.',
  'fixed-ledger': 'A fixed list of transactions published by the seller, each with its own hash; not a running counter.',
}

export type LogKey = 'facilitator' | 'gateway' | 'stellar' | 'algorand' | 'celo' | 'xlayer'

export type LogSpec = {
  key: LogKey
  label: string
  /** Where a page fetches it. For a backend log this is MCP_BASE plus `path`. */
  fetchUrl: string
  /** The backend path, for a page that reads through apiFetch's cold-start retry. The
   *  ASP has no such path: it is a different origin with open CORS, fetched plainly. */
  path?: string
  /** Where a reader opens it raw, on the origin the numbers really come from. */
  href: string
  /** What a row had to pass to be counted, in this log's own terms. One sentence. */
  basis: string
  evidence: EvidenceKind
  /** For a log that names no CAIP-2 network of its own. */
  network?: string
  /** For a log that labels no payer: what the record says about who paid, if anything. */
  payers?: string
  /** The log's own page, when it is not the raw log: the link on its tile. */
  pageHref?: string
}

/** One settlement log as its tile shows it: its own count, never added to another's. */
export type LogRead = {
  count: number
  /** USD across the log, when the log publishes it. */
  usd: number | null
  /** Payments from wallets we own, or null when the log does not tell them apart. */
  internal: number | null
  /** CAIP-2 ids with at least one settled payment in this log. */
  networks: string[]
  /** The row cap, when the log says it is full and the count is a window, not a history. */
  cappedAt: number | null
  /** When the retained window starts, if the log says. */
  since: string | null
}

/**
 * The union of fields a settlement log may publish. Every log names its own total in its
 * own way; the rest is optional because each rail grew its own shape, and a field a log
 * omits is shown as unknown rather than as zero.
 */
export type RawLog = {
  totalSettlements?: number
  totalUsd?: number
  /** The Gateway log's count: rows Circle has credited to us. */
  credited?: number
  internalSettlements?: number
  network?: string
  byNetwork?: Record<string, { count?: number }>
  /** The Trust Oracle service's shape, which nests its X Layer ledger. */
  realOnchainRevenue?: {
    network?: string
    totalSettlements?: number
    totalUsd?: number
  }
  /** A log that keeps only its latest rows says so here once it is full. */
  window?: { keepsLatest?: number; rows?: number; capped?: boolean; since?: string | null }
}

const ASP_PROOF_JSON = 'https://a-identity-asp.onrender.com/proof.json'
const ASP_PROOF_PAGE = 'https://a-identity-asp.onrender.com/proof'

const backend = (path: string) => `${MCP_BASE}${path}`
const published = (path: string) => `https://a-identity.xyz${path}`

/** X Layer, by its CAIP-2 id: the network of the fixed record below, which the chain registry does not list. */
const X_LAYER = 'eip155:196'

/**
 * Every settlement log we publish, in the order /proof lists them.
 *
 * Each keeps its own tile and its own count. The only figure that spans them is the count
 * of networks they cover, and it says so in its label.
 */
export const SETTLEMENT_LOGS: readonly LogSpec[] = [
  {
    key: 'facilitator',
    label: 'Our EIP-3009 facilitator',
    path: '/api/facilitator/proof',
    fetchUrl: backend('/api/facilitator/proof'),
    href: published('/api/facilitator/proof'),
    basis: 'Counted on a receipt carrying a matching Transfer log.',
    evidence: 'chain-receipt',
  },
  {
    key: 'gateway',
    label: 'Circle Gateway nanopayments',
    path: '/api/x402/gateway/proof',
    fetchUrl: backend('/api/x402/gateway/proof'),
    href: published('/api/x402/gateway/proof'),
    basis: "Counted once Circle's transfers API returns the payment's own authorization.",
    evidence: 'facilitator-credit',
  },
  {
    key: 'stellar',
    label: 'Stellar x402',
    path: '/api/x402/stellar/proof',
    fetchUrl: backend('/api/x402/stellar/proof'),
    href: published('/api/x402/stellar/proof'),
    basis: 'Counted on our own read of the SEP-41 transfer event.',
    evidence: 'own-event-read',
  },
  {
    key: 'algorand',
    label: 'Algorand x402',
    path: '/api/x402/algorand/proof',
    fetchUrl: backend('/api/x402/algorand/proof'),
    href: published('/api/x402/algorand/proof'),
    basis: 'Counted on our own indexer read of the ASA transfer.',
    evidence: 'own-event-read',
  },
  {
    key: 'celo',
    label: 'Celo x402',
    path: '/api/celo/proof',
    fetchUrl: backend('/api/celo/proof'),
    href: published('/api/celo/proof'),
    basis: 'Counted when the facilitator Celo operates answers settled; we do not read it back.',
    evidence: 'facilitator-word',
    pageHref: '/celo-proof',
  },
  {
    key: 'xlayer',
    label: 'X Layer (record)',
    fetchUrl: `${ASP_BASE}/proof.json`,
    href: ASP_PROOF_JSON,
    basis: 'A fixed ledger: each row a transfer with its own transaction hash.',
    evidence: 'fixed-ledger',
    network: X_LAYER,
    payers: 'All from our own buyer wallet, in the demo and seeding runs.',
    pageHref: ASP_PROOF_PAGE,
  },
]

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** A CAIP-2 id, or the one hidden inside a human string like "X Layer mainnet (eip155:196)". */
function caipOf(s: string | undefined): string | null {
  if (!s) return null
  if (/^[a-z0-9-]+:[A-Za-z0-9._-]+$/.test(s)) return s
  const m = s.match(/\(([a-z0-9-]+:[A-Za-z0-9._-]+)\)/)
  return m ? m[1] : null
}

/** Turn one log's raw document into the shape a tile renders. Never throws on a thin document. */
export function readLog(raw: RawLog, spec: LogSpec): LogRead {
  const nested = raw.realOnchainRevenue
  const byNetwork = Object.entries(raw.byNetwork ?? {}).map(([caip2, v]) => ({ caip2, count: num(v?.count) ?? 0 }))
  const fromNetworks = byNetwork.reduce((n, r) => n + r.count, 0)
  const count = num(raw.totalSettlements) ?? num(raw.credited) ?? num(nested?.totalSettlements) ?? fromNetworks
  const usd = num(raw.totalUsd) ?? num(nested?.totalUsd)
  const named = spec.network ?? caipOf(raw.network) ?? caipOf(nested?.network)
  // A log that publishes no breakdown settles on exactly one network, the one it names.
  const settledOn = byNetwork.length === 0 && named && count > 0 ? [{ caip2: named, count }] : byNetwork
  const networks = settledOn.filter((n) => n.count > 0).map((n) => n.caip2)

  const internal = num(raw.internalSettlements)
  const cappedAt = raw.window?.capped && num(raw.window.keepsLatest) ? (raw.window.keepsLatest as number) : null

  return {
    count,
    usd,
    internal,
    networks,
    cappedAt,
    since: cappedAt && typeof raw.window?.since === 'string' ? raw.window.since : null,
  }
}

/** A log either answered, with its read, or did not, with the reason. Never both, never neither. */
export type LogResult =
  | { spec: LogSpec; status: 'ok'; read: LogRead; readAt: number }
  | { spec: LogSpec; status: 'failed'; error: string; readAt: number }

export type LogFetchOptions = {
  /** Reads a backend path with cold-start retry (apiFetch). Falls back to plain fetch. */
  backend?: (path: string) => Promise<Response>
  /** Plain fetch for the logs on another origin. Defaults to the global one. */
  fetcher?: (url: string) => Promise<Response>
}

/** Read one log. Resolves to a result in every case; it never rejects. */
export async function fetchSettlementLog(spec: LogSpec, opts: LogFetchOptions = {}): Promise<LogResult> {
  const fetcher = opts.fetcher ?? ((url: string) => fetch(url))
  try {
    const res = spec.path && opts.backend ? await opts.backend(spec.path) : await fetcher(spec.fetchUrl)
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const raw = (await res.json()) as RawLog
    return { spec, status: 'ok', read: readLog(raw, spec), readAt: Date.now() }
  } catch (e) {
    return { spec, status: 'failed', error: e instanceof Error ? e.message : String(e), readAt: Date.now() }
  }
}

/**
 * Read every log with independent failure. `onEach` fires as each log lands so a page can
 * fill its tiles one by one; the returned array is in SETTLEMENT_LOGS order once all are in.
 */
export function fetchSettlementLogs(
  opts: LogFetchOptions & { onEach?: (result: LogResult) => void } = {},
  specs: readonly LogSpec[] = SETTLEMENT_LOGS,
): Promise<LogResult[]> {
  return Promise.all(
    specs.map((spec) =>
      fetchSettlementLog(spec, opts).then((result) => {
        opts.onEach?.(result)
        return result
      }),
    ),
  )
}

/** Results keyed by log, the shape a page keeps in state. */
export type LogResults = Partial<Record<LogKey, LogResult>>

export const okReads = (results: LogResults): LogRead[] =>
  SETTLEMENT_LOGS.map((s) => results[s.key]).flatMap((r) => (r && r.status === 'ok' ? [r.read] : []))

/** The registry name for a CAIP-2 id, or the id itself for a network the registry does not know. */
export const chainName = (caip2: string) =>
  caip2 === X_LAYER ? 'X Layer' : (CHAINS.find((c) => c.caip2 === caip2)?.name ?? caip2)

const fmt = (n: number) => n.toLocaleString('en-US')

/** Who paid, as far as this log says. One sentence. */
export function payersSentence(spec: LogSpec, result: LogResult | undefined): string | null {
  if (!result || result.status !== 'ok') return null
  const log = result.read
  if (log.internal === null) return spec.payers ?? 'This log does not label which payers are our own.'
  if (log.count === 0) return 'Nothing settled yet.'
  if (log.internal === log.count) return 'All from our own wallets, labeled internal.'
  return `${fmt(log.internal)} from our own wallets, ${fmt(log.count - log.internal)} from others.`
}

/** Where it settled and how far back the log reaches. One sentence. */
export function coverageSentence(result: LogResult | undefined): string | null {
  if (!result || result.status !== 'ok') return null
  const log = result.read
  const where = log.networks.map(chainName).join(', ') || 'no network yet'
  const window = log.cappedAt
    ? `, in the log's latest ${fmt(log.cappedAt)} rows${log.since ? ` since ${log.since.slice(0, 10)}` : ''}`
    : ''
  return `Settled on ${where}${window}.`
}

// ── the Arc Acceleration Season document ──────────────────────────────────────────

const SEASON_PATH = '/api/arc/season'

/** The few season facts /proof quotes beside Arc Mainnet's count. Nothing is hardcoded:
 *  the backend counts these from the same two logs on every request. */
export type SeasonSummary = {
  asOf: string | null
  programName: string | null
  internalChecks: number | null
  externalChecks: number | null
  evidenceHref: string
}

type RawSeason = {
  asOf?: string
  program?: { name?: string }
  usage?: {
    internal?: { checks?: number }
    external?: { checks?: number }
  }
}

function readSeason(raw: RawSeason): SeasonSummary {
  return {
    asOf: typeof raw.asOf === 'string' ? raw.asOf : null,
    programName: typeof raw.program?.name === 'string' ? raw.program.name : null,
    internalChecks: num(raw.usage?.internal?.checks),
    externalChecks: num(raw.usage?.external?.checks),
    evidenceHref: '/proof/arc',
  }
}

/** Read the season document. Resolves to null when the backend lacks it or does not answer. */
export async function fetchSeason(backend: (path: string) => Promise<Response>): Promise<SeasonSummary | null> {
  try {
    const res = await backend(SEASON_PATH)
    if (!res.ok) return null
    return readSeason((await res.json()) as RawSeason)
  } catch {
    return null
  }
}
