/**
 * Owner-signed writes to a Stellar (Soroban) policy vault.
 *
 * Three steps, always in this order: the backend PREPARES the exact call and simulates it,
 * the owner's wallet SIGNS the envelope, the backend SUBMITS it and reads the receipt back.
 * The owner's account is the transaction's source, so it pays the fee and its signature on
 * the whole envelope is the authorization: there is no separate auth entry, and nothing the
 * backend holds can produce one. Nothing is reported as settled without a transaction hash
 * from a ledger.
 *
 * Prepare and sign are separate calls on purpose. A withdrawal shows a review screen
 * between them (amount, destination, the fee the prepare quoted), and only the Confirm on
 * that screen asks the wallet for a signature.
 *
 * Every failure is an OwnerActionError carrying a typed VaultFailure, so a screen can pick
 * a specific message and a next step for it instead of printing whatever text came back.
 * A wallet's own message is never swallowed: kits reject with plain { code, message }
 * objects rather than Errors, so the message is read off whatever was thrown.
 *
 * Two things were added for mainnet (SOW 3). First, a DIRECT path: when our backend does not
 * answer, the same call is built in this browser, simulated against a public RPC from the
 * registry list, signed by the same wallet and sent straight to that RPC, so a freeze never
 * depends on our server being up. Creating a vault always takes that path. Second, the
 * real-money gates: nothing is signed on mainnet before the owner has ticked the disclosure
 * (mainnet-ack.ts), and a policy set from here on mainnet stays inside the coded limits.
 */
import { apiFetch, readJson } from '../api'
import { authHeaders } from '../../store/auth'
import { getSigner } from '../../store/wallets'
import { shortAddress } from '../wallet/types'
import { readWalletNetwork, signStellarTransaction, stellarNetworkLabel, stellarPassphraseFor } from './kit'
import { mainnetAcknowledged } from './mainnet-ack'
import { isRealMoney, loadVaultTx, rpcHost, rpcUrlsFor, vaultBuildFor } from './vault-direct'
import type { OwnerCall, PreparedDirectTx } from './vault-tx'

/** The vault entry points an owner can call from the console. */
export type StellarVaultAction =
  | 'set_policy'
  | 'set_frozen'
  | 'set_allowed'
  | 'set_session_key_expiry'
  | 'withdraw'
  | 'owner_pay'

export type StellarVaultArgs = {
  dailyCapUsd?: number
  autoApproveUsd?: number
  allowlistEnabled?: boolean
  frozen?: boolean
  payee?: string
  allowed?: boolean
  expiryUnix?: number
  to?: string
  amountUsd?: number
}

/** Where the flow is, so a button can say it out loud instead of just spinning. */
export type OwnerActionStep = 'preparing' | 'signing' | 'submitting'

export type OwnerActionInput = {
  /** CAIP-2, e.g. 'stellar:testnet'. */
  network: string
  /** The vault contract id. */
  contract: string
  /** The owner account the wallet must be showing (G...). */
  source: string
  action: StellarVaultAction
  args?: StellarVaultArgs
  onStep?: (step: OwnerActionStep) => void
  /**
   * 'direct' builds the call in this browser and sends it to a public RPC without asking
   * our backend at all. Left unset, the backend is asked first and the direct path is the
   * fallback when it does not answer.
   */
  transport?: 'direct'
}

export type OwnerActionResult = {
  outcome: 'settled' | 'pending'
  txHash?: string
  ledger?: number
  explorerUrl?: string
  /** What the backend said it was signing, worth showing next to the receipt. */
  summary?: string
  /** Set for 'pending': submitted, no ledger yet. */
  reason?: string
  /** The network the transaction went to, CAIP-2. */
  network?: string
  /** How it was sent: through our backend, or straight to a public RPC from this browser. */
  via?: 'backend' | 'direct'
}

/**
 * Every way an owner action can stop, by name. The backend's codes (from the prepare and
 * submit endpoints) and the ones only the browser can see (no wallet, a rejected prompt, a
 * wallet that will not say which network it is on) share one list so one component can
 * explain all of them.
 */
export type FailureCode =
  | 'no_wallet'
  | 'no_signer'
  | 'wallet_network_unknown'
  | 'wrong_network'
  | 'not_owner'
  | 'not_your_wallet'
  | 'no_session'
  | 'rejected'
  | 'insufficient_xlm'
  | 'no_trustline'
  | 'refused'
  | 'restore_needed'
  | 'pending'
  | 'not_accepted'
  | 'failed'
  | 'bad_request'
  | 'unknown_vault'
  | 'unreachable'
  | 'wallet_error'
  | 'mainnet_ack_needed'
  | 'over_limit'
  | 'deploy_closed'
  | 'rpc_unreachable'

