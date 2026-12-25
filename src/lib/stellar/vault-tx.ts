/**
 * Transactions for a Stellar (Soroban) AgentSpendPolicy vault, built where the owner is:
 * in the browser, or in a Node script, with no backend of ours in the path.
 *
 * Two kinds. A DEPLOY creates a new vault from the network's current build: the owner's own
 * account is the transaction source and the fee payer, and the constructor arguments are
 * owner = that account, operator = the agent key the owner typed, token = the network's USDC
 * contract, then the daily cap and the per-payment limit. An OWNER CALL invokes one of the
 * contract's real owner entrypoints (set_allowed, set_frozen, set_policy, withdraw,
 * set_session_key_expiry) with the owner as source, so the owner's signature on the envelope
 * is the authorization and no separate auth entry exists.
 *
 * Nothing here signs. `prepareVaultTx` simulates against a public RPC and returns the exact
 * envelope with its fee; the caller hands that to a wallet; `submitVaultTx` refuses anything
 * whose hash is not the one that was prepared, then broadcasts and waits for a ledger. A
 * transaction is reported as settled only with a ledger from the network.
 *
 * This file imports nothing but the Stellar SDK (type imports aside), so the same functions
 * run under Node for the unit tests and the testnet proof script.
 */
import {
  Account,
  Address,
  Contract,
  Keypair,
  Networks,
  Operation,
  StrKey,
  TransactionBuilder,
  hash,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
  type Transaction,
} from '@stellar/stellar-sdk'
import type { StellarVaultBuild } from './vault-builds.generated'

/** The build a NEW vault may never be created from, by release label. Mirrors
 *  RETIRED_FOR_NEW_VAULTS in mcp/src/stellar/stellar-vault.ts; a test holds the two together. */
export const RETIRED_VAULT_VERSIONS: readonly string[] = ['v0.1.0']

/** The classic base fee offered per operation, in stroops. The resource fee the simulation
 *  quotes is added on top by the assembly step, and the total is what the wallet shows. */
export const BASE_FEE_STROOPS = '100'

/** What a real-money envelope offers for inclusion, in stroops (0.01 XLM). Mainnet prices its
 *  contract lane by demand, and the base fee above is under what a ledger takes most of the
 *  time: on 2026-12-24 a code upload that offered 100 was never included, and the same call
 *  offering this much landed at once. It is the most the ledger may take for inclusion, and
 *  it sits inside the total the review and the wallet show. */
export const REAL_MONEY_INCLUSION_STROOPS = '100000'

/** The inclusion offer for a network: the ceiling above on mainnet, the base fee elsewhere. */
export function inclusionFeeFor(networkPassphrase: string): string {
  return networkPassphrase === Networks.PUBLIC ? REAL_MONEY_INCLUSION_STROOPS : BASE_FEE_STROOPS
}

/** How long a prepared envelope stays valid, so a review screen cannot be signed a day later. */
export const TX_TIMEOUT_SECONDS = 300

/** The contract's typed errors by number, as soroban/contracts/agent-spend-policy/src/error.rs declares them. */
export const VAULT_ERROR_NAMES: Record<number, string> = {
  1: 'Frozen',
  2: 'SessionKeyExpired',
  3: 'PayeeNotAllowed',
  4: 'AboveAutoApprove',
  5: 'DailyCapExceeded',
  6: 'InvalidAmount',
  7: 'InvalidPayee',
  8: 'MathOverflow',
  9: 'InsufficientBalance',
  10: 'OwnerIsOperator',
}

export function isAccountId(v: string): boolean {
  return StrKey.isValidEd25519PublicKey(v)
}

export function isContractId(v: string): boolean {
  return StrKey.isValidContract(v)
}

/**
 * A decimal a person typed, in base units, or null when it is not a plain decimal with at
 * most `decimals` places. No floats: "0.25" is exactly 2500000 at 7 decimals.
 */
export function parseUnits(text: string, decimals: number): bigint | null {
  const t = text.trim()
  if (!/^\d+(\.\d+)?$/.test(t)) return null
  const [whole, frac = ''] = t.split('.')
  if (frac.length > decimals) return null
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, '0') || '0')
}

/** Base units as the decimal a person reads, trailing zeros trimmed. */
export function formatUnits(raw: bigint, decimals: number): string {
  const scale = 10n ** BigInt(decimals)
  const frac = (raw % scale).toString().padStart(decimals, '0').replace(/0+$/, '')
  return frac ? `${raw / scale}.${frac}` : (raw / scale).toString()
}

/** "0.0012345" XLM from stroops. */
export function stroopsToXlm(stroops: string | bigint): string {
  return formatUnits(BigInt(stroops), 7)
}

export type DeployRefusalCode =
  | 'closed'
  | 'retired_build'
  | 'no_token'
  | 'bad_owner'
  | 'bad_operator'
  | 'owner_is_operator'
  | 'bad_amount'
  | 'zero_limit'
  | 'ceiling_above_cap'
  | 'over_limit'

