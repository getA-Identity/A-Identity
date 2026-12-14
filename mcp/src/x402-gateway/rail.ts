/**
 * The seller side of the Circle Gateway batched rail (Nanopayments): configuration, the
 * six paid trust tools and the free preview, the 402 challenge, the paid-call path, and
 * the proof behind it.
 *
 * What is different from the EIP-3009 rail next door, and why.
 *
 * - The buyer does not sign against the token. It signs an EIP-3009 authorization against
 *   Circle's GatewayWalletBatched domain, spending a balance it deposited into the
 *   GatewayWallet once. We broadcast nothing and pay no gas: Gateway nets thousands of
 *   authorizations into one on-chain batch. So there is no settlement fee here, and the
 *   price is the base price, byte-identical to the OKX listing it is read from.
 * - The receipt is Gateway's, not the chain's, at first. A settled call is confirmed by
 *   reading the transfer back from Gateway's transfers API (nonce, payTo, amount) before
 *   it is recorded or served; the on-chain batch hash arrives later and is attached by a
 *   bounded refresh. The proof says which rows have one and which are still credits.
 * - Sold as a second distribution channel next to OKX.AI, on a mainnet Gateway chain
 *   chosen from the registry (Base first). The OKX surface in asp/ is imported read-only
 *   and byte-for-byte untouched; the Arc-testnet demo in nanopay.ts is not repointed.
 */
import { getChain, getChainById, tokenUnits, fromTokenUnits, type ChainDescriptor } from '../chains/index.js'
import { txUrl } from '../chains/explorer.js'
import { isRetired, retiredPayToRefusal, retiredPublic } from '../chains/retired.js'
import { PRICES } from '../asp/payment.js'
import {
  verifyAgent,
  reputationScore,
  riskCheck,
  counterpartyCheck,
  agentPassport,
  guardrailCheck,
  trustPreview,
  type TxContext,
} from '../asp/tools.js'
import {
  loadGatewaySettlements,
  persistGatewaySettlement,
  updateGatewaySettlement,
  GATEWAY_SETTLEMENTS_CAP,
  GATEWAY_UNCONFIRMED_CAP,
  type GatewaySettlementRecord,
} from '../storage.js'
import { gatewayCalls, provenKind, readBackTransfer, type GatewayDeps, type GatewayRequirements, type ProvenKind } from './facilitator.js'
import { amountText, parseJsonBounded } from '../json-text.js'

// ── the tools sold ────────────────────────────────────────────────────────────────

export const GATEWAY_TOOLS = ['verify_agent', 'reputation_score', 'risk_check', 'counterparty_check', 'agent_passport', 'guardrail_check'] as const
export type GatewayToolName = (typeof GATEWAY_TOOLS)[number]
export const GATEWAY_FREE_TOOL = 'trust_preview' as const

/**
 * Per-call prices, READ from the OKX listing's table rather than restated. One product,
 * one price list; a second copy is a second place to be wrong. `$0.001` -> 0.001.
 */
export function toolPriceUsd(tool: GatewayToolName): number {
  const raw = PRICES[`POST /tools/${tool}`]
  if (!raw) throw new Error(`no price listed for ${tool} in asp/payment.ts`)
  const n = Number(raw.replace(/^\$/, ''))
  if (!Number.isFinite(n) || n <= 0) throw new Error(`unparseable price '${raw}' for ${tool}`)
  return n
}

const AGENT_ID_DOC = 'ERC-8004 token id ("#73232"), a CAIP id ("eip155:<chain>:8004/<token>"), or a 0x owner address'
const TX_CONTEXT_DOC = 'optional object: { "amountUsd": number, "payee": "0x address" }'

export type ToolCard = { description: string; input: Record<string, string>; required: string[]; example: Record<string, unknown> }

export const GATEWAY_TOOL_CARDS: Record<GatewayToolName | typeof GATEWAY_FREE_TOOL, ToolCard> = {
  verify_agent: {
    description: 'Verify an AI agent: ERC-8004 identity + KYA status + endpoint liveness.',
    input: { agentId: AGENT_ID_DOC },
    required: ['agentId'],
    example: { agentId: '#73232' },
  },
  reputation_score: {
    description: 'Deterministic 0-1000 reputation with a full breakdown and its on-chain attestation.',
    input: { agentId: AGENT_ID_DOC },
    required: ['agentId'],
    example: { agentId: '#73232' },
  },
  risk_check: {
    description: 'Pre-transaction ALLOW / WARN / DENY verdict on a counterparty, with reasons.',
    input: { agentId: AGENT_ID_DOC, txContext: TX_CONTEXT_DOC },
    required: ['agentId'],
    example: { agentId: '#73232', txContext: { amountUsd: 25 } },
  },
  counterparty_check: {
    description: 'Deal-specific verdict between two agents: counterparty risk + same-operator self-deal detection.',
    input: { from: `the paying agent: ${AGENT_ID_DOC}`, to: `the counterparty: ${AGENT_ID_DOC}`, txContext: TX_CONTEXT_DOC },
    required: ['from', 'to'],
    example: { from: '#73232', to: '#1259', txContext: { amountUsd: 25 } },
  },
  agent_passport: {
    description: 'The full trust passport: identity + KYA + reputation + risk in one call.',
    input: { agentId: AGENT_ID_DOC },
    required: ['agentId'],
    example: { agentId: '#73232' },
  },
  guardrail_check: {
    description:
      'Does this agent operate under an enforced spend/trade policy, and does it respect the verdicts? Returns bands only: no caps, allowlists, symbols, amounts or holdings are ever disclosed.',
    input: { agentId: AGENT_ID_DOC },
    required: ['agentId'],
    example: { agentId: '#73232' },
  },
  trust_preview: {
    description: 'Free tier: coarse trust band + flags for an agent, and the price list of the paid tools.',
    input: { agentId: AGENT_ID_DOC },
    required: ['agentId'],
    example: { agentId: '#73232' },
  },
}

