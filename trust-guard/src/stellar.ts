/**
 * @a-identity/trust-guard/stellar
 *
 * Check a Stellar payee, then pay its x402 paywall in USDC, from an account whose key stays
 * with the caller.
 *
 *   import { Keypair } from '@stellar/stellar-sdk'
 *   import { payStellar } from '@a-identity/trust-guard/stellar'
 *
 *   const { response, receipt } = await payStellar({
 *     url: 'https://seller.example/paid/report',
 *     network: 'stellar:testnet',
 *     maxAmountUsd: 1,
 *     signer: Keypair.fromSecret(process.env.AGENT_STELLAR_SECRET!),
 *   })
 *
 * The order is fixed, and nothing is signed before the last step:
 *
 *  1. The A-Identity payee check answers ALLOW, WARN or DENY about the account that would be
 *     paid. DENY throws, whatever `denyOn` says. WARN throws too unless the caller passes
 *     denyOn: ['DENY'], the same rule guard() applies on every other rail.
 *  2. The seller's 402 is read and the entry for the requested network is validated: the asset
 *     must be the Circle USDC contract of that network, the amount at or under
 *     `maxAmountUsd`, and payTo the account that was checked.
 *  3. One Soroban authorization entry is built HERE, for transfer(buyer, payTo, amount) on
 *     that USDC contract, and signed by the caller's signer. No RPC or seller answer is ever
 *     signed: the only thing read from the network is the current ledger number, which sets
 *     how long the signature stays valid.
 *  4. The request is sent again with the PAYMENT-SIGNATURE header. The seller assembles, pays
 *     the network fee and submits, so the buyer needs USDC with a trustline and no XLM for
 *     this call.
 *
 * What comes back is the seller's response and a receipt. The amount, asset, payee, payer and
 * network in the receipt are what was signed here. The transaction hash is the seller's
 * report: this package does not read the ledger to confirm it, so the receipt says `reported`,
 * never settled. Look the hash up on the explorer link before treating a payment as settled in
 * your own books.
 *
 * The package never holds, reads or stores a key. `signer` is a Keypair the caller built, or a
 * public key with a sign callback, so the key can live in a wallet, an HSM or another process.
 *
 * Needs the `@stellar/stellar-sdk` package (an optional peer dependency):
 * `npm install @stellar/stellar-sdk`.
 */
import { requireSecureBaseUrl, TrustDenyError, TrustOracleError, UnusableVerdictError } from './index.js'
import type { Decision, FetchLike, RiskVerdict } from './index.js'
import { SpendCapError } from './algorand.js'
import { STELLAR_NETWORKS } from './stellar.generated.js'

export { SpendCapError, STELLAR_NETWORKS }

/** The x402 network strings this module pays on. */
export type StellarNetwork = keyof typeof STELLAR_NETWORKS

export const DEFAULT_STELLAR_CHECK_BASE_URL = 'https://a-identity.xyz'
export const STELLAR_PAYEE_CHECK_PATH = '/api/stellar/payee-check'
/** How many ledgers past the current one a signature stays valid, unless the caller says. */
export const DEFAULT_VALID_FOR_LEDGERS = 100
const MIN_VALID_FOR_LEDGERS = 20
const MAX_VALID_FOR_LEDGERS = 1000

export type StellarPaymentCode =
  | 'SDK_MISSING'
  | 'BAD_OPTIONS'
  | 'NO_STELLAR_OFFER'
  | 'WRONG_ASSET'
  | 'BAD_AMOUNT'
  | 'BAD_PAYEE'
  | 'PAYEE_MISMATCH'
  | 'WRONG_PASSPHRASE'
  | 'RPC_UNAVAILABLE'
  | 'SIGNER_REFUSED'
  | 'PAYMENT_REFUSED'
  | 'PAYMENT_UNKNOWN'
  | 'SELLER_ERROR'

/**
 * Thrown when a Stellar payment cannot be made safely, or the seller refused it. When
 * `validUntilLedger` is set, an authorization WAS signed and sent: the seller can still redeem
 * it until that ledger, so do not sign a second one for the same purchase before then.
 * PAYMENT_UNKNOWN is the case with no answer at all: the paid request failed on the way, so
 * the seller may or may not hold the authorization.
 */
