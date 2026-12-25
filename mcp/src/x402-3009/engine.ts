/**
 * The settlement engine: verify an EIP-3009 authorization, then broadcast it ourselves
 * and prove on-chain that the money moved.
 *
 * This is a THIRD settlement shape in this codebase, and it exists because the other two
 * each give up something we do not have to give up here:
 *
 *   - x402.ts (Arc) is receipt-verified, which is the strong part, but the buyer has to
 *     broadcast their own ERC-20 transfer, so the buyer needs native gas on the chain.
 *   - celo-x402.ts delegates to a third-party facilitator, so the buyer pays no gas, but
 *     "settled" is that facilitator's word: nothing reads the chain to confirm it.
 *
 * We run our own facilitator so one code path and one receipt standard cover every chain we
 * sell on, rather than trusting a different service's word on each. The buyer
 * signs a transferWithAuthorization (no gas, no broadcast), we submit it from our own
 * signer, and we only call it settled when the receipt succeeded AND that receipt
 * contains a Transfer log of the right value, on the right asset, to the right payee.
 * Success is evidence we hold, not a claim we relay.
 *
 * The receipt is read from every RPC the chain lists, not through the fallback client: a host
 * that does not have it answers null, and a fallback takes that as the answer. The transaction is
 * signed here and its row is written as ambiguous BEFORE the send (see sendCallSigned), so a
 * restart, a lost answer or a host that drops the connection after accepting it loses nothing,
 * and if that row cannot be written nothing is sent. The row is read again when a retry of the
 * same authorization arrives and when the proof is read (see reconcileSettlementRow): the buyer
 * who paid is served, and nothing is broadcast twice.
 *
 * Chain-generic on purpose: everything comes from a ChainDescriptor plus one
 * SettlementToken, so any registry chain with an EIP-3009 token inherits the rail.
 */
import { parseSignature, parseEventLogs, verifyTypedData, isAddress, type TransactionReceipt } from 'viem'
// The ACTION, not the util of the same name. viem exports both: the top-level one only
// recovers a signer address and compares it, while this one goes through verifyHash and so
// falls back to an ERC-1271 `isValidSignature` call when the address holds code. The two
// have different signatures, which is the only reason the wrong one type-checked here.
import { verifyTypedData as verifyTypedDataOnChain } from 'viem/actions'
import type { ChainDescriptor, EveryRpcOptions, SettlementToken } from '../chains/index.js'
import {
  EIP3009_ABI,
  SignerBusyError,
  canNeverLand,
  describeReceiptWait,
  evmPublicClient,
  evmWalletClientFromKey,
  retiredSignerRefusal,
  getChain,
  nodeSaid,
  sendCallSigned,
  txUrl,
  waitForReceiptOnEveryRpc,
  type SignedSend,
} from '../chains/index.js'
import {
  persistX402Settlement,
  loadSpentPayments,
  loadX402SettlementsResult,
  markX402SettlementServed,
  persistSpentPayment,
  redeemX402Settlement,
  releaseX402SettlementClaim,
  resolveX402Settlement,
  gasSpentOnDay,
  GAS_BUDGET_UNKNOWN,
  type X402SettlementRecord,
  type X402SettlementResolution,
  type X402SettlementsRead,
  type X402SettlementUpdate,
} from '../storage.js'
import { provenDomainCached, type ProvenDomain, type DomainDeps } from './domain.js'
import { jsonText } from '../lib/json-text.js'

type Hex = `0x${string}`

export type Authorization = {
  from: Hex
  to: Hex
  value: bigint
  validAfter: bigint
  validBefore: bigint
  nonce: Hex
}

/** What the buyer must pay, as the 402 challenge stated it. */
export type Requirements = {
  scheme: 'exact'
  network: string
  asset: Hex
  payTo: Hex
  maxAmountRequired: string
  resource: string
}

export type Limits = {
  minValue: bigint
  maxValue: bigint
  /** Refuse an authorization that expires within this many seconds. It would revert while
   *  we are mining it, burning our gas for nothing, and the buyer would see a failure
   *  they cannot distinguish from a bad signature. */
  expiryHeadroomSec: number
  /** Refuse an authorization valid for longer than this many seconds from now. While a broadcast
   *  of it has no answer the buyer is told to wait, and the authorization's own deadline is what
   *  ends that wait, so a window of days would hold them for days. A retry only has less left. */
  maxValiditySec: number
  /** Hard native-unit ceiling on one settlement's gas. Native units only, so no price
   *  oracle is invented; a gas spike fails closed rather than quietly costing more. */
  maxGasWei: bigint
  /** Daily native-unit budget across all settlement attempts, summed from the durable log. */
  dailyGasWei: bigint
}

export type VerifyCode =
  | 'malformed_payload'
  | 'requirements_mismatch'
  | 'unsupported_network'
  | 'unsupported_asset'
  | 'wrong_recipient'
  | 'wrong_amount'
  | 'below_minimum'
  | 'above_maximum'
  | 'not_yet_valid'
  | 'expired'
  | 'expiring_too_soon'
  | 'validity_too_long'
  | 'nonce_used'
  | 'already_redeemed'
  | 'bad_signature'
  | 'insufficient_funds'
  | 'domain_unproven'
  | 'rpc_error'

export type VerifyResult =
  | { isValid: true; payer: Hex; authorization: Authorization; signature: Hex; proven: ProvenDomain; key: string }
  | { isValid: false; invalidReason: string; code: VerifyCode }

export type SettleCode =
  | VerifyCode
  | 'no_signer'
  | 'in_flight'
  | 'simulation_reverted'
  | 'gas_ceiling'
  | 'gas_budget_exhausted'
  | 'broadcast_failed'
  /** The signer stayed busy past this request's wait. Nothing was signed or sent. */
  | 'signer_busy'
  /** The row that must exist before a send could not be written. Nothing was sent. */
  | 'settlement_log_unavailable'
  | 'receipt_reverted'
  | 'no_transfer_log'
  | 'receipt_timeout'
  /** An earlier broadcast of this authorization is still unresolved, so nothing was broadcast. */
  | 'settlement_pending'
  /** This authorization settled, for a different request than the one retrying it. */
  | 'request_mismatch'

export type SettleSuccess = {
  success: true
  transaction: Hex
  payer: string
  network: string
  asset: string
  assetSymbol: string
  value: string
  blockNumber: string
  gasUsed: string
  gasWei: string
  explorerUrl: string
  settledAt: string
  /** True when this answers a retry: the transaction came from an earlier broadcast whose
   *  receipt arrived late, and this call broadcast nothing. */
  reconciled?: boolean
  /** The money moved and the settlement is recorded, but the replay key could not be written.
   *  A replay is still refused, by the token's own authorizationState. */
  replayKeyWarning?: string
}

export type SettleResult =
  | SettleSuccess
  | {
      success: false
      errorReason: string
      code: SettleCode
      transaction?: Hex
      ambiguous?: boolean
    }