// ── configuration (fail-closed) ───────────────────────────────────────────────────

export type GatewayRailStatus = {
  configured: boolean
  /** CAIP-2 id of the settlement network. */
  network: string
  chain: string | null
  payTo: string | null
  facilitator: string | null
  /** The GatewayWallet the registry expects, before proof. */
  wallet: string | null
  reason?: string
}

/** Every network this rail is configured to sell on: X402_GATEWAY_NETWORKS, CAIP-2 ids. */
export function railNetworks(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw = env.X402_GATEWAY_NETWORKS?.trim() ?? ''
  return [...new Set(raw.split(',').map((s) => s.trim()).filter(Boolean))]
}

export function railStatus(env: NodeJS.ProcessEnv = process.env, network?: string): GatewayRailStatus {
  const configuredIds = railNetworks(env)
  const wanted = network?.trim()
  let requested = configuredIds[0] ?? ''
  if (wanted) {
    const match = configuredIds.find((id) => {
      const c = getChain(id) ?? getChainById(id)
      return id === wanted || c?.caip2 === wanted || c?.id === wanted
    })
    requested = match ?? wanted
  }
  const chain = requested ? (getChain(requested) ?? getChainById(requested) ?? null) : null
  const configuredHere =
    !wanted ||
    configuredIds.some((id) => {
      const c = getChain(id) ?? getChainById(id)
      return c && chain && c.caip2 === chain.caip2
    })
  const payToRaw = env.X402_GATEWAY_PAYTO?.trim() ?? ''
  // A retired address (chains/retired.ts) is never a pay-to: someone else holds its key, so the rail
  // fails closed as not configured and never names it.
  const payToRetired = retiredPayToRefusal('X402_GATEWAY_PAYTO', payToRaw)
  const payTo = !payToRetired && /^0x[0-9a-fA-F]{40}$/.test(payToRaw) ? payToRaw.toLowerCase() : null
  const base: GatewayRailStatus = {
    configured: false,
    network: requested,
    chain: chain?.id ?? null,
    payTo,
    facilitator: chain?.gateway?.facilitator ?? null,
    wallet: chain?.gateway?.wallet ?? null,
  }
  if (!requested) {
    return { ...base, reason: 'x402-gateway rail not configured: set X402_GATEWAY_NETWORKS to one or more CAIP-2 ids of chains that declare a Circle Gateway in the registry' }
  }
  if (!configuredHere) {
    return { ...base, reason: `this rail does not sell on '${requested}'. Configured networks: ${configuredIds.join(', ') || 'none'}` }
  }
  if (!chain) return { ...base, reason: `'${requested}' is not a chain in the registry` }
  if (!chain.gateway) return { ...base, network: chain.caip2, reason: `${chain.id} declares no Circle Gateway in the registry, so it cannot host the batched rail` }
  if (!chain.contracts.usdc) return { ...base, network: chain.caip2, reason: `${chain.id} declares no canonical USDC; Gateway settles USDC only` }
  if (payToRetired) return { ...base, network: chain.caip2, reason: `x402-gateway rail not configured: ${payToRetired}` }
  if (!payTo) return { ...base, network: chain.caip2, reason: 'x402-gateway rail not configured: set X402_GATEWAY_PAYTO (0x receiving address)' }
  return { ...base, configured: true, network: chain.caip2 }
}

/** Unconfigured means 501, never a free serve. */
export function railPaywallGate(status: GatewayRailStatus): { ok: true } | { ok: false; httpStatus: 501; body: { error: string; reason?: string } } {
  if (status.configured) return { ok: true }
  return { ok: false, httpStatus: 501, body: { error: 'x402-gateway rail not configured', ...(status.reason ? { reason: status.reason } : {}) } }
}

export function railResource(tool: string): string {
  return `/api/x402/gateway/tools/${tool}`
}

/** The absolute URL Gateway's settle endpoint wants in `resource.url`. Relative when the
 *  caller gives no origin, which only happens in tests. */
export function resourceUrl(tool: string, origin?: string): string {
  return `${(origin ?? '').replace(/\/$/, '')}${railResource(tool)}`
}

// ── the 402 challenge ─────────────────────────────────────────────────────────────

export type RailDeps = GatewayDeps & {
  /** Scheme + host the rail is served from, for absolute resource URLs. */
  origin?: string
  handlers?: Partial<Record<GatewayToolName, (input: GatewayToolInput) => Promise<unknown>>>
  load?: () => Promise<GatewaySettlementRecord[]>
  persist?: (rec: GatewaySettlementRecord) => Promise<void>
  update?: (authNonce: string, payer: string, patch: Parameters<typeof updateGatewaySettlement>[2]) => Promise<void>
}

export type RailChallengeResult =
  | { httpStatus: 402; body: Record<string, unknown> }
  | { httpStatus: 501 | 503; body: { error: string; reason?: string } }