export type DeployInput = {
  /** The network's row of the generated build table. */
  build: StellarVaultBuild
  /** The wallet's own account: the vault's owner, the transaction source and the fee payer. */
  owner: string
  /** The agent key: the only account that may call pay, and only inside the policy. */
  operator: string
  /** Token units as typed, e.g. "1" and "0.25". */
  dailyCap: string
  perPayment: string
}

export type DeployPlan = {
  network: string
  networkPassphrase: string
  realMoney: boolean
  wasmHash: string
  version: string
  owner: string
  operator: string
  token: { symbol: string; address: string; decimals: number }
  dailyCapRaw: bigint
  perPaymentRaw: bigint
}

export type DeployPlanResult = { ok: true; plan: DeployPlan } | { ok: false; code: DeployRefusalCode; reason: string }

/**
 * Whether a policy fits the coded limits of a real-money network. Returns null when it does,
 * or when the network has no limits (a test network); otherwise the sentence that says which
 * limit was passed.
 */
export function limitProblem(build: StellarVaultBuild, dailyCapRaw: bigint, perPaymentRaw: bigint): string | null {
  const limits = build.newVaultLimits
  if (!limits) return null
  if (!build.token) return 'The limits recorded for this network cannot be read, so nothing was built.'
  const sym = build.token.symbol
  const maxCap = parseUnits(limits.dailyCap, build.token.decimals)
  const maxPay = parseUnits(limits.perPayment, build.token.decimals)
  if (maxCap === null || maxPay === null) return 'The limits recorded for this network cannot be read, so nothing was built.'
  // In this contract a limit of 0 means NO LIMIT, which is above every limit there is.
  if (dailyCapRaw <= 0n || perPaymentRaw <= 0n) return 'A limit of 0 means NO LIMIT in this contract, so on mainnet this page refuses it. Set both above 0.'
  if (dailyCapRaw > maxCap) return `On mainnet this page sets a daily cap of at most ${limits.dailyCap} ${sym}.`
  if (perPaymentRaw > maxPay) return `On mainnet this page sets a per-payment limit of at most ${limits.perPayment} ${sym}.`
  return null
}

/**
 * Everything that must hold before a deploy is built, checked in the order a person can fix
 * it. The contract repeats two of these on the ledger (owner == operator, a negative amount);
 * the rest exist only here, which is why they are code and not copy.
 */
export function planDeploy(input: DeployInput): DeployPlanResult {
  const { build } = input
  const refuse = (code: DeployRefusalCode, reason: string): DeployPlanResult => ({ ok: false, code, reason })

  if (!build.newVaultWasmHash || !build.newVaultVersion)
    return refuse('closed', build.newVaultClosedReason ?? 'New vaults are not open on this network.')
  const wasmHash = build.newVaultWasmHash.toLowerCase()
  // Read the label off the published list as well as off the field, so a table that names an
  // old build as "new" by mistake is still refused here.
  const published = build.knownBuilds.find((k) => k.hash.toLowerCase() === wasmHash)
  const label = published?.version ?? build.newVaultVersion
  if (
    !/^[0-9a-f]{64}$/.test(wasmHash) ||
    published?.retiredForNewVaults === true ||
    RETIRED_VAULT_VERSIONS.includes(label) ||
    RETIRED_VAULT_VERSIONS.includes(build.newVaultVersion)
  )
    return refuse('retired_build', `A new vault is never created from ${label}. New vaults open when the current contract version is uploaded on this network.`)
  if (!build.token || !isContractId(build.token.address)) return refuse('no_token', 'No USDC contract is recorded for this network, so no vault can be created here.')

  const owner = input.owner.trim()
  const operator = input.operator.trim()
  if (!isAccountId(owner)) return refuse('bad_owner', 'The owner must be the account your wallet shows (it starts with G).')
  if (!isAccountId(operator)) return refuse('bad_operator', 'The agent key must be a Stellar account id: it starts with G and is 56 characters long.')
  if (owner === operator)
    return refuse('owner_is_operator', 'The agent key cannot be your own account. The contract refuses a vault whose owner and agent are the same key, because that key could lift its own limits.')

  const d = build.token.decimals
  const dailyCapRaw = parseUnits(input.dailyCap, d)
  const perPaymentRaw = parseUnits(input.perPayment, d)
  if (dailyCapRaw === null || perPaymentRaw === null) return refuse('bad_amount', `Enter both limits as plain numbers with at most ${d} decimal places.`)
  if (dailyCapRaw === 0n || perPaymentRaw === 0n)
    return refuse('zero_limit', 'A limit of 0 means NO LIMIT in this contract, not no spending, so this page refuses it. Set both above 0.')
  if (perPaymentRaw > dailyCapRaw) return refuse('ceiling_above_cap', 'The per-payment limit cannot be above the daily cap.')
  const over = limitProblem(build, dailyCapRaw, perPaymentRaw)
  if (over) return refuse('over_limit', over)

  return {
    ok: true,
    plan: {
      network: build.caip2,
      networkPassphrase: build.networkPassphrase,
      realMoney: build.realMoney,
      wasmHash,
      version: build.newVaultVersion,
      owner,
      operator,
      token: build.token,
      dailyCapRaw,
      perPaymentRaw,
    },
  }
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return out
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** 32 random bytes for a deploy salt, from the platform's own generator. */
export function randomSalt(): Uint8Array {
  return globalThis.crypto.getRandomValues(new Uint8Array(32))
}

/**
 * The contract id a deploy will create, derived the way the ledger derives it: from the
 * network, the deployer account and the salt. Known before anything is signed, so the page
 * can show the address the wallet prompt is about to create.
 */
export function vaultContractId(networkPassphrase: string, deployer: string, salt: Uint8Array): string {
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId: hash(networkPassphrase),
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new xdr.ContractIdPreimageFromAddress({
          address: Address.fromString(deployer).toScAddress(),
          salt,
        }),
      ),
    }),
  )
  return StrKey.encodeContract(hash(preimage.toXDR()))
}

