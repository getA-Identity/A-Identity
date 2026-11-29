/**
 * Verify a Soroban authorization, broadcast it, and prove the money moved.
 *
 * The sibling of `x402-3009/engine.ts`, deliberately not a fork of it. The SHAPE is the
 * same on purpose, because "settled means we read the transfer ourselves" has to mean the
 * same thing on every chain we sell on: verify, guard, broadcast, confirm, record. What
 * differs is everything underneath, and the differences are the reason this is a separate
 * file instead of a branch inside that one.
 *
 * ## What Soroban changes, and what each change costs
 *
 * **There is no domain to prove.** EIP-3009 signs a typed-data struct whose domain
 * separator each token chooses, so `x402-3009/domain.ts` exists to prove ours against the
 * token's live DOMAIN_SEPARATOR before we will serve a challenge. Soroban fixes the
 * preimage in the protocol, and the entry's own credential arm picks which of two it is.
 * A legacy ADDRESS entry signs `HashIDPreimage.envelopeTypeSorobanAuthorization`
 * (EnvelopeType 9) over {networkId, nonce, signatureExpirationLedger, invocation}. An
 * ADDRESS_V2 entry (CAP-71-02, available since protocol 27) signs
 * `envelopeTypeSorobanAuthorizationWithAddress` (EnvelopeType 10), the same fields with the
 * credential's own address between the expiry and the invocation. There is nothing
 * per-token to get wrong in either and therefore nothing to prove. Its absence here is a
 * fact about the VM, not a check we skipped.
 *
 * **The signature is checkable locally, and we check it.** The digest above is sha256 of
 * that preimage, and the credentials carry {public_key, signature}. So a forged or
 * misaddressed signature is refused before any RPC call, exactly as the EVM rail refuses
 * one before broadcasting. Verified against real signed bytes rather than assumed: the
 * envelope of our own testnet settlement 3da74634 recovers to
 * GBRKRUDYKYOSGH4QIYAFONPWXFCFC7K5AYHIVJDNYJAZ33BE5YSMTS6R over Networks.TESTNET on the
 * legacy payload, and the third-party testnet transfer 38ea8e9b, an ADDRESS_V2 entry,
 * recovers to GDUAV2TIVXJ3XKDOEOQ2WG4CLY7SK3L7GQUTS76Z2G2YC3VGVHP3FSZ5 over the v2 payload
 * on Networks.TESTNET only: not over the legacy payload, and not under the pubnet passphrase.
 *
 * **Delegated credentials are refused by name.** CAP-71's ADDRESS_WITH_DELEGATES lets other
 * addresses sign beside the payer, and whether one of them authorizes the payer is decided
 * on chain, by the payer account's own logic calling delegate_account_auth. Nothing here can
 * run that before we broadcast, and a delegate signature that verifies is not proof the
 * account authorized anything, so such an entry is answered `delegated_credentials` whatever
 * its signatures say.
 *
 * **Expiry is a LEDGER, not a timestamp.** `signatureExpirationLedger` counts ledgers, so
 * the headroom guard is in ledgers and the conversion to seconds is a comment, never a
 * calculation we act on. Stellar closes a ledger about every five seconds, but "about" is
 * not a number to divide by when deciding whether a payment is still live.
 *
 * **The replay guard is the network's, and ours.** Soroban consumes the nonce on-chain for
 * the life of the signature, so a replay fails in simulation at zero cost. We keep our own
 * durable spent set anyway, for the same reason the EVM rail does: the on-chain guard
 * expires with the signature, ours does not, and the two disagreeing is a thing we want to
 * see rather than a thing we want to be surprised by.
 *
 * **Fees are stroops.** No gas price, no estimate, no oracle. A Soroban fee is quoted by
 * the simulation itself, which means the ceiling check reads a real number rather than a
 * projection.
 *
 * ## The broadcaster is pluggable and the record says which one ran
 *
 * `X402_STELLAR_FACILITATOR=self|oz`. Self is the product claim and the default whenever a
 * fee payer exists. OZ Channels is a fallback, built LAZILY inside the call and never at
 * module scope, because repo law is that a missing credential is a clean labeled no-op and
 * a missing OZ key must not be able to crash a server that was never going to use it.
 *
 * Both paths converge on `confirmStellarTransfer`. That is the whole point: whoever moved
 * the money, the sentence "this settled" is backed by our own read of the transfer event
 * carrying our own authorization nonce. A facilitator reporting success is an input to that
 * check and never a substitute for it.
 */
import { Address, Keypair, Operation, TransactionBuilder, hash, rpc, scValToNative, xdr } from '@stellar/stellar-sdk'

import type { ChainDescriptor, SettlementToken } from '../chains/types.js'
import { networkPassphrase, sorobanServer, stellarFeePayer, feePayerEnvVar } from '../chains/stellar/client.js'
import { txUrl } from '../chains/explorer.js'
import { isContractId } from '../chains/stellar/strkey.js'
import { loadSpentPayments, loadStellarSettlementsResult, persistSpentPayment, persistStellarSettlement } from '../storage.js'
import type { StellarSettlementsRead } from '../storage.js'
import type { StellarSettlementRecord } from '../storage.js'
import { confirmStellarTransfer } from './confirm.js'
import type { ConfirmDeps } from './confirm.js'
import { ozApiKey, ozFacilitatorUrl, ozKeyVar, stellarBroadcaster } from './rail.js'
import type { Broadcaster } from './rail.js'

export type StellarRequirements = {
  /** CAIP-2. Not the chain id: a payload naming a network we did not quote is refused. */
  network: string
  /** The SEP-41 contract, a C... StrKey. */
  asset: string
  /** Our receiving G... account. */
  payTo: string
  /** Exact base units, as a decimal string. `exact` means exact. */
  maxAmountRequired: string
  resource: string
}

export type StellarLimits = {
  /** Floor in base units, so a dust payment cannot cost us a whole network fee. */
  minValue: bigint
  /** Ceiling in base units. A payment larger than we sell anything for is a mistake. */
  maxValue: bigint
  /**
   * How many ledgers of validity a signature must still have.
   *
   * In ledgers because that is the unit the field is in. Converting to seconds to compare
   * against a clock would introduce an assumption about ledger close time into a decision
   * that does not need one.
   */
  expiryHeadroomLedgers: number
  /** Hard ceiling on one settlement's network fee, in stroops. Read from simulation. */
  maxFeeStroops: bigint
  /** Daily stroop budget across all settlements, summed from the durable log. */
  dailyFeeStroops: bigint
}

/**
 * The second payment shape, and why it exists.
 *
 * `soroban-auth` is the default: the buyer signs, we broadcast, the buyer pays no fee. It
 * cannot express an agent whose spending is bounded ON CHAIN, because our vault
 * (soroban/contracts/agent-spend-policy) has no __check_auth and therefore cannot sign an
 * authorization entry. That was a deliberate choice: custom account auth is where Soroban
 * audits find criticals, and we were not going to add that class in the month we go to
 * mainnet unaudited.
 *
 * So `settled` exists for exactly that case, and ONLY that case: the payer must be a
 * contract. The agent calls vault.pay(payTo, amount), the policy gates run on chain (freeze,
 * session expiry, allowlist, ceiling, daily cap), and the resulting transaction hash IS the
 * payment. We confirm it the same way we confirm our own broadcasts: by reading the transfer
 * event ourselves.
 *
 * The contract-only restriction is a fix, not a design flourish. The first version said
 * "typically through the on-chain spend policy" and accepted any payer, which meant a buyer
 * could take a gasless purchase WE had already broadcast, served and been paid for, re-present
 * its hash here, and be served the tool a second time for free. Proven live on
 * stellar:testnet against e1b0097a: HTTP 200, a second revenue row, broadcaster recorded as
 * 'buyer' and feeStroops 0 for a transaction we broadcast and paid 33,153 stroops for. A
 * plain account can always sign an authorization entry and therefore never needs the weaker
 * path; a contract cannot, and that is the entire justification for the path existing.
 *
 * The trade is still real and still not hidden. On this scheme the buyer pays the network
 * fee, and the binding is the hash rather than an authorization nonce (see WEAKER_BINDING in
 * confirm.ts, which also names who can appropriate such a payment and why we accept that).
 */