function acceptsEntry(chain: ChainDescriptor, proven: ProvenKind, payTo: string, tool: GatewayToolName, origin?: string): GatewayRequirements & Record<string, unknown> {
  const amount = tokenUnits(proven.asset.decimals, toolPriceUsd(tool)).toString()
  return {
    scheme: 'exact',
    network: chain.caip2,
    asset: proven.asset.address,
    amount,
    // The older Coinbase name, emitted with the same value for clients that read it.
    maxAmountRequired: amount,
    payTo,
    // Gateway's own minimum validity window (minValiditySeconds) is what the buyer SDK
    // signs with; this is the resource server's timeout, unrelated to that.
    maxTimeoutSeconds: 3600,
    resource: resourceUrl(tool, origin),
    description: `${GATEWAY_TOOL_CARDS[tool].description} Gasless: settled in ${proven.asset.symbol} through Circle Gateway on ${chain.name}.`,
    mimeType: 'application/json',
    extra: {
      ...proven.kind.extra,
      // What was checked and when, so a buyer can see the domain was matched against the
      // registry's expectation rather than copied from the facilitator unread.
      registryWallet: chain.gateway!.wallet,
      domainVerified: true,
      provenAt: proven.provenAt,
    },
  }
}

/**
 * Build the challenge for one tool: one accepts entry per configured chain whose kind is
 * proven right now. 503 rather than 402 when none is, because a challenge we cannot
 * settle is worse than none.
 */
export async function railChallenge(tool: GatewayToolName, status: GatewayRailStatus, deps: RailDeps = {}, verifyError?: string): Promise<RailChallengeResult> {
  const gate = railPaywallGate(status)
  if (!gate.ok) return { httpStatus: gate.httpStatus, body: gate.body }
  const env = deps.env ?? process.env
  const ordered = [status.network, ...railNetworks(env).filter((n) => n !== status.network)]
  const accepts: Record<string, unknown>[] = []
  const unproven: string[] = []
  for (const n of ordered) {
    const s = n === status.network ? status : railStatus(env, n)
    const chain = s.chain ? getChainById(s.chain) : undefined
    if (!s.configured || !chain || !s.payTo) continue
    const proof = await provenKind(chain, deps)
    if (!proof.ok) {
      unproven.push(`${chain.caip2}: ${proof.reason}`)
      continue
    }
    accepts.push(acceptsEntry(chain, proof.proven, s.payTo, tool, deps.origin))
  }
  if (!accepts.length) {
    return { httpStatus: 503, body: { error: 'Gateway kind unproven', reason: unproven.join('; ') || 'no configured chain could be proven' } }
  }
  const price = toolPriceUsd(tool)
  return {
    httpStatus: 402,
    body: {
      x402Version: 2,
      error: 'payment required',
      resource: { url: resourceUrl(tool, deps.origin), description: GATEWAY_TOOL_CARDS[tool].description, mimeType: 'application/json' },
      accepts,
      tool: {
        name: tool,
        price: { totalUsd: price, settlementFeeUsd: 0 },
        priceNote:
          'Gasless for the buyer and for us: you sign an EIP-3009 authorization against Circle Gateway\'s GatewayWalletBatched domain from your Gateway balance, Gateway credits it instantly and batches the on-chain settlement. No settlement fee is added; the base price is identical on every rail we sell on.',
        ...GATEWAY_TOOL_CARDS[tool],
        method: `POST ${railResource(tool)} (JSON body) or GET with query parameters`,
        payment:
          'Sign with @circle-fin/x402-batching (BatchEvmScheme) or Circle CLI (circle services pay), then retry with header PAYMENT-SIGNATURE: base64(JSON of {x402Version:2, accepted, payload:{signature, authorization}}).',
        freeTier: `GET ${railResource(GATEWAY_FREE_TOOL)}?agentId=... (no payment, rate-limited): coarse band + flags`,
      },
      ...(verifyError ? { verifyError } : {}),
    },
  }
}

// ── the paid call ─────────────────────────────────────────────────────────────────

export type GatewayToolInput = { agentId?: string; from?: string; to?: string; txContext?: TxContext | null }

/** The buyer's credential, under either header name (v2 PAYMENT-SIGNATURE, v1 X-PAYMENT). */
export function railPaymentHeader(headers: Record<string, string | string[] | undefined>): string {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? ''
  return (one(headers['payment-signature']) || one(headers['x-payment'])).trim()
}

/**
 * A payment document as it is read. Every field is `unknown` on purpose: the document is JSON a
 * buyer sent, and a field is text only once a typeof check has said so. Typed this way, the
 * compiler refuses a string method or a pattern on a field nothing has checked.
 */
type ParsedPayload = {
  x402Version?: unknown
  accepted?: { network?: unknown } | null
  network?: unknown
  payload?: { signature?: unknown; authorization?: { from?: unknown; to?: unknown; value?: unknown; nonce?: unknown; validAfter?: unknown; validBefore?: unknown } }
}

/**
 * The size of `payload.signature`, in bytes. A plain key signs 65. Nothing in Circle's SDK says
 * that is the only form Gateway takes: its signer is any object with an address and
 * signTypedData, its payload type says hex and no length, and a contract wallet signs longer. So
 * 65 is the lower bound and not the only size. The upper bound is above what a header can carry
 * today: Node refuses headers over 16 KiB in all, and a signature written as hex inside JSON
 * inside base64 fits about 6,000 bytes in that. The verify_then_pay MCP tool takes the document
 * as an argument in a JSON body instead, and there this is the bound that holds. It states the
 * size in one place instead of leaving it to the transport.
 */
export const GATEWAY_SIGNATURE_MIN_BYTES = 65
export const GATEWAY_SIGNATURE_MAX_BYTES = 8192

/** A uint256, the type of validAfter and validBefore, has at most 78 decimal digits. */
const UINT256_DIGITS = 78

function isSignatureHex(v: string): boolean {
  const digits = v.length - 2
  if (digits < 2 * GATEWAY_SIGNATURE_MIN_BYTES || digits > 2 * GATEWAY_SIGNATURE_MAX_BYTES || digits % 2 !== 0) return false
  return /^0x[0-9a-fA-F]+$/.test(v)
}