export type VaultFailure = {
  code: FailureCode
  /** The most specific sentence available: the backend's reason, or one of ours. */
  message: string
  /** refused: the contract's typed error, by name and number. */
  errorName?: string
  errorCode?: number
  /** insufficient_xlm: what the source account has free, and what the call needs. */
  availableXlm?: string
  neededXlm?: string
  /** no_trustline: who lacks the trustline, and for which asset (CODE:ISSUER). */
  destination?: string
  asset?: string
  /** failed: the network's result code, e.g. txBadSeq. */
  resultCode?: string
  /** pending / not_accepted, and refused / failed when it landed: the transaction hash. */
  hash?: string
  /** refused / failed: true when the transaction made a ledger, so its fee was charged. */
  landed?: boolean
  /** The backend's explorer link for `hash`, when it sent one. */
  explorerUrl?: string
  /** wrong_network: what the wallet said and what the vault needs. */
  walletNetwork?: string | null
  targetNetwork?: string
  /** not_owner: who owns it and who is connected. */
  owner?: string
  connected?: string
}

export class OwnerActionError extends Error {
  failure: VaultFailure
  constructor(failure: VaultFailure) {
    super(failure.message)
    this.name = 'OwnerActionError'
    this.failure = failure
  }
}

/** The failure inside anything a flow threw. */
export function failureOf(e: unknown): VaultFailure {
  if (e instanceof OwnerActionError) return e.failure
  if (isWalletRejection(e))
    return { code: 'rejected', message: walletErrorMessage(e) || 'The request was rejected in the wallet.' }
  return { code: 'wallet_error', message: walletErrorMessage(e) || 'That did not go through.' }
}

/**
 * One sentence from whatever a wallet threw. Wallet kits reject with plain objects
 * ({ code, message }), not Error instances, so the message is read from either.
 */
export function walletErrorMessage(e: unknown): string {
  if (e instanceof Error) return e.message
  if (typeof e === 'string') return e
  if (e && typeof e === 'object' && 'message' in e && typeof (e as { message: unknown }).message === 'string')
    return (e as { message: string }).message
  return ''
}

/**
 * Whether a wallet error is the person saying no. Freighter rejects with code -4 and
 * "The user rejected this request."; other kit modules use their own words, so the
 * message is matched as well.
 */
export function isWalletRejection(e: unknown): boolean {
  if (e && typeof e === 'object' && 'code' in e && (e as { code: unknown }).code === -4) return true
  return /reject|declin|denied|cancel|dismiss/i.test(walletErrorMessage(e))
}

type PrepareOk = {
  ok: true
  xdr: string
  networkPassphrase?: string
  network?: string
  caip2?: string
  contract?: string
  action?: string
  /** The source account the backend built the envelope for. */
  source?: string
  summary?: string
  /** Null in the ordinary case: an owner who is the transaction source signs with source-account
   *  credentials, so there is no separate signature-expiry ledger. `validUntil` governs. */
  expiresAtLedger?: number | null
  validUntil?: string
  feeStroops?: string | number
  feeXlm?: string
  restoreNeeded?: boolean
  note?: string
}

/** Any non-2xx body from prepare or submit. Old and new field names are both read, so a
 *  backend one deploy behind still produces a specific message. */
type FailBody = {
  ok?: boolean
  code?: string
  /** The gate's finer reason under a public code, e.g. not_your_wallet under not_owner. */
  reasonCode?: string
  landed?: boolean
  explorerUrl?: string
  reason?: string
  error?: string
  errorName?: string
  errorCode?: number
  contractErrorName?: string
  contractErrorCode?: number
  availableXlm?: string
  neededXlm?: string
  destination?: string
  asset?: string
  resultCode?: string
  hash?: string
  txHash?: string
  outcome?: string
  status?: string
}

type SubmitBody = FailBody & {
  outcome?: 'settled' | 'pending' | 'refused' | 'failed' | 'prepared'
  status?: string
  txHash?: string
  hash?: string
  ledger?: number
  explorerUrl?: string
}

const KNOWN_CODES: ReadonlySet<string> = new Set<FailureCode>([
  'bad_request',
  'unknown_vault',
  'not_owner',
  'wrong_network',
  'insufficient_xlm',
  'no_trustline',
  'refused',
  'restore_needed',
  'pending',
  'not_accepted',
  'failed',
])

