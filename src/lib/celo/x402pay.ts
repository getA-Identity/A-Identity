/**
 * Buying one Celo x402 trust check from the visitor's own EVM wallet: the terms, the USDC
 * read, the signature, the paid call, and what each ending means for the money.
 *
 * A browser port of mcp/scripts/celo-x402-buyer.mjs, the proven way to pay this rail, with
 * the private key replaced by the person's wallet. What the wallet is asked to sign, and
 * nothing more: one EIP-3009 TransferWithAuthorization of exactly the quoted amount of the
 * quoted USDC to the quoted payTo. A signature is not a transaction: the first-party Celo
 * facilitator broadcasts it and pays the gas, so the buyer needs USDC and no CELO.
 *
 * Every refusal here happens before the wallet is asked to sign: terms on another network
 * or asset, a payee or a price that is not the one the rail publishes, a wallet short of
 * USDC. The registry's Celo id and the rail's own /api/celo/status are what a quote is held
 * against; nothing about the chain or the token is typed here.
 *
 * No runtime imports, on purpose: mcp/src/repo-checks/frontend-celo-check.test.ts loads this file
 * straight from src/ through Node's type stripping and drives purchase() with a fake wallet,
 * so "a wrong network signs nothing" and "a declined signature sends nothing" are things the
 * suite watches happen, not lines it searches for. Nothing here holds a key.
 */

export type CeloTool = 'verify_agent' | 'reputation_score' | 'risk_check' | 'agent_passport'

/** The one check the page sells: the ALLOW / WARN / DENY verdict with its reasons. */
export const CHECK_TOOL: CeloTool = 'risk_check'

export const STATUS_PATH = '/api/celo/status'
export const toolPath = (tool: CeloTool) => `/api/celo/tools/${tool}`

/**
 * The request header the payment travels in: PAYMENT-SIGNATURE, the x402 v2 name. The rail still
 * reads X-PAYMENT, the v1 name this page sent until 2026-11-18, for older clients.
 */
export const PAYMENT_HEADER = 'PAYMENT-SIGNATURE'

/**
 * TRANSITIONAL: the header a rail from before the x402 v2 change reads, and the only one. The page
 * sends the payment there, in the earlier flat shape, only when the quote came from such a rail
 * (see Terms.accepted): the site and the backend deploy apart, so for a few minutes after a push
 * the new page can meet the old backend. Remove it with the backend's transitional price name.
 */
export const LEGACY_PAYMENT_HEADER = 'X-PAYMENT'

/** Native USDC on Celo has 6 decimals, like every Circle USDC; the quote's units are read in them. */
export const USDC_DECIMALS = 6

// ---- small helpers ----

const isAddress = (s: unknown): s is string => typeof s === 'string' && /^0x[0-9a-fA-F]{40}$/.test(s)
const sameAddress = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const sentence = (t: string) => (/[.!?]$/.test(t.trim()) ? t.trim() : `${t.trim()}.`)

function errorText(e: unknown): string {
  if (e instanceof Error) return e.message
  if (e && typeof e === 'object' && 'message' in e) return String((e as { message: unknown }).message)
  return typeof e === 'string' ? e : 'unknown error'
}

/** True when the person said no in the wallet, as opposed to the wallet failing. */
function isRejection(e: unknown): boolean {
  const code = (e as { code?: unknown } | null)?.code
  return code === 4001 || /user rejected|rejected by user|user denied|denied by user|cancel/i.test(errorText(e))
}