export type EngineDeps = DomainDeps & {
  publicClient?: PublicClientLike
  walletClient?: SigningClient
  signerAddress?: Hex
  /** Writes a row. Reports a failure by throwing or by answering `ok: false`, and then nothing is sent. */
  persist?: (rec: X402SettlementRecord) => Promise<void | { ok: boolean }>
  loadSpent?: () => Promise<string[]>
  persistSpent?: (key: string) => Promise<void>
  gasSpentTodayWei?: () => Promise<bigint>
  /** Settlement metadata for the durable record. Absent on a bare /settle call. */
  meta?: { tool: string; baseUsd: number; feeUsd: number; facilitatedFor?: string }
  /** A hash of the paid request, set by a caller that serves something after settlement. A
   *  retry is served only for the request that made the broadcast. Absent on a bare /settle. */
  requestHash?: string
  /** How long to wait for a fresh broadcast's receipt, in ms. */
  timeoutMs?: number
  /** How long a send waits for its row, in ms. Injected by tests. */
  rowWriteMs?: number
  /** The waits between tries at closing the row of a transaction never sent. Injected by tests. */
  closeRetryMs?: readonly number[]
  /** Options for the every-RPC receipt reads. Injected by tests; the hosts default to the chain's. */
  receipts?: EveryRpcOptions
  /** The settlement log, with "empty" and "unreadable" told apart. */
  loadSettlements?: () => Promise<X402SettlementsRead>
  resolveSettlement?: (tx: string, resolution: X402SettlementResolution) => Promise<X402SettlementUpdate>
  redeemSettlement?: (tx: string, at: string, opts: { staleBefore: string; servedAt?: string }) => Promise<X402SettlementUpdate>
  markServed?: (tx: string, at: string, claimedAt: string) => Promise<X402SettlementUpdate>
  releaseClaim?: (tx: string, claimedAt: string) => Promise<X402SettlementUpdate>
}

/** The slice of a viem public client this engine uses. Structural so tests can inject. */
type PublicClientLike = {
  readContract: (args: Record<string, unknown>) => Promise<unknown>
  simulateContract: (args: Record<string, unknown>) => Promise<{ request: unknown }>
  estimateContractGas?: (args: Record<string, unknown>) => Promise<bigint>
  getGasPrice: () => Promise<bigint>
}

/** The slice of a viem wallet client this engine signs and sends with. */
type SigningClient = {
  prepareTransactionRequest: (req: Record<string, unknown>) => Promise<Record<string, unknown>>
  signTransaction: (req: Record<string, unknown>) => Promise<Hex>
  sendRawTransaction: (req: { serializedTransaction: Hex }) => Promise<Hex>
}

/**
 * The durable replay key. Chain-qualified and structured, so it cannot be confused with
 * the Arc rail's 66-character tx hashes in the shared spent_payments table (see the
 * comment there: namespacing instead of a schema migration).
 */
export function paymentKey(caip2: string, asset: string, from: string, nonce: string): string {
  return `${caip2}/erc20:${asset.toLowerCase()}/3009/${from.toLowerCase()}/${nonce.toLowerCase()}`
}

/**
 * Parse an x402 `exact` payment payload into an authorization plus its signature.
 * Deliberately tolerant about numeric encoding (string or number) and strict about
 * shape: anything it cannot vouch for comes back as a reason, never as a throw.
 */
export function parseAuthorizationPayload(
  payload: unknown,
): { ok: true; authorization: Authorization; signature: Hex } | { ok: false; reason: string } {
  const p = payload as Record<string, unknown> | null
  const inner = (p?.payload ?? p) as Record<string, unknown> | undefined
  const auth = inner?.authorization as Record<string, unknown> | undefined
  const signature = inner?.signature
  if (!auth || typeof signature !== 'string') return { ok: false, reason: 'payload needs { authorization, signature }' }
  if (!/^0x[0-9a-fA-F]{130}$/.test(signature)) return { ok: false, reason: 'signature must be a 65-byte hex string' }
  // jsonText, not String(): a field that is an object with no string form reads as '' and
  // fails the shape checks below, where String() would throw.
  const from = jsonText(auth.from ?? '')
  const to = jsonText(auth.to ?? '')
  if (!isAddress(from) || !isAddress(to)) return { ok: false, reason: 'authorization.from and .to must be addresses' }
  const nonce = jsonText(auth.nonce ?? '')
  if (!/^0x[0-9a-fA-F]{64}$/.test(nonce)) return { ok: false, reason: 'authorization.nonce must be 32 bytes of hex' }
  let value: bigint
  let validAfter: bigint
  let validBefore: bigint
  try {
    value = BigInt(String(auth.value))
    validAfter = BigInt(String(auth.validAfter ?? '0'))
    validBefore = BigInt(String(auth.validBefore))
  } catch {
    return { ok: false, reason: 'authorization value/validAfter/validBefore must be integers' }
  }
  return {
    ok: true,
    signature: signature as Hex,
    authorization: { from: from as Hex, to: to as Hex, value, validAfter, validBefore, nonce: nonce as Hex },
  }
}

/**
 * Read-only validation. Never broadcasts, never persists, so it is safe to expose to
 * anyone: this is what the public /verify endpoint runs.
 */