export type PaymentScheme = 'soroban-auth' | 'settled'

export type StellarVerifyCode =
  | 'malformed_payload'
  | 'unsupported_network'
  | 'unsupported_asset'
  | 'wrong_invocation'
  | 'wrong_recipient'
  | 'wrong_amount'
  | 'below_minimum'
  | 'above_maximum'
  | 'source_account_credentials'
  /**
   * CAP-71 ADDRESS_WITH_DELEGATES. Refused by name, before any other check, because whether a
   * delegated signer authorizes the payer is decided on chain by the payer account's own logic
   * (delegate_account_auth inside its __check_auth), which nothing here can run before we
   * broadcast.
   */
  | 'delegated_credentials'
  | 'expired'
  | 'expiring_too_soon'
  | 'bad_signature'
  | 'already_redeemed'
  | 'rpc_error'
  /** `settled` only: the hash is well formed but nothing at it matches this purchase. */
  | 'payment_not_found'

export type StellarSettleCode =
  | StellarVerifyCode
  | 'no_broadcaster'
  | 'in_flight'
  | 'simulation_failed'
  | 'fee_ceiling'
  | 'fee_budget_exhausted'
  | 'broadcast_failed'
  /** Landed, and the ledger says it failed. Decided against. */
  | 'settlement_failed'
  /** Broadcast, but our own read could not confirm it. Never a sale, never a refusal. */
  | 'unconfirmed'

/** What the buyer signed, decoded. Every field is read from the entry, none is supplied. */
export type DecodedAuth = {
  payer: string
  nonce: string
  expirationLedger: number
  contract: string
  fn: string
  from: string
  to: string
  amount: bigint
  entry: xdr.SorobanAuthorizationEntry
}

export type StellarVerifyResult =
  | { isValid: true; auth: DecodedAuth; key: string }
  | { isValid: false; code: StellarVerifyCode; invalidReason: string }

export type StellarSettleSuccess = {
  success: true
  transaction: string
  ledger: number
  payer: string
  network: string
  asset: string
  assetSymbol: string
  value: string
  /** The maximum fee we BID for this settlement, in stroops. Not what the ledger took. */
  feeStroops: string
  /** What the ledger actually charged, when our own confirmation could read it. Absent is
   *  absent: an unreadable fee is never reported as zero. */
  feeChargedStroops?: string
  broadcaster: Broadcaster
  explorerUrl: string
  settledAt: string
}

export type StellarSettleResult =
  | StellarSettleSuccess
  | {
      success: false
      code: StellarSettleCode
      errorReason: string
      transaction?: string
      /** True when money may have moved and we cannot say. Never counted either way. */
      ambiguous?: boolean
    }

/**
 * The durable replay key.
 *
 * Namespaced with `soroban-auth` so it can never collide with the EIP-3009 rail's keys or
 * the Arc rail's bare tx hashes in the shared spent_payments table, which is the same
 * decision `x402-3009/engine.ts` documents for its own.
 *
 * LOWERCASED, and that is not cosmetic. `persistSpentPayment` normalises what it stores
 * with .toLowerCase(), because it was written for EVM hashes and 0x addresses where that is
 * free. A StrKey is case-significant uppercase base32, so the first version of this function
 * wrote a lowercased key and then compared against an uppercase one: our own replay guard
 * never fired on Stellar, silently, in every code path. It was found by replaying a real
 * payment against the live rail, where the NETWORK caught it instead
 * (Error(Auth, ExistingValue), testnet ledger 4149204). That is a genuine defence and it is
 * not this one: Soroban forgets a nonce when the signature expires, and ours must not.
 *
 * Lowercasing here is safe because base32's A-Z2-7 maps one-to-one onto lowercase, so the
 * key stays unique. It is a storage identity, never displayed and never parsed back into an
 * address. paymentKeyIsStorageStable() below is the test that keeps this true.
 *
 * The key names no credential arm, and must not gain one. The host consumes a nonce as
 * ContractData(address, LedgerKeyNonce{nonce}, Temporary) whichever arm carried it, so an
 * ADDRESS and an ADDRESS_V2 entry share one nonce space per address. A key with the arm in
 * it would let a v2 signature redeem here, once the on-chain nonce has expired, a nonce a
 * legacy one already spent.
 */
export function stellarPaymentKey(caip2: string, asset: string, from: string, nonce: string): string {
  return `${caip2}/sep41:${asset}/soroban-auth/${from}/${nonce}`.toLowerCase()
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e))

/**
 * Confirmation codes that describe OUR inability to see, not a verdict about the payment.
 *
 * Named once and shared, because both settle paths have to treat them the same way and the
 * redeem path originally did not: it folded them into a refusal, which tells a buyer whose
 * money already moved that it did not.
 */
const BLIND_CODES = new Set(['unreachable', 'no_event_data', 'not_found', 'beyond_retention'])

/** The replay key for a hash-bound payment. One hash, one redemption, forever. */
export function stellarTxKey(caip2: string, txHash: string): string {
  return `${caip2}/settled/${txHash}`.toLowerCase()
}

/**
 * Which scheme a payload is using, decided by what it carries rather than by what it says.
 *
 * A payload declaring scheme:"settled" while carrying an authorization entry is a payload
 * we should not guess about, so the presence of the field decides and a payload carrying
 * both is refused rather than silently resolved in someone's favour.
 */
export function schemeOf(payload: unknown): { ok: true; scheme: PaymentScheme } | { ok: false; reason: string } {
  const p = (payload ?? {}) as Record<string, unknown>
  const hasEntry = typeof p.authEntryXdr === 'string' && p.authEntryXdr.trim() !== ''
  // `transaction` is what @x402/stellar puts on the wire (its ExactStellarPayloadV2), and
  // it resolves to the same scheme because we read the authorization entry out of it and
  // discard the envelope. See authEntriesFromEnvelope for why the envelope is a carrier.
  const hasTx = typeof p.transaction === 'string' && p.transaction.trim() !== ''
  const hasHash = typeof p.txHash === 'string' && p.txHash.trim() !== ''
  if (hasEntry && hasTx) {
    return { ok: false, reason: 'the payload carries both authEntryXdr and transaction; send one, so it is clear which authorization is being presented' }
  }
  if ((hasEntry || hasTx) && hasHash) {
    return { ok: false, reason: 'the payload carries both an authorization to broadcast and a txHash you already paid with; send one, so it is clear what you are paying with' }
  }
  if (hasEntry || hasTx) return { ok: true, scheme: 'soroban-auth' }
  if (hasHash) return { ok: true, scheme: 'settled' }
  return {
    ok: false,
    reason:
      'the payload carries none of transaction (a signed envelope, which is what @x402/stellar sends), ' +
      'authEntryXdr (a bare authorization entry) or txHash (you already paid)',
  }
}

/**
 * Redeem a payment the buyer already made, typically through the on-chain spend policy.
 *
 * Deliberately NOT folded into settleStellarPayment: nothing here broadcasts, there is no
 * fee for us to pay, no signature for us to check and no authorization for us to bind to.
 * Sharing a function with the path that does all four would mean four guards that quietly
 * do not apply, which is how a weaker check ends up looking like the stronger one.
 */