/** "$0.005", "$0.01", "$2.50". */
export function formatUsd(v: number): string {
  const whole = Number.isInteger(v)
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 6 })}`
}

/** USDC base units as a number of dollars: 5000 -> "0.005", 1000000 -> "1.00". */
export function formatUsdc(units: bigint): string {
  const s = units.toString().padStart(USDC_DECIMALS + 1, '0')
  const whole = s.slice(0, -USDC_DECIMALS)
  const frac = s.slice(-USDC_DECIMALS).replace(/0+$/, '')
  return `${whole}.${frac.length < 2 ? frac.padEnd(2, '0') : frac}`
}

/** The base units a dollar price is, at USDC's decimals. */
export function usdcUnits(usd: number): bigint {
  return BigInt(Math.round(usd * 10 ** USDC_DECIMALS))
}

// ---- what the rail publishes about itself ----

/** What /api/celo/status says, as far as a payment is checked against it. */
export type RailStatus = {
  network: string
  chain: string
  payTo: string
  facilitator: string
  usdc: string
  explorer: string | null
  prices: Partial<Record<CeloTool, number>>
  /** Set while the rail is holding off on settlements (the facilitator refused to settle for us); nothing can be bought. */
  pause: { since: string; until: string; reason: string } | null
}

/**
 * The rail's own status, or null when it is not configured or does not say what a payment
 * needs to be checked against: the USDC it settles in, where it pays to, what it charges.
 */
export function readStatus(body: unknown): RailStatus | null {
  const b = body as
    | {
        configured?: unknown
        network?: unknown
        chain?: unknown
        payTo?: unknown
        facilitator?: unknown
        tools?: unknown
        settlement?: unknown
        chains?: Record<string, { usdc?: unknown; explorer?: unknown } | undefined>
      }
    | null
  if (!b || typeof b !== 'object' || b.configured !== true) return null
  if (typeof b.network !== 'string' || typeof b.chain !== 'string' || !isAddress(b.payTo) || typeof b.facilitator !== 'string') return null
  const chain = b.chains?.[b.chain]
  if (!chain || !isAddress(chain.usdc)) return null
  const prices: Partial<Record<CeloTool, number>> = {}
  for (const t of Array.isArray(b.tools) ? (b.tools as { name?: unknown; priceUsd?: unknown }[]) : []) {
    if (t && typeof t.name === 'string' && typeof t.priceUsd === 'number' && t.priceUsd > 0) prices[t.name as CeloTool] = t.priceUsd
  }
  const s = (b.settlement && typeof b.settlement === 'object' ? b.settlement : {}) as { paused?: unknown; since?: unknown; until?: unknown; reason?: unknown }
  const pause =
    s.paused === true
      ? {
          since: typeof s.since === 'string' ? s.since : '',
          until: typeof s.until === 'string' ? s.until : '',
          reason: typeof s.reason === 'string' && s.reason ? s.reason : 'the facilitator refused to settle for us',
        }
      : null
  return {
    network: b.network,
    chain: b.chain,
    payTo: b.payTo,
    facilitator: b.facilitator,
    usdc: chain.usdc,
    explorer: typeof chain.explorer === 'string' ? chain.explorer : null,
    prices,
    pause,
  }
}

// ---- the terms: the server's 402, held against the registry and the rail ----

/**
 * A refusal made before anything was signed. The message is a sentence for the person: what
 * did not add up. The page adds what happened to the money.
 */
export class PayRefusal extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PayRefusal'
  }
}

export type Terms = {
  tool: CeloTool
  /** CAIP-2 id of the network the payment settles on. */
  network: string
  chainId: number
  /** The USDC contract the authorization is signed against. */
  asset: string
  payTo: string
  /** Base units of USDC, exactly the published price. */
  amount: bigint
  amountUsd: number
  /** How long the signed authorization stays valid. */
  validSeconds: number
  /** The token's EIP-712 domain, as the 402 carries it. */
  domain: { name: string; version: string }
  /**
   * The accepts entry these terms were read from, sent back as `accepted` (x402 v2): the entry as
   * quoted, less the transitional v1 price name the backend adds to the body for one release, so
   * it is the entry the PAYMENT-REQUIRED header carries. Null when the quote names its price only
   * under that v1 name: the rail answering is the one from before the v2 change (a deploy in
   * progress), which reads the payment only from X-PAYMENT, in the earlier flat shape.
   */
  accepted: Record<string, unknown> | null
}

/**
 * The terms of one check from the server's 402, refused unless they are the ones the page
 * shows: the registry's Celo, the rail's own USDC and payTo, the published price, the exact
 * scheme. Anything else is a quote this page will not ask a wallet to sign.
 */
export function readTerms(a: { tool: CeloTool; status: RailStatus; expectedNetwork: string; httpStatus: number; body: unknown }): Terms {
  if (a.httpStatus !== 402) {
    throw new PayRefusal(
      a.httpStatus === 501 ? 'The Celo rail is not configured on the server right now.' : `The server did not quote a price (HTTP ${a.httpStatus}).`,
    )
  }
  const b = a.body as { x402Version?: unknown; accepts?: unknown } | null
  if (!b || typeof b !== 'object' || b.x402Version !== 2 || !Array.isArray(b.accepts) || !b.accepts[0]) {
    throw new PayRefusal('The quote is not an x402 version 2 challenge.')
  }
  const r = b.accepts[0] as Record<string, unknown>
  if (r.scheme !== 'exact') throw new PayRefusal(`The quote asks for the "${String(r.scheme)}" scheme; this page pays the exact scheme only.`)
  if (a.status.network !== a.expectedNetwork) throw new PayRefusal(`The rail reports network ${a.status.network}, not Celo (${a.expectedNetwork}).`)
  if (r.network !== a.expectedNetwork) throw new PayRefusal(`The quote is for network ${String(r.network)}, not Celo (${a.expectedNetwork}).`)
  if (!isAddress(r.asset) || !sameAddress(r.asset, a.status.usdc)) {
    throw new PayRefusal(`The quote asks for token ${String(r.asset)}, not the USDC the rail is configured with (${a.status.usdc}).`)
  }
  if (!isAddress(r.payTo) || !sameAddress(r.payTo, a.status.payTo)) {
    throw new PayRefusal(`The quote pays ${String(r.payTo)}, not the rail's own address (${a.status.payTo}).`)
  }
  const priceUsd = a.status.prices[a.tool]
  if (typeof priceUsd !== 'number' || !(priceUsd > 0)) throw new PayRefusal(`The rail publishes no price for ${a.tool}.`)
  // x402 v2 names the price `amount`, in atomic units of the asset. A rail from before the v2
  // change named it maxAmountRequired, and only that (see Terms.accepted); for one release the
  // current rail's body carries both, equal, and two names that disagree are no quote at all.
  const v2 = r.amount !== undefined
  const named = v2 ? r.amount : r.maxAmountRequired
  if (typeof named !== 'string' || !/^\d+$/.test(named)) throw new PayRefusal('The quote names no amount.')
  const amount = BigInt(named)
  if (amount !== usdcUnits(priceUsd)) {
    throw new PayRefusal(`The quote asks for ${formatUsdc(amount)} USDC; the published price is ${formatUsd(priceUsd)}.`)
  }
  if (v2 && r.maxAmountRequired !== undefined && r.maxAmountRequired !== named) {
    throw new PayRefusal('The quote names two different amounts.')
  }
  const chainId = Number(/^eip155:(\d+)$/.exec(a.expectedNetwork)?.[1])
  if (!Number.isFinite(chainId)) throw new PayRefusal(`${a.expectedNetwork} is not an EVM network id.`)
  const extra = r.extra as { name?: unknown; version?: unknown } | undefined
  if (!extra || typeof extra.name !== 'string' || typeof extra.version !== 'string') {
    throw new PayRefusal('The quote carries no EIP-712 domain for the token, so the wallet cannot be asked to sign.')
  }
  const validSeconds = typeof r.maxTimeoutSeconds === 'number' && r.maxTimeoutSeconds > 0 ? Math.floor(r.maxTimeoutSeconds) : 600
  return {
    tool: a.tool,
    network: a.expectedNetwork,
    chainId,
    asset: r.asset,
    payTo: r.payTo,
    amount,
    amountUsd: priceUsd,
    validSeconds,
    domain: { name: extra.name, version: extra.version },
    accepted: v2 ? Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'maxAmountRequired')) : null,
  }
}