/** A backend refusal as a typed failure. */
function failureFromBody(status: number, body: FailBody, network: string): VaultFailure {
  const reason = body.reason || body.error || ''
  // 401 is no session at all; a 403 with no code of ours is the gate in http.ts refusing a
  // guest (browse-only) session. Both are fixed the same way: sign in with the wallet.
  if (status === 401 || (status === 403 && !body.code))
    return { code: 'no_session', message: 'Owner actions are prepared by our backend, and it needs a signed-in session for this wallet first.' }
  // The backend files this under not_owner, but the connected account may well BE the owner:
  // what is missing is proof, in this session, that the wallet is yours. The fix is to sign
  // in with it or link it, not to pick another account.
  if (body.reasonCode === 'not_your_wallet')
    return {
      code: 'not_your_wallet',
      message: reason || 'This session has not proven control of that wallet, so the backend will not prepare or relay a call from it.',
    }
  const raw = body.code ?? (body.outcome === 'refused' ? 'refused' : body.outcome === 'failed' ? 'failed' : undefined)
  const code: FailureCode = raw && KNOWN_CODES.has(raw) ? (raw as FailureCode) : status >= 500 ? 'unreachable' : 'failed'
  const f: VaultFailure = { code, message: reason || defaultMessage(code, status) }
  const errorName = body.errorName ?? body.contractErrorName
  const errorCode = body.errorCode ?? body.contractErrorCode
  if (errorName) f.errorName = errorName
  if (typeof errorCode === 'number') f.errorCode = errorCode
  if (body.availableXlm) f.availableXlm = body.availableXlm
  if (body.neededXlm) f.neededXlm = body.neededXlm
  if (body.destination) f.destination = body.destination
  if (body.asset) f.asset = body.asset
  if (body.resultCode) f.resultCode = body.resultCode
  const hash = body.hash ?? body.txHash
  if (hash) f.hash = hash
  if (body.landed === true) f.landed = true
  if (body.explorerUrl) f.explorerUrl = body.explorerUrl
  if (code === 'wrong_network') f.targetNetwork = network
  return f
}

function defaultMessage(code: FailureCode, status: number): string {
  if (code === 'unreachable') return 'The backend is waking up or briefly unavailable (free tier).'
  return `The request was refused (HTTP ${status}).`
}

/** "0.0012345" XLM from stroops, trailing zeros trimmed. */
function stroopsToXlm(stroops: string | number | undefined): string | null {
  if (stroops === undefined || stroops === null || stroops === '') return null
  try {
    const n = BigInt(String(stroops))
    const whole = n / 10_000_000n
    const frac = (n % 10_000_000n).toString().padStart(7, '0').replace(/0+$/, '')
    return frac ? `${whole}.${frac}` : whole.toString()
  } catch {
    return null
  }
}

/**
 * Everything that must be true in the browser before a signature is asked for: a wallet
 * connected in this tab, showing the owner account, on the vault's network, and able to SAY
 * which network it is on. A wallet that cannot report its network is refused rather than
 * trusted, because the one mistake this must never make is a testnet envelope signed on
 * pubnet or the reverse.
 */
async function walletPreflight(input: { network: string; source: string }) {
  const signer = getSigner('stellar')
  if (!signer)
    throw new OwnerActionError({
      code: 'no_signer',
      message: 'No Stellar wallet is connected in this tab.',
    })
  if (signer.address !== input.source)
    throw new OwnerActionError({
      code: 'not_owner',
      message: `This vault's owner is ${shortAddress(input.source)} and the wallet connected here is ${shortAddress(signer.address)}.`,
      owner: input.source,
      connected: signer.address,
    })
  const reading = await readWalletNetwork()
  if (!reading.reported)
    throw new OwnerActionError({
      code: 'wallet_network_unknown',
      message:
        `This wallet does not report which network it is on, so we cannot confirm it is on ${stellarNetworkLabel(input.network)}. Use Freighter, or a wallet that reports its network.`,
    })
  if (reading.network !== input.network)
    throw new OwnerActionError({
      code: 'wrong_network',
      message: `${signer.walletName || 'Your wallet'} is on ${reading.network ? stellarNetworkLabel(reading.network) : 'a network that is neither testnet nor pubnet'}; this vault is on ${stellarNetworkLabel(input.network)}.`,
      walletNetwork: reading.network,
      targetNetwork: input.network,
    })
  // Real money: the disclosure has to be ticked in this page session before any signature.
  // Checked here, in the one function every signing path runs, and not only on a screen.
  if (isRealMoney(input.network) && !mainnetAcknowledged())
    throw new OwnerActionError({
      code: 'mainnet_ack_needed',
      message: 'This is Stellar mainnet and real money. Read the four points above the controls and tick the box first. Nothing was signed.',
      targetNetwork: input.network,
    })
  return signer
}

/** A direct-RPC step that stopped, as the same typed failure the backend path produces. */
function directFailure(e: unknown, network: string): VaultFailure {
  if (e instanceof OwnerActionError) return e.failure
  const d = e as { name?: string; code?: string; message?: string; errorName?: string; errorCode?: number; hash?: string; landed?: boolean; resultCode?: string }
  if (!d || d.name !== 'DirectTxError') return failureOf(e)
  const code: FailureCode = d.code === 'unreachable' ? 'rpc_unreachable' : ((d.code ?? 'failed') as FailureCode)
  const f: VaultFailure = { code, message: d.message ?? 'That did not go through.', targetNetwork: network }
  if (d.errorName) f.errorName = d.errorName
  if (typeof d.errorCode === 'number') f.errorCode = d.errorCode
  if (d.hash) f.hash = d.hash
  if (d.landed) f.landed = true
  if (d.resultCode) f.resultCode = d.resultCode
  return f
}