export async function redeemStellarPayment(input: {
  chain: ChainDescriptor
  token: SettlementToken
  requirements: StellarRequirements
  txHash: string
  /** The account or contract the transfer must come from. The vault, on the policy path. */
  from: string
  deps?: StellarSettleDeps
}): Promise<StellarSettleResult> {
  const { chain, token, requirements, txHash, from } = input
  const deps = input.deps ?? {}
  const env = deps.env ?? process.env
  const now = deps.now ?? (() => new Date())
  const persist = deps.persist ?? persistStellarSettlement
  const confirm = deps.confirm ?? confirmStellarTransfer

  if (!/^[0-9a-f]{64}$/.test(txHash)) {
    return { success: false, code: 'malformed_payload', errorReason: 'txHash must be 64 lowercase hex characters, with no 0x prefix' }
  }
  // Contract payers only. A G... account can sign an authorization entry and therefore has no
  // need of the weaker binding; letting one in here is what allowed an already-sold gasless
  // purchase to be re-presented and served again. See the module docstring for the live proof.
  if (!isContractId(from)) {
    return {
      success: false,
      code: 'malformed_payload',
      errorReason:
        `the settled scheme is for payments made by a contract, and ${from || '(nothing)'} is not a ` +
        `Soroban contract id. If you are paying from an account, sign an authorization entry and ` +
        `send authEntryXdr instead: it costs you no network fee and binds to this exact purchase.`,
    }
  }
  let required: bigint
  try {
    required = BigInt(requirements.maxAmountRequired)
  } catch {
    return { success: false, code: 'malformed_payload', errorReason: 'maxAmountRequired is not an integer' }
  }

  const key = stellarTxKey(chain.caip2, txHash)
  let spent: string[]
  try {
    spent = await (deps.loadSpent ?? loadSpentPayments)()
  } catch (e) {
    return { success: false, code: 'rpc_error', errorReason: `could not read the replay guard, refusing rather than risking a replay: ${msg(e)}` }
  }
  if (spent.includes(key)) {
    return { success: false, code: 'already_redeemed', errorReason: 'this transaction has already been redeemed here' }
  }
  if (inFlight.has(key)) {
    return { success: false, code: 'in_flight', errorReason: 'this transaction is already being redeemed' }
  }
  inFlight.add(key)
  const row = (outcome: StellarSettlementRecord['outcome'], ledger?: number): StellarSettlementRecord => ({
    ts: now().toISOString(),
    outcome,
    tool: deps.meta?.tool ?? 'unknown',
    resource: requirements.resource,
    network: chain.caip2,
    asset: token.address,
    assetSymbol: token.symbol,
    assetDecimals: token.decimals,
    value: required.toString(),
    amountUsd: deps.meta?.baseUsd ?? 0,
    baseUsd: deps.meta?.baseUsd ?? 0,
    payer: from,
    payTo: requirements.payTo,
    tx: txHash,
    ...(ledger !== undefined ? { ledger } : {}),
    explorerUrl: txUrl(chain, txHash) ?? undefined,
    // The buyer broadcast this one and paid its fee. Recording 'self' would credit us with a
    // cost the agent actually paid, in the field that exists to say who did.
    broadcaster: 'buyer',
    confirmedBy: 'soroban-rpc',
    ...(deps.meta?.facilitatedFor ? { facilitatedFor: deps.meta.facilitatedFor } : {}),
  })
  const ambiguousRow = () => row('ambiguous')
  try {
    const confirmed = await confirm(
      chain,
      txHash,
      { sac: token.address, to: requirements.payTo, from, amountRaw: required, authNonce: null },
      { env, ...(deps.confirmDeps ?? {}) },
    )
    if (!confirmed.confirmed) {
      // Three outcomes, not two. The first version collapsed everything except tx_failed into
      // payment_not_found, which rail.ts then treats as retryable and answers with a fresh
      // 402: an agent whose vault had ALREADY paid would be told the payment does not exist
      // and, following the spec, would pay again. That is our RPC being unreachable charged
      // to the buyer.
      if (BLIND_CODES.has(confirmed.code)) {
        await safePersist(persist, ambiguousRow())
        return {
          success: false,
          code: 'unconfirmed',
          ambiguous: true,
          transaction: txHash,
          errorReason:
            `${confirmed.reason} Your payment is not disputed and nothing was marked spent: ` +
            `present the same hash again once we can see the ledger.`,
        }
      }
      return {
        success: false,
        code: confirmed.code === 'tx_failed' ? 'settlement_failed' : 'payment_not_found',
        transaction: txHash,
        errorReason: confirmed.reason,
      }
    }

    await safePersist(persist, row('settled', confirmed.ledger))
    try {
      await (deps.persistSpent ?? persistSpentPayment)(key)
    } catch (e) {
      console.error('[x402-stellar] could not persist the redemption key, a replay would not be caught:', msg(e))
    }

    return {
      success: true,
      transaction: txHash,
      ledger: confirmed.ledger,
      payer: from,
      network: chain.caip2,
      asset: token.address,
      assetSymbol: token.symbol,
      value: required.toString(),
      // Zero because we paid none. The buyer did, which is the cost of paying from a vault
      // whose authority is bounded on chain rather than by a signature we broadcast.
      feeStroops: '0',
      broadcaster: 'buyer',
      explorerUrl: txUrl(chain, txHash) ?? '',
      settledAt: now().toISOString(),
    }
  } finally {
    inFlight.delete(key)
  }
}

/**
 * Pull the authorization entries out of a signed transaction envelope.
 *
 * WHY THIS EXISTS. `@x402/stellar` puts a whole base64 transaction envelope on the wire
 * (`ExactStellarPayloadV2 = { transaction: string }`), while this rail was built around
 * the bare entry and asks for `authEntryXdr`. The security model is identical either way,
 * because on Soroban what the payer actually signs is the authorization entry and not the
 * envelope around it. So rather than run a second scheme we unwrap the envelope, keep the
 * entry, and throw everything else away.
 *
 * "Throw everything else away" is the important half. The envelope a client builds carries
 * its own source account, sequence number, fee and time bounds, and none of those are ours
 * to honour: we assemble and submit the transaction, we pay the fee, and we pick the source.
 * Treating the envelope as an instruction rather than a carrier would let a buyer choose
 * who pays and how much. It is read for exactly one field and discarded.
 *
 * A fee-bump envelope is unwrapped rather than refused. It changes who pays for the inner
 * transaction, which is a question about an envelope we are not going to submit anyway.
 */
export function authEntriesFromEnvelope(
  txB64: string,
): { ok: true; entries: xdr.SorobanAuthorizationEntry[] } | { ok: false; reason: string } {
  let env: xdr.TransactionEnvelope
  try {
    env = xdr.TransactionEnvelope.fromXDR(txB64, 'base64')
  } catch (e) {
    return { ok: false, reason: `payload.transaction did not decode as a TransactionEnvelope: ${msg(e)}` }
  }
  let ops: xdr.Operation[]
  try {
    if (env.type === 'envelopeTypeTx') ops = env.v1.tx.operations
    else if (env.type === 'envelopeTypeTxV0') ops = env.v0.tx.operations
    else if (env.type === 'envelopeTypeTxFeeBump') ops = env.feeBump.tx.innerTx.v1.tx.operations
    else return { ok: false, reason: `payload.transaction is a ${String((env as xdr.TransactionEnvelope).type)} envelope, which carries no operations` }
  } catch (e) {
    return { ok: false, reason: `could not read the operations out of payload.transaction: ${msg(e)}` }
  }
  if (ops.length !== 1) {
    return {
      ok: false,
      reason: `payload.transaction carries ${ops.length} operations and a purchase is one invokeHostFunction; send a transaction with exactly one`,
    }
  }
  const body = ops[0].body
  if (body.type !== 'invokeHostFunction') {
    return { ok: false, reason: `payload.transaction's only operation is a ${body.type}, not an invokeHostFunction` }
  }
  return { ok: true, entries: body.invokeHostFunctionOp.auth }
}

/**
 * Decode a payment payload into the one authorization entry it presents.
 *
 * Accepts the parsed body a route hands us, not a header string, so the header decoding
 * lives in exactly one place upstream and this stays testable without base64. Two carriers
 * are accepted and they mean the same thing: `transaction`, the signed envelope that
 * `@x402/stellar` sends, and `authEntryXdr`, the bare entry this rail asked for first.
 */