/** A time as a buyer's client writes it: digits in a string, or a whole number that JSON carries exactly. */
function isAuthorizationTime(v: unknown): boolean {
  if (typeof v === 'string') return v.length >= 1 && v.length <= UINT256_DIGITS && /^[0-9]+$/.test(v)
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
}

/**
 * What is wrong with the fields of a payment document that this rail does not read itself and
 * hands to Gateway, or null. Each is held to what a buyer's client writes (the SDK's
 * BatchEvmScheme and GatewayClient): a hex signature, the two times as digits, the offer it
 * accepted as an object, and the protocol version as a number. The challenge states version 2. A
 * document of version 1 is read here too (its X-PAYMENT header, its network at the top), so it
 * goes on to Gateway, whose answer it is. The settle call is made, and a row can be written, only
 * for a document of that shape. The verify-then-pay flow asks the same question before it reserves
 * a nonce, so a document refused here never uses one up.
 */
export function forwardedFieldError(payload: unknown, signature: string): string | null {
  const doc = payload as ParsedPayload
  if (!isSignatureHex(signature)) return `payload.signature must be 0x hex of ${GATEWAY_SIGNATURE_MIN_BYTES} to ${GATEWAY_SIGNATURE_MAX_BYTES} bytes`
  const auth = doc.payload?.authorization
  if (!isAuthorizationTime(auth?.validAfter) || !isAuthorizationTime(auth?.validBefore)) {
    return `authorization.validAfter and authorization.validBefore must each be a whole number of seconds, as at most ${UINT256_DIGITS} digits`
  }
  const accepted: unknown = doc.accepted
  if (accepted !== undefined && accepted !== null && (typeof accepted !== 'object' || Array.isArray(accepted))) {
    return 'accepted must be the offer this payment answers, as an object, or be left out'
  }
  if (doc.x402Version !== undefined && doc.x402Version !== 1 && doc.x402Version !== 2) return 'x402Version must be the number 1 or 2, or be left out'
  return null
}

export function railPaidNetwork(payload: unknown): string | undefined {
  const p = payload as ParsedPayload | null
  const top = typeof p?.network === 'string' ? p.network.trim() : ''
  if (top) return top
  const accepted = typeof p?.accepted?.network === 'string' ? p.accepted.network.trim() : ''
  return accepted || undefined
}

export type RailServeResult = { httpStatus: number; body: unknown; headers?: Record<string, string> }

const RAIL_PROOF_PATH = '/api/x402/gateway/proof'

/**
 * The ASP tools stamp every answer with the OKX.AI surface's `_meta`: its network line
 * (X Layer) and its proof link (that submission's proof page). Neither is true of a call
 * made here, so this rail restates both, as the Celo rail does: the network(s) the payment
 * settles on, and this rail's own proof. The rest (methodology, the deterministic-score
 * note) is the same product and passes through.
 */
function railMeta(aspMeta: unknown, networks: string[]): Record<string, unknown> {
  const named = networks.map((n) => {
    const c = getChain(n) ?? getChainById(n)
    return c ? `${c.name} (${c.caip2})` : n
  })
  return {
    ...((aspMeta as Record<string, unknown>) ?? {}),
    network: named.length ? named.join(' or ') : 'not configured on this server',
    proof: RAIL_PROOF_PATH,
  }
}

function defaultHandlers(status: GatewayRailStatus, proven: ProvenKind): Record<GatewayToolName, (input: GatewayToolInput) => Promise<unknown>> {
  const meta = <T extends Record<string, unknown>>(result: T) => ({
    ...result,
    _meta: {
      ...railMeta(result._meta, [status.network]),
      settlement: {
        rail: 'x402-gateway',
        network: status.network,
        asset: proven.asset.address,
        assetSymbol: proven.asset.symbol,
        facilitator: 'Circle Gateway (batched; the buyer pays no gas and neither do we)',
      },
    },
  })
  const need = (v: string | undefined, name: string): string => {
    if (!v) throw new Error(`${name} is required`)
    return v
  }
  return {
    verify_agent: async (i) => meta(await verifyAgent(need(i.agentId, 'agentId'))),
    reputation_score: async (i) => meta(await reputationScore(need(i.agentId, 'agentId'))),
    risk_check: async (i) => meta(await riskCheck(need(i.agentId, 'agentId'), i.txContext ?? null)),
    counterparty_check: async (i) => meta(await counterpartyCheck(need(i.from, 'from'), need(i.to, 'to'), i.txContext ?? null)),
    agent_passport: async (i) => meta(await agentPassport(need(i.agentId, 'agentId'))),
    guardrail_check: async (i) => meta(await guardrailCheck(need(i.agentId, 'agentId'))),
  }
}

/** The free tool, served without a payment. Its upgrade list names this rail's own paths
 *  (the ASP's `/tools/...` paths do not exist on this host) and every tool it sells, at
 *  the prices the 402 charges. */
export async function railFreeTool(input: GatewayToolInput, env: NodeJS.ProcessEnv = process.env): Promise<unknown> {
  if (!input.agentId) throw new Error('agentId is required')
  const preview = await trustPreview(input.agentId)
  const selling = railNetworks(env)
    .map((n) => railStatus(env, n))
    .filter((s) => s.configured)
    .map((s) => s.network)
  return {
    ...preview,
    _meta: railMeta(preview._meta, selling),
    upgrade: {
      ...preview.upgrade,
      tools: GATEWAY_TOOLS.map((t) => ({ name: t, method: `POST ${railResource(t)}`, price: PRICES[`POST /tools/${t}`] })),
    },
  }
}