const i128 = (v: bigint) => nativeToScVal(v, { type: 'i128' })
const addr = (v: string) => Address.fromString(v).toScVal()

/** The constructor arguments, in the contract's own order: owner, operator, token_id, daily_cap, auto_approve_max. */
export function constructorArgs(plan: DeployPlan): xdr.ScVal[] {
  return [addr(plan.owner), addr(plan.operator), addr(plan.token.address), i128(plan.dailyCapRaw), i128(plan.perPaymentRaw)]
}

export type SourceAccount = { accountId: string; sequence: string }

/**
 * The unsimulated deploy transaction. Its source is the owner account and nothing else: a
 * source that is not the plan's owner is refused, because the source pays the fee and is the
 * address the new contract id is derived from.
 */
export function buildDeployTx(plan: DeployPlan, source: SourceAccount, salt: Uint8Array): { tx: Transaction; contractId: string } {
  if (source.accountId !== plan.owner) throw new Error('The deploy must be sourced by the owner account itself.')
  if (salt.length !== 32) throw new Error('A deploy salt is 32 bytes.')
  if (RETIRED_VAULT_VERSIONS.includes(plan.version)) throw new Error(`A new vault is never created from ${plan.version}.`)
  const op = Operation.createCustomContract({
    address: Address.fromString(plan.owner),
    wasmHash: hexToBytes(plan.wasmHash),
    constructorArgs: constructorArgs(plan),
    salt,
  })
  const tx = new TransactionBuilder(new Account(source.accountId, source.sequence), {
    fee: inclusionFeeFor(plan.networkPassphrase),
    networkPassphrase: plan.networkPassphrase,
  })
    .addOperation(op)
    .setTimeout(TX_TIMEOUT_SECONDS)
    .build()
  return { tx, contractId: vaultContractId(plan.networkPassphrase, plan.owner, salt) }
}

/** One owner entrypoint with its arguments, amounts already in base units. */
export type OwnerCall =
  | { method: 'set_allowed'; payee: string; allowed: boolean }
  | { method: 'set_frozen'; frozen: boolean }
  | { method: 'set_policy'; dailyCapRaw: bigint; perPaymentRaw: bigint; allowlistEnabled: boolean }
  | { method: 'withdraw'; to: string; amountRaw: bigint }
  | { method: 'owner_pay'; to: string; amountRaw: bigint }
  | { method: 'set_session_key_expiry'; expiryUnix: number }

/** The arguments of an owner call as the contract declares them. */
export function ownerCallArgs(call: OwnerCall): xdr.ScVal[] {
  switch (call.method) {
    case 'set_allowed':
      if (!isAccountId(call.payee) && !isContractId(call.payee)) throw new Error('The payee must be a Stellar account (G...) or contract (C...).')
      return [addr(call.payee), xdr.ScVal.scvBool(call.allowed)]
    case 'set_frozen':
      return [xdr.ScVal.scvBool(call.frozen)]
    case 'set_policy':
      if (call.dailyCapRaw < 0n || call.perPaymentRaw < 0n) throw new Error('A limit cannot be negative.')
      return [i128(call.dailyCapRaw), i128(call.perPaymentRaw), xdr.ScVal.scvBool(call.allowlistEnabled)]
    case 'withdraw':
    case 'owner_pay':
      if (!isAccountId(call.to) && !isContractId(call.to)) throw new Error('The destination must be a Stellar account (G...) or contract (C...).')
      if (call.amountRaw <= 0n) throw new Error('The amount must be above zero.')
      return [addr(call.to), i128(call.amountRaw)]
    case 'set_session_key_expiry':
      if (!Number.isInteger(call.expiryUnix) || call.expiryUnix < 0) throw new Error('The expiry must be a whole number of seconds.')
      return [nativeToScVal(BigInt(call.expiryUnix), { type: 'u64' })]
  }
}

