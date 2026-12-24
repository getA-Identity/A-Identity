/**
 * stellarPaywall: the stock x402 Express middleware with a gate around it.
 *
 * The payment protocol is not reimplemented here. @x402/express decodes the payment,
 * builds the 402 challenge, holds the handler's response and releases it only after the
 * facilitator settled. This file adds what a seller needs on top:
 *
 *   1. Fail closed. An invalid configuration, an unreachable facilitator, a trust hook
 *      that fails or a settlement that is not confirmed all refuse. None of them serves.
 *   2. One behaviour for a settlement that was broadcast and is not confirmed: 503 with
 *      Retry-After, and the same payment is never sent to settle a second time.
 *   3. An optional verdict on the payer before serving.
 *   4. A receipt that names the kit version and the transaction.
 *
 * The seams are small on purpose: a FacilitatorClient wrapper (the guard), and one patch of
 * res.json and res.send so a refusal decided inside the guard reaches the buyer with its
 * own status and Retry-After instead of the stock 402 or 502.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash } from 'node:crypto'

import { FacilitatorResponseError, type FacilitatorClient, type RoutesConfig } from '@x402/core/server'
import type { PaymentPayload, PaymentRequirements, SettleResponse, SupportedResponse, VerifyResponse } from '@x402/core/types'
import { ExpressAdapter, paymentMiddlewareFromHTTPServer, x402HTTPResourceServer, x402ResourceServer } from '@x402/express'
import { DEFAULT_TESTNET_RPC_URL } from '@x402/stellar'
import { ExactStellarScheme } from '@x402/stellar/exact/server'
import type { NextFunction, Request, RequestHandler, Response } from 'express'

import { validateConfig, type ResolvedConfig, type SettlementState, type StellarNetwork, type StellarPaywallConfig } from './config.js'
import { buildFacilitator } from './facilitator.js'
import { KIT_HEADER, RECEIPT_HEADER, buildReceipt, encodeReceipt, explorerTxUrl, type PaywallReceipt } from './receipt.js'
import { isVerdict, type TrustVerdict } from './trust.js'
import { KIT_ID } from './version.js'

export type RefusalCode =
  | 'paywall_not_configured'
  | 'paywall_mounted_under_prefix'
  | 'facilitator_unreachable'
  | 'facilitator_refused'
  | 'trust_hook_failed'
  | 'payer_refused'
  | 'settlement_pending'
  | 'settlement_in_progress'
  | 'settlement_unresolved'
  | 'payment_already_used'

type Refusal = { status: number; retryable: boolean; body: Record<string, unknown> }

type PaymentEntry = {
  state: 'in_flight' | 'pending' | 'settled' | 'served' | 'failed' | 'unresolved'
  resource: string
  firstSeen: number
  transaction?: string
  payer?: string
  amount: string
  asset: string
  priceUsd: string | null
  trust?: Pick<TrustVerdict, 'verdict' | 'reasons'>
}

type RequestState = {
  /** sha256 of the payment header: one signed payment, one key. */
  key: string | null
  resource: string
  priceUsd: string | null
  res: Response
  payer?: string
  trust?: Pick<TrustVerdict, 'verdict' | 'reasons'>
  refusal?: Refusal
  refusalApplied?: boolean
}

const MAX_ENTRIES = 10_000
const ENTRY_TTL_MS = 24 * 60 * 60 * 1000
const SUPPORTED_TIMEOUT_MS = 15_000