// ---- the buyer's USDC, read through the wallet ----

/** The eth_call that reads the buyer's USDC: ERC-20 balanceOf(address), selector 0x70a08231. */
export function balanceOfCall(asset: string, holder: string): { to: string; data: string } {
  if (!isAddress(holder)) throw new PayRefusal(`${String(holder)} is not an EVM address.`)
  return { to: asset, data: '0x70a08231' + holder.toLowerCase().slice(2).padStart(64, '0') }
}

/** A hex word from eth_call as base units; null when the answer is not hex. */
export function unitsFromHex(v: unknown): bigint | null {
  if (typeof v !== 'string' || !/^0x[0-9a-fA-F]*$/.test(v)) return null
  return v.length <= 2 ? 0n : BigInt(v)
}

/** One sentence when the wallet cannot cover the check, null when it can. */
export function fundsProblem(balance: bigint, need: bigint): string | null {
  if (balance >= need) return null
  if (balance === 0n) return `Your wallet holds no USDC on Celo. This check costs ${formatUsdc(need)} USDC.`
  return `Your wallet holds ${formatUsdc(balance)} USDC on Celo; this check costs ${formatUsdc(need)} USDC.`
}

// ---- what the wallet signs ----

export type Authorization = {
  from: string
  to: string
  /** Decimal strings: a wallet's typed-data signer takes uint256 as text. */
  value: string
  validAfter: string
  validBefore: string
  /** 32 random bytes, hex: the facilitator refuses a nonce it has seen. */
  nonce: string
}