/** The unsimulated transaction for one owner call, sourced by the owner account. */
export function buildOwnerCallTx(input: { networkPassphrase: string; contract: string; source: SourceAccount; call: OwnerCall }): Transaction {
  if (!isContractId(input.contract)) throw new Error('The vault must be a contract id (C...).')
  if (!isAccountId(input.source.accountId)) throw new Error('The source must be the owner account (G...).')
  return new TransactionBuilder(new Account(input.source.accountId, input.source.sequence), {
    fee: inclusionFeeFor(input.networkPassphrase),
    networkPassphrase: input.networkPassphrase,
  })
    .addOperation(new Contract(input.contract).call(input.call.method, ...ownerCallArgs(input.call)))
    .setTimeout(TX_TIMEOUT_SECONDS)
    .build()
}

// ── the network half: simulate, hand to a signer, submit, wait for a ledger ───────

export type DirectFailureCode = 'unreachable' | 'insufficient_xlm' | 'refused' | 'restore_needed' | 'failed' | 'not_accepted' | 'pending'

/** A direct-RPC step that stopped, with enough in it for a screen to say why. */
export class DirectTxError extends Error {
  code: DirectFailureCode
  errorCode?: number
  errorName?: string
  hash?: string
  landed?: boolean
  resultCode?: string
  constructor(code: DirectFailureCode, message: string, extra: Partial<Pick<DirectTxError, 'errorCode' | 'errorName' | 'hash' | 'landed' | 'resultCode'>> = {}) {
    super(message)
    this.name = 'DirectTxError'
    this.code = code
    Object.assign(this, extra)
  }
}

