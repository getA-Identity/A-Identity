/**
 * The public Stellar evidence reads. Two of them, both read-only, neither signs anything.
 *
 * GET /api/x402/stellar/receipts?payTo=&network=&limit=&cursor=: the settled payments of the
 * Stellar x402 rail as a seller reads them, filterable by receiving account. It is described
 * where it is handled, at the bottom of this file.
 *
 * GET /api/stellar/tx/:hash: one Stellar transaction, fetched and decoded into the evidence it
 * carries.
 *
 * The proof pages publish hashes, and a hash is only evidence if a reader can see what it
 * proves without decoding XDR by hand: who paid the fee, which contract function ran with
 * which arguments, whether it succeeded or which typed error refused it, and who authorized
 * it, down to the WebAuthn flags and origin when a passkey signed. Every decision lives in
 * ../chains/stellar/tx-evidence.ts, where it is tested against committed real transactions;
 * this file validates the request, calls it, and picks a status code.
 *
 * The network is never guessed. Testnet and pubnet hashes are the same shape and a hash looked
 * up on the wrong network is simply not found, which would read as "this never happened".
 *
 * A transaction in a ledger never changes, so a found answer is cached for the life of the
 * process. A not-found answer is not cached, because a transaction submitted a moment ago may
 * be in the next ledger.
 */
import { CHAINS, addressUrl, isContractId, txUrl } from '../chains/index.js'
import type { ChainDescriptor } from '../chains/types.js'
// Direct, like stellar-vault-routes.ts reaches into the Stellar adapter: the evidence decoder
// is Stellar-only and is not part of the chains barrel.
import { fetchTxEvidence, type FetchTxResult, type HttpFetch } from '../chains/stellar/tx-evidence.js'
import { isAccountId } from '../chains/stellar/strkey.js'
import { loadStellarSettlementsResult, type StellarSettlementsRead } from '../storage.js'
import { stellarAccounting, stellarReceipt, stellarSellers } from '../x402-stellar/accounting.js'
import { stellarInternalPayers } from '../x402-stellar/rail.js'
import { sendJson, type RouteCtx } from './shared.js'

const PATH = /^\/api\/stellar\/tx\/([^/]+)$/

/** A Stellar chain by registry id or CAIP-2, or null. */
function stellarChain(want: string | null): ChainDescriptor | null {
  if (!want || !want.trim()) return null
  const key = want.trim()
  return CHAINS.find((c) => c.ecosystem === 'stellar' && (c.id === key || c.caip2 === key)) ?? null
}

/** Found answers only, bounded so an open endpoint cannot grow memory without limit. */
const CACHE_MAX = 256
const cache = new Map<string, Extract<FetchTxResult, { ok: true }>>()

/** TEST ONLY: forget every cached answer. */
export function __clearStellarEvidenceCacheForTests(): void {
  cache.clear()
}

export type StellarEvidenceDeps = {
  fetch?: HttpFetch
  env?: NodeJS.ProcessEnv
  retryDelayMs?: number
  /** The settlement log read, injectable so the receipts view is tested without a database. */
  loadSettlements?: () => Promise<StellarSettlementsRead>
}

// ── seller receipts ─────────────────────────────────────────────────────────────────

/** Both spellings answer: the second does not depend on which route group is asked first. */
const RECEIPTS_PATHS = new Set(['/api/x402/stellar/receipts', '/api/stellar/receipts'])
const RECEIPTS_DEFAULT_LIMIT = 50
const RECEIPTS_MAX_LIMIT = 200

/** The log is at most a few thousand rows, but this is an open endpoint: one read serves every
 *  request inside the window, so a crawl cannot turn into a database read per request. Only a
 *  SUCCESSFUL read is kept, so a failure is retried by the next caller. */
const RECEIPTS_MEMO_MS = 5_000
let receiptsMemo: { at: number; read: Extract<StellarSettlementsRead, { ok: true }> } | null = null

/** TEST ONLY: forget the memoised settlement read. */
export function __clearStellarReceiptsMemoForTests(): void {
  receiptsMemo = null
}

async function readSettlements(deps: StellarEvidenceDeps): Promise<StellarSettlementsRead> {
  if (deps.loadSettlements) return deps.loadSettlements()
  const now = Date.now()
  if (receiptsMemo && now - receiptsMemo.at < RECEIPTS_MEMO_MS) return receiptsMemo.read
  const read = await loadStellarSettlementsResult()
  if (read.ok) receiptsMemo = { at: now, read }
  return read
}