/** The input fields a tool needs, checked before any money moves. */
export function railInputError(tool: GatewayToolName, input: GatewayToolInput): string | null {
  for (const k of GATEWAY_TOOL_CARDS[tool].required) {
    if (typeof (input as Record<string, unknown>)[k] !== 'string' || !(input as Record<string, string>)[k]) return `${k} is required`
  }
  return null
}

export function railPaymentResponseHeader(settled: GatewaySettlementRecord): string {
  return Buffer.from(
    JSON.stringify({
      success: true,
      transaction: settled.tx ?? settled.transferId ?? '',
      network: settled.network,
      payer: settled.payer,
      amount: settled.value,
    }),
  ).toString('base64')
}

/**
 * The full paid-call path for one tool.
 *   501 - the rail is not configured (never a free serve)
 *   503 - Gateway's kind for the chain cannot be proven right now
 *   400 - the tool's input is missing (checked BEFORE settling, so no money moves)
 *   402 - malformed PAYMENT-SIGNATURE, wrong recipient or amount, or Gateway refused
 *   502 - Gateway said success but the transfer could not be read back, or the settle call
 *         itself got no usable answer, so whether money moved is not known; NOT served
 *   500 - credited and recorded, but the tool handler failed; the body names the transfer
 *   200 - credited, recorded, served
 */