export async function verifyPayment(input: {
  chain: ChainDescriptor
  token: SettlementToken
  requirements: Requirements
  payload: unknown
  limits: Limits
  deps?: EngineDeps
}): Promise<VerifyResult> {
  const { chain, token, requirements, limits } = input
  const deps = input.deps ?? {}
  const now = deps.now ?? (() => new Date())

  const parsed = parseAuthorizationPayload(input.payload)
  if (!parsed.ok) return { isValid: false, code: 'malformed_payload', invalidReason: parsed.reason }
  const { authorization: a, signature } = parsed

  if (requirements.asset.toLowerCase() !== token.address.toLowerCase()) {
    return { isValid: false, code: 'unsupported_asset', invalidReason: `this rail settles ${token.symbol} at ${token.address}` }
  }
  if (a.to.toLowerCase() !== requirements.payTo.toLowerCase()) {
    return { isValid: false, code: 'wrong_recipient', invalidReason: `authorization pays ${a.to}, this resource is paid to ${requirements.payTo}` }
  }
  // `exact` means exact. Accepting more would let a buyer silently overpay and would make
  // the recorded amount disagree with the quoted price.
  let required: bigint
  try {
    required = BigInt(requirements.maxAmountRequired)
  } catch {
    return { isValid: false, code: 'requirements_mismatch', invalidReason: 'maxAmountRequired is not an integer' }
  }
  if (a.value !== required) {
    return { isValid: false, code: 'wrong_amount', invalidReason: `authorization is for ${a.value}, the resource costs exactly ${required}` }
  }
  if (a.value < limits.minValue) {
    return { isValid: false, code: 'below_minimum', invalidReason: `below this rail's minimum of ${limits.minValue} base units` }
  }
  if (a.value > limits.maxValue) {
    return { isValid: false, code: 'above_maximum', invalidReason: `above this rail's maximum of ${limits.maxValue} base units` }
  }

  const nowSec = BigInt(Math.floor(now().getTime() / 1000))
  if (a.validAfter > nowSec) {
    return { isValid: false, code: 'not_yet_valid', invalidReason: `authorization is not valid until ${a.validAfter}` }
  }
  if (a.validBefore <= nowSec) {
    return { isValid: false, code: 'expired', invalidReason: `authorization expired at ${a.validBefore}` }
  }
  if (a.validBefore - nowSec < BigInt(limits.expiryHeadroomSec)) {
    return {
      isValid: false,
      code: 'expiring_too_soon',
      invalidReason: `authorization expires in under ${limits.expiryHeadroomSec}s, which is inside the window we need to mine it`,
    }
  }

  if (a.validBefore - nowSec > BigInt(limits.maxValiditySec)) {
    return {
      isValid: false,
      code: 'validity_too_long',
      invalidReason: `authorization is valid for ${a.validBefore - nowSec}s, and this rail takes at most ${limits.maxValiditySec}s. Nothing was sent. Sign a new one with an earlier validBefore; the challenge's maxTimeoutSeconds is enough.`,
    }
  }

  const domain = await provenDomainCached(chain, token, deps)
  if (!domain.ok) return { isValid: false, code: 'domain_unproven', invalidReason: domain.reason }

  const key = paymentKey(chain.caip2, token.address, a.from, a.nonce)
  let spent: string[]
  try {
    spent = await (deps.loadSpent ?? loadSpentPayments)()
  } catch (e) {
    // The spent set is the replay guard, so an unreadable one is a refusal rather than a
    // pass. Fail CLOSED: the alternative is redeeming a payment twice.
    return { isValid: false, code: 'rpc_error', invalidReason: `could not read the replay guard, refusing rather than risking a replay: ${msg(e)}` }
  }
  if (spent.includes(key)) {
    return { isValid: false, code: 'already_redeemed', invalidReason: 'this authorization has already been redeemed here' }
  }

  const client = deps.publicClient ?? ((await evmPublicClient(chain, deps.env ?? process.env)) as unknown as PublicClientLike)

  // The token's own replay ground truth. Reading it first means a replay costs us zero
  // gas rather than a reverted broadcast.
  try {
    const used = await client.readContract({
      address: token.address, abi: EIP3009_ABI, functionName: 'authorizationState', args: [a.from, a.nonce],
    })
    if (used === true) return { isValid: false, code: 'nonce_used', invalidReason: 'the token reports this authorization nonce as already used' }
  } catch (e) {
    return { isValid: false, code: 'rpc_error', invalidReason: `could not read authorizationState: ${msg(e)}` }
  }

  // Signature check against the PROVEN domain.
  //
  // This used to call viem's top-level `verifyTypedData` and pass `publicClient` into it,
  // with a comment saying that was how an EIP-1271 contract wallet verified too. It was
  // not. That function destructures exactly { address, domain, message, primaryType,
  // signature, types } and does a plain recover-and-compare; `publicClient` was silently
  // dropped, and the `as never` cast on the call is what let an unknown property through
  // without the compiler objecting. So a Safe or any other smart-contract wallet was
  // refused with `bad_signature`, while the code documented support for it.
  //
  // The ACTION form is the one that reaches the chain: it hashes the typed data and goes
  // through verifyHash, which calls the account's ERC-1271 `isValidSignature` when the
  // address holds code. It needs a real client, so when we do not have one we fall back to
  // the recover-only util. That fallback is honest for an EOA, which is the overwhelming
  // majority of payers, and it is why a missing client must not fail a valid signature.
  let signatureValid = false
  try {
    signatureValid = await authorizationSigned(client, a, signature, domain.proven)
  } catch (e) {
    return { isValid: false, code: 'bad_signature', invalidReason: `signature did not verify: ${msg(e)}` }
  }
  if (!signatureValid) {
    return {
      isValid: false,
      code: 'bad_signature',
      invalidReason: `signature does not recover to ${a.from} over the proven domain (name "${domain.proven.domain.name}", version "${domain.proven.domain.version}")`,
    }
  }

  try {
    const balance = (await client.readContract({
      address: token.address, abi: EIP3009_ABI, functionName: 'balanceOf', args: [a.from],
    })) as bigint
    if (balance < a.value) {
      return { isValid: false, code: 'insufficient_funds', invalidReason: `payer holds ${balance} base units, needs ${a.value}` }
    }
  } catch (e) {
    return { isValid: false, code: 'rpc_error', invalidReason: `could not read balanceOf: ${msg(e)}` }
  }

  return { isValid: true, payer: a.from, authorization: a, signature, proven: domain.proven, key }
}

/** Keys currently being settled by this process. Guards the window between verify and
 *  the durable spent-write, which is the same TOCTOU the Arc rail guards. */
const inFlight = new Set<string>()

/**
 * How long a fresh broadcast waits for its receipt, and the most that wait may take. The API sits
 * behind a proxy that cuts a request at about 30 seconds (vercel.json). A receipt that arrives
 * after the cut is a settlement served into a dead socket, so the wait ends well before it and
 * the row stays ambiguous, which the retry path knows how to finish.
 */
const FIRST_ATTEMPT_WAIT_MS = 14_000
export const FIRST_ATTEMPT_CEILING_MS = 20_000
/** A claim this old with no servedAt was left by a process that died holding it. */
const CLAIM_LEASE_MS = 120_000
/**
 * How long after its broadcast a settlement can still be redeemed. Each row is a standing claim
 * on one call, so it does not stay open forever. A buyer retries within seconds or minutes.
 */
export const REDEEM_WINDOW_MS = 24 * 3_600_000

type SettleInput = {
  chain: ChainDescriptor
  token: SettlementToken
  requirements: Requirements
  payload: unknown
  limits: Limits
  deps?: EngineDeps
}

/**
 * Verify, broadcast, and prove. Returns success only when a receipt succeeded AND that
 * receipt carries a matching Transfer log. A retry of an authorization already broadcast
 * answers from that broadcast's receipt and broadcasts nothing.
 */