export class StellarPaymentError extends Error {
  readonly code: StellarPaymentCode
  readonly status?: number
  readonly data?: unknown
  readonly validUntilLedger?: number
  constructor(code: StellarPaymentCode, message: string, o: { status?: number; data?: unknown; validUntilLedger?: number } = {}) {
    super(message)
    this.name = 'StellarPaymentError'
    this.code = code
    if (o.status !== undefined) this.status = o.status
    if (o.data !== undefined) this.data = o.data
    if (o.validUntilLedger !== undefined) this.validUntilLedger = o.validUntilLedger
  }
}

/** The payee check's answer, as GET /api/stellar/payee-check returns it. */
export interface StellarPayeeCheck {
  verdict: Decision
  reasons: string[]
  facts?: Record<string, unknown>
  rules?: unknown[]
  network?: string
  checkedAt?: string
  source?: unknown
  reads?: Record<string, unknown>
  [k: string]: unknown
}

/**
 * Thrown when the payee check stops a payment. It is a TrustDenyError, so code that already
 * catches that around guard() catches this too. `verdict.tool` is 'stellar_payee_check' and
 * `verdict.agentId` is the Stellar account, because no risk_check ran and no agent id exists.
 */
export class StellarPayeeDenyError extends TrustDenyError {
  readonly check: StellarPayeeCheck
  readonly account: string
  constructor(account: string, network: string, check: StellarPayeeCheck) {
    const verdict = {
      tool: 'stellar_payee_check',
      agentId: account,
      decision: check.verdict,
      risk: 'not rated by this check',
      reasons: check.reasons,
      ...(check.checkedAt ? { checkedAt: check.checkedAt } : {}),
    } as unknown as RiskVerdict
    super(verdict)
    const reasons = check.reasons.join('; ') || 'no reasons'
    this.message =
      check.verdict === 'WARN'
        ? `Trust guard stopped before paying ${account} on ${network}: the payee check says WARN (${reasons}). WARN does not pay by itself. To pay on WARN, pass denyOn: ['DENY'] and read the reasons it returns.`
        : `Trust guard blocked the payment to ${account} on ${network}: ${check.verdict} (${reasons})`
    this.name = 'StellarPayeeDenyError'
    this.check = check
    this.account = account
  }
}

/** A Keypair from @stellar/stellar-sdk, or anything shaped like one. */
export interface StellarKeypairSigner {
  publicKey(): string
  sign(data: any): Uint8Array // eslint-disable-line @typescript-eslint/no-explicit-any
}

/**
 * A signer whose key lives somewhere else. `sign` receives the 32-byte payload to sign with
 * the account's Ed25519 key, and the whole preimage as base64 XDR for a signer that wants to
 * show or check what it authorizes. It returns the 64-byte signature.
 */
export interface StellarCallbackSigner {
  publicKey: string
  sign(payload: Uint8Array, preimageXdr: string): Promise<Uint8Array> | Uint8Array
}

export type StellarSigner = StellarKeypairSigner | StellarCallbackSigner

export interface StellarCheckOptions {
  /** Where the payee check lives. Default: the hosted A-Identity instance. */
  baseUrl?: string
  /** Inject a fetch implementation (tests, custom runtimes). */
  fetch?: FetchLike
  /** Which verdicts stop. Default ['DENY', 'WARN']. DENY always stops. */
  denyOn?: Decision[]
}

export interface StellarPayOptions extends StellarCheckOptions {
  /** The seller's paid resource. */
  url: string
  /** Which Stellar network to pay on. An offer on any other network is ignored. */
  network: StellarNetwork
  /** The most this call may pay, in USD. Required: there is no default spending limit. */
  maxAmountUsd: number
  /** Who signs: a Keypair, or a public key with a sign callback. */
  signer: StellarSigner
  /**
   * The account you expect to be paid. When set, it is checked before the seller is contacted
   * at all, and a 402 naming any other payTo is refused. When omitted, the 402's payTo is the
   * account that gets checked, still before anything is signed.
   */
  payee?: string
  /** HTTP method for the paid request. Default POST with a body, GET without. */
  method?: string
  /** Request body. An object is sent as JSON. */
  body?: unknown
  /** Extra request headers. */
  headers?: Record<string, string>
  /** Soroban RPC used to read the current ledger. Default: the registry's public endpoints. */
  rpcUrl?: string
  /** How many ledgers the signature stays valid. Default 100, about eight minutes. */
  validForLedgers?: number
  /**
   * Which address credential to sign. 'address' (the default) is the legacy arm every
   * protocol version accepts. 'address-v2' is the CAP-71 arm that also binds the payer's
   * address into the signed payload.
   */
  credential?: 'address' | 'address-v2'
}

