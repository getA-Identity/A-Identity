/**
 * GET /api/stellar/payee-check?account=<G... or C...>&network=<stellar:pubnet|stellar:testnet>
 *
 * The basic Stellar payee check, free and read-only: is this an account USDC can be paid to,
 * and does anything on the ledger say who it is. Every decision lives in
 * ../chains/stellar/payee-check.ts (one rule table, repeated in the answer); this file
 * validates the request, calls it, caches the answer briefly and picks a status code.
 *
 * The network is never guessed: an account can exist on pubnet and not on testnet, and a
 * verdict for the wrong network would read as a verdict for the right one.
 *
 * A computed verdict is 200 whatever it says, DENY for a malformed address included, because
 * "this is not an address" is an answer about the payee. Only a request this route cannot
 * read (no network, no account, an oversized account) is 400.
 *
 * Free and public, so it is bounded twice, like /api/algorand/check: per client IP in
 * rate-budget.ts (bucket stellar-payee-check), and by a 60 s per-question cache here. An
 * answer in which a read failed is not cached, so asking again really asks again.
 */
import { CHAINS } from '../chains/index.js'
import type { ChainDescriptor } from '../chains/types.js'
// Direct, like stellar-evidence-routes.ts reaches into the Stellar adapter: the payee check is
// Stellar-only and is not part of the chains barrel.
import { PAYEE_THRESHOLDS, checkStellarPayee, type PayeeCheckDeps, type PayeeCheckResult } from '../chains/stellar/payee-check.js'
import { sendJson, type RouteCtx } from './shared.js'

const TTL_MS = 60_000
const MAX_ENTRIES = 500
const answers = new Map<string, { at: number; result: PayeeCheckResult }>()

/** TEST ONLY: forget every cached answer. */
export function __clearStellarPayeeCacheForTests(): void {
  answers.clear()
}

/** A Stellar chain by registry id or CAIP-2, or null. */
function stellarChain(want: string | null): ChainDescriptor | null {
  if (!want || !want.trim()) return null
  const key = want.trim()
  return CHAINS.find((c) => c.ecosystem === 'stellar' && (c.id === key || c.caip2 === key)) ?? null
}

export function createStellarPayeeRoutes(deps: PayeeCheckDeps = {}) {
  return async function handleStellarPayeeRoutes(ctx: RouteCtx): Promise<boolean> {
    const { req, res, url } = ctx
    if (!(req.method === 'GET' && url.pathname === '/api/stellar/payee-check')) return false

    const chain = stellarChain(url.searchParams.get('network'))
    if (!chain) {
      const names = CHAINS.filter((c) => c.ecosystem === 'stellar').map((c) => `${c.id} (${c.caip2})`)
      sendJson(res, 400, { error: 'bad_request', reason: `network must name a Stellar chain: ${names.join(' or ')}. It is never guessed.` })
      return true
    }
    const account = (url.searchParams.get('account') ?? '').trim()
    if (!account || account.length > PAYEE_THRESHOLDS.maxAccountChars) {
      sendJson(res, 400, { error: 'bad_request', reason: 'account must be one Stellar address: a G... account or a C... contract.' })
      return true
    }

    const key = `${chain.caip2}:${account}`
    const now = (deps.now ?? (() => new Date()))().getTime()
    const hit = answers.get(key)
    if (hit && now - hit.at < TTL_MS) {
      res.setHeader('Cache-Control', 'public, max-age=60')
      sendJson(res, 200, hit.result)
      return true
    }

    const result = await checkStellarPayee(chain, account, deps)
    const complete = Object.values(result.reads).every((r) => r.status !== 'failed')
    if (complete) {
      if (answers.size >= MAX_ENTRIES) answers.delete(answers.keys().next().value as string)
      answers.set(key, { at: now, result })
      res.setHeader('Cache-Control', 'public, max-age=60')
    } else {
      res.setHeader('Cache-Control', 'no-store')
    }
    sendJson(res, 200, result)
    return true
  }
}

export const handleStellarPayeeRoutes = createStellarPayeeRoutes()