export async function settlePayment(input: SettleInput): Promise<SettleResult> {
  const { chain, token, requirements, limits } = input
  const deps = input.deps ?? {}
  const now = deps.now ?? (() => new Date())
  const persist = deps.persist ?? persistX402Settlement
  const env = deps.env ?? process.env

  const verified = await verifyPayment(input)
  if (!verified.isValid) {
    const refused: SettleResult = { success: false, code: verified.code, errorReason: verified.invalidReason }
    return RETRY_REFUSALS.includes(verified.code) ? ((await retryOfEarlierBroadcast(input, verified.code)) ?? refused) : refused
  }

  const { authorization: a, signature, proven, key } = verified
  if (inFlight.has(key)) {
    return { success: false, code: 'in_flight', errorReason: 'this authorization is already being settled. Do not sign a new one; retry this one shortly.' }
  }
  inFlight.add(key)
  // Set when the key must outlive this call. See closeUnsentRow.
  let keyHeldUntil: Promise<void> | null = null
  try {
    // The same authorization may already be on its way. Broadcasting it again could only
    // revert at our cost, and the host that said its nonce was unused may simply lag.
    const earlier = await settleFromEarlierBroadcast(input, a, key)
    if (earlier) return earlier

    // Resolved once: building a wallet client derives an account from the key, and doing
    // it twice would do that work twice for the same answer.
    const signer = deps.walletClient
      ? null
      : ((await evmWalletClientFromKey(chain, signerKey(chain, env), env)) as unknown as
          | { client: SigningClient; account: { address: Hex } }
          | null)
    const wallet = deps.walletClient ?? signer?.client
    const signerAddress = deps.signerAddress ?? signer?.account?.address
    if (!wallet) {
      // A key whose address is retired (chains/retired.ts) is refused where the client is built, and said so here.
      const refused = retiredSignerRefusal(signerKey(chain, env), env.X402_3009_SIGNER_KEY ? 'X402_3009_SIGNER_KEY' : chain.signerEnvVar)
      return {
        success: false,
        code: 'no_signer',
        errorReason: `${refused ? `${refused} ` : ''}No settlement signer configured for ${chain.id}. This rail broadcasts on the buyer's behalf, so it cannot run without one.`,
      }
    }

    const client = deps.publicClient ?? ((await evmPublicClient(chain, env)) as unknown as PublicClientLike)
    const args = [a.from, a.to, a.value, a.validAfter, a.validBefore, a.nonce, ...splitSignature(signature)] as const

    // Simulation is the primary drain guard: a bad signature, an expired authorization, a
    // blacklisted payer or an insufficient balance all revert here at zero gas cost.
    try {
      await client.simulateContract({
        address: token.address, abi: EIP3009_ABI, functionName: 'transferWithAuthorization',
        args, ...(signerAddress ? { account: signerAddress } : {}),
      })
    } catch (e) {
      return { success: false, code: 'simulation_reverted', errorReason: `settlement would revert: ${msg(e)}` }
    }

    let gasPrice = 0n
    let gasEstimate = 0n
    try {
      gasPrice = await client.getGasPrice()
      gasEstimate = client.estimateContractGas
        ? await client.estimateContractGas({
            address: token.address, abi: EIP3009_ABI, functionName: 'transferWithAuthorization',
            args, ...(signerAddress ? { account: signerAddress } : {}),
          })
        : 120_000n
    } catch (e) {
      return { success: false, code: 'rpc_error', errorReason: `could not estimate settlement gas: ${msg(e)}` }
    }
    const projected = gasPrice * gasEstimate
    if (projected > limits.maxGasWei) {
      return {
        success: false,
        code: 'gas_ceiling',
        errorReason: `settlement would cost ${projected} wei of gas, above this rail's ceiling of ${limits.maxGasWei}`,
      }
    }
    const spentToday = await (deps.gasSpentTodayWei ?? (() => gasSpentOnDay(now().toISOString().slice(0, 10), undefined, chain.caip2)))()
    // An unreadable gas ledger is not zero spend. It is reported as its own reason so an
    // operator reading the logs can tell a real exhausted budget from a database outage,
    // and so this never reads to a buyer as "you spent our budget".
    if (spentToday === GAS_BUDGET_UNKNOWN) {
      return {
        success: false,
        code: 'gas_budget_exhausted',
        errorReason: `the settlement gas ledger could not be read, so today's spend is unknown and the daily budget is treated as spent. Nothing was broadcast and nothing was charged.`,
      }
    }
    if (spentToday + projected > limits.dailyGasWei) {
      return {
        success: false,
        code: 'gas_budget_exhausted',
        errorReason: `today's settlement gas budget is spent (${spentToday} of ${limits.dailyGasWei} wei). Nothing was broadcast and nothing was charged.`,
      }
    }

    const base = { chain, token, requirements, a, proven, now, meta: deps.meta, requestHash: deps.requestHash }
    const resolve = deps.resolveSettlement ?? resolveX402Settlement

    // Signed here, and the row goes in before the send. If the send's answer is lost, a host took
    // it and the connection dropped, or this process dies, the row still names the hash and the
    // nonce: a retry of this authorization reads that hash from every RPC and broadcasts nothing.
    let sent: SignedSend
    let rowWrite: Promise<boolean> = Promise.resolve(false)
    try {
      sent = await sendCallSigned(
        chain,
        { client: wallet, ...(signer?.account ? { account: signer.account } : {}) },
        { address: token.address as Hex, abi: EIP3009_ABI, functionName: 'transferWithAuthorization', args },
        {
          env,
          rpc: deps.receipts,
          beforeSend: async ({ hash, nonce, from }) => {
            const rec = record({ ...base, outcome: 'ambiguous', tx: hash, signer: from ?? signerAddress, signerNonce: nonce })
            rowWrite = safePersist(persist, rec)
            if (!(await inTime(rowWrite, deps.rowWriteMs ?? ROW_WRITE_MS))) throw new Error('the settlement log could not be written')
          },
        },
      )
    } catch (e) {
      if (e instanceof SignerBusyError) {
        return { success: false, code: 'signer_busy', errorReason: `${e.message}. Nothing moved. Retry this authorization; do not sign a new one.` }
      }
      return { success: false, code: 'broadcast_failed', errorReason: `could not prepare the settlement, so nothing was sent: ${nodeSaid(e)}` }
    }
    if (sent.status === 'not_noted') {
      // The write may have committed with its answer lost, or may still commit, so the row is
      // closed if it is there. Not awaited: a log that just failed must not hold up the answer.
      keyHeldUntil = closeUnsentRow(resolve, sent.hash, now, rowWrite, CLOSE_DEADLINE_MS, deps.closeRetryMs)
      return {
        success: false,
        code: 'settlement_log_unavailable',
        errorReason: 'the settlement log could not be written, so nothing was broadcast and nothing was charged: a payment is never sent before it is on record. Retry this authorization; do not sign a new one.',
      }
    }
    if (sent.status === 'refused') {
      // No node took it and no RPC has it. The authorization is still unused and may be retried.
      await closeUnsentRow(resolve, sent.hash, now, rowWrite, ROW_WRITE_MS, deps.closeRetryMs)
      return { success: false, code: 'broadcast_failed', errorReason: `the node refused the settlement, so nothing was sent: ${sent.reason}` }
    }
    const hash = sent.hash

    let missing: string
    let receipt: TransactionReceipt | null = null
    try {
      const wait = await waitForReceiptOnEveryRpc(chain, hash, {
        env, confirmations: chain.confirmations, timeoutMs: deps.timeoutMs ?? FIRST_ATTEMPT_WAIT_MS, hardTimeoutMs: FIRST_ATTEMPT_CEILING_MS, ...deps.receipts,
      })
      if (wait.status === 'found') receipt = wait.value
      missing = wait.status === 'found' ? '' : describeReceiptWait(wait)
    } catch (e) {
      missing = msg(e)
    }
    if (!receipt) {
      // The transaction may still land. The row written above carries the hash and the nonce: a
      // retry of this authorization finds it and reads the hash from every RPC again
      // (settleFromEarlierBroadcast), and so does a read of the proof, so it ends as settled
      // only on a receipt with a matching Transfer log, and until then nothing is rebroadcast.
      return {
        success: false, code: 'receipt_timeout', transaction: hash, ambiguous: true,
        errorReason: `${sent.status === 'sent' ? 'broadcast' : 'sent and the send did not answer cleanly'}, but ${missing}. Recorded as ambiguous; the transaction may still land.`,
      }
    }

    const blockNumber = receipt.blockNumber
    const gasUsed = receipt.gasUsed ?? 0n
    const gasWei = gasUsed * (receipt.effectiveGasPrice ?? gasPrice)
    const mined = { blockNumber: blockNumber.toString(), gasUsed: gasUsed.toString(), gasWei: gasWei.toString() }
    /**
     * Move the row off ambiguous. It was written before the send, so no row moved means a proof
     * read got there first. Only a log with no row under this hash at all is written whole: an
     * insert beside the row that is there would count one payment twice in the proof and the gas.
     */
    const finish = async (outcome: 'settled' | 'reverted', claim: { redeemedAt?: string; servedAt?: string } = {}): Promise<X402SettlementUpdate> => {
      const moved = await resolve(hash, { outcome, ...mined, ...claim })
      if (!moved.ok || moved.updated) return moved
      const read = await (deps.loadSettlements ?? loadX402SettlementsResult)().catch(() => ({ ok: false as const, reason: 'unreadable' }))
      if (!read.ok || read.rows.some((r) => r.tx?.toLowerCase() === hash.toLowerCase())) return moved
      await safePersist(persist, { ...record({ ...base, tx: hash, outcome, blockNumber, gasUsed, gasWei }), ...claim })
      return { ok: true, updated: true }
    }
    if (receipt.status !== 'success') {
      await finish('reverted')
      return { success: false, code: 'receipt_reverted', transaction: hash, errorReason: `settlement reverted on-chain (tx ${hash})` }
    }

    // Status success is not proof the money moved to US. The Transfer log is.
    if (!carriesPayment(receipt, { asset: token.address, from: a.from, to: requirements.payTo, value: a.value })) {
      await finish('reverted')
      return {
        success: false, code: 'no_transfer_log', transaction: hash,
        errorReason: `tx ${hash} succeeded but carries no matching ${token.symbol} Transfer to ${requirements.payTo}`,
      }
    }

    // The record first: the money has moved, and a replay key that cannot be written must not
    // cost us the record that says so. A replay stays blocked either way, because the token
    // itself refuses a used nonce and verifyPayment reads that before anything else happens.
    //
    // The row takes the claim on this call in the same write. A caller that serves something
    // says when it was served (markSettlementServed) or gives the claim back; a bare /settle has
    // nothing to serve, so its answer is the service.
    const settledAt = now().toISOString()
    // A bare /settle has nothing to serve after this answer, so the answer is the service.
    const servedNow = deps.requestHash ? undefined : settledAt
    const claim = { redeemedAt: settledAt, ...(servedNow ? { servedAt: servedNow } : {}) }
    const written = await finish('settled', claim)
    if (written.ok && !written.updated) {
      // A proof read resolved the row while this call waited. The claim is still ours to try for.
      const taken = await claimCall(hash, settledAt, deps, now, servedNow)
      if (!taken.ok || !taken.updated) {
        return { success: false, code: 'in_flight', transaction: hash, errorReason: 'this settlement is already being served. Do not sign a new payment; retry this one shortly.' }
      }
    }
    const replayKeyWarning = await writeSpentKey(key, deps)

    return {
      success: true,
      transaction: hash,
      payer: a.from,
      network: chain.caip2,
      asset: token.address,
      assetSymbol: proven.symbol,
      value: a.value.toString(),
      blockNumber: receipt.blockNumber.toString(),
      gasUsed: gasUsed.toString(),
      gasWei: gasWei.toString(),
      explorerUrl: txUrl(chain, hash),
      settledAt,
      ...(replayKeyWarning ? { replayKeyWarning } : {}),
    }
  } finally {
    if (keyHeldUntil) void keyHeldUntil.finally(() => inFlight.delete(key))
    else inFlight.delete(key)
  }
}