class TimeoutError extends Error {
  constructor(what: string, ms: number) {
    super(`${what} did not answer within ${ms} ms`)
    this.name = 'TimeoutError'
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(what, ms)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

function paymentHeader(req: Request): string | undefined {
  const v = req.header('payment-signature') || req.header('x-payment')
  return v && v.trim() ? v.trim() : undefined
}

/** What a thrown settle error means for the buyer's money. */
export function classifySettleError(e: unknown): { kind: 'pending'; transaction?: string } | { kind: 'refused'; status: number } | { kind: 'failed' } {
  const err = (typeof e === 'object' && e !== null ? e : {}) as { name?: unknown; statusCode?: unknown; transaction?: unknown; ambiguous?: unknown; extra?: unknown; message?: unknown }
  const transaction = typeof err.transaction === 'string' && err.transaction ? err.transaction : undefined
  const pending = { kind: 'pending' as const, ...(transaction ? { transaction } : {}) }
  if (err.name === 'TimeoutError' || err.name === 'FacilitatorTimeoutError' || err.name === 'AbortError') return pending
  // A transaction hash means the payment was broadcast, whatever status came with it.
  // Only the ledger can say what became of it.
  if (transaction) return pending
  // The request may have left this machine before the connection failed.
  if (e instanceof TypeError) return pending
  let status = typeof err.statusCode === 'number' ? err.statusCode : undefined
  if (status === undefined && typeof err.message === 'string') {
    const m = /\((\d{3})\)/.exec(err.message)
    if (m) status = Number(m[1])
  }
  const ambiguous = err.ambiguous === true || (typeof err.extra === 'object' && err.extra !== null && (err.extra as { ambiguous?: unknown }).ambiguous === true)
  if (ambiguous || status === 202) return pending
  if (status === 401 || status === 403 || status === 404 || status === 429 || status === 501 || status === 503) return { kind: 'refused', status }
  // A gateway error says nothing about whether the facilitator broadcast.
  if (status === 500 || status === 502 || status === 504) return pending
  return { kind: 'failed' }
}

async function rpcConfirm(rpcUrl: string, transaction: string): Promise<SettlementState> {
  const res = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getTransaction', params: { hash: transaction } }),
    signal: AbortSignal.timeout(8000),
  })
  if (!res.ok) return 'pending'
  const status = ((await res.json()) as { result?: { status?: unknown } }).result?.status
  return status === 'SUCCESS' ? 'confirmed' : status === 'FAILED' ? 'failed' : 'pending'
}

/**
 * The gate around the facilitator. Every outcome that is not a confirmed settlement leaves
 * through here as a refusal, and every payment is remembered so it settles at most once.
 */
class GuardedFacilitator implements FacilitatorClient {
  readonly payments = new Map<string, PaymentEntry>()
  private supported?: SupportedResponse

  constructor(
    private readonly inner: FacilitatorClient,
    private readonly config: ResolvedConfig,
    private readonly als: AsyncLocalStorage<RequestState>,
  ) {}

  refusal(code: RefusalCode, status: number, text: string, extra: Record<string, unknown> = {}, canRetry = true): Refusal {
    const retryable = canRetry && status === 503 && code !== 'paywall_not_configured' && code !== 'paywall_mounted_under_prefix'
    return {
      status,
      retryable,
      body: {
        error: code,
        message: text,
        retryable,
        ...(retryable ? { retryAfterSeconds: this.config.retryAfterSeconds } : {}),
        ...extra,
        kit: KIT_ID,
      },
    }
  }

  private refuse(refusal: Refusal): void {
    const st = this.als.getStore()
    if (st && !st.refusal) st.refusal = refusal
  }

  async getSupported(): Promise<SupportedResponse> {
    if (this.supported) return this.supported
    const raw = await withTimeout(this.inner.getSupported(), SUPPORTED_TIMEOUT_MS, 'the facilitator')
    const supported: SupportedResponse = { kinds: raw.kinds ?? [], extensions: raw.extensions ?? [], signers: raw.signers ?? {} }
    const ok = supported.kinds.some((k) => k.x402Version === 2 && k.scheme === 'exact' && (k.network === this.config.network || k.network === 'stellar:*'))
    if (!ok) throw new FacilitatorResponseError(`the facilitator does not list the exact scheme on ${this.config.network}`)
    this.supported = supported
    return supported
  }