/** The contract's typed error inside a simulation or result message, when it carries one. */
export function contractErrorIn(text: string): { errorCode: number; errorName: string } | null {
  const m = /Error\(Contract, #(\d+)\)/.exec(text)
  if (!m) return null
  const errorCode = Number(m[1])
  return { errorCode, errorName: VAULT_ERROR_NAMES[errorCode] ?? `contract error ${errorCode}` }
}

/** How long one RPC request may take. The SDK sets no limit of its own, and an RPC that
 *  accepts a connection and never answers would otherwise hold a freeze forever instead of
 *  letting the next RPC of the list take it. */
export const RPC_TIMEOUT_MS = 20_000

/** Run `fn` against each RPC in turn until one answers. A typed refusal is an answer. */
async function withRpc<T>(rpcUrls: readonly string[], fn: (server: rpc.Server, url: string) => Promise<T>): Promise<T> {
  let last: unknown = null
  for (const url of rpcUrls) {
    try {
      return await fn(new rpc.Server(url, { timeout: RPC_TIMEOUT_MS }), url)
    } catch (e) {
      if (e instanceof DirectTxError) throw e
      last = e
    }
  }
  const why = last instanceof Error ? last.message : 'no RPC is listed for this network'
  throw new DirectTxError('unreachable', `No public Stellar RPC answered (${why}). Nothing was signed or sent.`)
}

export type PreparedDirectTx = {
  /** The assembled, unsigned envelope, base64. */
  xdr: string
  /** Its hash, hex: what the signed envelope must still hash to. */
  hash: string
  networkPassphrase: string
  /** Everything the source account pays, in stroops and in XLM. */
  feeStroops: string
  feeXlm: string
  /** The RPC that simulated it; submit starts there. */
  rpcUrl: string
  validUntil: string
}

/**
 * Load the source account, build the transaction, simulate it, and assemble the envelope the
 * wallet will be shown. A simulation the contract refuses stops here with its typed error, so
 * nobody is asked to sign a call the ledger would turn away.
 */
export async function prepareVaultTx(input: {
  rpcUrls: readonly string[]
  networkPassphrase: string
  source: string
  build: (source: SourceAccount) => Transaction
}): Promise<PreparedDirectTx> {
  return withRpc(input.rpcUrls, async (server, rpcUrl) => {
    // Read with getLedgerEntries, not the SDK's getAccount: that one reports EVERY failure, a
    // dead RPC included, as "Account not found", which would tell an owner to fund an account
    // that exists and would stop the walk down the RPC list. Here an RPC that does not answer
    // throws, so the next one is tried, and only an RPC that answers with no entry means the
    // account is missing.
    const found = await server.getLedgerEntries(
      xdr.LedgerKey.account(new xdr.LedgerKeyAccount({ accountId: Keypair.fromPublicKey(input.source).xdrPublicKey() })),
    )
    const entry = found.entries[0]?.val
    if (!entry)
      throw new DirectTxError(
        'insufficient_xlm',
        `${input.source} does not exist on this network yet. An account has to hold its XLM reserve before it can pay for a transaction. Fund it, then try again.`,
      )
    if (entry.type !== 'account') throw new Error('the RPC answered the account read with another kind of entry')
    const tx = input.build({ accountId: input.source, sequence: entry.value.seqNum.toString() })
    const sim = await server.simulateTransaction(tx)
    if (rpc.Api.isSimulationError(sim)) {
      const typed = contractErrorIn(sim.error)
      throw new DirectTxError(
        'refused',
        typed ? `The contract refused this call in simulation: ${typed.errorName}. Nothing was signed.` : `The network refused this call in simulation, so nothing was signed. ${sim.error.split('\n')[0].slice(0, 240)}`,
        typed ?? {},
      )
    }
    if (rpc.Api.isSimulationRestore(sim))
      throw new DirectTxError('restore_needed', 'Part of this state is archived on the ledger and has to be restored first. Nothing was signed.')
    const assembled = rpc.assembleTransaction(tx, sim).build()
    const maxTime = Number(assembled.timeBounds?.maxTime ?? 0)
    return {
      xdr: assembled.toXDR(),
      hash: bytesToHex(assembled.hash()),
      networkPassphrase: input.networkPassphrase,
      feeStroops: assembled.fee,
      feeXlm: stroopsToXlm(assembled.fee),
      rpcUrl,
      validUntil: new Date(maxTime * 1000).toISOString(),
    }
  })
}

export type DirectTxResult = { outcome: 'settled' | 'pending'; hash: string; ledger?: number }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Broadcast what the signer returned and wait for a ledger. The signed envelope must hash to
 * the prepared one: a signer that changed the transaction is refused before anything is sent.
 * SUCCESS is settled; FAILED is a failure that landed (the fee was charged); a transaction
 * with no ledger after the wait is pending, never failed, because it may still land.
 */
export async function submitVaultTx(input: {
  rpcUrls: readonly string[]
  prepared: PreparedDirectTx
  signedXdr: string
  waitMs?: number
}): Promise<DirectTxResult> {
  const { prepared } = input
  let signed: Transaction
  try {
    signed = TransactionBuilder.fromXDR(input.signedXdr, prepared.networkPassphrase) as Transaction
  } catch {
    throw new DirectTxError('failed', 'The wallet returned something that is not a transaction for this network. Nothing was sent.')
  }
  const hashHex = bytesToHex(signed.hash())
  if (hashHex !== prepared.hash)
    throw new DirectTxError('failed', 'The wallet signed a different transaction than the one shown, so it was not sent.')
  if (signed.signatures.length === 0) throw new DirectTxError('failed', 'The wallet returned the transaction without a signature. Nothing was sent.')

  const urls = [prepared.rpcUrl, ...input.rpcUrls.filter((u) => u !== prepared.rpcUrl)]
  let sent: Awaited<ReturnType<rpc.Server['sendTransaction']>>
  try {
    sent = await withRpc(urls, (server) => server.sendTransaction(signed))
  } catch (e) {
    // The envelope is signed, and a request whose answer was lost may still have reached
    // the network. Saying "nothing was sent" here could make someone sign the same
    // withdrawal twice, so it is reported as pending with its hash, which the receipt
    // keeps checking until the envelope's time bound has passed.
    if (e instanceof DirectTxError && e.code === 'unreachable') return { outcome: 'pending', hash: hashHex }
    throw e
  }
  if (sent.status === 'ERROR') {
    const resultCode = sent.errorResult?.result.type
    throw new DirectTxError('not_accepted', `The network did not accept the transaction${resultCode ? ` (${resultCode})` : ''}. Nothing moved.`, { hash: hashHex, resultCode })
  }
  if (sent.status === 'TRY_AGAIN_LATER')
    throw new DirectTxError('not_accepted', 'The network is busy and did not take the transaction. Nothing moved. Try again in a moment.', { hash: hashHex })

  const until = Date.now() + (input.waitMs ?? 45_000)
  while (Date.now() < until) {
    await sleep(1500)
    try {
      const got = await withRpc(urls, (server) => server.getTransaction(hashHex))
      if (got.status === 'SUCCESS') return { outcome: 'settled', hash: hashHex, ledger: got.ledger }
      if (got.status === 'FAILED') {
        throw new DirectTxError('failed', 'The transaction made a ledger and FAILED there. The fee was charged and nothing in the vault moved.', {
          hash: hashHex,
          landed: true,
        })
      }
    } catch (e) {
      if (e instanceof DirectTxError && e.code !== 'unreachable') throw e
    }
  }
  return { outcome: 'pending', hash: hashHex }
}

// ── reads, by simulation, for when no backend answers ──────────────────────────────

/** A throwaway source for a read-only simulation: any well-formed account id will do. */
const READ_SOURCE = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF'

/** Simulate one view of the vault and return its native value. */
export async function readVaultView(input: { rpcUrls: readonly string[]; networkPassphrase: string; contract: string; method: string; args?: xdr.ScVal[] }): Promise<unknown> {
  return withRpc(input.rpcUrls, async (server) => {
    const tx = new TransactionBuilder(new Account(READ_SOURCE, '0'), { fee: BASE_FEE_STROOPS, networkPassphrase: input.networkPassphrase })
      .addOperation(new Contract(input.contract).call(input.method, ...(input.args ?? [])))
      .setTimeout(30)
      .build()
    const sim = await server.simulateTransaction(tx)
    if (rpc.Api.isSimulationError(sim)) throw new DirectTxError('refused', `The contract did not answer ${input.method}().`)
    const retval = (sim as rpc.Api.SimulateTransactionSuccessResponse).result?.retval
    if (!retval) throw new DirectTxError('refused', `The contract returned nothing for ${input.method}().`)
    return scValToNative(retval)
  })
}

/** The vault's owner, read from the ledger by simulation: the fact every owner control rests on. */
export async function readVaultOwner(input: { rpcUrls: readonly string[]; networkPassphrase: string; contract: string }): Promise<string> {
  return String(await readVaultView({ ...input, method: 'owner' }))
}

/** Whether the code entry behind a wasm hash is live on the network right now. */
export async function wasmIsLive(input: { rpcUrls: readonly string[]; wasmHash: string }): Promise<{ live: boolean; liveUntilLedger: number | null; latestLedger: number }> {
  return withRpc(input.rpcUrls, async (server) => {
    const key = xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: hexToBytes(input.wasmHash) }))
    const got = await server.getLedgerEntries(key)
    const entry = got.entries[0]
    const liveUntilLedger = entry?.liveUntilLedgerSeq ?? null
    return { live: Boolean(entry) && (liveUntilLedger === null || liveUntilLedger >= got.latestLedger), liveUntilLedger, latestLedger: got.latestLedger }
  })
}