/**
 * GET /api/x402/stellar/receipts: settled payments, newest first, as a seller reads them.
 *
 * `payTo` narrows to one receiving account (a G... account or a C... contract, compared exactly:
 * a StrKey is case-significant). `network` narrows to one Stellar chain. Both are optional, and
 * a value that is not one is refused rather than ignored, because an ignored filter answers
 * with everybody's receipts under the heading of one account.
 *
 * Only SETTLED rows are receipts: each was confirmed by our own read of the SEP-41 transfer
 * event. Reverted and ambiguous attempts are counted in the answer and never listed as paid.
 * An unreadable log is a 503, never an empty list: "no receipts" is a claim about the ledger.
 */
async function handleReceipts(ctx: RouteCtx, deps: StellarEvidenceDeps): Promise<void> {
  const { res, url } = ctx
  const q = url.searchParams
  const payTo = q.get('payTo')?.trim() || null
  if (payTo !== null && !isAccountId(payTo) && !isContractId(payTo)) {
    sendJson(res, 400, { error: 'bad_request', reason: 'payTo must be a Stellar account (G...) or contract (C...) address, exactly as it was paid' })
    return
  }
  const wantNetwork = q.get('network')?.trim() || null
  const chain = wantNetwork ? stellarChain(wantNetwork) : null
  if (wantNetwork && !chain) {
    const names = CHAINS.filter((c) => c.ecosystem === 'stellar').map((c) => `${c.id} (${c.caip2})`)
    sendJson(res, 400, { error: 'bad_request', reason: `network must name a Stellar chain: ${names.join(' or ')}, or be left out for every network` })
    return
  }
  const num = (name: string, fallback: number) => {
    const raw = q.get(name)
    if (raw === null || raw.trim() === '') return fallback
    return /^\d{1,6}$/.test(raw.trim()) ? Number(raw.trim()) : NaN
  }
  const limit = num('limit', RECEIPTS_DEFAULT_LIMIT)
  const offset = num('cursor', 0)
  if (!Number.isInteger(limit) || limit < 1 || limit > RECEIPTS_MAX_LIMIT || !Number.isInteger(offset)) {
    sendJson(res, 400, { error: 'bad_request', reason: `limit is 1 to ${RECEIPTS_MAX_LIMIT} (default ${RECEIPTS_DEFAULT_LIMIT}); cursor is the nextCursor of the previous page` })
    return
  }

  const read = await readSettlements(deps)
  if (!read.ok) {
    sendJson(res, 503, {
      error: 'read_failed',
      reason: 'the settlement log could not be read, so this is not an answer about receipts',
      at: new Date().toISOString(),
    })
    return
  }

  const ours = new Set(stellarInternalPayers(deps.env ?? process.env))
  const inScope = read.rows.filter((r) => (!payTo || r.payTo === payTo) && (!chain || r.network === chain.caip2))
  const settled = inScope.filter((r) => r.outcome === 'settled')
  // Newest first. The log is append-only and oldest first, so reversing is the whole sort.
  const page = settled.slice().reverse().slice(offset, offset + limit)
  const byCaip2 = new Map(CHAINS.filter((c) => c.ecosystem === 'stellar').map((c) => [c.caip2, c]))

  sendJson(res, 200, {
    rail: 'x402-stellar',
    live: true,
    readAt: new Date().toISOString(),
    source: 'the durable settlement log of this backend, the same rows GET /api/x402/stellar/proof aggregates',
    filter: { payTo, network: chain?.caip2 ?? null },
    total: settled.length,
    limit,
    cursor: String(offset),
    nextCursor: offset + page.length < settled.length ? String(offset + page.length) : null,
    notSettled: {
      reverted: inScope.filter((r) => r.outcome === 'reverted').length,
      ambiguous: inScope.filter((r) => r.outcome === 'ambiguous').length,
    },
    // Over the filtered rows: own sales and facilitated payments are never summed together.
    accounting: stellarAccounting(inScope, ours),
    // Every receiving account in the log, whatever the filter, so a page can offer them.
    sellers: stellarSellers(read.rows, ours),
    receipts: page.map((r) => {
      const c = byCaip2.get(r.network)
      // Derived from the registry, never read off the row: a link is ours to get right.
      return { ...stellarReceipt(r, ours), testnet: c ? Boolean(c.testnet) : null, explorerUrl: c && r.tx ? txUrl(c, r.tx) : null }
    }),
    note:
      'A receipt is a settled payment: our own read of the SEP-41 transfer event found it in the ledger, ' +
      'whoever broadcast it. payerLabel is internal when the payer is on our published account list and ' +
      'external otherwise; seller is ours when the receiving account is on that list and outside otherwise. ' +
      'kind says whose sale it was: own-sale paid our own payTo for one of our checks, facilitated went ' +
      'through our facilitator to another payTo and is not revenue of ours. kit is what the seller kit ' +
      'called itself on the settle request: self-reported, and null on a row that carries none. The log ' +
      'keeps its newest rows, so this is not every payment since the rail opened.',
  })
}