export function parseStellarPayload(
  payload: unknown,
): { ok: true; entry: xdr.SorobanAuthorizationEntry } | { ok: false; reason: string } {
  if (!payload || typeof payload !== 'object') return { ok: false, reason: 'payload is not an object' }
  const p = payload as Record<string, unknown>
  const txB64 = typeof p.transaction === 'string' ? p.transaction.trim() : ''
  const xdrB64 = typeof p.authEntryXdr === 'string' ? p.authEntryXdr.trim() : ''
  if (txB64 && xdrB64) {
    return { ok: false, reason: 'payload carries both transaction and authEntryXdr; send one, so it is clear which authorization is being presented' }
  }
  if (txB64) {
    const pulled = authEntriesFromEnvelope(txB64)
    if (!pulled.ok) return pulled
    // One purchase is one authorization. Several entries would mean choosing which one to
    // settle against, and a choice made here is a choice the payer did not make.
    if (pulled.entries.length !== 1) {
      return {
        ok: false,
        reason: `payload.transaction's invokeHostFunction carries ${pulled.entries.length} authorization entries and a purchase is one; sign exactly one transfer`,
      }
    }
    return { ok: true, entry: pulled.entries[0] }
  }
  if (!xdrB64) return { ok: false, reason: 'payload carries neither transaction nor authEntryXdr' }
  try {
    return { ok: true, entry: xdr.SorobanAuthorizationEntry.fromXDR(xdrB64, 'base64') }
  } catch (e) {
    return { ok: false, reason: `payload.authEntryXdr did not decode as a SorobanAuthorizationEntry: ${msg(e)}` }
  }
}

/**
 * Read the invocation the buyer signed.
 *
 * Returns a reason rather than throwing for every shape we will not settle, because each
 * one is something a buyer can fix and none of them is exceptional.
 *
 * Two credential arms are read, and they are read the same way. ADDRESS and ADDRESS_V2
 * carry the same SorobanAddressCredentials, with the same nonce, expiry and payer meaning
 * (CAP-71-02); they differ only in the payload the signature covers, which
 * verifyAuthSignature picks from this same arm of the signed bytes. Every check below this
 * switch is the one a legacy entry has always had.
 */
export function decodeAuthEntry(
  entry: xdr.SorobanAuthorizationEntry,
): { ok: true; auth: DecodedAuth } | { ok: false; code: StellarVerifyCode; reason: string } {
  const creds = entry.credentials
  let ca: xdr.SorobanAddressCredentials
  switch (creds.type) {
    case 'sorobanCredentialsAddress':
      ca = creds.address
      break
    case 'sorobanCredentialsAddressV2':
      ca = creds.addressV2
      break
    case 'sorobanCredentialsAddressWithDelegates':
      return {
        ok: false,
        code: 'delegated_credentials',
        reason:
          'this entry carries delegated signers (CAP-71 ADDRESS_WITH_DELEGATES). Whether a ' +
          'delegate authorizes the payer is decided on chain by the payer account\'s own logic, ' +
          'which we cannot check before broadcasting, so this rail does not accept them. Sign a ' +
          'plain address credential (ADDRESS or ADDRESS_V2) with your own account key; if you ' +
          'pay from a contract account, pay first and present the transaction hash on the ' +
          'settled scheme.',
      }
    case 'sorobanCredentialsSourceAccount':
      return {
        ok: false,
        code: 'source_account_credentials',
        reason:
          'this entry uses source-account credentials, which authorize whoever submits the ' +
          'transaction. On this rail we submit, so that would make us the payer. Sign an ' +
          'address credential for your own account instead.',
      }
    default:
      // Unreachable on SDK 17.4.0, whose union decoder throws on an arm it does not know, so
      // the parse step has already answered malformed_payload. Kept so an arm a later SDK
      // adds is refused by name rather than read as one of the arms above.
      return {
        ok: false,
        code: 'malformed_payload',
        reason: `this entry uses a credential kind this rail does not read (${String((creds as { type?: unknown }).type)})`,
      }
  }
  let payer: string
  try {
    payer = Address.fromScAddress(ca.address).toString()
  } catch (e) {
    return { ok: false, code: 'malformed_payload', reason: `could not read the payer address: ${msg(e)}` }
  }

  const fnBody = entry.rootInvocation.function
  if (fnBody.type !== 'sorobanAuthorizedFunctionTypeContractFn') {
    return {
      ok: false,
      code: 'wrong_invocation',
      reason: 'the entry authorizes a contract creation rather than a contract call',
    }
  }
  const call = fnBody.contractFn
  let contract: string
  try {
    contract = Address.fromScAddress(call.contractAddress).toString()
  } catch (e) {
    return { ok: false, code: 'malformed_payload', reason: `could not read the contract address: ${msg(e)}` }
  }
  const fn = call.functionName.toString()
  const args = call.args
  if (fn !== 'transfer' || args.length !== 3) {
    return {
      ok: false,
      code: 'wrong_invocation',
      reason: `this rail settles a SEP-41 transfer(from, to, amount); this entry authorizes ${fn}(${args.length} args)`,
    }
  }

  let from: string
  let to: string
  let amount: bigint
  try {
    from = Address.fromScVal(args[0]).toString()
    to = Address.fromScVal(args[1]).toString()
    const native = scValToNative(args[2])
    if (typeof native !== 'bigint') {
      return { ok: false, code: 'malformed_payload', reason: 'the amount argument is not an i128' }
    }
    amount = native
  } catch (e) {
    return { ok: false, code: 'malformed_payload', reason: `could not read the transfer arguments: ${msg(e)}` }
  }

  // The transfer's own `from` must be the account that signed. Soroban would enforce this
  // itself, but catching it here turns a host trap deep in a simulation into a sentence.
  if (from !== payer) {
    return {
      ok: false,
      code: 'wrong_invocation',
      reason: `the entry is signed by ${payer} but authorizes a transfer from ${from}`,
    }
  }

  return {
    ok: true,
    auth: {
      payer,
      nonce: ca.nonce.toString(),
      expirationLedger: ca.signatureExpirationLedger,
      contract,
      fn,
      from,
      to,
      amount,
      entry,
    },
  }
}

/**
 * Does the signature actually recover to the payer, over THIS network?
 *
 * The network id is in the preimage, which is what makes a testnet signature useless on
 * pubnet and vice versa. That property is load-bearing for a rail that sells on both, so
 * it is checked rather than trusted.
 *
 * Which preimage is read off the entry's own credential arm, never from a field a caller
 * supplies: the legacy one for ADDRESS, and for ADDRESS_V2 the WithAddress one, which also
 * names the credential's address (CAP-71-02). That address is the payer, the only key this
 * function accepts a signature from, so v2 binds the signature to the same party and no
 * other. Everything after the digest is the same for both arms.
 */