// -- adding money: one transfer of the network's USDC into a vault, signed by the sender --

/**
 * The most one deposit made from this page may carry on a real-money network, in token
 * units. A test network has no ceiling. It is a limit of this page and not of the ledger:
 * the token contract lets any account send any amount to a vault.
 */
export const REAL_MONEY_DEPOSIT_CEILING = '1'

/** The ceiling for one deposit on a network, in token units, or null where there is none. */
export function depositCeiling(build: StellarVaultBuild): string | null {
  return build.realMoney ? REAL_MONEY_DEPOSIT_CEILING : null
}

/**
 * What the ledger says an account holds of a token. An account with no trustline is a real
 * answer with its own state: it is not a failed read, and it is not shown as a number.
 */
export type TokenBalance = { state: 'read'; raw: bigint } | { state: 'no_trustline' }

export type DepositRefusalCode =
  | 'no_token'
  | 'bad_vault'
  | 'bad_depositor'
  | 'bad_amount'
  | 'zero_amount'
  | 'over_ceiling'
  | 'wallet_network_unknown'
  | 'wrong_network'
  | 'balance_unread'
  | 'no_trustline'
  | 'insufficient_balance'

export type DepositInput = {
  /** The row of the generated build table for the network the vault is on. */
  build: StellarVaultBuild
  /** The vault contract the money goes to. */
  vault: string
  /** The connected account: the sender, the transaction source and the fee payer. */
  depositor: string
  /** The vault's owner, when it is known. It refuses nothing; it only tells a stranger apart. */
  owner?: string | null
  /** Token units as typed, e.g. "0.05". */
  amount: string
  /** The network the wallet reported (CAIP-2, or whatever it named); null when it reported none. */
  walletNetwork: string | null
  /** The sender's balance as read from the ledger; null when that read failed. */
  balance: TokenBalance | null
}

export type DepositPlan = {
  network: string
  networkPassphrase: string
  realMoney: boolean
  token: { symbol: string; address: string; decimals: number }
  vault: string
  depositor: string
  amountRaw: bigint
  /** The amount as the decimal a person reads. */
  amount: string
  /** False when the vault's owner is known and is someone else; null when it is not known. */
  depositorIsOwner: boolean | null
}

export type DepositRefusal = { ok: false; code: DepositRefusalCode; reason: string }

export type DepositPlanResult = { ok: true; plan: DepositPlan } | DepositRefusal

type DepositToken = { symbol: string; address: string; decimals: number }

/** The one sentence that states the real-money ceiling, for the form and the refusal alike. */
export function depositCeilingSentence(build: StellarVaultBuild): string | null {
  const ceiling = depositCeiling(build)
  return ceiling === null ? null : `On mainnet this page adds at most ${ceiling} ${build.token?.symbol ?? 'USDC'} in one deposit.`
}