/** A number the console holds as a plain decimal string, never in exponent form. */
function plainDecimal(n: number | undefined, decimals: number): string | null {
  if (n === undefined || !Number.isFinite(n) || n < 0) return null
  const s = String(n)
  return /e/i.test(s) ? n.toFixed(decimals) : s
}

/** One sentence for a direct call, restated next to the receipt. */
function directSummary(action: StellarVaultAction, rpcUrl: string): string {
  return `${action} built in this browser and sent straight to a public Stellar RPC (${rpcHost(rpcUrl)}). Our backend was not in the path`
}

/**
 * The coded limits on a real-money network: a policy set from this console on mainnet stays
 * at or under the same dust policy a vault created here starts with. A test network has none.
 */
async function assertPolicyWithinLimits(input: OwnerActionInput): Promise<void> {
  if (input.action !== 'set_policy' || !isRealMoney(input.network)) return
  const build = vaultBuildFor(input.network)
  if (!build?.token) throw new OwnerActionError({ code: 'bad_request', message: 'No limits are recorded for this network, so no policy is built here.' })
  const { limitProblem, parseUnits } = await loadVaultTx()
  const cap = parseUnits(plainDecimal(input.args?.dailyCapUsd, build.token.decimals) ?? '', build.token.decimals)
  const pay = parseUnits(plainDecimal(input.args?.autoApproveUsd, build.token.decimals) ?? '', build.token.decimals)
  if (cap === null || pay === null) throw new OwnerActionError({ code: 'bad_request', message: 'Enter both limits as plain numbers.' })
  const over = limitProblem(build, cap, pay)
  if (over) throw new OwnerActionError({ code: 'over_limit', message: `${over} Nothing was signed.` })
}

/** The console's arguments as the contract's own call, scaled by the vault's stored decimals. */
async function directCall(input: OwnerActionInput, decimals: number): Promise<OwnerCall> {
  const { parseUnits } = await loadVaultTx()
  const a = input.args ?? {}
  const bad = (message: string) => new OwnerActionError({ code: 'bad_request', message })
  const units = (n: number | undefined, what: string): bigint => {
    const raw = parseUnits(plainDecimal(n, decimals) ?? '', decimals)
    if (raw === null) throw bad(`Enter ${what} as a plain number with at most ${decimals} decimal places.`)
    return raw
  }
  switch (input.action) {
    case 'set_frozen':
      if (typeof a.frozen !== 'boolean') throw bad('Say whether to freeze or unfreeze.')
      return { method: 'set_frozen', frozen: a.frozen }
    case 'set_allowed':
      if (!a.payee || typeof a.allowed !== 'boolean') throw bad('Name the payee and whether it is allowed.')
      return { method: 'set_allowed', payee: a.payee.trim(), allowed: a.allowed }
    case 'set_policy':
      if (typeof a.allowlistEnabled !== 'boolean') throw bad('Say whether the allowlist is enforced.')
      return { method: 'set_policy', dailyCapRaw: units(a.dailyCapUsd, 'the daily cap'), perPaymentRaw: units(a.autoApproveUsd, 'the per-payment limit'), allowlistEnabled: a.allowlistEnabled }
    case 'withdraw':
    case 'owner_pay':
      if (!a.to) throw bad('Name the destination.')
      return { method: input.action, to: a.to.trim(), amountRaw: units(a.amountUsd, 'the amount') }
    case 'set_session_key_expiry':
      if (typeof a.expiryUnix !== 'number') throw bad('Give the expiry as UNIX seconds.')
      return { method: 'set_session_key_expiry', expiryUnix: a.expiryUnix }
  }
}

/**
 * Step one without our backend: read the vault's owner and decimals from the ledger, build
 * the call here, simulate it on a public RPC. The owner read is the gate: a connected
 * account that the ledger does not name as owner gets no envelope to sign.
 */