/** What a payable Stellar offer in a 402 says, after validation. */
export interface StellarQuote {
  network: StellarNetwork
  /** The USDC contract of that network. */
  asset: string
  payTo: string
  /** USDC base units, 7 decimals. */
  amountUnits: string
  amountUsd: number
  /** The accepts entry the quote was read from, untouched. */
  accept: Record<string, unknown>
}

export interface StellarReceipt {
  /**
   * reported: the seller served the call and reported a transaction hash. The hash is the
   * seller's word: it is not read back from the ledger here, so this is not proof of settlement.
   * unconfirmed: the seller broadcast the payment and could not confirm it in time (HTTP 202).
   * unreported: the seller served the call and named no transaction hash.
   * In the last two the signed authorization may still be redeemed until `validUntilLedger`,
   * so do not pay again before then without looking at the payer account.
   */
  status: 'reported' | 'unconfirmed' | 'unreported'
  /** The transaction hash as the seller reported it. Not read back from the ledger here. */
  transaction: string | null
  /** Where to look the transaction up. Null when no hash was reported. */
  explorerUrl: string | null
  network: StellarNetwork
  asset: string
  /** USDC base units, 7 decimals: the amount that was signed. */
  amountUnits: string
  amountUsd: number
  /** The account the signed transfer pays. */
  payee: string
  /** The account that signed. */
  payer: string
  /** The last ledger at which the signed authorization can be redeemed. */
  validUntilLedger: number
  /** Which credential arm was signed. */
  credential: 'address' | 'address-v2'
}

export interface StellarPayResult {
  /** The seller's final response, body unread. */
  response: Response
  /** False when the resource asked for no payment, so nothing was signed. */
  paid: boolean
  /** The payee check that let the payment through. Null when nothing needed paying and no payee was named. */
  check: StellarPayeeCheck | null
  /** Null when nothing was paid. */
  receipt: StellarReceipt | null
}

type StellarSdk = typeof import('@stellar/stellar-sdk')

async function loadSdk(): Promise<StellarSdk> {
  try {
    const mod = (await import('@stellar/stellar-sdk')) as StellarSdk & { default?: StellarSdk }
    return mod.Keypair ? mod : (mod.default ?? mod)
  } catch {
    throw new StellarPaymentError('SDK_MISSING', "payStellar needs the '@stellar/stellar-sdk' package: npm install @stellar/stellar-sdk")
  }
}

const DEFAULT_DENY_ON: readonly Decision[] = ['DENY', 'WARN']

function pickFetch(f?: FetchLike): FetchLike {
  const doFetch = f ?? (globalThis as { fetch?: FetchLike }).fetch
  if (!doFetch) throw new StellarPaymentError('BAD_OPTIONS', 'No fetch available; pass opts.fetch.')
  return doFetch
}

function requireNetwork(network: unknown): StellarNetwork {
  if (typeof network === 'string' && Object.prototype.hasOwnProperty.call(STELLAR_NETWORKS, network)) return network as StellarNetwork
  throw new StellarPaymentError('BAD_OPTIONS', `network must be one of ${Object.keys(STELLAR_NETWORKS).join(', ')}, not ${JSON.stringify(network ?? null)}`)
}

async function readJson(res: Response): Promise<unknown> {
  const text = await res.text()
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return { raw: text }
  }
}

function decodeBase64Json(b64: string): unknown {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
  return JSON.parse(new TextDecoder().decode(bytes))
}

function textToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

/**
 * Ask the A-Identity payee check about a Stellar account. Returns the answer when its verdict
 * is ALLOW, WARN or DENY, without judging it: use `guardStellarPayee` to stop on a verdict.
 * Anything that is not a verdict about this network throws, because the next step pays.
 */