export function verifyAuthSignature(
  chain: ChainDescriptor,
  auth: DecodedAuth,
): { ok: true } | { ok: false; reason: string } {
  const creds = auth.entry.credentials
  let ca: xdr.SorobanAddressCredentials
  let v2: boolean
  if (creds.type === 'sorobanCredentialsAddress') {
    ca = creds.address
    v2 = false
  } else if (creds.type === 'sorobanCredentialsAddressV2') {
    ca = creds.addressV2
    v2 = true
  } else {
    return { ok: false, reason: `only ADDRESS and ADDRESS_V2 signatures are checked here; this entry is ${creds.type}` }
  }
  let digest: Uint8Array
  try {
    const networkId = hash(Buffer.from(networkPassphrase(chain)))
    const preimage = v2
      ? xdr.HashIdPreimage.envelopeTypeSorobanAuthorizationWithAddress(
          new xdr.HashIdPreimageSorobanAuthorizationWithAddress({
            networkId,
            nonce: ca.nonce,
            signatureExpirationLedger: ca.signatureExpirationLedger,
            address: ca.address,
            invocation: auth.entry.rootInvocation,
          }),
        )
      : xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
          new xdr.HashIdPreimageSorobanAuthorization({
            networkId,
            nonce: ca.nonce,
            signatureExpirationLedger: ca.signatureExpirationLedger,
            invocation: auth.entry.rootInvocation,
          }),
        )
    digest = hash(preimage.toXDR())
  } catch (e) {
    return { ok: false, reason: `could not build the authorization preimage: ${msg(e)}` }
  }

  let sigs: unknown[]
  try {
    const native = scValToNative(ca.signature)
    sigs = Array.isArray(native) ? native : [native]
  } catch (e) {
    return { ok: false, reason: `could not read the signature: ${msg(e)}` }
  }
  if (!sigs.length) return { ok: false, reason: 'the entry carries no signature' }

  for (const s of sigs) {
    const rec = s as { public_key?: unknown; signature?: unknown }
    if (!rec || !(rec.public_key instanceof Uint8Array) || !(rec.signature instanceof Uint8Array)) {
      return { ok: false, reason: 'the signature is not the ed25519 {public_key, signature} shape' }
    }
    let signerAddr: string
    try {
      signerAddr = Address.account(Buffer.from(rec.public_key)).toString()
    } catch (e) {
      return { ok: false, reason: `the signature carries an unreadable public key: ${msg(e)}` }
    }
    if (signerAddr !== auth.payer) {
      return {
        ok: false,
        reason: `the entry is credentialed to ${auth.payer} but signed by ${signerAddr}`,
      }
    }
    let good = false
    try {
      good = Keypair.fromPublicKey(auth.payer).verify(digest, Buffer.from(rec.signature))
    } catch (e) {
      return { ok: false, reason: `signature check threw: ${msg(e)}` }
    }
    if (!good) {
      return {
        ok: false,
        reason: v2
          ? `the signature does not verify for ${auth.payer} over ${chain.caip2} with the ADDRESS_V2 ` +
            `payload (ENVELOPE_TYPE_SOROBAN_AUTHORIZATION_WITH_ADDRESS, which includes your address). ` +
            `If you signed against a different network passphrase, or signed the legacy payload for ` +
            `an ADDRESS_V2 entry, that is what this looks like.`
          : `the signature does not verify for ${auth.payer} over ${chain.caip2}. If you signed ` +
            `against a different network passphrase, that is what this looks like.`,
      }
    }
  }
  return { ok: true }
}

export type StellarSettleDeps = {
  env?: NodeJS.ProcessEnv
  server?: Pick<rpc.Server, 'getLatestLedger' | 'getAccount' | 'simulateTransaction' | 'sendTransaction'> & Partial<Pick<rpc.Server, 'getFeeStats'>>
  /** Injected so a settlement can be tested without a network. */
  confirm?: typeof confirmStellarTransfer
  confirmDeps?: ConfirmDeps
  loadSpent?: () => Promise<string[]>
  persistSpent?: (key: string) => Promise<void>
  persist?: (rec: StellarSettlementRecord) => Promise<void>
  feeSpentTodayStroops?: () => Promise<bigint>
  /** Overrides the resolved broadcaster. Tests only; production reads the env. */
  broadcaster?: Broadcaster
  /** The OZ path, injected so the fallback is testable without a live third party. */
  ozSubmit?: (input: OzSubmitInput) => Promise<{ ok: true; txHash: string } | { ok: false; reason: string }>
  now?: () => Date
  meta?: { tool: string; baseUsd: number; facilitatedFor?: string }
}

export type OzSubmitInput = {
  url: string
  apiKey: string
  network: string
  authEntryXdr: string
  asset: string
  payTo: string
  amount: string
}

/**
 * Verify everything that can be decided before we spend anything.
 *
 * Ordered cheapest-first for a reason that is not tidiness: a malformed payload, a wrong
 * recipient and a bad signature all cost zero RPC calls here, so an attacker cannot make
 * us do work by sending garbage.
 */
export async function verifyStellarPayment(input: {
  chain: ChainDescriptor
  token: SettlementToken
  requirements: StellarRequirements
  payload: unknown
  limits: StellarLimits
  deps?: StellarSettleDeps
}): Promise<StellarVerifyResult> {
  const { chain, token, requirements, limits } = input
  const deps = input.deps ?? {}
  const env = deps.env ?? process.env

  if (requirements.network !== chain.caip2) {
    return {
      isValid: false,
      code: 'unsupported_network',
      invalidReason: `these requirements name ${requirements.network}, this rail is ${chain.caip2}`,
    }
  }

  const parsed = parseStellarPayload(input.payload)
  if (!parsed.ok) return { isValid: false, code: 'malformed_payload', invalidReason: parsed.reason }

  const decoded = decodeAuthEntry(parsed.entry)
  if (!decoded.ok) return { isValid: false, code: decoded.code, invalidReason: decoded.reason }
  const auth = decoded.auth

  if (auth.contract !== token.address) {
    return {
      isValid: false,
      code: 'unsupported_asset',
      invalidReason: `the entry authorizes ${auth.contract}; this rail settles ${token.symbol} at ${token.address}`,
    }
  }
  if (auth.to !== requirements.payTo) {
    return {
      isValid: false,
      code: 'wrong_recipient',
      invalidReason: `the entry pays ${auth.to}, this resource is paid to ${requirements.payTo}`,
    }
  }

  let required: bigint
  try {
    required = BigInt(requirements.maxAmountRequired)
  } catch {
    return { isValid: false, code: 'malformed_payload', invalidReason: 'maxAmountRequired is not an integer' }
  }
  // `exact` means exact, the same rule the EIP-3009 rail states: accepting more would let a
  // buyer overpay silently and would make the recorded amount disagree with the quote.
  if (auth.amount !== required) {
    return {
      isValid: false,
      code: 'wrong_amount',
      invalidReason: `the entry is for ${auth.amount}, the resource costs exactly ${required}`,
    }
  }
  if (auth.amount < limits.minValue) {
    return { isValid: false, code: 'below_minimum', invalidReason: `below this rail's minimum of ${limits.minValue} base units` }
  }
  if (auth.amount > limits.maxValue) {
    return { isValid: false, code: 'above_maximum', invalidReason: `above this rail's maximum of ${limits.maxValue} base units` }
  }

  const sig = verifyAuthSignature(chain, auth)
  if (!sig.ok) return { isValid: false, code: 'bad_signature', invalidReason: sig.reason }

  // Only now do we touch the network, and only for the one thing that needs it: how far
  // the ledger has advanced against a signature that expires by ledger number.
  let latest: number
  try {
    const server = deps.server ?? sorobanServer(chain, env)
    latest = (await server.getLatestLedger()).sequence
  } catch (e) {
    return { isValid: false, code: 'rpc_error', invalidReason: `could not read the latest ledger: ${msg(e)}` }
  }
  if (auth.expirationLedger <= latest) {
    return {
      isValid: false,
      code: 'expired',
      invalidReason: `the signature expired at ledger ${auth.expirationLedger}; the network is at ${latest}`,
    }
  }
  if (auth.expirationLedger - latest < limits.expiryHeadroomLedgers) {
    return {
      isValid: false,
      code: 'expiring_too_soon',
      invalidReason:
        `the signature expires in ${auth.expirationLedger - latest} ledgers, inside the ` +
        `${limits.expiryHeadroomLedgers} we need to get it included. Nothing was broadcast: ` +
        `a signature that expires while we are submitting costs us the fee and shows the buyer ` +
        `a failure they cannot tell from a bad signature.`,
    }
  }

  const key = stellarPaymentKey(chain.caip2, token.address, auth.payer, auth.nonce)
  let spent: string[]
  try {
    spent = await (deps.loadSpent ?? loadSpentPayments)()
  } catch (e) {
    // Fail CLOSED. An unreadable replay guard is a refusal, never a pass: the alternative
    // is redeeming the same authorization twice.
    return {
      isValid: false,
      code: 'rpc_error',
      invalidReason: `could not read the replay guard, refusing rather than risking a replay: ${msg(e)}`,
    }
  }
  if (spent.includes(key)) {
    return { isValid: false, code: 'already_redeemed', invalidReason: 'this authorization has already been redeemed here' }
  }

  return { isValid: true, auth, key }
}

/** Keys this process is currently settling. Guards the verify-to-spent-write window. */
const inFlight = new Set<string>()

/**
 * Verify, broadcast, and prove.
 *
 * Returns success only when our own read of the ledger found a transfer carrying this
 * authorization's nonce. Every other outcome names itself, and the two that mean "we do
 * not know" say so instead of picking a side.
 */