async function prepareOwnerActionDirect(input: OwnerActionInput): Promise<PreparedOwnerAction> {
  const build = vaultBuildFor(input.network)
  if (!build) throw new OwnerActionError({ code: 'bad_request', message: 'That is not a Stellar network this console knows.' })
  const rpcUrls = rpcUrlsFor(build)
  try {
    const tx = await loadVaultTx()
    const at = { rpcUrls, networkPassphrase: build.networkPassphrase, contract: input.contract }
    const owner = await tx.readVaultOwner(at)
    if (owner !== input.source)
      throw new OwnerActionError({
        code: 'not_owner',
        message: `The ledger names ${shortAddress(owner)} as this vault's owner, and the wallet connected here is ${shortAddress(input.source)}.`,
        owner,
        connected: input.source,
      })
    const decimals = Number(await tx.readVaultView({ ...at, method: 'decimals' }))
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18)
      throw new OwnerActionError({ code: 'failed', message: 'The vault reported decimals no amount can be scaled by, so nothing was built.' })
    const call = await directCall(input, decimals)
    const prepared = await tx.prepareVaultTx({
      rpcUrls,
      networkPassphrase: build.networkPassphrase,
      source: input.source,
      build: (source) => tx.buildOwnerCallTx({ networkPassphrase: build.networkPassphrase, contract: input.contract, source, call }),
    })
    return {
      input,
      xdr: prepared.xdr,
      networkPassphrase: prepared.networkPassphrase,
      summary: directSummary(input.action, prepared.rpcUrl),
      feeXlm: prepared.feeXlm,
      restoreNeeded: false,
      validUntil: prepared.validUntil,
      preparedAt: Date.now(),
      via: 'direct',
      direct: prepared,
    }
  } catch (e) {
    throw new OwnerActionError(directFailure(e, input.network))
  }
}

/** The wallet's signature on one envelope, with its refusals named. */
async function signWithWallet(signer: NonNullable<ReturnType<typeof getSigner>>, xdr: string, networkPassphrase: string): Promise<string> {
  try {
    return signer.signTransaction
      ? await signer.signTransaction(xdr, { networkPassphrase })
      : await signStellarTransaction(xdr, { networkPassphrase, address: signer.address })
  } catch (e) {
    if (isWalletRejection(e))
      throw new OwnerActionError({ code: 'rejected', message: walletErrorMessage(e) || 'The request was rejected in the wallet.' })
    throw new OwnerActionError({ code: 'wallet_error', message: walletErrorMessage(e) || 'The wallet returned no signature.' })
  }
}

/** Send a signed direct envelope to a public RPC and wait for its ledger. */
async function submitDirect(prepared: PreparedDirectTx, signedXdr: string, network: string, summary?: string): Promise<OwnerActionResult> {
  const build = vaultBuildFor(network)
  if (!build) throw new OwnerActionError({ code: 'bad_request', message: 'That is not a Stellar network this console knows.' })
  try {
    const tx = await loadVaultTx()
    const r = await tx.submitVaultTx({ rpcUrls: rpcUrlsFor(build), prepared, signedXdr })
    return r.outcome === 'settled'
      ? { outcome: 'settled', txHash: r.hash, ledger: r.ledger, summary, network, via: 'direct' }
      : { outcome: 'pending', txHash: r.hash, summary, reason: 'Submitted, not in a ledger yet.', network, via: 'direct' }
  } catch (e) {
    throw new OwnerActionError(directFailure(e, network))
  }
}

/** A prepared, unsigned owner call, with what the review screen needs to restate. */
export type PreparedOwnerAction = {
  input: OwnerActionInput
  xdr: string
  networkPassphrase: string
  summary?: string
  /** The fee the source account will pay, in XLM; null when the backend did not say. */
  feeXlm: string | null
  /** True when the simulation found archived state, so the call carries a restore. */
  restoreNeeded: boolean
  /** When the envelope's time bound runs out, ISO. */
  validUntil?: string
  preparedAt: number
  /** Who built it: our backend, or this browser against a public RPC. */
  via?: 'backend' | 'direct'
  /** direct: what the signed envelope must still hash to, and where it is sent. */
  direct?: PreparedDirectTx
}

/**
 * Step one: check the wallet, then build and simulate the exact call. On a real-money network
 * the call is always built here, in the browser. On testnet the backend builds it, and when
 * the backend does not answer at all the same call is built here and simulated on a public
 * RPC instead, so an owner is never locked out of a freeze by our server being down.
 */