export async function railServeTool(
  tool: GatewayToolName,
  input: GatewayToolInput,
  paymentHeader: string,
  status: GatewayRailStatus,
  deps: RailDeps = {},
): Promise<RailServeResult> {
  const gate = railPaywallGate(status)
  if (!gate.ok) return { httpStatus: gate.httpStatus, body: gate.body }
  const env = deps.env ?? process.env

  const inputError = railInputError(tool, input)
  if (inputError) {
    return { httpStatus: 400, body: { error: inputError, input: GATEWAY_TOOL_CARDS[tool].input, example: GATEWAY_TOOL_CARDS[tool].example } }
  }

  let payload: ParsedPayload
  try {
    // JSON null parses and is no document. It is read as an empty one, which is refused below
    // for carrying no authorization, as a number or a string already is.
    payload = (parseJsonBounded(Buffer.from(paymentHeader, 'base64').toString('utf8')) ?? {}) as ParsedPayload
  } catch {
    const c = await railChallenge(tool, status, deps, 'PAYMENT-SIGNATURE is not base64-encoded JSON')
    return { httpStatus: c.httpStatus, body: c.body }
  }

  // The buyer picked a chain out of `accepts`; settle on THAT one, refusing any chain the
  // seller did not configure rather than falling back to the default.
  let chosen = status
  const paidNetwork = railPaidNetwork(payload)
  if (paidNetwork) {
    chosen = railStatus(env, paidNetwork)
    if (!chosen.configured) {
      const c = await railChallenge(tool, status, deps, chosen.reason ?? `this rail does not settle on '${paidNetwork}'`)
      return { httpStatus: c.httpStatus, body: c.body }
    }
  }
  const chain = chosen.chain ? getChainById(chosen.chain) : undefined
  if (!chain || !chosen.payTo || !chain.gateway) return { httpStatus: 501, body: { error: 'x402-gateway rail not configured', reason: 'network descriptor missing from the registry' } }

  const proof = await provenKind(chain, deps)
  if (!proof.ok) return { httpStatus: 503, body: { error: 'Gateway kind unproven', reason: proof.reason } }
  const proven = proof.proven

  const auth = payload.payload?.authorization
  const priceUnits = tokenUnits(proven.asset.decimals, toolPriceUsd(tool)).toString()
  const refuse = async (why: string) => {
    const c = await railChallenge(tool, chosen, deps, why)
    return { httpStatus: c.httpStatus, body: c.body }
  }
  const signature = payload.payload?.signature
  if (!auth || typeof signature !== 'string') return refuse('payload.authorization and payload.signature are required')
  // Each field is held to the type a buyer's client writes, a string, before anything reads it
  // as text. A pattern reads a one-element array as the string inside it, so without the type
  // check such a field passed here, the document went to Gateway as sent, and the string
  // methods further down then failed on it after the settle call, with no row written. The
  // value is the one field with a second form: a client signs the `amount` string of the offer
  // it accepted, and one that signs with a whole number sends that number, which reads as the
  // same price it always did (amountText). An array or an object holding the price does not.
  const { to: paidTo, value: paidValue, nonce: authNonce, from: payer } = auth
  if (typeof paidTo !== 'string' || paidTo.toLowerCase() !== chosen.payTo.toLowerCase()) return refuse(`authorization.to must be ${chosen.payTo}`)
  if (amountText(paidValue) !== priceUnits) return refuse(`authorization.value must be exactly ${priceUnits} (${toolPriceUsd(tool)} ${proven.asset.symbol})`)
  if (typeof authNonce !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(authNonce)) return refuse('authorization.nonce must be a 32-byte hex value')
  if (typeof payer !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(payer)) return refuse('authorization.from must be a 0x address')
  // The fields this rail only forwards come last, so a document that was refused above is
  // refused in the same words as before.
  const forwardedError = forwardedFieldError(payload, signature)
  if (forwardedError) return refuse(forwardedError)

  const requirements: GatewayRequirements = {
    scheme: 'exact',
    network: chain.caip2,
    asset: proven.asset.address,
    amount: priceUnits,
    payTo: chosen.payTo,
    maxTimeoutSeconds: 3600,
    extra: proven.kind.extra,
  }
  const resource = { url: resourceUrl(tool, deps.origin), description: GATEWAY_TOOL_CARDS[tool].description, mimeType: 'application/json' }

  // The document goes to Gateway as the buyer sent it, field for field, except two that are this
  // rail's to state: `accepted` when the document carries none, and `resource`, always. A client
  // echoes the resource of the challenge it answered, which is the one built here, so for its
  // document the value is the same either way; a document that names another resource is
  // forwarded with ours. The key is set first and its value last, so the keys go out in the order
  // they always did.
  const forwarded = { resource, ...payload, accepted: payload.accepted ?? requirements }
  forwarded.resource = resource

  const calls = gatewayCalls(deps)
  let settle: Awaited<ReturnType<typeof calls.settle>>
  try {
    settle = await calls.settle(chain.gateway.facilitator, forwarded, requirements)
  } catch (e) {
    // A throw is not Gateway saying no: the request may have reached it before this failed.
    settle = { success: false, unknown: true, errorReason: e instanceof Error ? e.message : String(e) }
  }
  const persist = deps.persist ?? persistGatewaySettlement
  const base = {
    ts: new Date(calls.now()).toISOString(),
    tool,
    resource: railResource(tool),
    network: chain.caip2,
    asset: proven.asset.address,
    assetSymbol: proven.asset.symbol,
    assetDecimals: proven.asset.decimals,
    value: priceUnits,
    amountUsd: toolPriceUsd(tool),
    payer: payer.toLowerCase(),
    payTo: chosen.payTo,
    authNonce: authNonce.toLowerCase(),
    confirmedBy: 'gateway-transfers-api' as const,
    facilitator: chain.gateway.facilitator,
  }
  if (settle.unknown) {
    // Not a refusal, so no 402: a challenge would invite a second signature while the first
    // authorization may still settle. The row is what makes the nonce findable on the proof.
    let logged = true
    try {
      await persist({ ...base, outcome: 'unconfirmed' })
    } catch {
      logged = false
    }
    return {
      httpStatus: 502,
      body: {
        error: 'settlement unknown',
        reason: settle.errorReason ?? 'the settle call got no usable answer',
        note: `The settle call got no usable answer from Gateway, so whether this authorization settled is not known and it stays valid until it expires. Nothing was served and nothing is counted as revenue. ${logged ? 'The row is recorded as unconfirmed on GET /api/x402/gateway/proof.' : 'The row could not be written to GET /api/x402/gateway/proof.'}`,
      },
    }
  }
  if (!settle.success) return refuse(`Gateway refused the payment: ${settle.errorReason ?? settle.message ?? 'settlement failed'}`)

  // Read the credit back before anything is recorded or served.
  const back = await readBackTransfer(chain, { nonce: authNonce, payTo: chosen.payTo, value: priceUnits, payer, transferId: settle.transaction }, deps)
  if (!back.transfer) {
    const rec: GatewaySettlementRecord = { ...base, outcome: 'unconfirmed', ...(settle.transaction ? { transferId: settle.transaction } : {}) }
    await persist(rec)
    return {
      httpStatus: 502,
      body: {
        error: 'settlement unconfirmed',
        reason: back.reason,
        transferId: settle.transaction ?? null,
        note: 'Gateway answered success but its transfers API returned no matching transfer inside the window. Nothing was served and nothing is counted as revenue; the row is recorded as unconfirmed on GET /api/x402/gateway/proof so it can be resolved.',
      },
    }
  }
  const t = back.transfer
  const completed = t.status === 'completed' && typeof t.txHash === 'string' && /^0x[0-9a-fA-F]{64}$/.test(t.txHash)
  const rec: GatewaySettlementRecord = {
    ...base,
    outcome: t.status === 'failed' ? 'failed' : completed ? 'completed' : 'credited',
    transferId: t.id,
    gatewayStatus: t.status,
    ...(completed ? { tx: t.txHash, explorerUrl: txUrl(chain, t.txHash as string) } : {}),
  }
  await persist(rec)
  if (rec.outcome === 'failed') {
    return { httpStatus: 502, body: { error: 'settlement failed', reason: 'Gateway reports the transfer as failed', transferId: t.id, settlement: rec } }
  }

  const handlers = { ...defaultHandlers(chosen, proven), ...(deps.handlers ?? {}) }
  try {
    const body = await handlers[tool](input)
    return {
      httpStatus: 200,
      body: { ...(body as Record<string, unknown>), settlement: rec },
      headers: { 'PAYMENT-RESPONSE': railPaymentResponseHeader(rec) },
    }
  } catch (e) {
    return {
      httpStatus: 500,
      body: {
        error: 'tool failed after settlement',
        reason: e instanceof Error ? e.message : String(e),
        settlement: rec,
        note: 'Your payment was credited by Gateway and is recorded. This failure is on our side.',
      },
    }
  }
}

// ── proof ─────────────────────────────────────────────────────────────────────────

/**
 * OUR OWN buyer wallets, hardcoded on purpose so the proof page can never report our
 * own test traffic as external demand (the same decision the other rails record).
 * X402_GATEWAY_INTERNAL_PAYERS adds more without a deploy. The first entry is the buyer
 * wallet that paid the first mainnet call.
 *
 * The first testnet call through this rail (2026-09-10) was paid by 0xd305...ed36, which is
 * now retired and compromised: chains/retired.ts keeps its payments out of the external count
 * without calling it ours, and an env entry that names a retired address is dropped.
 */