export async function settleStellarPayment(input: {
  chain: ChainDescriptor
  token: SettlementToken
  requirements: StellarRequirements
  payload: unknown
  limits: StellarLimits
  deps?: StellarSettleDeps
}): Promise<StellarSettleResult> {
  const { chain, token, requirements, limits } = input
  const deps = input.deps ?? {}
  const env = deps.env ?? process.env
  const now = deps.now ?? (() => new Date())
  const persist = deps.persist ?? persistStellarSettlement
  const confirm = deps.confirm ?? confirmStellarTransfer

  const verified = await verifyStellarPayment(input)
  if (!verified.isValid) return { success: false, code: verified.code, errorReason: verified.invalidReason }
  const { auth, key } = verified

  if (inFlight.has(key)) {
    return { success: false, code: 'in_flight', errorReason: 'this authorization is already being settled' }
  }
  inFlight.add(key)
  try {
    const chosen = deps.broadcaster ?? resolveBroadcaster(chain, env)
    if (chosen === null) {
      return {
        success: false,
        code: 'no_broadcaster',
        errorReason:
          `Nothing can broadcast on ${chain.id}: no usable fee payer in ${feePayerEnvVar(chain)} or ` +
          `${chain.signerEnvVar ?? 'the chain signer'}, and no ${ozKeyVar(chain)}. Nothing was ` +
          `submitted and nothing was charged.`,
      }
    }

    // Built before the broadcast so BOTH the confirmed path and the ambiguous one can write
    // a row. They used to be asymmetric: an unconfirmed-after-broadcast attempt persisted an
    // `ambiguous` row, but a submission that THREW returned before this record existed, so
    // the only trace of a transaction that may be in the ledger, and whose fee we may have
    // paid, was a reason string handed to the caller. That also kept the fee out of
    // `feeSpentOnDay`, so an RPC that flaps after submitting spends real XLM the daily
    // budget never sees.
    const recordFor = (txHash: string, feeStroops?: bigint): Omit<StellarSettlementRecord, 'outcome'> => ({
      ts: now().toISOString(),
      tool: deps.meta?.tool ?? 'unknown',
      resource: requirements.resource,
      network: chain.caip2,
      asset: token.address,
      assetSymbol: token.symbol,
      assetDecimals: token.decimals,
      value: auth.amount.toString(),
      amountUsd: deps.meta?.baseUsd ?? 0,
      baseUsd: deps.meta?.baseUsd ?? 0,
      payer: auth.payer,
      payTo: requirements.payTo,
      tx: txHash,
      explorerUrl: txUrl(chain, txHash) ?? undefined,
      broadcaster: chosen,
      confirmedBy: 'soroban-rpc',
      ...(feeStroops !== undefined ? { feeStroops: feeStroops.toString() } : {}),
      ...(deps.meta?.facilitatedFor ? { facilitatedFor: deps.meta.facilitatedFor } : {}),
    })

    const broadcast =
      chosen === 'oz'
        ? await broadcastViaOz(chain, auth, requirements, deps)
        : await broadcastOurselves(chain, auth, limits, deps)
    if (!broadcast.ok) {
      if (broadcast.ambiguous) {
        // Nothing is marked spent and no sale is claimed. The row exists so an operator can
        // find the transaction, and so the fee counts against the day. With no hash there is
        // nothing to follow up and nothing to write: a row keyed on an empty tx would be a
        // record nobody could act on.
        if (broadcast.txHash) {
          await safePersist(persist, { ...recordFor(broadcast.txHash, broadcast.feeStroops), outcome: 'ambiguous' })
        }
        return {
          success: false,
          code: 'unconfirmed',
          ambiguous: true,
          ...(broadcast.txHash ? { transaction: broadcast.txHash } : {}),
          errorReason: broadcast.reason,
        }
      }
      return { success: false, code: broadcast.code, errorReason: broadcast.reason }
    }

    const confirmed = await confirm(
      chain,
      broadcast.txHash,
      { sac: token.address, to: requirements.payTo, from: auth.payer, amountRaw: auth.amount, authNonce: auth.nonce },
      { env, ...(deps.confirmDeps ?? {}) },
    )

    // The bid is what we offered; the charge is what the ledger took. Both are written,
    // because reporting one as the other is the overstatement this field exists to end.
    // `feeChargedStroops` rides on the confirmation and is therefore present on exactly the
    // two outcomes that are ledger facts: a settlement, and a transaction that landed and
    // failed. An ambiguous row has no charge to record because nothing was read.
    const charged = confirmed.feeChargedStroops ? { feeChargedStroops: confirmed.feeChargedStroops } : {}
    const base = { ...recordFor(broadcast.txHash, broadcast.feeStroops), ...charged }

    if (!confirmed.confirmed) {
      // Two very different situations share this branch, and the CODE is what separates
      // them. tx_failed is a verdict: it landed and the ledger rejected it. Everything else
      // is our own inability to see, which must not be recorded as a refusal. Both are
      // written down, because a broadcast we cannot account for is exactly the thing an
      // operator needs to find later.
      const decided = confirmed.code === 'tx_failed'
      await safePersist(persist, { ...base, outcome: decided ? 'reverted' : 'ambiguous' })
      return {
        success: false,
        code: decided ? 'settlement_failed' : 'unconfirmed',
        transaction: broadcast.txHash,
        ...(decided ? {} : { ambiguous: true }),
        errorReason: confirmed.reason,
      }
    }

    // Only here. The money moved, we read it, and it carried our nonce.
    await safePersist(persist, { ...base, outcome: 'settled', ledger: confirmed.ledger })
    try {
      const spend = deps.persistSpent ?? persistSpentPayment
      await spend(key)
      // BOTH namespaces, and the second one is the fix for a real hole. The two schemes key
      // their replay guards differently on purpose (an authorization has a nonce, a hash does
      // not), which made them disjoint: a transaction we broadcast here was unspent as far as
      // the `settled` scheme was concerned, so the same payment could be sold twice. Burning
      // the hash here is what makes one payment one sale, whichever door it comes back through.
      await spend(stellarTxKey(chain.caip2, broadcast.txHash))
    } catch (e) {
      // The sale already happened and is recorded. A failed replay-guard write is loud
      // rather than fatal: turning a completed settlement into an error would be worse.
      console.error('[x402-stellar] could not persist the replay key, a replay would not be caught:', msg(e))
    }

    return {
      success: true,
      transaction: broadcast.txHash,
      ledger: confirmed.ledger,
      payer: auth.payer,
      network: chain.caip2,
      asset: token.address,
      assetSymbol: token.symbol,
      value: auth.amount.toString(),
      feeStroops: broadcast.feeStroops?.toString() ?? '0',
      ...charged,
      broadcaster: chosen,
      explorerUrl: txUrl(chain, broadcast.txHash) ?? '',
      settledAt: now().toISOString(),
    }
  } finally {
    inFlight.delete(key)
  }
}

/**
 * Which broadcaster will actually run, or null when neither can.
 *
 * Delegates to rail.ts rather than repeating the resolution. Two functions answering
 * "who broadcasts" is how the status endpoint ends up advertising a rail that the settle
 * path then refuses, which is the exact failure this repo already hit once when readiness
 * and signing read different variables.
 */
function resolveBroadcaster(chain: ChainDescriptor, env: NodeJS.ProcessEnv): Broadcaster | null {
  const r = stellarBroadcaster(chain, env)
  return r.ready ? r.broadcaster : null
}

type BroadcastResult =
  | { ok: true; txHash: string; feeStroops?: bigint }
  | {
      ok: false
      code: StellarSettleCode
      reason: string
      /** True when money may have moved and we cannot say. Never reported as a failure. */
      ambiguous?: boolean
      /** Present with `ambiguous`, so an operator has something to follow up. */
      txHash?: string
      /** Also present with `ambiguous`. The fee is what WE may have paid, so it has to
       *  reach the settlement log or the daily budget never sees it. */
      feeStroops?: bigint
    }