export async function prepareOwnerAction(input: OwnerActionInput): Promise<PreparedOwnerAction> {
  await walletPreflight(input)
  input.onStep?.('preparing')
  await assertPolicyWithinLimits(input)
  if (input.transport === 'direct') return prepareOwnerActionDirect(input)
  // On a real-money network the owner signs only what this browser built: the call is made
  // here from the owner's own inputs, the ledger is asked who the owner is, and the envelope
  // is simulated on a public RPC. Our backend is not in the signing path there at all, so a
  // wrong or compromised server cannot hand the wallet a different call. On testnet the
  // backend builds first, as before.
  if (isRealMoney(input.network)) return prepareOwnerActionDirect(input)
  let pres: Response
  try {
    pres = await apiFetch('/api/stellar/vault/prepare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({
        network: input.network,
        contract: input.contract,
        source: input.source,
        action: input.action,
        args: input.args ?? {},
      }),
      timeoutMs: 60_000,
    })
  } catch {
    // Nothing was built and nothing was signed, so taking the other road is safe.
    return prepareOwnerActionDirect(input)
  }
  const prep = await readJson<PrepareOk | FailBody>(pres)
  // A gateway error with no verdict of ours in it is the backend being down, not a refusal.
  if (pres.status >= 502 && pres.status <= 504 && !(prep as FailBody).code) return prepareOwnerActionDirect(input)
  if (!pres.ok || (prep as PrepareOk).ok !== true) throw new OwnerActionError(failureFromBody(pres.status, prep as FailBody, input.network))
  const ready = prep as PrepareOk
  if (!ready.xdr) throw new OwnerActionError({ code: 'failed', message: 'The server prepared no transaction to sign.' })
  // What the backend says it built must be what was asked for. This checks the backend's own
  // account of the envelope, not the envelope's bytes: the wallet prompt is where the decoded
  // call itself is shown before anything is signed.
  const echoed: [string | undefined, string][] = [
    [ready.contract, input.contract],
    [ready.action, input.action],
    [ready.source, input.source],
  ]
  if (echoed.some(([got, want]) => got !== undefined && got !== want))
    throw new OwnerActionError({
      code: 'failed',
      message: 'The prepared transaction does not match what you asked for (contract, action or source), so nothing was sent to the wallet.',
    })
  const passphrase = ready.networkPassphrase ?? stellarPassphraseFor(input.network)
  if (!passphrase || passphrase !== stellarPassphraseFor(input.network))
    throw new OwnerActionError({
      code: 'wrong_network',
      message: `The prepared transaction is not for ${stellarNetworkLabel(input.network)}, so nothing was sent to the wallet.`,
      targetNetwork: input.network,
    })
  return {
    input,
    xdr: ready.xdr,
    networkPassphrase: passphrase,
    summary: ready.summary,
    feeXlm: ready.feeXlm ?? stroopsToXlm(ready.feeStroops),
    restoreNeeded: ready.restoreNeeded === true,
    validUntil: ready.validUntil,
    preparedAt: Date.now(),
    via: 'backend',
  }
}

/** True when a prepared envelope's time bound has passed or is about to. */
export function preparedExpired(p: PreparedOwnerAction, marginMs = 15_000): boolean {
  if (!p.validUntil) return false
  const t = Date.parse(p.validUntil)
  return Number.isFinite(t) && t - marginMs <= Date.now()
}

/**
 * Step two: the wallet signs the whole envelope, the backend broadcasts it. The wallet and
 * its network are checked again first, because a review screen can sit open while the
 * person switches accounts or networks in the extension.
 */
export async function signAndSubmit(
  prepared: PreparedOwnerAction,
  onStep?: (step: OwnerActionStep) => void,
): Promise<OwnerActionResult> {
  const { input } = prepared
  const signer = await walletPreflight(input)

  onStep?.('signing')
  const signed = await signWithWallet(signer, prepared.xdr, prepared.networkPassphrase)

  onStep?.('submitting')
  // An envelope built here goes where it was simulated: a public RPC, never our backend.
  if (prepared.via === 'direct' && prepared.direct) return submitDirect(prepared.direct, signed, input.network, prepared.summary)
  let sres: Response
  try {
    sres = await apiFetch('/api/stellar/vault/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ network: input.network, xdr: signed }),
      timeoutMs: 90_000,
    })
  } catch {
    // The request may or may not have reached the network. Saying "failed" here could
    // make someone sign a second payment for one that already landed.
    throw new OwnerActionError({
      code: 'unreachable',
      message: 'The submit request did not come back, so we cannot tell whether the transaction was broadcast. Read the vault again before you retry.',
    })
  }
  const out = await readJson<SubmitBody>(sres)
  const state = out.outcome ?? out.status
  const hash = out.txHash ?? out.hash

  if (sres.ok && state === 'settled')
    return { outcome: 'settled', txHash: hash, ledger: out.ledger, explorerUrl: out.explorerUrl, summary: prepared.summary, network: input.network, via: 'backend' }
  if (sres.status === 202 || state === 'pending' || out.code === 'pending')
    return {
      outcome: 'pending',
      txHash: hash,
      explorerUrl: out.explorerUrl,
      summary: prepared.summary,
      reason: 'Submitted, not in a ledger yet.',
      network: input.network,
      via: 'backend',
    }
  throw new OwnerActionError(failureFromBody(sres.status, out, input.network))
}

// -- creating a vault: always direct, the wallet's own account is source and fee payer --

export type DeployVaultInput = {
  /** CAIP-2. */
  network: string
  /** The connected wallet's account: owner, transaction source and fee payer. */
  owner: string
  /** The agent key the owner typed. */
  operator: string
  /** Token units as typed. */
  dailyCap: string
  perPayment: string
}