/** The amount in base units, or why it cannot be sent: not a plain decimal, not above zero, above the ceiling. */
function depositAmount(build: StellarVaultBuild, token: DepositToken, text: string): { ok: true; raw: bigint } | DepositRefusal {
  const typed = text.trim()
  const raw = parseUnits(typed, token.decimals)
  if (raw === null) {
    if (/^-\d+(\.\d+)?$/.test(typed)) return { ok: false, code: 'zero_amount', reason: 'The amount must be above zero.' }
    return { ok: false, code: 'bad_amount', reason: `Enter the amount as a plain number with at most ${token.decimals} decimal places, for example 0.05.` }
  }
  if (raw <= 0n) return { ok: false, code: 'zero_amount', reason: 'The amount must be above zero.' }
  const ceiling = depositCeiling(build)
  if (ceiling !== null) {
    const max = parseUnits(ceiling, token.decimals)
    if (max === null) return { ok: false, code: 'over_ceiling', reason: 'The deposit limit recorded for this network cannot be read, so nothing was built.' }
    if (raw > max) return { ok: false, code: 'over_ceiling', reason: depositCeilingSentence(build) ?? 'That is above what this page adds in one deposit.' }
  }
  return { ok: true, raw }
}

/** Why what the sender holds does not cover the amount, or null when it does. An unread balance never covers anything. */
function depositBalanceProblem(token: DepositToken, balance: TokenBalance | null, amountRaw: bigint): DepositRefusal | null {
  if (balance === null)
    return { ok: false, code: 'balance_unread', reason: `The ${token.symbol} balance of the sending account could not be read from the ledger, so nothing was built. Read it again first.` }
  if (balance.state === 'no_trustline')
    return { ok: false, code: 'no_trustline', reason: `The sending account has no ${token.symbol} trustline on this network, so it holds no ${token.symbol} to add.` }
  if (balance.raw < amountRaw)
    return {
      ok: false,
      code: 'insufficient_balance',
      reason: `The sending account holds ${formatUnits(balance.raw, token.decimals)} ${token.symbol}, which is less than the ${formatUnits(amountRaw, token.decimals)} ${token.symbol} entered.`,
    }
  return null
}

/**
 * What is wrong with the amount in the field, for a form to say while a person types: the
 * same amount and balance checks the plan runs, and nothing about the wallet. Pass
 * `balance: undefined` while the balance has not been read yet; the balance is then not
 * judged here, and the plan still refuses a deposit whose balance it cannot read.
 */
export function depositFieldProblem(input: { build: StellarVaultBuild; amount: string; balance: TokenBalance | null | undefined }): DepositRefusal | null {
  const { build } = input
  if (!build.token || !isContractId(build.token.address)) return { ok: false, code: 'no_token', reason: 'No USDC contract is recorded for this network, so nothing can be added here.' }
  const amount = depositAmount(build, build.token, input.amount)
  if (!amount.ok) return amount
  return input.balance === undefined ? null : depositBalanceProblem(build.token, input.balance, amount.raw)
}

/**
 * Everything that must hold before a deposit is built, checked in the order a person can fix
 * it: the amount first, then the wallet, then what the sender holds. Anyone may add money to
 * a vault, so the sender is never required to be the owner. A balance that could not be read
 * refuses the deposit: an unread balance is not a zero and not a yes.
 */
export function planDeposit(input: DepositInput): DepositPlanResult {
  const { build } = input
  const refuse = (code: DepositRefusalCode, reason: string): DepositPlanResult => ({ ok: false, code, reason })

  if (!build.token || !isContractId(build.token.address)) return refuse('no_token', 'No USDC contract is recorded for this network, so nothing can be added here.')
  const token = build.token
  const vault = input.vault.trim()
  if (!isContractId(vault)) return refuse('bad_vault', 'The vault must be a contract id (C...).')
  const depositor = input.depositor.trim()
  if (!isAccountId(depositor)) return refuse('bad_depositor', 'The sending account must be a Stellar account (G...).')

  const amount = depositAmount(build, token, input.amount)
  if (!amount.ok) return amount
  const amountRaw = amount.raw

  if (input.walletNetwork === null) return refuse('wallet_network_unknown', 'The wallet does not report which network it is on, so nothing was built.')
  if (input.walletNetwork !== build.caip2)
    return refuse('wrong_network', `The wallet is not on this vault's network (Stellar ${build.realMoney ? 'mainnet' : 'testnet'}). Switch the wallet's network, then try again.`)

  const short = depositBalanceProblem(token, input.balance, amountRaw)
  if (short) return short

  const owner = input.owner?.trim() || null
  return {
    ok: true,
    plan: {
      network: build.caip2,
      networkPassphrase: build.networkPassphrase,
      realMoney: build.realMoney,
      token,
      vault,
      depositor,
      amountRaw,
      amount: formatUnits(amountRaw, token.decimals),
      depositorIsOwner: owner === null ? null : owner === depositor,
    },
  }
}

/** The token's transfer arguments, in its own order: from, to, amount. */
export function depositArgs(plan: DepositPlan): xdr.ScVal[] {
  return [addr(plan.depositor), addr(plan.vault), i128(plan.amountRaw)]
}