  async verify(paymentPayload: PaymentPayload, requirements: PaymentRequirements): Promise<VerifyResponse> {
    let result: VerifyResponse
    try {
      result = await withTimeout(this.inner.verify(paymentPayload, requirements), this.config.settleTimeoutMs, 'the facilitator')
    } catch (e) {
      // The stock client throws VerifyError when the facilitator ANSWERED and said no.
      // That is an invalid payment, which the stock middleware turns into a 402.
      if (e instanceof Error && e.name === 'VerifyError') throw e
      this.refuse(this.refusal('facilitator_unreachable', 503, `the facilitator could not verify this payment: ${message(e)}. Nothing was charged.`))
      throw new FacilitatorResponseError(`facilitator unreachable: ${message(e)}`)
    }
    if (!result.isValid) return result

    const st = this.als.getStore()
    if (st && result.payer) st.payer = result.payer
    const trust = this.config.trust
    if (!trust) return result

    const refuseHook = (why: string): VerifyResponse => {
      this.refuse(this.refusal('trust_hook_failed', 503, `the trust check on the payer could not be completed: ${why}. Nothing was charged.`))
      return { isValid: false, invalidReason: 'trust_hook_failed', invalidMessage: why, ...(result.payer ? { payer: result.payer } : {}) }
    }
    if (!result.payer) return refuseHook('the facilitator did not name the payer')
    let verdict: unknown
    try {
      verdict = await withTimeout(
        Promise.resolve().then(() => trust.check({ payer: result.payer as string, network: this.config.network, payTo: requirements.payTo, amount: requirements.amount, asset: requirements.asset })),
        trust.timeoutMs ?? 5000,
        'the trust hook',
      )
    } catch (e) {
      return refuseHook(message(e))
    }
    if (!isVerdict(verdict)) return refuseHook('the trust hook answered without a verdict of ALLOW, WARN or DENY')
    const reasons = Array.isArray(verdict.reasons) ? verdict.reasons.filter((r): r is string => typeof r === 'string') : []
    if (verdict.verdict === 'DENY' || (verdict.verdict === 'WARN' && trust.blockOn === 'WARN')) {
      this.refuse(this.refusal('payer_refused', 403, `the seller's trust check answered ${verdict.verdict} for this payer. Nothing was charged.`, { verdict: verdict.verdict, reasons, payer: result.payer }))
      return { isValid: false, invalidReason: 'payer_refused', invalidMessage: `trust verdict ${verdict.verdict}`, payer: result.payer }
    }
    if (st) st.trust = { verdict: verdict.verdict, reasons }
    return result
  }

  private pendingRefusal(entry: PaymentEntry): Refusal {
    return this.refusal(
      'settlement_pending',
      503,
      'The payment was sent to the network and is not confirmed yet. Repeat the same request with the same payment header. Do not sign a new payment.',
      entry.transaction ? { transaction: entry.transaction, explorerUrl: explorerTxUrl(this.config.network, entry.transaction) } : {},
    )
  }

  private remember(key: string, entry: PaymentEntry): void {
    if (this.payments.size >= MAX_ENTRIES) {
      const cutoff = Date.now() - ENTRY_TTL_MS
      for (const [k, v] of this.payments) if (v.firstSeen < cutoff) this.payments.delete(k)
      // Still full: drop the oldest finished entry. An open one is never dropped.
      if (this.payments.size >= MAX_ENTRIES) {
        for (const [k, v] of this.payments) {
          if (v.state === 'served' || v.state === 'failed') {
            this.payments.delete(k)
            break
          }
        }
      }
    }
    this.payments.set(key, entry)
  }