/** A simulated, unsigned deploy, with what the review restates before the wallet prompt. */
export type PreparedDeploy = {
  input: DeployVaultInput
  direct: PreparedDirectTx
  /** The address the vault will have, derived before anything is signed. */
  contract: string
  feeXlm: string
  wasmHash: string
  version: string
  tokenSymbol: string
  tokenAddress: string
}

/**
 * Build and simulate the transaction that creates a vault. Every refusal the plan can give
 * (a network with no current build, an agent key equal to the owner, a limit of 0 or one
 * above the mainnet limits) stops here, before the wallet is asked for anything.
 */
export async function prepareDeployVault(input: DeployVaultInput, onStep?: (step: OwnerActionStep) => void): Promise<PreparedDeploy> {
  const build = vaultBuildFor(input.network)
  if (!build) throw new OwnerActionError({ code: 'bad_request', message: 'That is not a Stellar network this console knows.' })
  if (!build.newVaultWasmHash)
    throw new OwnerActionError({ code: 'deploy_closed', message: build.newVaultClosedReason ?? 'New vaults are not open on this network.', targetNetwork: input.network })
  await walletPreflight({ network: input.network, source: input.owner })
  onStep?.('preparing')
  try {
    const tx = await loadVaultTx()
    const planned = tx.planDeploy({ build, owner: input.owner, operator: input.operator, dailyCap: input.dailyCap, perPayment: input.perPayment })
    if (!planned.ok)
      throw new OwnerActionError({
        code: planned.code === 'closed' || planned.code === 'retired_build' ? 'deploy_closed' : planned.code === 'over_limit' ? 'over_limit' : 'bad_request',
        message: planned.reason,
        targetNetwork: input.network,
      })
    const salt = tx.randomSalt()
    let contract = ''
    const direct = await tx.prepareVaultTx({
      rpcUrls: rpcUrlsFor(build),
      networkPassphrase: build.networkPassphrase,
      source: input.owner,
      build: (source) => {
        const built = tx.buildDeployTx(planned.plan, source, salt)
        contract = built.contractId
        return built.tx
      },
    })
    return {
      input,
      direct,
      contract,
      feeXlm: direct.feeXlm,
      wasmHash: planned.plan.wasmHash,
      version: planned.plan.version,
      tokenSymbol: planned.plan.token.symbol,
      tokenAddress: planned.plan.token.address,
    }
  } catch (e) {
    throw new OwnerActionError(directFailure(e, input.network))
  }
}

/** The wallet signs the deploy it was shown; a public RPC takes it; the ledger answers. */
export async function signAndSubmitDeploy(
  prepared: PreparedDeploy,
  onStep?: (step: OwnerActionStep) => void,
): Promise<OwnerActionResult & { contract: string }> {
  const { input } = prepared
  const signer = await walletPreflight({ network: input.network, source: input.owner })
  onStep?.('signing')
  const signed = await signWithWallet(signer, prepared.direct.xdr, prepared.direct.networkPassphrase)
  onStep?.('submitting')
  const summary = `Vault ${prepared.contract} created from build ${prepared.version}, sourced and paid by ${shortAddress(input.owner)}, sent straight to a public Stellar RPC (${rpcHost(prepared.direct.rpcUrl)})`
  const r = await submitDirect(prepared.direct, signed, input.network, summary)
  return { ...r, contract: prepared.contract }
}

/** Prepare, sign, submit in one go, for the one-click actions (freeze, unfreeze). */
export async function ownerAction(input: OwnerActionInput): Promise<OwnerActionResult> {
  const prepared = await prepareOwnerAction(input)
  return signAndSubmit(prepared, input.onStep)
}

/** The progress sentence for a step, so every caller says the same three things. */
export const STEP_LABEL: Record<OwnerActionStep, string> = {
  preparing: 'Preparing',
  signing: 'Waiting for your wallet',
  submitting: 'Submitting',
}

// -- adding USDC to a vault: always direct, the connected account is sender, source and fee payer --

export type DepositVaultInput = {
  /** CAIP-2 of the vault's network. */
  network: string
  /** The vault contract the money goes to. */
  contract: string
  /** The vault's owner as the page read it. A deposit does not need the sender to be the owner. */
  owner?: string | null
  /** The connected wallet's account: the sender, the transaction source and the fee payer. */
  depositor: string
  /** Token units as typed. */
  amount: string
}

/** A simulated, unsigned deposit, with what the review restates before the wallet prompt. */
export type PreparedDeposit = {
  input: DepositVaultInput
  direct: PreparedDirectTx
  feeXlm: string
  /** The amount as the decimal a person reads. */
  amount: string
  tokenSymbol: string
  tokenAddress: string
  /** False when the vault's owner is known and is not the sender; null when it is not known. */
  depositorIsOwner: boolean | null
}