// ── reconciling a broadcast whose receipt came late ───────────────────────────────

/** One retry or one proof read asks each host once, and never waits longer than this. */
const RECONCILE_PER_CALL_MS = 4_000
const RECONCILE_TOTAL_MS = 12_000
/** The read that asks whether a transaction can never land comes after that one, in the same request. */
const NEVER_LAND_LOOK = { perCallTimeoutMs: 2_000, hardTimeoutMs: 6_000 }

export type ReconcileResult =
  | { outcome: 'settled' | 'reverted' | 'dropped'; row: X402SettlementRecord }
  /** Still no answer, or the answer could not be recorded; the row is as it was. */
  | { outcome: 'ambiguous'; row: X402SettlementRecord; reason: string }

/**
 * Read an ambiguous row's hash from every RPC and resolve the row from what the chain says.
 *
 * Settled only on the rule a fresh broadcast meets: a successful receipt with a matching
 * Transfer log. A mined transaction without one is reverted, as it is on the first attempt.
 * No receipt anywhere leaves the row ambiguous, because a host that has no receipt proves
 * nothing, and an authorization that has since expired still leaves it there: this record
 * does not hold the deadline, and a transaction mined before it would still count.
 *
 * It never writes the replay key and never counts as serving anything. That is the retry's to
 * do: a proof read that resolves a row must not use up the call the buyer paid for.
 */
export async function reconcileSettlementRow(chain: ChainDescriptor, row: X402SettlementRecord, deps: EngineDeps = {}): Promise<ReconcileResult> {
  if (!row.tx) return { outcome: 'ambiguous', row, reason: 'the row carries no transaction hash' }
  const now = deps.now ?? (() => new Date())
  const env = deps.env ?? process.env
  let receipt: TransactionReceipt
  let paid: boolean
  try {
    const wait = await waitForReceiptOnEveryRpc(chain, row.tx, {
      env,
      confirmations: chain.confirmations,
      perCallTimeoutMs: RECONCILE_PER_CALL_MS,
      hardTimeoutMs: RECONCILE_TOTAL_MS,
      ...deps.receipts,
      timeoutMs: 0,
    })
    if (wait.status !== 'found') {
      if (wait.status !== 'too_shallow' && (await neverLanded(chain, row, deps))) {
        const resolved = { outcome: 'dropped' as const, reconciledAt: now().toISOString() }
        const closed = await (deps.resolveSettlement ?? resolveX402Settlement)(row.tx, resolved)
        if (closed.ok) return { outcome: 'dropped', row: { ...row, ...resolved } }
      }
      return { outcome: 'ambiguous', row, reason: describeReceiptWait(wait) }
    }
    receipt = wait.value
    paid = receipt.status === 'success' && carriesPayment(receipt, { asset: row.asset, from: row.payer, to: row.payTo, value: BigInt(row.value) })
  } catch (e) {
    return { outcome: 'ambiguous', row, reason: msg(e) }
  }

  const gasUsed = receipt.gasUsed ?? 0n
  const resolution: X402SettlementResolution = {
    outcome: paid ? 'settled' : 'reverted',
    reconciledAt: now().toISOString(),
    blockNumber: receipt.blockNumber.toString(),
    gasUsed: gasUsed.toString(),
    // A host may leave the price out, and viem then reports null. No price is no figure.
    ...(receipt.effectiveGasPrice != null ? { gasWei: (gasUsed * receipt.effectiveGasPrice).toString() } : {}),
  }
  const written = await (deps.resolveSettlement ?? resolveX402Settlement)(row.tx, resolution)
  if (!written.ok) return { outcome: 'ambiguous', row, reason: 'the receipt was read but the settlement log could not be written' }
  return { outcome: resolution.outcome as 'settled' | 'reverted', row: { ...row, ...resolution } }
}