const KNOWN_INTERNAL_PAYERS = [
  // Our buyer wallet until 2026-11-17 (X402_3009_BUYER_KEY and CELO_BUYER_KEY), replaced then
  // as a precaution and still ours: it is not compromised and not retired, and what it paid
  // stays internal. It paid the first MAINNET call through this rail on Arc Mainnet on
  // 2026-09-16 (transfer 5958b158). Without it a local proof counted that self-funded call as
  // external demand, which is the exact error this list exists to make impossible.
  '0x8c8d9cd12d8896a40cf2115ee731258bb4983349',
  // A team member's own wallet, listed so a check it paid could never read as external: it funded the operating wallet
  // with 3 USDC on 2026-11-02 (tx 0x437f31171291c797516d28bfea583cf6324285060c3f8b481deecf13156899cf), and the
  // founder confirmed whose it is on 2026-11-06. It has paid no check and owns no vault.
  '0x432bd8bb5b9e199677e6a3fa72ac9739030953fd',
  // The agent key of the founder's own approval test on Arc Mainnet. It pays one check from a
  // deposit we fund, so that check is our own traffic and must never read as external demand.
  '0x86dc9716eb00164183d43f8e1273888c7eba3cb4',
  // Our buyer wallet since 2026-11-17 (X402_3009_BUYER_KEY and CELO_BUYER_KEY), a random key made
  // for this role only. Listed before it paid anything, so no check of ours can read as external.
  '0x312963475c508eff66951b77989ca459ca41268f',
]