/**
 * The preflight is written for owner actions, so its sentence for "another account is
 * connected" speaks of the vault's owner. A deposit has a sender, not an owner: say that.
 */
function depositPreflightFailure(e: unknown, input: DepositVaultInput): OwnerActionError {
  const f = failureOf(e)
  if (f.code !== 'not_owner') return new OwnerActionError(f)
  return new OwnerActionError({
    code: 'bad_request',
    message: `This deposit was built for ${shortAddress(input.depositor)} and the wallet connected here is now ${shortAddress(f.connected ?? '')}. Nothing was signed. Start the deposit again.`,
    targetNetwork: input.network,
  })
}

/**
 * A deposit that stopped. The failure notice words 'refused' for the vault contract, and a
 * transfer is refused by the token contract, whose sentence prepareDepositTx already wrote.
 */
function depositFailure(e: unknown, network: string): VaultFailure {
  const f = directFailure(e, network)
  return f.code === 'refused' ? { code: 'bad_request', message: f.message, targetNetwork: network } : f
}

/**
 * Build and simulate the one transfer that adds USDC to a vault. Every refusal the plan can
 * give (an amount that does not parse or is not above zero, one above the mainnet ceiling, a
 * wallet on another network, a balance that could not be read or is too low) stops here,
 * before the wallet is asked for anything. The wallet checks, the real-money acknowledgement
 * among them, are the same preflight every other signing path runs.
 */
export async function prepareDepositVault(input: DepositVaultInput, onStep?: (step: OwnerActionStep) => void): Promise<PreparedDeposit> {
  const build = vaultBuildFor(input.network)
  if (!build) throw new OwnerActionError({ code: 'bad_request', message: 'That is not a Stellar network this console knows.' })
  await walletPreflight({ network: input.network, source: input.depositor }).catch((e: unknown) => {
    throw depositPreflightFailure(e, input)
  })
  onStep?.('preparing')
  try {
    const tx = await loadVaultTx()
    const rpcUrls = rpcUrlsFor(build)
    // The sender's balance, asked of the ledger now. A read that fails stays a failure: the
    // plan refuses it, and it is never passed on as zero.
    let balance: Awaited<ReturnType<typeof tx.readTokenBalance>> | null = null
    if (build.token) {
      try {
        balance = await tx.readTokenBalance({ rpcUrls, networkPassphrase: build.networkPassphrase, token: build.token.address, account: input.depositor })
      } catch {
        balance = null
      }
    }
    const reading = await readWalletNetwork()
    const planned = tx.planDeposit({
      build,
      vault: input.contract,
      depositor: input.depositor,
      owner: input.owner,
      amount: input.amount,
      walletNetwork: reading.reported ? (reading.network ?? reading.passphrase ?? 'unknown') : null,
      balance,
    })
    if (!planned.ok)
      throw new OwnerActionError({
        code: planned.code === 'wrong_network' || planned.code === 'wallet_network_unknown' ? planned.code : 'bad_request',
        message: planned.reason,
        targetNetwork: input.network,
      })
    const direct = await tx.prepareDepositTx({ rpcUrls, plan: planned.plan })
    return {
      input,
      direct,
      feeXlm: direct.feeXlm,
      amount: planned.plan.amount,
      tokenSymbol: planned.plan.token.symbol,
      tokenAddress: planned.plan.token.address,
      depositorIsOwner: planned.plan.depositorIsOwner,
    }
  } catch (e) {
    throw new OwnerActionError(depositFailure(e, input.network))
  }
}

/** The wallet signs the deposit it was shown; a public RPC takes it; the ledger answers. */
export async function signAndSubmitDeposit(prepared: PreparedDeposit, onStep?: (step: OwnerActionStep) => void): Promise<OwnerActionResult> {
  const { input } = prepared
  const signer = await walletPreflight({ network: input.network, source: input.depositor }).catch((e: unknown) => {
    throw depositPreflightFailure(e, input)
  })
  onStep?.('signing')
  const signed = await signWithWallet(signer, prepared.direct.xdr, prepared.direct.networkPassphrase)
  onStep?.('submitting')
  const summary = `${prepared.amount} ${prepared.tokenSymbol} sent from ${shortAddress(input.depositor)} to vault ${input.contract} with the token's own transfer, straight to a public Stellar RPC (${rpcHost(prepared.direct.rpcUrl)})`
  return submitDirect(prepared.direct, signed, input.network, summary)
}

/** Whether a prepared deposit's time bound has passed or is about to. */
export function depositExpired(p: PreparedDeposit, marginMs = 15_000): boolean {
  const t = Date.parse(p.direct.validUntil)
  return Number.isFinite(t) && t - marginMs <= Date.now()
}