/**
 * Whether this row's transaction is certain to have moved nothing: the signer has used its nonce,
 * no RPC has its hash, and the token says the authorization is unused. Closing such a row is what
 * frees the buyer's authorization to be sent again, so any doubt answers no.
 */
async function neverLanded(chain: ChainDescriptor, row: X402SettlementRecord, deps: EngineDeps): Promise<boolean> {
  if (!row.tx || !row.signer || row.signerNonce === undefined) return false
  const env = deps.env ?? process.env
  const gone = await canNeverLand(chain, { hash: row.tx, from: row.signer, nonce: row.signerNonce }, { env, ...deps.receipts, ...NEVER_LAND_LOOK, timeoutMs: 0 })
  if (!gone) return false
  const client = deps.publicClient ?? ((await evmPublicClient(chain, env)) as unknown as PublicClientLike)
  const used = await client
    .readContract({ address: row.asset, abi: EIP3009_ABI, functionName: 'authorizationState', args: [row.payer, row.authNonce] })
    .catch(() => null)
  return used === false
}

/**
 * Sweep the newest ambiguous rows: the read path behind GET /api/facilitator/proof, the way
 * refreshCreditedRows is for the Gateway log. Bounded by `limit`, and reads the chain only.
 * A row that never resolves stays ambiguous and stays counted.
 */
export async function reconcileAmbiguousSettlements(
  deps: EngineDeps = {},
  limit = 10,
): Promise<{ checked: number; settled: number; reverted: number; dropped: number; ambiguous: number }> {
  const totals = { checked: 0, settled: 0, reverted: 0, dropped: 0, ambiguous: 0 }
  const read = await (deps.loadSettlements ?? loadX402SettlementsResult)()
  if (!read.ok) return totals
  const rows = read.rows.filter((r) => r.outcome === 'ambiguous' && r.tx).slice(-Math.max(0, limit))
  totals.checked = rows.length
  await Promise.all(
    rows.map(async (row) => {
      const chain = getChain(row.network)
      // A proof read reports what it could learn, and a row it could not read stays as it was.
      const out = chain?.ecosystem === 'evm'
        ? await reconcileSettlementRow(chain, row, deps).catch(() => ({ outcome: 'ambiguous' as const }))
        : { outcome: 'ambiguous' as const }
      totals[out.outcome] += 1
    }),
  )
  return totals
}

/**
 * The refusals a retry of a landed broadcast can draw. A used nonce with no replay key is what
 * a retry looks like when the first attempt's receipt came late, and the authorization's clock
 * keeps running while the buyer waits, so a late retry is refused as expired before the nonce
 * is even read. A replay key with no served call is a settlement whose tool failed or whose
 * response never reached the buyer. A window over the limit can only be a broadcast made before
 * the limit, since it is refused before any send. None of them may send a buyer who paid back to
 * pay again.
 */
const RETRY_REFUSALS: VerifyCode[] = ['nonce_used', 'expired', 'expiring_too_soon', 'validity_too_long', 'already_redeemed']

/**
 * Answer a refused authorization from the log, if the log has broadcast it. Null means this is
 * no retry of ours, and the refusal stands.
 *
 * verifyPayment refuses these before it looks at the signature, so a forged one is stopped here.
 * That is not what authenticates a retry, though: the token call puts the whole authorization
 * and its signature in public calldata, so anyone can present a genuine one. What a retry has
 * to match is the request that made the broadcast (see redeem).
 */
async function retryOfEarlierBroadcast(input: SettleInput, refusedAs: VerifyCode): Promise<SettleResult | null> {
  const { chain, token } = input
  const deps = input.deps ?? {}
  const parsed = parseAuthorizationPayload(input.payload)
  if (!parsed.ok) return null
  const { authorization: a, signature } = parsed
  const key = paymentKey(chain.caip2, token.address, a.from, a.nonce)
  if (inFlight.has(key)) {
    return { success: false, code: 'in_flight', errorReason: 'this authorization is already being settled. Do not sign a new one; retry this one shortly.' }
  }
  inFlight.add(key)
  try {
    const domain = await provenDomainCached(chain, token, deps)
    if (!domain.ok) return null
    const client = deps.publicClient ?? ((await evmPublicClient(chain, deps.env ?? process.env)) as unknown as PublicClientLike)
    try {
      if (!(await authorizationSigned(client, a, signature, domain.proven))) return null
    } catch {
      return null
    }
    const out = await settleFromEarlierBroadcast(input, a, key)
    // An expired authorization with its nonce unused and no receipt anywhere moved nothing and
    // can no longer move anything, because the token refuses it past validBefore. Telling this
    // buyer to keep waiting would hold them forever on a dropped transaction. The refusal
    // stands, so they get a fresh challenge; the row stays ambiguous, as no receipt resolved it.
    if (refusedAs === 'expired' && out && !out.success && out.code === 'settlement_pending' && out.ambiguous) {
      const used = await client
        .readContract({ address: token.address, abi: EIP3009_ABI, functionName: 'authorizationState', args: [a.from, a.nonce] })
        .catch(() => null)
      if (used === false) return null
    }
    return out
  } finally {
    inFlight.delete(key)
  }
}

/**
 * What the log says about this authorization, or null when it has no broadcast to answer for.
 * Every ambiguous row is read from the chain first. A settled row answers the call, a row that
 * is still ambiguous means nothing may be broadcast, and a reverted row moved nothing, so it
 * leaves the authorization free to be tried again. The caller holds this key in `inFlight`.
 */
async function settleFromEarlierBroadcast(input: SettleInput, a: Authorization, key: string): Promise<SettleResult | null> {
  const { chain, token } = input
  const deps = input.deps ?? {}
  let read: X402SettlementsRead
  try {
    read = await (deps.loadSettlements ?? loadX402SettlementsResult)()
  } catch (e) {
    read = { ok: false, reason: msg(e) }
  }
  if (!read.ok) {
    return {
      success: false,
      code: 'rpc_error',
      errorReason: 'the settlement log could not be read, so an earlier broadcast of this authorization cannot be ruled out. Nothing was broadcast by this call and nothing was charged by it. Retry this authorization rather than signing a new one.',
    }
  }
  const same = (x: unknown, y: string) => String(x).toLowerCase() === y.toLowerCase()
  const rows = read.rows
    .filter((r) => r.network === chain.caip2 && same(r.asset, token.address) && same(r.payer, a.from) && same(r.authNonce, a.nonce))
    .reverse()
  if (!rows.length) return null

  let unresolved: X402SettlementRecord | null = null
  let settled = rows.find((r) => r.outcome === 'settled') ?? null
  if (!settled) {
    for (const row of rows.filter((r) => r.outcome === 'ambiguous')) {
      const out = await reconcileSettlementRow(chain, row, deps)
      if (out.outcome === 'settled') {
        settled = out.row
        break
      }
      if (out.outcome === 'ambiguous') unresolved ??= row
    }
  }
  if (settled) return redeem(input, settled, key)
  if (!unresolved) return null
  return {
    success: false,
    code: 'settlement_pending',
    ambiguous: true,
    ...(unresolved.tx ? { transaction: unresolved.tx as Hex } : {}),
    errorReason: `an earlier broadcast of this authorization (tx ${unresolved.tx}) has no receipt on any RPC yet. Nothing new was broadcast. It may still land, so retry this authorization rather than signing a new one.`,
  }
}