  async settle(paymentPayload: PaymentPayload, requirements: PaymentRequirements): Promise<SettleResponse> {
    const st = this.als.getStore()
    // Outside a request of this middleware there is no response to hold back. Refuse.
    if (!st || !st.key) throw new FacilitatorResponseError('settle was called outside a paywall request')
    const key = st.key
    const known = this.payments.get(key)
    if (known) {
      // The middleware answers a known payment before it gets here. Reaching this line
      // means two requests raced, and the second one must not settle.
      this.refuse(this.refusal('settlement_in_progress', 503, 'This payment is already being settled. Repeat the same request with the same payment header.'))
      throw new FacilitatorResponseError('payment already in settlement')
    }
    const entry: PaymentEntry = {
      state: 'in_flight',
      resource: st.resource,
      firstSeen: Date.now(),
      amount: requirements.amount,
      asset: requirements.asset,
      priceUsd: st.priceUsd,
      ...(st.payer ? { payer: st.payer } : {}),
      ...(st.trust ? { trust: st.trust } : {}),
    }
    this.remember(key, entry)

    const toPending = (transaction?: string): never => {
      entry.state = 'pending'
      if (transaction) entry.transaction = transaction
      this.refuse(this.pendingRefusal(entry))
      throw new FacilitatorResponseError('settlement pending')
    }

    const call = Promise.resolve().then(() => this.inner.settle(paymentPayload, requirements))
    let result: SettleResponse
    try {
      result = await withTimeout(call, this.config.settleTimeoutMs, 'the facilitator')
    } catch (e) {
      if (e instanceof TimeoutError) {
        // The facilitator may still answer. Keep its late answer, so the buyer's retry can
        // be served or refused on fact instead of on a guess.
        call.then(
          (late) => {
            if (entry.state !== 'pending') return
            if (late.success && late.transaction) {
              entry.state = 'settled'
              entry.transaction = late.transaction
              if (late.payer) entry.payer = late.payer
            } else if (late.transaction) {
              // Broadcast, outcome not known to the facilitator: the ledger read decides.
              entry.transaction = late.transaction
            } else if (!late.success && (late.extra as { ambiguous?: unknown } | undefined)?.ambiguous !== true) {
              entry.state = 'failed'
            }
          },
          (lateError) => {
            if (entry.state !== 'pending') return
            const c = classifySettleError(lateError)
            if (c.kind !== 'pending') entry.state = 'failed'
            else if (c.transaction) entry.transaction = c.transaction
          },
        )
        return toPending()
      }
      const c = classifySettleError(e)
      if (c.kind === 'pending') return toPending(c.transaction)
      this.payments.delete(key)
      if (c.kind === 'refused') {
        // A busy facilitator (429, 503) is worth another try. A missing key or an account
        // that is not allowlisted is not, until the seller fixes it.
        this.refuse(this.refusal('facilitator_refused', 503, `The facilitator did not take this payment (HTTP ${c.status}): ${message(e)}. Nothing was charged.`, {}, c.status === 429 || c.status === 503))
        throw new FacilitatorResponseError(`facilitator refused: ${message(e)}`)
      }
      throw e
    }

    if (!result.success) {
      // The stock Stellar facilitator answers success false WITH the transaction hash when
      // it broadcast the payment and its own poll did not see it confirmed. That is not a
      // refusal: the payment may still land, so the buyer must not be told to pay again.
      if (result.transaction || (result.extra as { ambiguous?: unknown } | undefined)?.ambiguous === true) return toPending(result.transaction || undefined)
      this.payments.delete(key)
      return result
    }
    // A success without a transaction hash is a claim, and a claim is not served.
    if (!result.transaction) return toPending()

    entry.state = 'served'
    entry.transaction = result.transaction
    if (result.payer) entry.payer = result.payer
    await this.release(st.res, entry)
    return result
  }

