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
 *  RETIRED_FOR_NEW_VAULTS in mcp/src/stellar-vault.ts; a test holds the two together. */
export const RETIRED_VAULT_VERSIONS: readonly string[] = ['v0.1.0']

/** The classic base fee offered per operation, in stroops. The resource fee the simulation
 *  quotes is added on top by the assembly step, and the total is what the wallet shows. */
export const BASE_FEE_STROOPS = '100'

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
    fee: BASE_FEE_STROOPS,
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
    fee: BASE_FEE_STROOPS,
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