/** Take the claim on the one call a settlement pays for. */
function claimCall(tx: string, at: string, deps: EngineDeps, now: () => Date, servedAt?: string): Promise<X402SettlementUpdate> {
  const staleBefore = new Date(now().getTime() - CLAIM_LEASE_MS).toISOString()
  return (deps.redeemSettlement ?? redeemX402Settlement)(tx, at, { staleBefore, ...(servedAt ? { servedAt } : {}) })
}

/**
 * Serve the one call a settlement pays for, to the request that paid for it.
 *
 * The signature cannot decide this, because it is public calldata. So a retry must carry the
 * same request the broadcast was made for (the tool and its input, hashed on the row at
 * broadcast and never published). Someone replaying the calldata with their own agentId gets
 * nothing and takes nothing from the buyer. The limit, stated rather than implied: someone who
 * already knows the exact request gets that same answer, and that uses up the call.
 *
 * A bare /settle has no request to compare and nothing to serve. It can answer for a row that a
 * /settle made, once, and it can never touch a row a paid tool call made, or it could burn the
 * buyer's call by naming its resource. When its once is spent it still names the transaction,
 * so a seller who lost the first answer can see the money moved.
 */
async function redeem(input: SettleInput, row: X402SettlementRecord, key: string): Promise<SettleResult> {
  const { chain, requirements } = input
  const deps = input.deps ?? {}
  const now = deps.now ?? (() => new Date())
  const refused = (errorReason: string): SettleResult => ({
    success: false, code: 'already_redeemed', errorReason, ...(row.tx ? { transaction: row.tx as Hex } : {}),
  })
  const fromBareSettle = row.tool === 'facilitator'
  if (!row.tx || row.servedAt) return refused('this authorization has already been redeemed here')
  if (row.resource !== requirements.resource || row.payTo.toLowerCase() !== requirements.payTo.toLowerCase()) {
    return refused(`this authorization paid for ${row.resource}, not for ${requirements.resource}`)
  }
  // A first-attempt /settle was answered when it was made.
  if (fromBareSettle && !row.reconciledAt) return refused('this authorization has already been redeemed here')
  // Rows from before this rule carry no request to compare, and a tool call's row cannot be told
  // from a stranger replaying it. So nobody can be served from one, and whether it was served is
  // not on record, which is what this says rather than calling it redeemed.
  if (!fromBareSettle && !row.requestHash) {
    return refused(
      `this authorization settled (tx ${row.tx}) before this server recorded which request a payment was for, so it cannot be matched to this request, and whether its call was served is not on record. Nothing new was charged. Check that transaction before you sign anything; if the money moved and you got no answer, contact us with the transaction hash.`,
    )
  }
  if (fromBareSettle ? Boolean(deps.requestHash) : row.requestHash !== deps.requestHash) {
    return {
      success: false,
      code: 'request_mismatch',
      transaction: row.tx as Hex,
      errorReason: 'this authorization settled for a different request. Nothing was served and nothing was charged. If you paid for it, send that same request again with this same payment; do not sign a new one.',
    }
  }
  if (now().getTime() - Date.parse(row.ts) > REDEEM_WINDOW_MS) {
    return refused(`this settlement (tx ${row.tx}) landed, but the ${REDEEM_WINDOW_MS / 3_600_000} hour window to redeem its call has closed`)
  }
  const at = now().toISOString()
  const claim = await claimCall(row.tx, at, deps, now, fromBareSettle ? at : undefined)
  if (!claim.ok) {
    return {
      success: false,
      code: 'settlement_pending',
      transaction: row.tx as Hex,
      errorReason: `the settlement landed (tx ${row.tx}) but the log could not be written, so this call cannot be claimed yet. Retry this authorization; it will not be charged again.`,
    }
  }
  if (!claim.updated) {
    // Served, or another attempt holds the claim, and this read cannot tell which. The next one can.
    return {
      success: false,
      code: 'in_flight',
      transaction: row.tx as Hex,
      errorReason: 'this settlement is already being served. Do not sign a new payment; retry this one shortly.',
    }
  }
  const replayKeyWarning = await writeSpentKey(key, deps)
  return {
    success: true,
    transaction: row.tx as Hex,
    payer: row.payer,
    network: row.network,
    asset: row.asset,
    assetSymbol: row.assetSymbol,
    value: row.value,
    blockNumber: row.blockNumber ?? '',
    gasUsed: row.gasUsed ?? '',
    gasWei: row.gasWei ?? '',
    explorerUrl: txUrl(chain, row.tx),
    settledAt: at,
    reconciled: true,
    ...(replayKeyWarning ? { replayKeyWarning } : {}),
  }
}

/** The paid call's response was written out: its claim is spent. Reports, never throws. */
export async function markSettlementServed(tx: string, claimedAt: string, deps: EngineDeps = {}): Promise<boolean> {
  const at = (deps.now ?? (() => new Date()))().toISOString()
  const out = await (deps.markServed ?? markX402SettlementServed)(tx, at, claimedAt).catch((e: unknown) => ({ ok: false as const, reason: msg(e) }))
  return out.ok && out.updated
}

/**
 * The buyer paid and got nothing: the tool failed, or the socket was gone. The claim goes back,
 * so a retry of this authorization can be served. If this write fails the lease does it later.
 */
export async function releaseSettlementClaim(tx: string, claimedAt: string, deps: EngineDeps = {}): Promise<boolean> {
  const out = await (deps.releaseClaim ?? releaseX402SettlementClaim)(tx, claimedAt).catch((e: unknown) => ({ ok: false as const, reason: msg(e) }))
  return out.ok && out.updated
}

// ── internals ─────────────────────────────────────────────────────────────────────

/** Write the replay key, and report a failure rather than throw: by now the money has moved. */
async function writeSpentKey(key: string, deps: EngineDeps): Promise<string | undefined> {
  try {
    await (deps.persistSpent ?? persistSpentPayment)(key)
    return undefined
  } catch (e) {
    console.error('[x402-3009] replay key could not be written after a settlement:', msg(e))
    return "the replay key could not be written; a replay is still refused by the token's authorizationState"
  }
}

/** Whether a receipt carries the Transfer this payment promised: this asset, this payer, this
 *  payee, at least this value. */