  /** Put the receipt on the response and tell the seller. Runs once per settled request. */
  async release(res: Response, entry: PaymentEntry): Promise<PaywallReceipt> {
    const receipt = buildReceipt({
      network: this.config.network,
      transaction: entry.transaction as string,
      payer: entry.payer ?? null,
      payTo: this.config.payTo,
      amount: entry.amount,
      asset: entry.asset,
      priceUsd: entry.priceUsd,
      resource: entry.resource,
      facilitator: this.config.facilitatorLabel,
      settledAt: new Date().toISOString(),
      ...(entry.trust ? { trust: entry.trust } : {}),
    })
    res.setHeader(RECEIPT_HEADER, encodeReceipt(receipt))
    res.setHeader(KIT_HEADER, KIT_ID)
    if (this.config.onReceipt) {
      try {
        await this.config.onReceipt(receipt)
      } catch (e) {
        // The buyer paid and the ledger says so. A seller callback that fails must not
        // take the paid content away from them.
        this.config.logger(`[stellar-paywall] onReceipt threw for ${receipt.transaction}: ${message(e)}`)
      }
    }
    return receipt
  }

  /** Read an unconfirmed settlement again. Never throws; unknown stays pending. */
  async confirm(transaction: string): Promise<SettlementState> {
    try {
      if (this.config.confirmSettlement) return await this.config.confirmSettlement(transaction, this.config.network)
      const rpcUrl = this.config.rpcUrl ?? (this.config.network === 'stellar:testnet' ? DEFAULT_TESTNET_RPC_URL : undefined)
      if (!rpcUrl) return 'pending'
      return await rpcConfirm(rpcUrl, transaction)
    } catch {
      return 'pending'
    }
  }
}

function send(res: Response, refusal: Refusal, retryAfterSeconds: number): void {
  res.status(refusal.status)
  if (refusal.retryable) res.setHeader('Retry-After', String(retryAfterSeconds))
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader(KIT_HEADER, KIT_ID)
  res.json(refusal.body)
}

function routeContext(req: Request) {
  const path = req.path
  let decodedPath = path
  try {
    decodedPath = decodeURIComponent(path)
  } catch {
    decodedPath = path
  }
  return { adapter: new ExpressAdapter(req), path, decodedPath, method: req.method, paymentHeader: paymentHeader(req) }
}

function stockRoutes(routes: { key: string; priceUsd: string; description?: string; mimeType?: string }[], network: StellarNetwork, payTo: string): RoutesConfig {
  const out: Record<string, unknown> = {}
  for (const r of routes) {
    out[r.key] = {
      accepts: { scheme: 'exact', network, payTo, price: `$${r.priceUsd}` },
      ...(r.description ? { description: r.description } : {}),
      ...(r.mimeType ? { mimeType: r.mimeType } : {}),
    }
  }
  return out as RoutesConfig
}

const NEVER: FacilitatorClient = {
  verify: () => Promise.reject(new Error('paywall not configured')),
  settle: () => Promise.reject(new Error('paywall not configured')),
  getSupported: () => Promise.reject(new Error('paywall not configured')),
}
/** A syntactically valid account used only to compile route patterns. Never paid. */
const PLACEHOLDER_ACCOUNT = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF'

/**
 * The middleware an invalid configuration becomes. It refuses, with the list of problems.
 * When the route list itself is readable, only those routes refuse and the seller's free
 * routes keep working; when it is not, everything behind the middleware refuses.
 */
function refusingMiddleware(problems: string[], routeKeys: string[] | null, logger: (m: string) => void): RequestHandler {
  logger(`[stellar-paywall] NOT CONFIGURED, paid routes will answer 503:\n- ${problems.join('\n- ')}`)
  let isProtected: ((req: Request) => boolean) | null = null
  if (routeKeys) {
    try {
      const routes = stockRoutes(routeKeys.map((key) => ({ key, priceUsd: '1' })), 'stellar:testnet', PLACEHOLDER_ACCOUNT)
      const matcher = new x402HTTPResourceServer(new x402ResourceServer(NEVER), routes)
      isProtected = (req) => matcher.requiresPayment(routeContext(req))
    } catch {
      isProtected = null
    }
  }
  return (req, res, next) => {
    let gated = true
    if (isProtected && !req.baseUrl) {
      try {
        gated = isProtected(req)
      } catch {
        gated = true
      }
    }
    if (!gated) return next()
    res.status(503)
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader(KIT_HEADER, KIT_ID)
    res.json({
      error: 'paywall_not_configured',
      message: 'This paywall is not configured, so the paid route refuses instead of serving for free. Nothing was charged.',
      retryable: false,
      problems,
      kit: KIT_ID,
    })
  }
}