export async function checkStellarPayee(account: string, network: StellarNetwork, opts: StellarCheckOptions = {}): Promise<StellarPayeeCheck> {
  requireNetwork(network)
  if (typeof account !== 'string' || !/^[GC][A-Z2-7]{55}$/.test(account)) {
    throw new StellarPaymentError('BAD_PAYEE', `the payee must be a Stellar account (G...) or contract (C...) address, not ${JSON.stringify(account ?? null)}`)
  }
  const base = requireSecureBaseUrl(opts.baseUrl ?? DEFAULT_STELLAR_CHECK_BASE_URL)
  const url = `${base}${STELLAR_PAYEE_CHECK_PATH}?account=${encodeURIComponent(account)}&network=${encodeURIComponent(network)}`
  const res = await pickFetch(opts.fetch)(url, { method: 'GET', headers: { accept: 'application/json' } })
  const data = await readJson(res)
  if (!res.ok) {
    const msg = data && typeof data === 'object' && 'error' in data ? String((data as { error: unknown }).error) : `HTTP ${res.status}`
    throw new TrustOracleError(`the Stellar payee check did not answer (${msg}), so nothing was paid`, res.status, data)
  }
  const check = (data ?? {}) as StellarPayeeCheck
  const verdict: unknown = check.verdict
  if (verdict !== 'ALLOW' && verdict !== 'WARN' && verdict !== 'DENY') {
    throw new UnusableVerdictError('DECISION_UNKNOWN', `the payee check cannot be acted on: the verdict is ${JSON.stringify(verdict ?? null)}, not ALLOW, WARN or DENY`, { verdict: data })
  }
  if (check.network !== undefined && check.network !== network) {
    throw new UnusableVerdictError('CONTEXT_MISMATCH', `the payee check is about ${String(check.network)}, not ${network}`, { verdict: data })
  }
  // The hosted check names the account it read in facts.account; a top-level account is read too.
  const facts = check.facts as { account?: unknown } | null | undefined
  const about = (check as { account?: unknown }).account ?? (facts && typeof facts === 'object' ? facts.account : undefined)
  if (about !== undefined && about !== account) {
    throw new UnusableVerdictError('CONTEXT_MISMATCH', `the payee check is about ${String(about)}, not ${account}`, { verdict: data })
  }
  return { ...check, reasons: Array.isArray(check.reasons) ? check.reasons.map(String) : [] }
}

/**
 * The gate for a Stellar payee: runs the check and THROWS `StellarPayeeDenyError` (a
 * TrustDenyError) when the verdict is DENY, or is in `denyOn` (default ['DENY', 'WARN']).
 */
export async function guardStellarPayee(account: string, network: StellarNetwork, opts: StellarCheckOptions = {}): Promise<StellarPayeeCheck> {
  const denyOn = opts.denyOn ?? DEFAULT_DENY_ON
  const check = await checkStellarPayee(account, network, opts)
  if (check.verdict === 'DENY' || denyOn.includes(check.verdict)) throw new StellarPayeeDenyError(account, network, check)
  return check
}

/** The 402 challenge: a body with an accepts list, or the PAYMENT-REQUIRED header. */
async function readChallenge(res: Response): Promise<unknown> {
  const body = await readJson(res)
  if (body && typeof body === 'object' && Array.isArray((body as { accepts?: unknown }).accepts)) return body
  const header = res.headers.get('payment-required')
  if (header) {
    try {
      return decodeBase64Json(header)
    } catch {
      /* fall back to whatever the body held */
    }
  }
  return body
}

/**
 * Choose the Stellar offer for `network` in a 402 challenge and validate it before anything is
 * signed. Exported for callers that want the quote without paying. Needs no SDK and no key.
 */
export function readStellarQuote(challenge: unknown, network: StellarNetwork): StellarQuote {
  const known = STELLAR_NETWORKS[requireNetwork(network)]
  const accepts = ((challenge ?? {}) as { accepts?: unknown }).accepts
  const offers = (Array.isArray(accepts) ? accepts : []).filter(
    (a): a is Record<string, unknown> => !!a && typeof a === 'object' && (a as { network?: unknown }).network === network && (a as { scheme?: unknown }).scheme === 'exact',
  )
  if (offers.length === 0) throw new StellarPaymentError('NO_STELLAR_OFFER', `the challenge offers no exact payment on ${network}`)
  const accept = offers.find((a) => a.asset === known.usdc)
  if (!accept) {
    throw new StellarPaymentError('WRONG_ASSET', `the challenge asks for ${String(offers[0].asset)}, not Circle USDC (${known.usdc}) on ${known.name}`)
  }
  const extra = (accept.extra ?? {}) as { decimals?: unknown; networkPassphrase?: unknown }
  const decimals = accept.decimals ?? extra.decimals
  if (decimals !== undefined && decimals !== known.usdcDecimals) {
    throw new StellarPaymentError('BAD_AMOUNT', `USDC has ${known.usdcDecimals} decimals on Stellar; the challenge claims ${String(decimals)}`)
  }
  const stated = [accept.amount, accept.maxAmountRequired].filter((v) => v !== undefined && v !== null).map(String)
  if (stated.length === 0 || stated.some((v) => !/^[0-9]+$/.test(v))) {
    throw new StellarPaymentError('BAD_AMOUNT', 'the challenge amount is not an integer number of base units')
  }
  if (new Set(stated.map((v) => BigInt(v))).size !== 1) {
    throw new StellarPaymentError('BAD_AMOUNT', `the challenge states two different amounts (${stated.join(' and ')})`)
  }
  const amount = BigInt(stated[0])
  if (amount <= 0n) throw new StellarPaymentError('BAD_AMOUNT', 'the challenge amount is not positive')
  if (typeof accept.payTo !== 'string' || !/^[GC][A-Z2-7]{55}$/.test(accept.payTo)) {
    throw new StellarPaymentError('BAD_PAYEE', `the challenge payTo is not a Stellar account or contract address: ${JSON.stringify(accept.payTo ?? null)}`)
  }
  return {
    network,
    asset: known.usdc,
    payTo: accept.payTo,
    amountUnits: amount.toString(),
    amountUsd: Number(amount) / 10 ** known.usdcDecimals,
    accept,
  }
}