function carriesPayment(receipt: TransactionReceipt, want: { asset: string; from: string; to: string; value: bigint }): boolean {
  const transfers = parseEventLogs({ abi: EIP3009_ABI, eventName: 'Transfer', logs: receipt.logs as never })
  return transfers.some((l) => {
    const args_ = l.args as { from?: string; to?: string; value?: bigint }
    return (
      String(l.address).toLowerCase() === want.asset.toLowerCase() &&
      (args_.from ?? '').toLowerCase() === want.from.toLowerCase() &&
      (args_.to ?? '').toLowerCase() === want.to.toLowerCase() &&
      (args_.value ?? 0n) >= want.value
    )
  })
}

/** Whether `signature` is this authorization, signed by its `from` over the proven domain. */
async function authorizationSigned(client: unknown, a: Authorization, signature: Hex, proven: ProvenDomain): Promise<boolean> {
  const params = {
    address: a.from,
    domain: proven.domain,
    types: TRANSFER_WITH_AUTHORIZATION_TYPES,
    primaryType: 'TransferWithAuthorization' as const,
    message: {
      from: a.from, to: a.to, value: a.value,
      validAfter: a.validAfter, validBefore: a.validBefore, nonce: a.nonce,
    },
    signature,
  }
  return hasPublicActions(client)
    ? verifyTypedDataOnChain(client as never, params as never)
    : verifyTypedData(params as never)
}

const TRANSFER_WITH_AUTHORIZATION_TYPES = {
  TransferWithAuthorization: [
    { name: 'from', type: 'address' },
    { name: 'to', type: 'address' },
    { name: 'value', type: 'uint256' },
    { name: 'validAfter', type: 'uint256' },
    { name: 'validBefore', type: 'uint256' },
    { name: 'nonce', type: 'bytes32' },
  ],
} as const

function splitSignature(signature: Hex): [number, Hex, Hex] {
  const { v, r, s, yParity } = parseSignature(signature)
  const vv = v !== undefined ? Number(v) : yParity + 27
  return [vv, r, s]
}

function signerKey(chain: ChainDescriptor, env: NodeJS.ProcessEnv): string | undefined {
  // A dedicated thin gas wallet when set, else the chain's own signer. Separate by
  // default so a drained facilitator cannot also break identity writes.
  return env.X402_3009_SIGNER_KEY || (chain.signerEnvVar ? env[chain.signerEnvVar] : undefined)
}

/** Whether this client can actually make a call, which is what ERC-1271 verification needs.
 *  `getChainId` is the cheapest public action to probe for, and a stub injected by a test
 *  that only implements readContract correctly reports false here. */
function hasPublicActions(c: unknown): boolean {
  return Boolean(c && typeof (c as { getChainId?: unknown }).getChainId === 'function')
}

function msg(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/** How long a send waits for its row. A stalled database is a failed write, and nothing is sent. */
const ROW_WRITE_MS = 8_000

/** A write with a deadline, for the one a send is waiting on, one signer's sends behind it. */
async function inTime(write: Promise<boolean>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const gaveUp = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), ms)
  })
  try {
    return await Promise.race([write, gaveUp])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

const CLOSE_RETRY_MS: readonly number[] = [250, 1_000, 4_000]
/** The most a closing may hold this authorization's key after the answer has gone back. */
const CLOSE_DEADLINE_MS = 30_000

/**
 * Close the row of a transaction that was never sent, so a retry of the authorization can send it.
 * Left open, no host will ever hold that hash, and the buyer is told to wait until validBefore.
 *
 * It waits for the row's own write first, because a write that outran its deadline can commit
 * after a mark that found nothing, and it tries again because the log just failed. It never
 * throws and it ends by the deadline, with the row left as it is (the validBefore limit bounds
 * that). The caller keeps the authorization's key in `inFlight` until this ends: a retry signed
 * with the same nonce and fees has this very hash, and a mark landing after that send would close
 * the row of a transaction that really went out.
 */
async function closeUnsentRow(
  resolve: NonNullable<EngineDeps['resolveSettlement']>,
  hash: string,
  now: () => Date,
  rowWrite: Promise<unknown>,
  deadlineMs: number,
  retryMs: readonly number[] = CLOSE_RETRY_MS,
): Promise<void> {
  let over = false
  const closing = async () => {
    await rowWrite
    for (let attempt = 0; !over; attempt += 1) {
      const out = await resolve(hash, { outcome: 'dropped', reconciledAt: now().toISOString() }).catch(() => null)
      if (out?.ok) return
      if (attempt >= retryMs.length) {
        console.error(`[x402-3009] the row of ${hash}, never sent, could not be closed`)
        return
      }
      await new Promise((r) => setTimeout(r, retryMs[attempt]))
    }
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const gaveUp = new Promise<void>((r) => {
    timer = setTimeout(r, deadlineMs)
  })
  try {
    await Promise.race([closing(), gaveUp])
  } finally {
    over = true
    if (timer) clearTimeout(timer)
  }
}

/** Write a row and say whether it was written. Reports a failure, never throws. */
async function safePersist(persist: NonNullable<EngineDeps['persist']>, rec: X402SettlementRecord): Promise<boolean> {
  try {
    const out = await persist(rec)
    return out ? out.ok : true
  } catch (e) {
    console.error('[x402-3009] settlement record failed:', msg(e))
    return false
  }
}

function record(input: {
  chain: ChainDescriptor
  token: SettlementToken
  requirements: Requirements
  a: Authorization
  proven: ProvenDomain
  now: () => Date
  outcome: X402SettlementRecord['outcome']
  meta?: { tool: string; baseUsd: number; feeUsd: number; facilitatedFor?: string }
  tx?: Hex
  blockNumber?: bigint
  gasUsed?: bigint
  gasWei?: bigint
  requestHash?: string
  signer?: string
  signerNonce?: number
}): X402SettlementRecord {
  const { chain, token, requirements, a, proven, meta } = input
  const baseUsd = meta?.baseUsd ?? 0
  const feeUsd = meta?.feeUsd ?? 0
  return {
    ts: input.now().toISOString(),
    outcome: input.outcome,
    tool: meta?.tool ?? 'facilitator',
    resource: requirements.resource,
    network: chain.caip2,
    asset: token.address,
    assetSymbol: proven.symbol,
    assetDecimals: proven.decimals,
    value: a.value.toString(),
    amountUsd: Number((baseUsd + feeUsd).toFixed(6)),
    baseUsd,
    feeUsd,
    payer: a.from,
    payTo: requirements.payTo,
    authNonce: a.nonce,
    ...(input.tx ? { tx: input.tx, explorerUrl: txUrl(chain, input.tx) } : {}),
    ...(input.blockNumber !== undefined ? { blockNumber: input.blockNumber.toString() } : {}),
    ...(input.gasUsed !== undefined ? { gasUsed: input.gasUsed.toString() } : {}),
    ...(input.gasWei !== undefined ? { gasWei: input.gasWei.toString() } : {}),
    ...(meta?.facilitatedFor ? { facilitatedFor: meta.facilitatedFor } : {}),
    ...(input.requestHash ? { requestHash: input.requestHash } : {}),
    ...(input.signer ? { signer: input.signer } : {}),
    ...(input.signerNonce !== undefined ? { signerNonce: input.signerNonce } : {}),
  }
}