/**
 * The self path: we assemble, we pay the fee, the buyer pays nothing.
 *
 * The one line that cost a real transaction to learn is `Operation.invokeHostFunction({
 * func, auth })`. `assembleTransaction` silently DISCARDS signed auth entries unless they
 * are already on the operation before assembly, so building the op with the entry attached
 * is not a style choice: the alternative broadcasts a transaction that looks right,
 * simulates fine, and fails on-chain because the authorization is gone (c51c4778 on
 * testnet, the proof of it).
 *
 * The entry rides exactly as the buyer signed it, on whichever address arm it arrived, and
 * the host checks its signature again over that arm's own payload when we simulate. So a
 * mistake in our own verification costs a failed simulation, not a fee.
 */
/**
 * One submission at a time per fee-payer account.
 *
 * Stellar transactions carry a sequence number that must increment by exactly one, and
 * broadcastOurselves reads it fresh from the network on every settlement. Two settlements
 * starting inside the same round trip therefore read the SAME sequence, and the second is
 * rejected with tx_bad_seq: a paying buyer gets broadcast_failed because another buyer was
 * quick. Serialising per account is the small correct fix; the alternative is a sequence
 * cache that goes wrong in a much worse way when it drifts from the network.
 *
 * Keyed by account rather than by chain, so a deployment with a different fee payer per
 * network does not needlessly serialise across them.
 */
const submitQueue = new Map<string, Promise<unknown>>()

function serializePerAccount<T>(account: string, work: () => Promise<T>): Promise<T> {
  const prior = submitQueue.get(account) ?? Promise.resolve()
  const next = prior.catch(() => {}).then(work)
  // Store a settled-either-way link so one failure does not poison the queue for everyone.
  submitQueue.set(account, next.catch(() => {}))
  return next
}

async function broadcastOurselves(
  chain: ChainDescriptor,
  auth: DecodedAuth,
  limits: StellarLimits,
  deps: StellarSettleDeps,
): Promise<BroadcastResult> {
  const env = deps.env ?? process.env
  const kp = stellarFeePayer(chain, env)
  if (!kp) {
    return {
      ok: false,
      code: 'no_broadcaster',
      reason: `no usable fee payer for ${chain.id}. Set ${feePayerEnvVar(chain)} to a Stellar S... secret seed.`,
    }
  }

  let server: Pick<rpc.Server, 'getLatestLedger' | 'getAccount' | 'simulateTransaction' | 'sendTransaction'> & Partial<Pick<rpc.Server, 'getFeeStats'>>
  try {
    server = deps.server ?? sorobanServer(chain, env)
  } catch (e) {
    return { ok: false, code: 'rpc_error', reason: `could not build an RPC client: ${msg(e)}` }
  }

  // Everything above is cheap and can run concurrently. Only the build-sign-send sequence
  // touches the fee payer's sequence number, so only that is serialised.
  return serializePerAccount(kp.publicKey(), () => buildSignAndSend(chain, auth, limits, deps, server, kp))
}

async function buildSignAndSend(
  chain: ChainDescriptor,
  auth: DecodedAuth,
  limits: StellarLimits,
  deps: StellarSettleDeps,
  server: Pick<rpc.Server, 'getLatestLedger' | 'getAccount' | 'simulateTransaction' | 'sendTransaction'> & Partial<Pick<rpc.Server, 'getFeeStats'>>,
  kp: Keypair,
): Promise<BroadcastResult> {
  const call = xdr.expectUnionVariant(auth.entry.rootInvocation.function, 'sorobanAuthorizedFunctionTypeContractFn').contractFn
  const func = xdr.HostFunction.hostFunctionTypeInvokeContract(
    new xdr.InvokeContractArgs({
      contractAddress: call.contractAddress,
      functionName: call.functionName,
      args: call.args,
    }),
  )

  // Bid the inclusion fee from the network's own fee market, never the protocol minimum.
  // Testnet accepts a 100-stroop bid forever, which is exactly why this bug could not be
  // seen there: pubnet's soroban inclusion fee sat at 200 across every percentile on
  // 2026-08-28, so a minimum bid lost the auction on every ledger and the transaction
  // sat invisible until it expired - the first two pubnet settlement attempts died this
  // way. The bid is a MAXIMUM, not a price: the network charges the clearing fee, so
  // headroom costs nothing when the market is calm, and the assembled total (inclusion
  // plus resources) still answers to the maxFeeStroops ceiling below.
  let inclusionBid = 200n
  try {
    const stats = await server.getFeeStats?.()
    const p90 = BigInt(stats?.sorobanInclusionFee?.p90 ?? '0')
    if (p90 * 2n > inclusionBid) inclusionBid = p90 * 2n
  } catch {
    /* fee stats are an optimization; the 200 floor already beats the old minimum bid */
  }

  let tx
  try {
    // Read INSIDE the serialised section. Reading it outside is the whole bug: two
    // settlements would fetch the same sequence number and the second would be rejected as
    // tx_bad_seq, which a paying buyer would see as broadcast_failed.
    const account = await server.getAccount(kp.publicKey())
    tx = new TransactionBuilder(account, { fee: inclusionBid.toString(), networkPassphrase: networkPassphrase(chain) })
      .addOperation(Operation.invokeHostFunction({ func, auth: [auth.entry] }))
      .setTimeout(180)
      .build()
  } catch (e) {
    return { ok: false, code: 'rpc_error', reason: `could not build the settlement transaction: ${msg(e)}` }
  }

  let prepared
  let feeStroops = 0n
  try {
    const sim = await server.simulateTransaction(tx)
    if (rpc.Api.isSimulationError(sim)) {
      // A replay lands here, and so does an insufficient balance. Both cost us nothing,
      // which is the reason simulation runs before the ceiling checks rather than after.
      return { ok: false, code: 'simulation_failed', reason: `the settlement would fail: ${sim.error}` }
    }
    prepared = rpc.assembleTransaction(tx, sim).build()
    feeStroops = BigInt(prepared.fee)
  } catch (e) {
    return { ok: false, code: 'simulation_failed', reason: `could not simulate the settlement: ${msg(e)}` }
  }

  if (feeStroops > limits.maxFeeStroops) {
    return {
      ok: false,
      code: 'fee_ceiling',
      reason: `this settlement would cost ${feeStroops} stroops, above this rail's ceiling of ${limits.maxFeeStroops}. Nothing was broadcast.`,
    }
  }
  // Was `async () => 0n`, which meant the daily budget could never be exceeded and the
  // fee_budget_exhausted branch was unreachable in production while four tests and an env
  // variable described it as a live guard. Now it reads the same durable log the proof page
  // reads, so the number it compares against is the number we actually spent.
  const spentToday = await (deps.feeSpentTodayStroops ?? (() => feeSpentOnDay(chain.caip2, (deps.now ?? (() => new Date()))())))()
  if (spentToday + feeStroops > limits.dailyFeeStroops) {
    return {
      ok: false,
      code: 'fee_budget_exhausted',
      reason: `today's settlement fee budget is spent (${spentToday} of ${limits.dailyFeeStroops} stroops). Nothing was broadcast and nothing was charged.`,
    }
  }

  try {
    prepared.sign(kp)
    const sent = await server.sendTransaction(prepared)
    if (sent.status === 'ERROR') {
      // Decided: the network looked at it and said no, so nothing was submitted to consensus.
      return { ok: false, code: 'broadcast_failed', reason: `the network rejected the settlement: ${JSON.stringify(sent.errorResult ?? sent.status)}` }
    }
    if (sent.status === 'TRY_AGAIN_LATER') {
      // Also decided: the RPC did not enqueue it, so it is NOT in flight and cannot land.
      // Treating this as submitted (which the old ERROR-only check did) turned a polite
      // refusal into a 30-second wait for a transaction that was never anywhere.
      return {
        ok: false,
        code: 'broadcast_failed',
        reason: 'the RPC did not accept the settlement into its queue (TRY_AGAIN_LATER). Nothing is in flight; retrying the same entry is safe until it expires.',
      }
    }
    return { ok: true, txHash: sent.hash, feeStroops }
  } catch (e) {
    // NOT decided. A throw here can mean the request never left, or that it arrived and the
    // response did not come back, and we cannot tell those apart from this side. Reporting
    // broadcast_failed would have the caller answer 502, telling a buyer their payment failed
    // when the transaction may be in the ledger. We know the hash without the network's help,
    // so hand it back and let confirmStellarTransfer decide by reading.
    let txHash = ''
    try {
      txHash = Buffer.from(prepared.hash()).toString('hex')
    } catch {
      /* if even the local hash fails there is nothing to follow up, and the message says so */
    }
    return {
      ok: false,
      code: 'broadcast_failed',
      ambiguous: Boolean(txHash),
      txHash: txHash || undefined,
      // The fee is known: it was quoted by simulation and the envelope carries it. If the
      // transaction did land, we paid it, so it belongs in the log the daily budget sums.
      feeStroops,
      reason:
        `the submission threw and we cannot tell whether it landed: ${msg(e)}. ` +
        (txHash
          ? `The transaction hash is ${txHash}; nothing has been marked spent, and it is safe to check that hash or retry.`
          : 'No hash could be computed, so there is nothing to follow up.'),
    }
  }
}