/** Our own buyer wallets only: an env entry that names a retired address is not ours, and is dropped. */
export function internalPayers(env: NodeJS.ProcessEnv = process.env): string[] {
  const extra = (env.X402_GATEWAY_INTERNAL_PAYERS ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter((s) => /^0x[0-9a-fA-F]{40}$/.test(s) && !isRetired(s))
  return [...new Set([...KNOWN_INTERNAL_PAYERS, ...extra])]
}

export type GatewayRailProof = {
  rail: 'x402-gateway'
  configured: boolean
  network: string
  chain: string | null
  payTo: string | null
  facilitator: string | null
  /** Rows Gateway credited: the seller balance holds the money. */
  credited: number
  /** Of those, rows whose on-chain batch has landed, with a hash. */
  onChain: number
  totalUsd: number
  internalSettlements: number
  internalUsd: number
  externalSettlements: number
  externalUsd: number
  internalPayers: string[]
  /** Retired, compromised addresses (chains/retired.ts): not ours, and a row they paid counts as internal, never external. */
  retiredPayers: { address: string; label: string; retiredOn: string }[]
  failed: number
  unconfirmed: number
  byTool: Record<string, { count: number; usd: number }>
  /** Per network, with how many of the settled rows and how many dollars came from our own wallets, so a headline can show the split. */
  byNetwork: Record<string, { count: number; usd: number; assetSymbol: string; internal: number; internalUsd: number }>
  recent: GatewaySettlementRecord[]
  note: string
}

const SETTLED = new Set<GatewaySettlementRecord['outcome']>(['credited', 'completed'])

export async function railProof(status: GatewayRailStatus, deps: RailDeps = {}): Promise<GatewayRailProof> {
  const env = deps.env ?? process.env
  const rows = await (deps.load ?? loadGatewaySettlements)()
  const mine = new Set(internalPayers(env))
  const settled = rows.filter((r) => SETTLED.has(r.outcome))
  const byTool: Record<string, { count: number; usd: number }> = {}
  const byNetwork: Record<string, { count: number; usd: number; assetSymbol: string; internal: number; internalUsd: number }> = {}
  let totalUsd = 0
  let internalSettlements = 0
  let internalUsd = 0
  for (const r of settled) {
    totalUsd += r.amountUsd
    const t = (byTool[r.tool] ??= { count: 0, usd: 0 })
    t.count += 1
    t.usd = Number((t.usd + r.amountUsd).toFixed(6))
    const n = (byNetwork[r.network] ??= { count: 0, usd: 0, assetSymbol: r.assetSymbol, internal: 0, internalUsd: 0 })
    n.count += 1
    n.usd = Number((n.usd + r.amountUsd).toFixed(6))
    // A retired payer is not ours, and still never external demand.
    if (mine.has(r.payer.toLowerCase()) || isRetired(r.payer)) {
      internalSettlements += 1
      internalUsd += r.amountUsd
      n.internal += 1
      n.internalUsd = Number((n.internalUsd + r.amountUsd).toFixed(6))
    }
  }
  return {
    rail: 'x402-gateway',
    configured: status.configured,
    network: status.network,
    chain: status.chain,
    payTo: status.payTo,
    facilitator: status.facilitator,
    credited: settled.length,
    onChain: settled.filter((r) => r.outcome === 'completed').length,
    totalUsd: Number(totalUsd.toFixed(6)),
    internalSettlements,
    internalUsd: Number(internalUsd.toFixed(6)),
    externalSettlements: settled.length - internalSettlements,
    externalUsd: Number((totalUsd - internalUsd).toFixed(6)),
    internalPayers: [...mine],
    retiredPayers: retiredPublic(),
    failed: rows.filter((r) => r.outcome === 'failed').length,
    unconfirmed: rows.filter((r) => r.outcome === 'unconfirmed').length,
    byTool,
    byNetwork,
    recent: rows.slice(-50).reverse(),
    note: `Each row was read back from Circle Gateway's transfers API for the authorization's nonce before it was recorded; "credited" means Gateway holds it for us and the on-chain batch has not landed yet, "completed" means it has and the batch hash is attached. Payments from our own buyer wallets are labeled internal, never hidden. A payment from an address under retiredPayers is counted as internal too, never as external demand: A-Identity retired those addresses, and they are not ours. Older rows paid to such an address are history, kept as they were. Sub-cent infrastructure, not revenue. Totals cover the retained window: the last ${GATEWAY_SETTLEMENTS_CAP} rows Gateway answered for (credited, completed or failed) and, counted apart from them, the last ${GATEWAY_UNCONFIRMED_CAP} unconfirmed attempts.`,
  }
}

/**
 * Attach batch hashes to credited rows once Gateway reports them. Bounded: at most
 * `limit` rows, one read each, run in parallel, so a proof page load stays quick and a
 * Gateway outage costs nothing but a stale status word. A row takes only its own payer's
 * transfer and moves only itself: a nonce is unique per payer, and an unconfirmed row under the
 * same nonce is not this payment (updateGatewaySettlement).
 */
export async function refreshCreditedRows(deps: RailDeps = {}, limit = 25): Promise<{ checked: number; upgraded: number }> {
  const rows = await (deps.load ?? loadGatewaySettlements)()
  const update = deps.update ?? updateGatewaySettlement
  const calls = gatewayCalls(deps)
  const pending = rows.filter((r) => r.outcome === 'credited').slice(-limit)
  let upgraded = 0
  await Promise.all(
    pending.map(async (r) => {
      const chain = getChain(r.network)
      if (!chain?.gateway) return
      try {
        const found = await calls.searchTransfers(chain.gateway.facilitator, { network: r.network, nonce: r.authNonce })
        const t = found.find((x) => x.toAddress.toLowerCase() === r.payTo.toLowerCase() && String(x.amount) === r.value && x.fromAddress.toLowerCase() === r.payer.toLowerCase())
        if (!t) return
        if (t.status === 'failed') {
          await update(r.authNonce, r.payer, { outcome: 'failed', gatewayStatus: t.status, transferId: t.id })
          upgraded += 1
        } else if (t.status === 'completed' && typeof t.txHash === 'string' && /^0x[0-9a-fA-F]{64}$/.test(t.txHash)) {
          await update(r.authNonce, r.payer, { outcome: 'completed', gatewayStatus: t.status, tx: t.txHash, explorerUrl: txUrl(chain, t.txHash), transferId: t.id })
          upgraded += 1
        } else if (t.status !== r.gatewayStatus) {
          await update(r.authNonce, r.payer, { outcome: 'credited', gatewayStatus: t.status, transferId: t.id })
        }
      } catch {
        /* a refresh that fails leaves the row as it was, which is still true */
      }
    }),
  )
  return { checked: pending.length, upgraded }
}

/** USD value of a base-unit amount, for display next to a settlement. */
export function usdOf(record: GatewaySettlementRecord): number {
  return fromTokenUnits(record.assetDecimals, BigInt(record.value))
}

// ── OpenAPI, the listing prerequisite ─────────────────────────────────────────────

/** An OpenAPI 3.0 document for the paid tools, generated from the same cards the 402
 *  serves so it cannot drift from them. Circle's marketplace asks for one. */
export function openApiDocument(status: GatewayRailStatus, origin: string): Record<string, unknown> {
  const paths: Record<string, unknown> = {}
  const schemaFor = (card: ToolCard) => ({
    type: 'object',
    properties: Object.fromEntries(Object.entries(card.input).map(([k, v]) => [k, k === 'txContext' ? { type: 'object', description: v } : { type: 'string', description: v }])),
    required: card.required,
    example: card.example,
  })
  const paid = (tool: GatewayToolName) => {
    const card = GATEWAY_TOOL_CARDS[tool]
    return {
      post: {
        operationId: tool,
        summary: card.description,
        description: `Paid: ${PRICES[`POST /tools/${tool}`]} per call in USDC through Circle Gateway nanopayments (x402 v2, scheme exact, GatewayWalletBatched). Unpaid requests answer 402 with the payment requirements in the body and the PAYMENT-REQUIRED header.`,
        'x-price-usd': toolPriceUsd(tool),
        'x-payment': { protocol: 'x402', version: 2, scheme: 'exact', facilitator: 'circle-gateway', network: status.network },
        requestBody: { required: true, content: { 'application/json': { schema: schemaFor(card) } } },
        responses: {
          '200': { description: 'The tool result plus a `settlement` record (Gateway transfer id, status, batch hash when landed).' },
          '402': { description: 'Payment required. Body and PAYMENT-REQUIRED header carry x402 v2 requirements.' },
          '400': { description: 'Missing input; checked before any payment is taken.' },
        },
      },
      get: {
        operationId: `${tool}_get`,
        summary: `${card.description} (query-parameter form)`,
        parameters: Object.keys(card.input).map((k) => ({ name: k, in: 'query', required: card.required.includes(k), schema: { type: 'string' } })),
        responses: { '200': { description: 'Same as POST.' }, '402': { description: 'Payment required.' } },
      },
    }
  }
  for (const tool of GATEWAY_TOOLS) paths[railResource(tool)] = paid(tool)
  const free = GATEWAY_TOOL_CARDS[GATEWAY_FREE_TOOL]
  paths[railResource(GATEWAY_FREE_TOOL)] = {
    get: {
      operationId: GATEWAY_FREE_TOOL,
      summary: free.description,
      parameters: [{ name: 'agentId', in: 'query', required: true, schema: { type: 'string', description: free.input.agentId } }],
      responses: { '200': { description: 'Coarse band, flags and the paid price list. Free, rate-limited.' } },
    },
  }
  return {
    openapi: '3.0.3',
    info: {
      title: 'A-Identity trust tools (Circle Gateway nanopayments)',
      version: '1.0.0',
      description:
        'Know-your-agent trust tools for AI agents: ERC-8004 identity, KYA, deterministic reputation, ALLOW/WARN/DENY risk verdicts and policy guardrail bands. Paid per call in USDC through Circle Gateway (gasless, batched). Source: https://github.com/getA-Identity/A-Identity',
      contact: { email: 'aybars.dorman@gmail.com' },
    },
    servers: [{ url: origin.replace(/\/$/, '') }],
    paths,
  }
}