export function nonceHex(bytes: Uint8Array): string {
  if (bytes.length !== 32) throw new Error('a nonce is 32 bytes')
  return '0x' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function authorizationFor(terms: Terms, from: string, nonce: string, nowSeconds: number): Authorization {
  return {
    from,
    to: terms.payTo,
    value: terms.amount.toString(),
    validAfter: '0',
    validBefore: String(nowSeconds + terms.validSeconds),
    nonce,
  }
}

export const TRANSFER_WITH_AUTHORIZATION = [
  { name: 'from', type: 'address' },
  { name: 'to', type: 'address' },
  { name: 'value', type: 'uint256' },
  { name: 'validAfter', type: 'uint256' },
  { name: 'validBefore', type: 'uint256' },
  { name: 'nonce', type: 'bytes32' },
] as const

/**
 * The EIP-712 typed data for eth_signTypedData_v4: the token's domain from the 402, the chain
 * from the registry, the token as verifyingContract. The same object the buyer script signs.
 */
export function typedDataFor(terms: Terms, auth: Authorization) {
  return {
    types: {
      EIP712Domain: [
        { name: 'name', type: 'string' },
        { name: 'version', type: 'string' },
        { name: 'chainId', type: 'uint256' },
        { name: 'verifyingContract', type: 'address' },
      ],
      TransferWithAuthorization: [...TRANSFER_WITH_AUTHORIZATION],
    },
    primaryType: 'TransferWithAuthorization' as const,
    domain: { name: terms.domain.name, version: terms.domain.version, chainId: terms.chainId, verifyingContract: terms.asset },
    message: auth,
  }
}

/**
 * The payment header's value: base64 of the x402 v2 payment payload, the offer it pays under
 * `accepted` (Terms.accepted) and the signed authorization under `payload`. Encoded from UTF-8
 * bytes, the way the x402 reference client does it. For a rail from before the v2 change (no
 * `accepted`), the earlier flat shape this page sent until 2026-11-18, the one that rail reads.
 */
export function paymentHeader(terms: Terms, auth: Authorization, signature: string): string {
  const payload = { signature, authorization: auth }
  const json = JSON.stringify(
    terms.accepted
      ? { x402Version: 2, accepted: terms.accepted, payload }
      : { x402Version: 2, scheme: 'exact', network: terms.network, payload },
  )
  return btoa(Array.from(new TextEncoder().encode(json), (b) => String.fromCharCode(b)).join(''))
}

/** The request header paymentHeader() goes in: PAYMENT-SIGNATURE, or X-PAYMENT for a rail from before the v2 change. */
export function paymentHeaderName(terms: Terms): string {
  return terms.accepted ? PAYMENT_HEADER : LEGACY_PAYMENT_HEADER
}

// ---- what came back ----

export type Verdict = 'ALLOW' | 'WARN' | 'DENY'

export type PaidAnswer = {
  decision: Verdict | null
  risk: string | null
  reasons: string[]
  agentId: string
  tx: string | null
  payer: string | null
  settledAt: string | null
  amountUsd: number | null
  /** The chain the verdict's identity and reputation were resolved against, as the rail names it; null when the answer does not say. */
  resolvedOn: string | null
  /** The Celo-side identity read the rail adds to every paid answer. */
  celo: { agentId: string; owner: string; registry: string; explorer: string } | { reason: string } | null
  /** The whole 200 body, settlement included. */
  raw: Record<string, unknown>
}

/** How a purchase stopped short of an answer, each with what happened to the money. */
export type Stop =
  | { kind: 'cancelled' }
  /** No EVM wallet in this browser and no WalletConnect on this deployment: there is nothing to pick. */
  | { kind: 'no_wallet' }
  | { kind: 'refusal'; text: string }
  | { kind: 'wallet'; wallet: string; text: string }
  | { kind: 'refused'; reason: string }
  | { kind: 'unavailable'; reason: string }
  /**
   * The rail is holding off on settlements (the facilitator refused to settle for us). `charged` is
   * false when nothing was attempted, or when the server read the authorization as unspent on-chain.
   */
  | { kind: 'paused'; reason: string; until: string | null; charged: false }
  /**
   * The same pause, answered to a payment the facilitator refused for want of credits while the
   * server could not read the chain: the money may have moved, and `payTo` is where to look.
   */
  | { kind: 'paused'; reason: string; until: string | null; charged: 'unknown'; payTo: string }
  /** The facilitator did not settle, and the server read the authorization as unspent on-chain. */
  | { kind: 'settle_failed'; reason: string }
  /**
   * The facilitator named the transfer it broadcast and did not confirm that it settled (a pending
   * settlement, or a refusal that names a transaction): the money may have moved, and `tx` says.
   */
  | { kind: 'unconfirmed'; tx: string }
  | { kind: 'ambiguous'; payTo: string }
  | { kind: 'paid_unreadable'; tx: string | null }
  | { kind: 'unexpected'; status: number }

export type End = { kind: 'paid'; answer: PaidAnswer } | { kind: 'stopped'; stop: Stop }

const VERDICTS: readonly Verdict[] = ['ALLOW', 'WARN', 'DENY']

/**
 * The paid call's answer, by status. Only a 200 with paid:true is an answer; every other
 * status is a stop that says whether money moved, read from the body the server documents.
 */
export function readAnswer(httpStatus: number, body: unknown, payTo: string): End {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const settlement = (b.settlement && typeof b.settlement === 'object' ? b.settlement : {}) as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' && v ? v : null)
  if (httpStatus === 200 && b.paid === true) {
    const result = (b.result && typeof b.result === 'object' ? b.result : {}) as Record<string, unknown>
    const decision = VERDICTS.find((v) => v === result.decision) ?? null
    const meta = (result._meta && typeof result._meta === 'object' ? result._meta : {}) as Record<string, unknown>
    const identity = result.celoIdentity as Record<string, unknown> | undefined
    const celo =
      identity && identity.read === true && typeof identity.owner === 'string'
        ? { agentId: str(identity.agentId) ?? '', owner: identity.owner, registry: str(identity.registry) ?? '', explorer: str(identity.explorer) ?? '' }
        : identity && identity.read === false
          ? { reason: str(identity.reason) ?? 'not read' }
          : null
    return {
      kind: 'paid',
      answer: {
        decision,
        risk: str(result.risk),
        reasons: Array.isArray(result.reasons) ? result.reasons.filter((r): r is string => typeof r === 'string') : [],
        agentId: str(result.agentId) ?? '',
        tx: str(settlement.tx),
        payer: str(settlement.payer),
        settledAt: str(settlement.settledAt),
        amountUsd: typeof b.priceUsd === 'number' ? b.priceUsd : null,
        resolvedOn: str(meta.homeRegistryNetwork),
        celo,
        raw: b,
      },
    }
  }
  const error = str(b.error) ?? ''
  if (httpStatus === 400) return { kind: 'stopped', stop: { kind: 'refusal', text: error || 'the server did not accept the input' } }
  // The facilitator refused to settle and the server read the authorization as unspent on-chain:
  // the x402 v2 "Payment Failed" 402. Told apart from a refused payment's 402 by its error, so the
  // reason shown is the facilitator's and not "the payment did not verify".
  if (httpStatus === 402 && error === 'celo facilitator settle failed' && b.charged === false) {
    return { kind: 'stopped', stop: { kind: 'settle_failed', reason: str(b.reason) ?? 'the facilitator did not settle' } }
  }
  if (httpStatus === 402) return { kind: 'stopped', stop: { kind: 'refused', reason: str(b.verifyError) ?? 'the payment did not verify' } }
  if (httpStatus === 501) return { kind: 'stopped', stop: { kind: 'unavailable', reason: 'the Celo rail is not configured on the server' } }
  // The rail is holding off on settlements (the facilitator refused to settle for us). Its 503 says
  // what happened to this payment: charged false when it was not attempted or the authorization reads
  // unspent on-chain, 'unknown' when the facilitator refused for want of credits and the chain could
  // not be read. Only an explicit false is read as nothing charged. A 503 that is not the rail's pause
  // (a proxy's, say) is no word on the money, so it falls through to the unexpected ending below.
  if (httpStatus === 503 && error === 'celo settlement paused') {
    const reason = str(b.reason) ?? 'settlement is paused'
    const until = str(b.until)
    return {
      kind: 'stopped',
      stop: b.charged === false ? { kind: 'paused', reason, until, charged: false } : { kind: 'paused', reason, until, charged: 'unknown', payTo },
    }
  }
  if (httpStatus === 502) {
    const reason = str(b.reason) ?? (error || 'the facilitator did not answer')
    if (/settle/i.test(error)) {
      // A transaction the facilitator named and did not confirm can still land, so a body that
      // names one is read as a maybe whatever else it says, pointed at that transaction.
      const tx = str(b.tx)
      if (tx && /^0x[0-9a-fA-F]{64}$/.test(tx)) return { kind: 'stopped', stop: { kind: 'unconfirmed', tx } }
      // Otherwise the server read the chain after the failed settle: an unspent authorization is a
      // payment that never happened; anything else stays the honest maybe.
      if (b.charged === false) return { kind: 'stopped', stop: { kind: 'settle_failed', reason } }
      return { kind: 'stopped', stop: { kind: 'ambiguous', payTo } }
    }
    return { kind: 'stopped', stop: { kind: 'unavailable', reason } }
  }
  if (httpStatus === 500 && Object.keys(settlement).length > 0) return { kind: 'stopped', stop: { kind: 'paid_unreadable', tx: str(settlement.tx) } }
  return { kind: 'stopped', stop: { kind: 'unexpected', status: httpStatus } }
}

/** One line per ending, each saying what happened to the money. Only true sentences. */
export function stopText(stop: Stop): string {
  switch (stop.kind) {
    case 'cancelled':
      return 'Payment cancelled. Nothing was charged.'
    case 'no_wallet':
      return "No EVM wallet was found in this browser. Install Rabby or MetaMask and reload this page, or on a phone open it in your wallet app's browser. Nothing was charged."
    case 'refusal':
      return `${sentence(stop.text)} Nothing was charged.`
    case 'wallet':
      return `${stop.wallet}: ${sentence(stop.text)} Nothing was charged.`
    case 'refused':
      return `The facilitator did not accept the payment: ${stop.reason}. Nothing was charged.`
    case 'unavailable':
      return `The check could not be made right now: ${stop.reason}. Nothing was charged.`
    case 'paused': {
      const head = `Settlement is paused on our side: ${sentence(stop.reason)} ${stop.until ? `It is tried again after ${stop.until}. ` : ''}`
      return stop.charged === 'unknown'
        ? `${head}Your payment might have been charged: the facilitator refused to settle it, and the chain could not be read to confirm that nothing moved. Check ${stop.payTo} on the explorer before paying again.`
        : `${head}Nothing was charged.`
    }
    case 'settle_failed':
      return `The facilitator did not complete the payment: ${stop.reason}. Your authorization is unspent on-chain. Nothing was charged.`
    case 'unconfirmed':
      return `Your payment might have been charged: the facilitator named transaction ${stop.tx} but did not confirm that it settled, and it can still go through. Check this transaction on the explorer before paying again.`
    case 'ambiguous':
      return `The facilitator did not answer in time, and your payment may still have gone through. Check ${stop.payTo} on the explorer before paying again.`
    case 'paid_unreadable':
      return stop.tx
        ? `Your payment went through, but the answer could not be shown. Receipt: ${stop.tx}.`
        : 'Your payment went through, but the answer could not be shown. It is recorded on /proof/celo.'
    case 'unexpected':
      return `The server answered HTTP ${stop.status}. If your wallet shows a payment, it is on /proof/celo.`
  }
}

/** Endings after which this screen does not offer the same payment again: money may be out. */
export const moneyMayBeOut = (stop: Stop) =>
  stop.kind === 'ambiguous' ||
  stop.kind === 'unconfirmed' ||
  stop.kind === 'paid_unreadable' ||
  stop.kind === 'unexpected' ||
  (stop.kind === 'paused' && stop.charged === 'unknown')

// ---- one purchase, step by step ----

export type Step = 'quoting' | 'checking' | 'signing' | 'confirming'

/** The wallet a payment comes from: its name for the screen, its account, and its EIP-1193 request. */
export type PayWallet = { name: string; from: string; request: (method: string, params: unknown[]) => Promise<unknown> }

/**
 * One check bought from the Celo rail: the terms, the USDC, the signature, the paid call.
 *
 * The caller owns the screen: it is told each step, and says through `alive()` whether it
 * still wants the result. Until the signed payment leaves the page, a caller that moved on
 * (cancelled, closed, left) gets null back and nothing is sent. After it leaves, the outcome
 * is always returned, because from then on it may carry a payment.
 */
export async function purchase(a: {
  tool: CeloTool
  agentId: string
  status: RailStatus
  /** The registry's Celo CAIP-2 id: the only network a quote may name. */
  expectedNetwork: string
  wallet: PayWallet
  /** GET the tool's endpoint: the 402 with the terms. */
  quote: () => Promise<{ status: number; body: unknown }>
  /** POST the tool's endpoint with the payment `header` under the header `name` (paymentHeaderName) and the JSON body. One send, never retried. */
  post: (header: string, body: string, name: string) => Promise<{ status: number; body: unknown }>
  randomBytes: () => Uint8Array
  /** Unix seconds now. */
  now: () => number
  step: (s: Step) => void
  alive: () => boolean
}): Promise<End | null> {
  // The rail says it is not settling right now: stop at the door, before the quote and the wallet.
  if (a.status.pause) return { kind: 'stopped', stop: { kind: 'paused', reason: a.status.pause.reason, until: a.status.pause.until || null, charged: false } }
  a.step('quoting')
  let terms: Terms
  try {
    const q = await a.quote()
    terms = readTerms({ tool: a.tool, status: a.status, expectedNetwork: a.expectedNetwork, httpStatus: q.status, body: q.body })
  } catch (e) {
    if (!a.alive()) return null
    return { kind: 'stopped', stop: e instanceof PayRefusal ? { kind: 'refusal', text: e.message } : { kind: 'unavailable', reason: errorText(e) } }
  }
  if (!a.alive()) return null

  // The balance is a courtesy read: a wallet that cannot answer it still gets to sign, and
  // the facilitator's own check is what refuses a payment the wallet cannot cover.
  a.step('checking')
  let balance: bigint | null = null
  try {
    // A wallet whose RPC never answers must not hold the visitor here: after 10 s the read counts as unanswered.
    balance = unitsFromHex(
      await Promise.race([
        a.wallet.request('eth_call', [balanceOfCall(terms.asset, a.wallet.from), 'latest']),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error('the balance read timed out')), 10_000)),
      ]),
    )
  } catch {
    balance = null
  }
  if (!a.alive()) return null
  if (balance !== null) {
    const problem = fundsProblem(balance, terms.amount)
    if (problem) return { kind: 'stopped', stop: { kind: 'refusal', text: problem } }
  }

  a.step('signing')
  const auth = authorizationFor(terms, a.wallet.from, nonceHex(a.randomBytes()), a.now())
  let signature: string
  try {
    const s = await a.wallet.request('eth_signTypedData_v4', [a.wallet.from, JSON.stringify(typedDataFor(terms, auth))])
    if (typeof s !== 'string' || !/^0x[0-9a-fA-F]{130}$/.test(s)) throw new Error('The wallet returned no usable signature.')
    signature = s
  } catch (e) {
    if (!a.alive()) return null
    return { kind: 'stopped', stop: isRejection(e) ? { kind: 'cancelled' } : { kind: 'wallet', wallet: a.wallet.name, text: errorText(e) } }
  }
  // Leaving before the payment is sent drops the signature: it never leaves this function.
  if (!a.alive()) return null

  a.step('confirming')
  let res: { status: number; body: unknown }
  try {
    res = await a.post(paymentHeader(terms, auth, signature), JSON.stringify({ agentId: a.agentId }), paymentHeaderName(terms))
  } catch {
    // The signed payment left the page and no answer came back: the server may have settled it.
    return { kind: 'stopped', stop: { kind: 'ambiguous', payTo: terms.payTo } }
  }
  return readAnswer(res.status, res.body, terms.payTo)
}

/**
 * The id the page asks the Celo rail about, as it is sent and shown. Every chain's ERC-8004
 * registry mints its own token ids, so a bare number names no agent until a chain is named, and
 * the shared resolver answers a bare one with the first chain in registry order that has it:
 * "#9759" read that way was Arc Mainnet's token 9759, someone else's agent. On this page a bare
 * id ("9759" or "#9759") means Celo's, so it becomes the CAIP-10 id on `network`, the registry's
 * Celo CAIP-2 id. Every other form (a 0x address, any CAIP id) passes as typed.
 */
export function normalizeAgentId(raw: string, network: string): string {
  const q = raw.trim()
  const bare = /^#?(\d{1,78})$/.exec(q)
  return bare ? `${network}:8004/${BigInt(bare[1]).toString()}` : q.slice(0, 200)
}

/** Where to open a settlement on the chain's explorer. */
export const txUrl = (explorer: string, tx: string) => `${explorer.replace(/\/+$/, '')}/tx/${tx}`
export const addressUrl = (explorer: string, address: string) => `${explorer.replace(/\/+$/, '')}/address/${address}`