async function latestLedger(doFetch: FetchLike, urls: readonly string[]): Promise<number> {
  const failures: string[] = []
  for (const url of urls) {
    try {
      const res = await doFetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getLatestLedger' }),
      })
      const data = (await readJson(res)) as { result?: { sequence?: unknown } } | null
      const sequence = data?.result?.sequence
      if (res.ok && typeof sequence === 'number' && Number.isInteger(sequence) && sequence > 0) return sequence
      failures.push(`${url} answered HTTP ${res.status} without a ledger sequence`)
    } catch (e) {
      failures.push(`${url}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  throw new StellarPaymentError('RPC_UNAVAILABLE', `could not read the current ledger, so nothing was signed (${failures.join('; ')})`)
}

function normalizeSigner(signer: StellarSigner): { publicKey: string; sign: StellarCallbackSigner['sign'] } {
  const s = signer as { publicKey?: unknown; sign?: unknown } | null
  if (!s || typeof s.sign !== 'function') throw new StellarPaymentError('BAD_OPTIONS', 'signer must be a Keypair, or { publicKey, sign }')
  if (typeof s.publicKey === 'function') {
    const kp = signer as StellarKeypairSigner
    return { publicKey: kp.publicKey(), sign: (payload) => kp.sign(payload) }
  }
  if (typeof s.publicKey !== 'string') throw new StellarPaymentError('BAD_OPTIONS', 'signer must be a Keypair, or { publicKey, sign }')
  const cb = signer as StellarCallbackSigner
  return { publicKey: cb.publicKey, sign: (payload, preimageXdr) => cb.sign(payload, preimageXdr) }
}

function settlementHash(res: Response, body: unknown): string | null {
  const candidates: unknown[] = []
  const header = res.headers.get('payment-response') ?? res.headers.get('x-payment-response')
  if (header) {
    try {
      candidates.push((decodeBase64Json(header) as { transaction?: unknown }).transaction)
    } catch {
      /* an unreadable header reports nothing */
    }
  }
  const b = body as { settlement?: { transaction?: unknown; txHash?: unknown }; transaction?: unknown } | null
  if (b && typeof b === 'object') candidates.push(b.settlement?.transaction, b.settlement?.txHash, b.transaction)
  const hash = candidates.find((c): c is string => typeof c === 'string' && /^[0-9a-fA-F]{64}$/.test(c))
  return hash ? hash.toLowerCase() : null
}

/**
 * Check the payee, read the seller's 402, sign one USDC transfer authorization with the
 * caller's signer, and send the request again with the payment. See the module header for the
 * order of the steps and for what the receipt does and does not prove.
 */
export async function payStellar(opts: StellarPayOptions): Promise<StellarPayResult> {
  if (!opts || typeof opts.url !== 'string' || !opts.url) throw new StellarPaymentError('BAD_OPTIONS', 'url is required')
  const network = requireNetwork(opts.network)
  const known = STELLAR_NETWORKS[network]
  const cap = opts.maxAmountUsd
  if (typeof cap !== 'number' || !Number.isFinite(cap) || cap <= 0) throw new StellarPaymentError('BAD_OPTIONS', 'maxAmountUsd must be a positive number of USD')
  const validFor = opts.validForLedgers ?? DEFAULT_VALID_FOR_LEDGERS
  if (!Number.isInteger(validFor) || validFor < MIN_VALID_FOR_LEDGERS || validFor > MAX_VALID_FOR_LEDGERS) {
    throw new StellarPaymentError('BAD_OPTIONS', `validForLedgers must be a whole number from ${MIN_VALID_FOR_LEDGERS} to ${MAX_VALID_FOR_LEDGERS}`)
  }
  const credential = opts.credential ?? 'address'
  if (credential !== 'address' && credential !== 'address-v2') throw new StellarPaymentError('BAD_OPTIONS', "credential must be 'address' or 'address-v2'")
  const signer = normalizeSigner(opts.signer)
  if (!/^G[A-Z2-7]{55}$/.test(signer.publicKey)) {
    throw new StellarPaymentError('BAD_OPTIONS', 'the signer must be a Stellar account (G...). A contract account cannot sign here: pay first and present the transaction hash to the seller.')
  }
  const doFetch = pickFetch(opts.fetch)
  const checkOpts: StellarCheckOptions = { baseUrl: opts.baseUrl, fetch: doFetch, denyOn: opts.denyOn }

  // 1. A named payee is checked before the seller hears from us at all.
  let check: StellarPayeeCheck | null = opts.payee !== undefined ? await guardStellarPayee(opts.payee, network, checkOpts) : null

  // 2. The same request, unpaid, to read the price.
  const hasBody = opts.body !== undefined && opts.body !== null
  const method = (opts.method ?? (hasBody ? 'POST' : 'GET')).toUpperCase()
  const bodyText = !hasBody ? undefined : typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body)
  const baseHeaders: Record<string, string> = { accept: 'application/json', ...(hasBody && typeof opts.body !== 'string' ? { 'content-type': 'application/json' } : {}), ...(opts.headers ?? {}) }
  const request = (extra: Record<string, string>): Promise<Response> =>
    doFetch(opts.url, { method, headers: { ...baseHeaders, ...extra }, ...(bodyText !== undefined && method !== 'GET' && method !== 'HEAD' ? { body: bodyText } : {}) })

  const first = await request({})
  if (first.status !== 402) return { response: first, paid: false, check, receipt: null }

  const challenge = await readChallenge(first)
  const quote = readStellarQuote(challenge, network)
  if (opts.payee !== undefined && quote.payTo !== opts.payee) {
    throw new StellarPaymentError('PAYEE_MISMATCH', `the seller asks to pay ${quote.payTo}, not the account that was checked (${opts.payee}). Nothing was signed.`)
  }
  const amount = BigInt(quote.amountUnits)
  if (amount > BigInt(Math.round(cap * 10 ** known.usdcDecimals))) throw new SpendCapError(opts.url, quote.amountUsd, cap)
  if (quote.payTo === signer.publicKey) throw new StellarPaymentError('BAD_PAYEE', 'the seller asks to pay the signing account itself. Nothing was signed.')

  // A payee the caller did not name is checked now, still before anything is signed.
  if (!check) check = await guardStellarPayee(quote.payTo, network, checkOpts)

  // 3. Build the one invocation we are willing to authorize, and sign it.
  const sdk = await loadSdk()
  const passphrase = network === 'stellar:pubnet' ? sdk.Networks.PUBLIC : sdk.Networks.TESTNET
  const stated = (quote.accept.extra as { networkPassphrase?: unknown } | undefined)?.networkPassphrase
  if (stated !== undefined && stated !== passphrase) {
    throw new StellarPaymentError('WRONG_PASSPHRASE', `the challenge names a network passphrase that is not the one of ${known.name}. Nothing was signed.`)
  }
  if (!sdk.StrKey.isValidEd25519PublicKey(signer.publicKey)) throw new StellarPaymentError('BAD_OPTIONS', 'the signer public key is not a valid Stellar account id')
  if (!sdk.StrKey.isValidEd25519PublicKey(quote.payTo) && !sdk.StrKey.isValidContract(quote.payTo)) {
    throw new StellarPaymentError('BAD_PAYEE', `the challenge payTo does not decode as a Stellar address: ${quote.payTo}`)
  }

  const current = await latestLedger(doFetch, opts.rpcUrl ? [opts.rpcUrl] : known.rpcUrls)
  const validUntilLedger = current + validFor

  const call = new sdk.xdr.InvokeContractArgs({
    contractAddress: new sdk.Address(quote.asset).toScAddress(),
    functionName: 'transfer',
    args: [new sdk.Address(signer.publicKey).toScVal(), new sdk.Address(quote.payTo).toScVal(), sdk.nativeToScVal(amount, { type: 'i128' })],
  })
  const invocation = new sdk.xdr.SorobanAuthorizedInvocation({
    function: sdk.xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(call),
    subInvocations: [],
  })
  let entry: InstanceType<StellarSdk['xdr']['SorobanAuthorizationEntry']>
  try {
    entry = await sdk.authorizeInvocation({
      // The SDK checks the returned signature against publicKey, so a wrong key stops here.
      signer: async (preimage, payload) => ({ signature: await signer.sign(payload, preimage.toXDR('base64')), publicKey: signer.publicKey }),
      publicKey: signer.publicKey,
      validUntilLedgerSeq: validUntilLedger,
      invocation,
      networkPassphrase: passphrase,
      authV2: credential === 'address-v2',
    })
  } catch (e) {
    throw new StellarPaymentError('SIGNER_REFUSED', `the authorization was not signed, so nothing was sent: ${e instanceof Error ? e.message : String(e)}`)
  }

  // The envelope is only a carrier for the entry. The seller sources, pays for and submits its
  // own transaction, so this one's source, sequence and fee are never used: the source is a
  // fresh throwaway key rather than the buyer, and nothing here is funded or submitted.
  const carrier = new sdk.TransactionBuilder(new sdk.Account(sdk.Keypair.random().publicKey(), '0'), { fee: sdk.BASE_FEE, networkPassphrase: passphrase })
    .addOperation(sdk.Operation.invokeHostFunction({ func: sdk.xdr.HostFunction.hostFunctionTypeInvokeContract(call), auth: [entry] }))
    .setTimeout(300)
    .build()
  const payment = {
    x402Version: 2,
    scheme: 'exact',
    network,
    ...((challenge as { resource?: unknown } | null)?.resource !== undefined ? { resource: (challenge as { resource?: unknown }).resource } : {}),
    accepted: quote.accept,
    payload: { transaction: carrier.toEnvelope().toXDR('base64') },
  }

  // 4. The same request again, with the payment.
  // From here on a signed authorization has left this process, so every failure says so: a
  // bare network error would read as "nothing happened" and invite a second signature.
  let paid: Response
  try {
    paid = await request({ 'PAYMENT-SIGNATURE': textToBase64(JSON.stringify(payment)) })
  } catch (e) {
    throw new StellarPaymentError(
      'PAYMENT_UNKNOWN',
      `the paid request got no answer (${e instanceof Error ? e.message : String(e)}). An authorization for ${quote.amountUnits} base units to ${quote.payTo} was signed and may have reached the seller: it stays redeemable until ledger ${validUntilLedger}, so look at the payer account before paying again.`,
      { validUntilLedger },
    )
  }
  if (paid.status !== 202 && !paid.ok) {
    const data = await readJson(paid).catch(() => null)
    const said = data && typeof data === 'object' ? ((data as { reason?: unknown; error?: unknown }).reason ?? (data as { error?: unknown }).error) : undefined
    const why = typeof said === 'string' && said ? said : `HTTP ${paid.status}`
    throw new StellarPaymentError(
      paid.status === 402 ? 'PAYMENT_REFUSED' : 'SELLER_ERROR',
      `the seller did not serve the paid call (${why}). An authorization for ${quote.amountUnits} base units to ${quote.payTo} was signed and sent, and stays redeemable until ledger ${validUntilLedger}.`,
      { status: paid.status, data, validUntilLedger },
    )
  }

  // A body that cannot be read reports no hash. It must not lose the receipt of a served call.
  const transaction = settlementHash(paid, await readJson(paid.clone()).catch(() => null))
  const receipt: StellarReceipt = {
    status: paid.status === 202 ? 'unconfirmed' : transaction ? 'reported' : 'unreported',
    transaction,
    explorerUrl: transaction ? `${known.explorer}/tx/${transaction}` : null,
    network,
    asset: quote.asset,
    amountUnits: quote.amountUnits,
    amountUsd: quote.amountUsd,
    payee: quote.payTo,
    payer: signer.publicKey,
    validUntilLedger,
    credential,
  }
  return { response: paid, paid: true, check, receipt }
}