/**
 * The unsimulated deposit: one call of transfer(from, to, amount) on the network's USDC
 * contract, with the sender as the transaction source. The source is the `from` address, so
 * the sender's signature on the envelope is the authorization the token asks for. A source
 * that is not the plan's sender is refused, and so is an amount above the real-money ceiling
 * even when the plan object was built by hand.
 */
export function buildDepositTx(plan: DepositPlan, source: SourceAccount): Transaction {
  if (source.accountId !== plan.depositor) throw new Error('The deposit must be sourced by the sending account itself.')
  if (!isContractId(plan.vault)) throw new Error('The vault must be a contract id (C...).')
  if (plan.amountRaw <= 0n) throw new Error('The amount must be above zero.')
  if (plan.realMoney) {
    const max = parseUnits(REAL_MONEY_DEPOSIT_CEILING, plan.token.decimals)
    if (max === null || plan.amountRaw > max) throw new Error(`On mainnet this page adds at most ${REAL_MONEY_DEPOSIT_CEILING} ${plan.token.symbol} in one deposit.`)
  }
  return new TransactionBuilder(new Account(source.accountId, source.sequence), {
    fee: inclusionFeeFor(plan.networkPassphrase),
    networkPassphrase: plan.networkPassphrase,
  })
    .addOperation(new Contract(plan.token.address).call('transfer', ...depositArgs(plan)))
    .setTimeout(TX_TIMEOUT_SECONDS)
    .build()
}

/**
 * The token contract's own typed errors a transfer can meet, by number. They are the Stellar
 * Asset Contract's numbers, not the vault's: 10 there is a balance too low, while 10 in
 * VAULT_ERROR_NAMES is something else. Both were read back from testnet on 2026-12-24.
 */
export const TOKEN_ERROR_NAMES: Record<number, string> = {
  10: 'BalanceError',
  13: 'TrustlineMissingError',
}

/** One sentence for a transfer the token contract refused in simulation. */
export function tokenRefusalReason(errorCode: number, symbol: string): string {
  if (errorCode === 10) return `The ${symbol} contract refused this transfer in simulation: the sending account does not hold that much ${symbol}. Nothing was signed.`
  if (errorCode === 13) return `The ${symbol} contract refused this transfer in simulation: the sending account has no ${symbol} trustline. Nothing was signed.`
  return `The ${symbol} contract refused this transfer in simulation (token error ${errorCode}). Nothing was signed.`
}

/**
 * prepareVaultTx for a deposit: load the sender's account, simulate the transfer, assemble
 * the envelope the wallet will be shown. A typed refusal here comes from the TOKEN contract,
 * so it is named from the token's errors and never from the vault's table.
 */
export async function prepareDepositTx(input: { rpcUrls: readonly string[]; plan: DepositPlan }): Promise<PreparedDirectTx> {
  const { plan } = input
  try {
    return await prepareVaultTx({
      rpcUrls: input.rpcUrls,
      networkPassphrase: plan.networkPassphrase,
      source: plan.depositor,
      build: (source) => buildDepositTx(plan, source),
    })
  } catch (e) {
    if (e instanceof DirectTxError && e.code === 'refused' && typeof e.errorCode === 'number')
      throw new DirectTxError('refused', tokenRefusalReason(e.errorCode, plan.token.symbol), {
        errorCode: e.errorCode,
        errorName: TOKEN_ERROR_NAMES[e.errorCode] ?? `token error ${e.errorCode}`,
      })
    throw e
  }
}

/**
 * An account's balance of a token, read from the ledger by simulating the token's balance()
 * view. The Stellar Asset Contract answers its error 13 for an account with no trustline,
 * which is returned as that state. Anything else that is not a number is thrown, so a read
 * that failed is never shown as zero.
 */
export async function readTokenBalance(input: { rpcUrls: readonly string[]; networkPassphrase: string; token: string; account: string }): Promise<TokenBalance> {
  return withRpc(input.rpcUrls, async (server) => {
    const tx = new TransactionBuilder(new Account(READ_SOURCE, '0'), { fee: BASE_FEE_STROOPS, networkPassphrase: input.networkPassphrase })
      .addOperation(new Contract(input.token).call('balance', addr(input.account)))
      .setTimeout(30)
      .build()
    const sim = await server.simulateTransaction(tx)
    if (rpc.Api.isSimulationError(sim)) {
      if (contractErrorIn(sim.error)?.errorCode === 13) return { state: 'no_trustline' }
      throw new DirectTxError('refused', 'The token contract did not answer balance().')
    }
    const retval = (sim as rpc.Api.SimulateTransactionSuccessResponse).result?.retval
    if (!retval) throw new DirectTxError('refused', 'The token contract returned nothing for balance().')
    const value: unknown = scValToNative(retval)
    if (typeof value !== 'bigint' || value < 0n) throw new DirectTxError('refused', 'The token contract returned something that is not a balance.')
    return { state: 'read', raw: value }
  })
}