/** The JSON body for a found transaction, with every link derived from the registry. */
function view(chain: ChainDescriptor, r: Extract<FetchTxResult, { ok: true }>) {
  const { record, evidence } = r
  const contracts: Record<string, string> = {}
  for (const op of evidence.operations) if (op.contract) contracts[op.contract] = addressUrl(chain, op.contract)
  for (const a of evidence.auth) {
    if (a.rootInvocation.contract) contracts[a.rootInvocation.contract] = addressUrl(chain, a.rootInvocation.contract)
    if (isContractId(a.address)) contracts[a.address] = addressUrl(chain, a.address)
  }
  return {
    network: chain.caip2,
    chainId: chain.id,
    realMoney: !chain.testnet,
    hash: evidence.hash,
    innerHash: evidence.innerHash,
    ledger: record.ledger,
    createdAt: record.createdAt,
    status: evidence.status,
    resultCode: evidence.resultCode,
    sourceAccount: evidence.sourceAccount,
    feeAccount: evidence.feeAccount,
    feeBump: evidence.feeBump,
    feeChargedStroops: evidence.feeChargedStroops,
    operations: evidence.operations,
    auth: evidence.auth,
    summary: evidence.summary,
    caveats: evidence.caveats,
    fetchedFrom: record.fetchedFrom,
    metaFrom: record.metaFrom,
    metaNote: record.metaNote,
    xdr: { envelope: record.envelopeXdr, result: record.resultXdr },
    explorer: {
      tx: txUrl(chain, evidence.hash),
      sourceAccount: addressUrl(chain, evidence.sourceAccount),
      feeAccount: addressUrl(chain, evidence.feeAccount),
      contracts,
    },
    readAt: new Date().toISOString(),
    note:
      'Decoded from the ledger\'s own envelope and result XDR, read live from Soroban RPC or, past RPC\'s ' +
      'retention of about a week, from Horizon. Signer kinds are named from the OpenZeppelin verifier ' +
      'addresses the registry records for this network. Nothing here is a signature of ours.',
  }
}

export function createStellarEvidenceRoutes(deps: StellarEvidenceDeps = {}) {
  return async function handleStellarEvidenceRoutes(ctx: RouteCtx): Promise<boolean> {
    const { req, res, url } = ctx
    if (req.method !== 'GET') return false
    if (RECEIPTS_PATHS.has(url.pathname)) {
      await handleReceipts(ctx, deps)
      return true
    }
    const m = PATH.exec(url.pathname)
    if (!m) return false

    const chain = stellarChain(url.searchParams.get('network'))
    if (!chain) {
      const names = CHAINS.filter((c) => c.ecosystem === 'stellar').map((c) => `${c.id} (${c.caip2})`)
      sendJson(res, 400, { error: 'bad_request', reason: `network must name a Stellar chain: ${names.join(' or ')}. It is never guessed.` })
      return true
    }
    let hash: string
    try {
      hash = decodeURIComponent(m[1] as string).trim().toLowerCase()
    } catch {
      hash = ''
    }
    if (!/^[0-9a-f]{64}$/.test(hash)) {
      sendJson(res, 400, { error: 'bad_request', reason: 'the hash must be 64 hex characters' })
      return true
    }

    const key = `${chain.caip2}:${hash}`
    const hit = cache.get(key)
    if (hit) {
      sendJson(res, 200, view(chain, hit))
      return true
    }

    const r = await fetchTxEvidence(chain, hash, { fetch: deps.fetch, env: deps.env, retryDelayMs: deps.retryDelayMs })
    if (r.ok) {
      if (cache.size >= CACHE_MAX) {
        const oldest = cache.keys().next().value
        if (oldest !== undefined) cache.delete(oldest)
      }
      cache.set(key, r)
      sendJson(res, 200, view(chain, r))
      return true
    }
    const tried = r.tried.map((t) => ({ source: t.source, host: t.host, outcome: t.outcome }))
    if (r.code === 'bad_request') sendJson(res, 400, { error: 'bad_request', reason: r.reason })
    else if (r.code === 'not_found') sendJson(res, 404, { error: 'not_found', reason: r.reason, network: chain.caip2, tried })
    else sendJson(res, 502, { error: 'read_failed', reason: r.reason, network: chain.caip2, tried, at: new Date().toISOString() })
    return true
  }
}

export const handleStellarEvidenceRoutes = createStellarEvidenceRoutes()