/**
 * Express middleware that puts a USDC-on-Stellar price on the listed routes.
 *
 * Mount it at the application root, before the routes it protects:
 *
 *   app.use(stellarPaywall({ network, payTo, routes, facilitator }))
 *
 * It never throws for a bad configuration. It returns a middleware that refuses.
 */
export function stellarPaywall(input: StellarPaywallConfig): RequestHandler {
  const checked = validateConfig(input)
  if (!checked.ok) return refusingMiddleware(checked.problems, checked.routeKeys, checked.logger)
  const config = checked.config

  const als = new AsyncLocalStorage<RequestState>()
  let guard: GuardedFacilitator
  let httpServer: x402HTTPResourceServer
  let stock: (req: Request, res: Response, next: NextFunction) => Promise<void>
  try {
    guard = new GuardedFacilitator(buildFacilitator(config), config, als)
    const resourceServer = new x402ResourceServer(guard).register(config.network, new ExactStellarScheme())
    httpServer = new x402HTTPResourceServer(resourceServer, stockRoutes(config.routes, config.network, config.payTo))
    // The kit starts the stock server itself (see `ready` below), so no network call is
    // made while the seller's application is still booting.
    stock = paymentMiddlewareFromHTTPServer(httpServer, undefined, undefined, false)
  } catch (e) {
    return refusingMiddleware([`the stock x402 middleware could not be built: ${message(e)}`], config.routes.map((r) => r.key), config.logger)
  }
  const priceOf = new Map(config.routes.map((r) => [r.key, r.priceUsd]))
  // Asks the facilitator what it supports and checks the routes against it. Remembered
  // once it succeeded; a failure is tried again on the next paid request.
  let ready: Promise<void> | null = null
  const ensureReady = (): Promise<void> => {
    // The guard is asked first: its error says what is wrong, where the stock server
    // only reports that nothing was loaded.
    ready ??= guard
      .getSupported()
      .then(() => httpServer.initialize())
      .catch((e: unknown) => {
        ready = null
        throw e
      })
    return ready
  }

  return (req, res, next) => {
    void (async () => {
      if (req.baseUrl) {
        // Route keys are matched against the path below the mount point. Under a prefix
        // "GET /api/data" would never match and the route would be served for free.
        send(res, guard.refusal('paywall_mounted_under_prefix', 503, 'Mount stellarPaywall at the application root with app.use(stellarPaywall(...)); under a path prefix its route list cannot be matched, so it refuses.'), config.retryAfterSeconds)
        return
      }
      if (!httpServer.requiresPayment(routeContext(req))) return next()

      try {
        await ensureReady()
      } catch (e) {
        send(res, guard.refusal('facilitator_unreachable', 503, `The payment facilitator cannot be used right now: ${message(e)}. Nothing was charged.`), config.retryAfterSeconds)
        return
      }

      const resource = `${req.method} ${req.path}`
      const header = paymentHeader(req)
      const key = header ? createHash('sha256').update(header).digest('hex') : null
      const entry = key ? guard.payments.get(key) : undefined
      if (key && entry) {
        if (entry.resource !== resource || entry.state === 'served') {
          send(res, guard.refusal('payment_already_used', 409, 'This payment was already used for a request. Sign a new payment for a new request.', entry.state === 'served' && entry.transaction ? { transaction: entry.transaction } : {}), config.retryAfterSeconds)
          return
        }
        if (entry.state === 'in_flight') {
          send(res, guard.refusal('settlement_in_progress', 503, 'This payment is being settled right now. Repeat the same request with the same payment header.'), config.retryAfterSeconds)
          return
        }
        if (entry.state === 'pending') {
          const read = entry.transaction ? await guard.confirm(entry.transaction) : 'pending'
          if (entry.state === 'pending') {
            if (read === 'confirmed') entry.state = 'settled'
            else if (read === 'failed') entry.state = 'failed'
            else if (Date.now() - entry.firstSeen > config.pendingTtlMs) entry.state = 'unresolved'
          }
        }
        // `entry.state` is re-read on purpose: the awaits above let another request move it.
        const state = entry.state as PaymentEntry['state']
        if (state === 'pending' || state === 'in_flight') {
          send(res, guard.refusal('settlement_pending', 503, 'The payment was sent to the network and is not confirmed yet. Repeat the same request with the same payment header. Do not sign a new payment.', entry.transaction ? { transaction: entry.transaction, explorerUrl: explorerTxUrl(config.network, entry.transaction) } : {}), config.retryAfterSeconds)
          return
        }
        if (state === 'unresolved') {
          send(res, guard.refusal('settlement_unresolved', 409, 'The outcome of this payment could not be read in time. It is not retried and nothing is served for it. Check the transaction or the payer account history before paying again, and contact the seller with this response.', entry.transaction ? { transaction: entry.transaction, explorerUrl: explorerTxUrl(config.network, entry.transaction) } : {}), config.retryAfterSeconds)
          return
        }
        if (state === 'served') {
          send(res, guard.refusal('payment_already_used', 409, 'This payment was already used for a request. Sign a new payment for a new request.'), config.retryAfterSeconds)
          return
        }
        if (state === 'settled') {
          // Confirmed after the first answer said pending. Serve it once, with its receipt.
          entry.state = 'served'
          const receipt = await guard.release(res, entry)
          res.setHeader('PAYMENT-RESPONSE', Buffer.from(JSON.stringify({ success: true, transaction: receipt.transaction, network: receipt.network, ...(receipt.payer ? { payer: receipt.payer } : {}) })).toString('base64'))
          res.setHeader('Access-Control-Expose-Headers', `PAYMENT-RESPONSE, ${RECEIPT_HEADER}, ${KIT_HEADER}`)
          return next()
        }
        // failed: the ledger refused it, so the stock flow may judge the header afresh.
        guard.payments.delete(key)
      }

      const state: RequestState = { key, resource, priceUsd: priceOf.get(resource) ?? null, res }
      // One patch, for the request's lifetime: when the guard decided a refusal, the
      // stock middleware's 402 or 502 is replaced by that refusal. Anything else passes.
      const json = res.json.bind(res)
      const sendBody = res.send.bind(res)
      const swap = (): boolean => {
        if (!state.refusal || state.refusalApplied) return false
        state.refusalApplied = true
        res.removeHeader('PAYMENT-REQUIRED')
        res.removeHeader('PAYMENT-RESPONSE')
        res.status(state.refusal.status)
        if (state.refusal.retryable) res.setHeader('Retry-After', String(config.retryAfterSeconds))
        res.setHeader('Cache-Control', 'no-store')
        res.setHeader(KIT_HEADER, KIT_ID)
        return true
      }
      res.json = ((body?: unknown) => (swap() ? json(state.refusal?.body) : json(body))) as Response['json']
      res.send = ((body?: unknown) => (swap() ? json(state.refusal?.body) : sendBody(body))) as Response['send']
      await als.run(state, () => stock(req, res, next))
    })().catch((e: unknown) => {
      config.logger(`[stellar-paywall] unexpected error, request refused: ${message(e)}`)
      if (!res.headersSent) {
        res.status(500)
        res.setHeader(KIT_HEADER, KIT_ID)
        res.json({ error: 'paywall_error', message: 'The paywall failed and refused the request. Nothing was served.', kit: KIT_ID })
      }
    })
  }
}