/**
 * The OZ Channels fallback.
 *
 * Built here, inside the call, and never imported at module scope. A missing key returns a
 * labeled refusal instead of crashing a server that had no intention of using this path.
 *
 * Note what does NOT change on this path: OZ tells us a hash, and that is all it tells us.
 * Whether the money moved is still decided by our own read, in the caller, against the same
 * nonce. This is the difference from the Celo rail, where "settled" is the facilitator's
 * word and nothing reads the chain, and it is written up in x402-3009/engine.ts as a
 * weakness rather than a feature.
 */
async function broadcastViaOz(
  chain: ChainDescriptor,
  auth: DecodedAuth,
  requirements: StellarRequirements,
  deps: StellarSettleDeps,
): Promise<BroadcastResult> {
  const env = deps.env ?? process.env
  const apiKey = ozApiKey(chain, env)
  if (!apiKey) {
    return { ok: false, code: 'no_broadcaster', reason: `${ozKeyVar(chain)} is not set, so the OZ path cannot run` }
  }
  const submit = deps.ozSubmit ?? defaultOzSubmit
  try {
    const r = await submit({
      url: ozFacilitatorUrl(chain, env),
      apiKey,
      network: chain.caip2,
      authEntryXdr: auth.entry.toXDR('base64'),
      asset: auth.contract,
      payTo: requirements.payTo,
      amount: auth.amount.toString(),
    })
    // DECIDED. OZ answered, and the answer was no. defaultOzSubmit turns any non-2xx and
    // any unreadable body into this, so reaching here means they looked at it and refused.
    if (!r.ok) return { ok: false, code: 'broadcast_failed', reason: `OpenZeppelin Channels refused: ${r.reason}` }
    return { ok: true, txHash: r.txHash }
  } catch (e) {
    // NOT decided, for exactly the reason broadcastOurselves gives twenty lines down: a
    // throw here can mean the request never left, or that it arrived and the response did
    // not come back, and we cannot tell those apart from this side. This branch was
    // returning a plain broadcast_failed, so the caller answered 502 and told a buyer their
    // payment had failed when OZ may well have submitted it.
    //
    // Unlike the native path there is no hash to hand back: OZ assembles and signs the
    // envelope, so we never see one unless they answer. An operator's only handle is the
    // authorization nonce, which is in the record, so the reason names it.
    return {
      ok: false,
      code: 'broadcast_failed',
      ambiguous: true,
      reason:
        `the OpenZeppelin Channels call threw and we cannot tell whether it submitted: ${msg(e)}. ` +
        `Nothing was marked spent and no service was rendered. There is no transaction hash, because ` +
        `OZ assembles the envelope; the authorization nonce ${auth.nonce} is the handle for finding it.`,
    }
  }
}

/**
 * The live OZ call.
 *
 * Separate and injectable so the fallback has tests that do not depend on a third party
 * being reachable, and so the shape of what we send them is reviewable without running it.
 */
async function defaultOzSubmit(
  input: OzSubmitInput,
): Promise<{ ok: true; txHash: string } | { ok: false; reason: string }> {
  const res = await fetch(`${input.url.replace(/\/+$/, '')}/settle`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${input.apiKey}` },
    body: JSON.stringify({
      x402Version: 2,
      paymentPayload: { scheme: 'exact', network: input.network, payload: { authEntryXdr: input.authEntryXdr } },
      paymentRequirements: { scheme: 'exact', network: input.network, asset: input.asset, payTo: input.payTo, maxAmountRequired: input.amount },
    }),
  })
  const text = await res.text()
  if (!res.ok) return { ok: false, reason: `HTTP ${res.status}: ${text.slice(0, 300)}` }
  let body: Record<string, unknown>
  try {
    body = JSON.parse(text) as Record<string, unknown>
  } catch {
    return { ok: false, reason: `unreadable response: ${text.slice(0, 300)}` }
  }
  const txHash = typeof body.transaction === 'string' ? body.transaction : typeof body.txHash === 'string' ? body.txHash : ''
  if (!txHash) return { ok: false, reason: `no transaction hash in the response: ${text.slice(0, 300)}` }
  return { ok: true, txHash }
}

/**
 * What we have RESERVED against network fees on this network today, in stroops.
 *
 * Sums `feeStroops`, which is the BID and not the charge, and that is a deliberate choice
 * rather than an oversight now that both numbers are on the row. A bid is the most a
 * settlement can cost; the ledger charges the clearing fee and refunds the rest. Budgeting
 * against the bid therefore stops broadcasting slightly early, and budgeting against the
 * charge would let a day's real exposure exceed the ceiling whenever the fee market moved
 * between the bid and the close. A guard that spends money should err toward stopping.
 * The gap is not small enough to hand-wave: our first pubnet sale bid 34035 and was
 * charged 23479, so the reserve runs about 45 percent above the outturn. The test named
 * "the daily budget sums the BID and not the charge" keeps this true.
 *
 * Summed from the durable settlement log rather than a counter, for the reason the EVM rail
 * gives for the same choice: a counter and a log can disagree, and the log is the one a
 * reviewer can check. Scoped by network, because a pubnet fee and a testnet fee are not
 * comparable quantities and summing them would make the budget mean nothing.
 *
 * A read failure returns the budget as fully spent. That is the fail-closed direction: an
 * unreadable log means we do not know what we have spent, and the safe answer to that is to
 * stop broadcasting rather than to assume zero.
 */
export const FEE_BUDGET_UNKNOWN = BigInt(Number.MAX_SAFE_INTEGER)

export async function feeSpentOnDay(
  caip2: string,
  at: Date,
  load: () => Promise<StellarSettlementsRead> = loadStellarSettlementsResult,
): Promise<bigint> {
  const day = at.toISOString().slice(0, 10)
  let read: StellarSettlementsRead
  try {
    read = await load()
  } catch (e) {
    // The loader is documented not to throw, but a guard that spends money may not rely on
    // a docstring. If it ever does, that is still "we cannot read the log".
    console.error('[x402-stellar] fee log read threw; treating the daily budget as spent:', msg(e))
    return FEE_BUDGET_UNKNOWN
  }
  if (!read.ok) {
    // The branch that used to be unreachable. It was written as a try/catch around a
    // function that swallows its own errors, so an unreachable database read as zero spend
    // and the daily ceiling stopped applying. Now the loader says so and this fires.
    console.error('[x402-stellar] could not read the fee log; treating the daily budget as spent:', read.reason)
    return FEE_BUDGET_UNKNOWN
  }
  let total = 0n
  for (const r of read.rows) {
    if (r.network !== caip2 || !r.feeStroops || !r.ts.startsWith(day)) continue
    try {
      total += BigInt(r.feeStroops)
    } catch {
      /* a malformed row must not break the guard it feeds */
    }
  }
  return total
}

/** A durable-write failure must never turn a decided settlement into a crash. */
async function safePersist(
  persist: (rec: StellarSettlementRecord) => Promise<void>,
  rec: StellarSettlementRecord,
): Promise<void> {
  try {
    await persist(rec)
  } catch (e) {
    console.error('[x402-stellar] settlement record write failed:', msg(e))
  }
}
