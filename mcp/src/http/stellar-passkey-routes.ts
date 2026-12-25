/**
 * The passkey vault demo: a smart-account owner, a fee-sponsoring relay, and the agent side.
 *
 * Thin adapters only. Every decision (which network, which host functions may be relayed,
 * which authorization entries may ride along, which vaults the operator key may act on,
 * which smart account a vault may be deployed for, how a KYA decision maps onto the
 * allowlist, the caps) lives in ../stellar-passkey.ts, pure and unit-tested. Everything that
 * touches XDR lives in ../chains/stellar/relay.ts, ../chains/stellar/smart-account.ts and
 * the Stellar adapter. This file reads a body, reads the ledger, calls those, forwards to
 * the relayer, and picks a status code.
 *
 * Both Stellar networks are served. A request names its network in the body or, for the
 * relay, in the query string (the smart-account kit posts only `{ func, auth }`, so the
 * page puts the network in the relayer URL it configures). Naming none gets testnet.
 *
 * NOT behind the verified-session gate, and http.ts says why at the exemption: the public
 * /stellar page has no A-Identity login, the owner is a passkey the browser holds. What stands
 * in for the gate is that everything here is rate-budgeted and fail-closed, that the two
 * endpoints which spend the operator key do so under per-network caps a test pins (pubnet's
 * are dust), and that the operator key only ever acts on a vault that runs one of our
 * published vault builds and holds the registry's settlement token, whose live owner is a
 * smart account running the registry's account wasm and whose allowlist that owner has
 * turned on, never on a vault the registry records. The deploy is counted per network per
 * day as well, seeded or not, because the operator account pays its fee either way.
 *
 * The relay has two more bounds that http.ts cannot give it, because http.ts budgets per IP
 * and the thing at risk here is one credential of ours shared by everyone: a GLOBAL rate
 * limit charged at the door, and a 24 hour reserve against the relayer fee charged in the
 * last step before the key is used. Both live in ../stellar-passkey.ts with the argument for
 * why the fee can only be reserved and not pre-checked, and both are published by
 * GET /api/stellar/passkey/status rather than kept private.
 *
 * Nothing here logs a request body. An authorization entry carries the passkey's signature and
 * its clientDataJSON, which are the person's credential material as far as a log is concerned.
 */
import { CHAINS, addressUrl, createStellarAdapter, isContractId, txUrl, type ChainDescriptor, type StellarAdapter } from '../chains/index.js'
// Direct, like stellar-vault-routes.ts: the frozen error table is not part of the barrel.
import { errorName } from '../chains/stellar/adapter.js'
import { stellarSignerAddress } from '../chains/stellar/client.js'
import { inspectRelayPayload } from '../chains/stellar/relay.js'
import { createSmartAccountReader, type ContractCode, type FeePayerRead, type SmartAccountReader, type SmartAccountRules } from '../chains/stellar/smart-account.js'
import { riskCheck as liveRiskCheck } from '../asp/tools.js'
import { listPlatformAgents, subjectsLinkedToWallet } from '../platform.js'
import { ozApiKey, ozKeyVar, ozRelayerUrl } from '../x402-stellar/rail.js'
import { createBudgetPersistence, type BudgetPersistence } from '../stellar/stellar-passkey-budgets.js'
import { loadPasskeyBudgets, savePasskeyBudgets } from '../storage.js'
import {
  passkeyCaps,
  PASSKEY_RELEASE,
  UNBOUND_PAYEE_REASONS,
  allowlistPlan,
  allowlistRequest,
  bindPayeeToAgent,
  flagshipVaults,
  operatorGate,
  operatorRefusedVaults,
  ownerAccountCheck,
  ozRelayOutcome,
  ozRelayRequest,
  passkeyAgentPayPlan,
  passkeyChain,
  passkeyDeployPlan,
  passkeyStatusView,
  relayBudget as sharedRelayBudget,
  seedBudget as sharedSeedBudget,
  deployBudget as sharedDeployBudget,
  relayDecision,
  relayFeeSettlement,
  relayParams,
  relayPreflight,
  requestedNetwork,
  servedNetworks,
  smartAccountCodeVerdict,
  spendVaultCodeVerdict,
  type DeployBudget,
  type RelayBudget,
  type RiskDecisionName,
  type SeedBudget,
} from '../stellar/stellar-passkey.js'
import { readBody, sendJson, type RouteCtx } from './shared.js'

/** The adapter surface this group uses, so a test can stand in for it without a ledger. */
export type PasskeyAdapter = Pick<
  StellarAdapter,
  'readVault' | 'readVaultParties' | 'readExecutableWasmHash' | 'deployVault' | 'readTokenBalance' | 'sacTransferFromSigner' | 'policyPay'
>

/** Seams for the offline tests. Production passes nothing and every default is the live thing. */
export type PasskeyRouteDeps = {
  env?: NodeJS.ProcessEnv
  adapter?: (chain: ChainDescriptor) => PasskeyAdapter
  /** The live reads of a smart account (its code and its rules) and of a relayed transaction's fee payer. */
  accounts?: (chain: ChainDescriptor) => SmartAccountReader
  signerAddress?: (chain: ChainDescriptor, env: NodeJS.ProcessEnv) => string | null
  fetch?: typeof fetch
  riskCheck?: (agentId: string, tx: { payee?: string; amountUsd?: number } | null) => Promise<{ decision: RiskDecisionName; risk: string; reasons: string[]; signals: unknown }>
  agents?: () => { id: string; name: string; owner?: string }[]
  linkedSubjects?: (address: string) => string[]
  /** The global rate limit and the 24 hour fee reserve. A test hands in its own so no two
   *  tests share a window; production always uses the one process-wide ledger. */
  relayBudget?: RelayBudget
  /** The shared per-network ceiling on seed USDC. A test hands in its own so no two tests
   *  share a day, and so a pubnet assertion never depends on what a testnet one spent. */
  seedBudget?: SeedBudget
  /** The shared per-network count of vault deploys the operator account pays for. A test
   *  hands in its own, for the same reason it hands in its own seed budget. */
  deployBudget?: DeployBudget
  /** The store that carries the three budgets across a restart. A test that wants one hands
   *  it in; production (no deps at all) uses the one over the process-wide budgets. */
  budgetStore?: BudgetPersistence
  /** How long to wait before each attempt to read a relayed transaction's fee payer. Tests pass []. */
  feePayerWaitsMs?: number[]
  /** How long to wait before each further attempt at a live read the relay decides on. Tests
   *  pass [] for one attempt, or zeros to count the attempts without waiting. */
  relayReadRetryWaitsMs?: number[]
  /** How long one readiness read of the status endpoint may take. Tests pass a few milliseconds. */
  readinessReadTimeoutMs?: number
}

/**
 * The process-wide budgets, tied to the storage layer. Made on first use rather than at
 * import, so a test that imports this module and injects its own budgets never opens a
 * database or writes a file.
 */
let sharedBudgetStore: BudgetPersistence | null = null
function processBudgetStore(): BudgetPersistence {
  sharedBudgetStore ??= createBudgetPersistence({
    relay: sharedRelayBudget,
    seed: sharedSeedBudget,
    deploy: sharedDeployBudget,
    load: () => loadPasskeyBudgets(),
    save: (data) => savePasskeyBudgets(data),
  })
  return sharedBudgetStore
}

/**
 * How long the two ledger reads behind the readiness view are reused. The status endpoint is
 * read by every page load, and neither answer (is the account code live, is the verifier
 * deployed) changes from one minute to the next.
 */
const READINESS_READ_TTL_MS = 60_000
type ReadinessReads = {
  at: number
  accountCode: NonNullable<Parameters<typeof passkeyStatusView>[1]['accountCode']>
  verifier: NonNullable<Parameters<typeof passkeyStatusView>[1]['verifier']>
}
const readinessReads = new Map<string, ReadinessReads>()

/**
 * How long one readiness read may take before it is reported as not answered. The RPC
 * handle carries no timeout of its own, and the status endpoint is what the page waits for
 * before it enables anything, on testnet as well: without this bound an RPC host that
 * accepts a connection and never answers would hold every page load open with it.
 */
const READINESS_READ_TIMEOUT_MS = 8_000

/** The promise's own answer, or a rejection once `ms` have passed without one. */
function within<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`no answer within ${ms} ms`)), ms)
    p.then(
      (v) => {
        clearTimeout(t)
        resolve(v)
      },
      (e) => {
        clearTimeout(t)
        reject(e)
      },
    )
  })
}

/** How long we wait for the relayer. Testnet retries inside Channels can take minutes. */
const RELAYER_TIMEOUT_MS = 150_000

/**
 * Two short looks for the transaction a relayer just accepted, so the answer can name who
 * paid its fee. A Stellar ledger closes in about five seconds; past that the page asks
 * GET /api/stellar/passkey/fee-payer itself rather than this request holding the kit open.
 */
const FEE_PAYER_WAITS_MS = [2_000, 3_000]

/**
 * Further attempts at a live read the relay decides on, and the wait before each.
 *
 * Each read is one or two calls to a public RPC, and one that did not answer used to end the
 * request on the spot. On 2026-12-10 an owner's first set_policy, on a vault deployed
 * seconds earlier, was refused that way; the same read answered every time it was made in
 * the minutes after, and what the RPC had said was already thrown away. So the same question
 * is asked again, twice, inside about one ledger close, and the last answer is kept for the
 * refusal. The check does not move: no answer after the last attempt is still a 502.
 */
const RELAY_READ_RETRY_WAITS_MS = [1_000, 2_500]

/** An error's own words on one line, short enough to print inside a refusal. */
function oneLine(e: unknown): string {
  const text = (e instanceof Error ? e.message : String(e)).replace(/\s+/g, ' ').trim()
  return text.length > 300 ? `${text.slice(0, 300)}...` : text
}

/**
 * The note for a pay() that never reached a ledger, by who stopped it.
 *
 * `refused` has three speakers (CallOutcome in the Stellar adapter): the contract refusing the
 * call in simulation, this server declining to sign what a simulation that passed recorded,
 * and the network turning the signed envelope away. Only the first is the vault's own answer,
 * and it keeps the sentence this route has always given it. The other two say plainly that
 * the vault refused nothing, so a reader does not go looking for a policy that said no.
 */
function refusedPayNote(outcome: { refusedBy?: string; rejection?: unknown }): string {
  if (outcome.refusedBy === 'server') {
    return (
      'This server declined to sign the call, so nothing was signed or submitted and no transaction exists. ' +
      'The vault refused nothing; the reason says what stopped this server.'
    )
  }
  if (outcome.rejection) {
    return (
      'The network turned the signed transaction away before any ledger, so nothing landed and nothing moved. ' +
      'The vault refused nothing; the reason says what the network answered.'
    )
  }
  return 'refused in simulation, so no transaction exists; that is Soroban, not evasion'
}

/** The settlement token's decimals, which on Stellar is 7 and is never assumed to be. */
function tokenDecimals(chain: ChainDescriptor): number {
  return chain.settlementTokens?.[0]?.decimals ?? chain.usdcDecimals ?? 7
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Who paid, in words a page can print beside the account. */
function feePayerWho(account: string, operator: string | null): 'operator' | 'relayer' {
  return operator && account === operator ? 'operator' : 'relayer'
}

export async function handleStellarPasskeyRoutes(ctx: RouteCtx, deps: PasskeyRouteDeps = {}): Promise<boolean> {
  const { req, res, url } = ctx
  if (!url.pathname.startsWith('/api/stellar/passkey/')) return false

  const env = deps.env ?? process.env
  const adapterFor = deps.adapter ?? ((chain: ChainDescriptor) => createStellarAdapter(chain))
  const accountsFor = deps.accounts ?? ((chain: ChainDescriptor) => createSmartAccountReader(chain))
  const signerOf = deps.signerAddress ?? ((chain: ChainDescriptor, e: NodeJS.ProcessEnv) => stellarSignerAddress(chain, e))
  const doFetch = deps.fetch ?? fetch
  const risk = deps.riskCheck ?? ((agentId: string, tx: { payee?: string; amountUsd?: number } | null) => liveRiskCheck(agentId, tx))
  const agents = deps.agents ?? (() => listPlatformAgents().map((a) => ({ id: a.id, name: a.name, owner: a.owner })))
  const linkedSubjects = deps.linkedSubjects ?? subjectsLinkedToWallet
  const budget = deps.relayBudget ?? sharedRelayBudget
  const seeds = deps.seedBudget ?? sharedSeedBudget
  const deploys = deps.deployBudget ?? sharedDeployBudget
  // Production passes no deps and gets the stored budgets. A test's own budgets are never
  // tied to the process store: it hands in a store when that is what it is testing.
  const store = deps.budgetStore ?? (Object.keys(deps).length === 0 ? processBudgetStore() : null)
  // Before anything is counted or published: the stored day is read once, and a store that
  // does not answer is reported by the status view rather than stopping the request.
  if (store) await store.ready()

  const refuseChain = (gate: { status: number; code: string; reason: string }, keyed: 'ok' | 'success') => {
    sendJson(res, gate.status, {
      [keyed]: false,
      code: gate.code,
      reason: gate.reason,
      ...(keyed === 'success' ? { error: gate.reason } : {}),
      release: PASSKEY_RELEASE.name,
      servedNetworks: servedNetworks(CHAINS),
    })
    return true
  }

  /** Which chain a request is for: the body's network or the query string's, never both disagreeing. */
  const chainOf = (bodyNetwork: unknown) => {
    const named = requestedNetwork(bodyNetwork, url.searchParams.get('network'), CHAINS)
    if (!named.ok) return named
    return passkeyChain(named.network, CHAINS)
  }

  /** A contract's code, or null when the read failed. Null is read as "stop" by every verdict. */
  const codeOf = async (chain: ChainDescriptor, address: string): Promise<ContractCode | null> => {
    try {
      return await accountsFor(chain).readCode(address, env)
    } catch {
      return null
    }
  }

  // ── GET /api/stellar/passkey/status - what is configured, never a secret ───────
  if (req.method === 'GET' && url.pathname === '/api/stellar/passkey/status') {
    const gate = chainOf(undefined)
    if (!gate.ok) return refuseChain(gate, 'ok')
    const chain = gate.chain
    // The two ledger reads the readiness view rests on. Read live, kept for a minute, and
    // a failure is carried into the view as a failure: it never turns into "ready".
    const sa = chain.contracts.smartAccount
    let reads = readinessReads.get(chain.caip2)
    // Read when this is production (no deps) or when a test hands in its own reader; a test
    // that injects other things and no reader must not reach a public RPC from here.
    const mayRead = Object.keys(deps).length === 0 || Boolean(deps.accounts)
    if (deps.accounts) reads = undefined
    if (sa && mayRead && (!reads || Date.now() - reads.at > READINESS_READ_TTL_MS)) {
      const reader = accountsFor(chain)
      // One line and bounded in length: this text is printed on a public page.
      const why = (e: unknown) => oneLine(e)
      const bound = deps.readinessReadTimeoutMs ?? READINESS_READ_TIMEOUT_MS
      // Started inside a promise chain, so a reader that throws before it returns a promise
      // is a failed read like any other and never a 500.
      const read = <T>(fn: () => Promise<T>) =>
        within(Promise.resolve().then(fn), bound).then(
          (value) => ({ ok: true as const, value }),
          (e) => ({ ok: false as const, reason: why(e) }),
        )
      const [accountCode, verifier] = await Promise.all([
        typeof reader.readWasm === 'function'
          ? read(() => (reader.readWasm as NonNullable<SmartAccountReader['readWasm']>).call(reader, sa.wasmHash, env))
          : Promise.resolve({ ok: false as const, reason: 'this reader cannot read a code entry by hash' }),
        read(() => reader.readCode(sa.webauthnVerifier, env)),
      ])
      reads = { at: Date.now(), accountCode, verifier }
      // Only a full answer is reused; a failed read is asked again on the next request.
      if (!deps.accounts && accountCode.ok && verifier.ok) readinessReads.set(chain.caip2, reads)
    }
    sendJson(
      res,
      200,
      passkeyStatusView(chain, {
        accountCode: mayRead ? (reads?.accountCode ?? null) : null,
        verifier: mayRead ? (reads?.verifier ?? null) : null,
        budgetStore: store ? store.status() : null,
        keyVar: ozKeyVar(chain),
        keyConfigured: Boolean(ozApiKey(chain, env)),
        relayerUrl: ozRelayerUrl(chain, env),
        operator: signerOf(chain, env),
        explorerFor: (a) => addressUrl(chain, a),
        relayLimits: budget.snapshot(),
        seedLimits: seeds.snapshot(chain.caip2, passkeyCaps(chain)),
        deployLimits: deploys.snapshot(chain.caip2, passkeyCaps(chain)),
        servedNetworks: servedNetworks(CHAINS),
      }),
    )
    return true
  }

  // ── GET /api/stellar/passkey/vault - one vault, read live, for the owner's page ─
  if (req.method === 'GET' && url.pathname === '/api/stellar/passkey/vault') {
    const gate = chainOf(undefined)
    if (!gate.ok) return refuseChain(gate, 'ok')
    const chain = gate.chain
    const contract = (url.searchParams.get('contract') ?? '').trim()
    if (!isContractId(contract)) {
      sendJson(res, 400, { ok: false, code: 'bad_request', reason: 'contract must be the vault\'s Soroban contract id (C... StrKey)' })
      return true
    }
    let v: Awaited<ReturnType<PasskeyAdapter['readVault']>>
    try {
      v = await adapterFor(chain).readVault(contract, env)
    } catch (e) {
      sendJson(res, 502, { ok: false, code: 'rpc_error', reason: `vault ${contract} could not be read on ${chain.caip2}: ${e instanceof Error ? e.message : String(e)}` })
      return true
    }
    const owner = v.owner.trim()
    const ownerCode = isContractId(owner) ? await codeOf(chain, owner) : null
    const verdict = isContractId(owner) ? smartAccountCodeVerdict(owner, ownerCode, chain.contracts.smartAccount?.wasmHash) : null
    sendJson(res, 200, {
      ok: true,
      read: 'live',
      network: chain.caip2,
      contract,
      explorerUrl: addressUrl(chain, contract),
      ...v,
      ownerKind: isContractId(owner) ? 'smart-account' : 'account',
      ownerIsDemoSmartAccount: verdict?.ok ?? false,
      ...(verdict && !verdict.ok ? { ownerNote: verdict.reason } : {}),
      operatorIsThisServer: v.operator.trim() === signerOf(chain, env),
      checkedAt: new Date().toISOString(),
    })
    return true
  }

  // ── GET /api/stellar/passkey/fee-payer - who paid for a transaction, from the ledger ─
  if (req.method === 'GET' && url.pathname === '/api/stellar/passkey/fee-payer') {
    const gate = chainOf(undefined)
    if (!gate.ok) return refuseChain(gate, 'ok')
    const chain = gate.chain
    const hash = (url.searchParams.get('hash') ?? '').trim().toLowerCase()
    if (!/^[0-9a-f]{64}$/.test(hash)) {
      sendJson(res, 400, { ok: false, code: 'bad_request', reason: 'hash must be a transaction hash, 64 hex characters' })
      return true
    }
    let read: FeePayerRead
    try {
      read = await accountsFor(chain).readFeePayer(hash, env)
    } catch (e) {
      sendJson(res, 502, { ok: false, code: 'rpc_error', reason: `transaction ${hash} could not be read on ${chain.caip2}: ${e instanceof Error ? e.message : String(e)}` })
      return true
    }
    if (!read.found) {
      sendJson(res, 404, { ok: false, code: 'not_found', hash, network: chain.caip2, reason: `${chain.caip2} RPC does not know transaction ${hash} (not yet in a ledger, or past the RPC's retention window).` })
      return true
    }
    const operator = signerOf(chain, env)
    sendJson(res, 200, {
      ok: true,
      read: 'live',
      network: chain.caip2,
      hash,
      status: read.status,
      ledger: read.ledger,
      feeAccount: read.feeAccount,
      sourceAccount: read.sourceAccount,
      feeBump: read.feeBump,
      feeChargedStroops: read.feeChargedStroops,
      who: feePayerWho(read.feeAccount, operator),
      explorerUrl: txUrl(chain, hash),
      note: read.feeBump
        ? 'The fee was charged to the fee-bump outer source; the inner source is the account the transaction ran under. Neither is the smart account that authorized it.'
        : 'Not a fee-bump: the fee was charged to the transaction source.',
    })
    return true
  }

  // ── POST /api/stellar/passkey/relay - fee-sponsor an allowlisted request ───────
  if (req.method === 'POST' && url.pathname === '/api/stellar/passkey/relay') {
    // The global rate limit, charged at the door and before the body is even read.
    // http.ts already bounds this path per IP, which bounds one address; this bounds
    // everyone together, which is the unit that matters when the thing being spent is a
    // credential of ours rather than a caller's own gas. SDF's reference proxy for this
    // same kit sets both numbers and we had only the first.
    const admitted = budget.admit()
    if (!admitted.ok) {
      res.setHeader('Retry-After', String(admitted.retryAfterSeconds))
      sendJson(res, admitted.status, { success: false, code: admitted.code, error: admitted.reason, reason: admitted.reason, retryAfterSeconds: admitted.retryAfterSeconds })
      return true
    }
    const body = await readBody(req).catch(() => null)
    const parsed = relayParams(body)
    if (!parsed.ok) {
      sendJson(res, 400, { success: false, code: 'bad_request', error: parsed.reason, reason: parsed.reason })
      return true
    }
    // The kit's RelayerClient posts only { func, auth }, so the network usually arrives in
    // the query string of the relayer URL the page configured; a body may name it too.
    const gate = chainOf(parsed.network)
    if (!gate.ok) return refuseChain(gate, 'success')
    const chain = gate.chain

    // Decode first, decide second, and only then look at whether a key exists. The order is
    // the property: a request this relay would never forward must never cost a key lookup,
    // let alone a ledger read.
    const seen = inspectRelayPayload(chain, parsed.params)
    const sa = chain.contracts.smartAccount
    const pre = relayPreflight(seen, { smartAccountWasmHash: sa?.wasmHash, webauthnVerifier: sa?.webauthnVerifier })
    if (!pre.ok) {
      const status = !seen.ok && seen.code === 'wrong_network' ? 409 : pre.status
      sendJson(res, status, { success: false, code: !seen.ok ? seen.code : pre.code, error: pre.reason, reason: pre.reason })
      return true
    }

    // The live reads, each only when the decision could still pass: a flagship vault or a
    // missing signer is refused before anything is read.
    const flagship = flagshipVaults(chain)
    const signer = signerOf(chain, env)
    // The vault builds we published for this network, from the registry.
    const vaultBuilds = chain.contracts.knownVaultWasmHashes
    // The token every vault this flow deploys holds, from the registry: the one agent-pay
    // requires too. A vault on our build around another token is not a vault of this flow.
    const expectedToken = chain.settlementTokens?.[0]?.address
    let vaultCode: Awaited<ReturnType<PasskeyAdapter['readExecutableWasmHash']>> | null = null
    let vaultLive: { owner: string; operator: string; token: string } | null = null
    let accountCode: ContractCode | null = null
    // A read that does not answer is asked again after a pause, and what it said last is
    // kept: null still means stop, and the refusal then carries the RPC's own words. A read
    // may also name one answer worth asking about again; the last attempt then decides,
    // whether that is the same answer, another one, or none.
    const unread: { note: string | null } = { note: null }
    const waits = [0, ...(deps.relayReadRetryWaitsMs ?? RELAY_READ_RETRY_WAITS_MS)]
    const live = async <T>(read: () => Promise<T>, again?: (answer: T) => boolean): Promise<T | null> => {
      let last = ''
      let stands: T | null = null
      for (const wait of waits) {
        if (wait > 0) await sleep(wait)
        try {
          const answer = await read()
          if (!again?.(answer)) return answer
          stands = answer
        } catch (e) {
          stands = null
          last = oneLine(e)
        }
      }
      if (stands !== null) return stands
      unread.note = `The read was tried ${waits.length} ${waits.length === 1 ? 'time' : 'times'}; asking again is safe. Its last answer: ${last}`
      return null
    }
    if (pre.rule === 'smart-account-admin' && pre.smartAccount) {
      const account = pre.smartAccount
      accountCode = await live(() => accountsFor(chain).readCode(account, env))
    } else if (pre.vault && !flagship.includes(pre.vault) && signer) {
      const vault = pre.vault
      // The vault's code first, off its instance entry, because both views after it are the
      // contract's own account of itself: they are read only from one of our builds. An
      // address with nothing at it is asked about again, like a read that did not answer: a
      // node a few ledgers behind says exactly that of a vault deployed seconds ago.
      vaultCode = await live(() => adapterFor(chain).readExecutableWasmHash(vault, env), (code) => !code.found)
      if (spendVaultCodeVerdict(vault, vaultCode, vaultBuilds).ok) {
        // owner(), operator() and token() are all the decision reads, so they are all that is
        // asked: the whole state is twelve simulations, and any one of them failing would stop
        // this.
        const parties = await live(() => adapterFor(chain).readVaultParties(vault, env))
        vaultLive = parties ? { owner: parties.owner, operator: parties.operator, token: parties.token } : null
        // The owner's account code is read last, and only for a vault the decision could still
        // pass: ours to operate, around the registry's token, owned by a contract.
        const wantToken = expectedToken?.trim()
        const heldToken = vaultLive && typeof vaultLive.token === 'string' ? vaultLive.token.trim() : ''
        if (vaultLive && vaultLive.operator.trim() === signer && wantToken && heldToken === wantToken && isContractId(vaultLive.owner.trim())) {
          const owner = vaultLive.owner.trim()
          accountCode = await live(() => accountsFor(chain).readCode(owner, env))
        }
      }
    }
    const decision = relayDecision(pre, { vaultCode, vaultBuilds, vault: vaultLive, expectedToken, signer, accountCode, expectedWasmHash: sa?.wasmHash, flagship })
    if (!decision.ok) {
      // What the attempts add to a refusal: the RPC's own last words when a read never
      // answered, and, when an address still had nothing at it, that a moment later it may.
      const tail =
        decision.code === 'rpc_error' && unread.note
          ? unread.note
          : decision.code === 'not_a_spend_vault' && vaultCode && !vaultCode.found && waits.length > 1
            ? `It was looked up ${waits.length} times; a contract deployed moments ago can take a few seconds to show, so asking again is safe.`
            : null
      const reason = tail ? `${decision.reason} ${tail}` : decision.reason
      sendJson(res, decision.status, { success: false, code: decision.code, error: reason, reason, rule: pre.rule, vault: pre.vault })
      return true
    }

    const keyVar = ozKeyVar(chain)
    const request = ozRelayRequest(ozRelayerUrl(chain, env), keyVar, parsed.params)
    const key = ozApiKey(chain, env)
    if (!key) {
      const reason = `${keyVar} is unset; this is exactly what would be posted to ${PASSKEY_RELEASE.relayerProduct}, and nothing was.`
      sendJson(res, 501, {
        success: false,
        outcome: 'prepared',
        relayer: PASSKEY_RELEASE.relayerName,
        network: chain.caip2,
        reason,
        error: reason,
        rule: pre.rule,
        vault: pre.vault,
        summary: pre.summary,
        payload: request,
      })
      return true
    }

    // The fee reserve, charged in the last step before our key is used and never before it,
    // so a request that was going to be answered `prepared` never costs the day anything.
    // It is a RESERVE: we do not build the envelope on the { func, auth } carrier, so
    // Channels prices the transaction after we hand it over and there is no fee to check
    // beforehand. See PASSKEY_RELAY_LIMITS for the whole argument.
    const reserved = budget.reserve()
    if (!reserved.ok) {
      res.setHeader('Retry-After', String(reserved.retryAfterSeconds))
      sendJson(res, reserved.status, {
        success: false,
        code: reserved.code,
        error: reserved.reason,
        reason: reserved.reason,
        retryAfterSeconds: reserved.retryAfterSeconds,
        rule: pre.rule,
        vault: pre.vault,
        limits: budget.snapshot().fee,
      })
      return true
    }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), RELAYER_TIMEOUT_MS)
    let httpStatus: number
    let json: unknown = null
    try {
      const r = await doFetch(request.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify(request.body),
        signal: controller.signal,
      })
      httpStatus = r.status
      try {
        json = await r.json()
      } catch {
        json = null
      }
    } catch (e) {
      clearTimeout(timer)
      const why = e instanceof Error && e.name === 'AbortError' ? `no answer within ${RELAYER_TIMEOUT_MS / 1000} s` : e instanceof Error ? e.message : String(e)
      // The reserve is deliberately NOT handed back here. A request that timed out may
      // have been simulated, priced and broadcast; we simply do not know, and the safe
      // reading of "we do not know what we spent" is that we spent it.
      sendJson(res, 502, {
        success: false,
        code: 'relayer_unreachable',
        error: `the relayer could not be reached: ${why}`,
        reason: `the relayer could not be reached: ${why}`,
        relayer: PASSKEY_RELEASE.relayerName,
        rule: pre.rule,
        vault: pre.vault,
        fee: {
          reservedStroops: reserved.reservedStroops.toString(),
          basis: 'reserved',
          note: 'the relayer never answered, so whether this cost anything is unknown and the reserve stands against the 24 hour budget rather than being handed back on a guess',
        },
      })
      return true
    }
    clearTimeout(timer)

    const outcome = ozRelayOutcome(httpStatus, json)
    // What the day owes back, decided over the relayer's answer and applied once.
    const settled = relayFeeSettlement(outcome, reserved.reservedStroops)
    budget.settle({ windowResetAt: reserved.windowResetAt, refundStroops: settled.refundStroops, measured: settled.basis === 'measured' })
    const feeBlock = {
      reservedStroops: reserved.reservedStroops.toString(),
      chargedStroops: settled.feeStroops === null ? null : settled.feeStroops.toString(),
      basis: settled.basis,
      note: settled.note,
    }
    if (outcome.success) {
      // Who paid, read off the ledger rather than assumed: the relayer fee-bumps from an
      // account of its own, and a page that says "you paid nothing" should be able to name
      // the account that did. Two short looks; past them the page asks fee-payer itself.
      let feePayer: Record<string, unknown> = {
        account: null,
        who: 'relayer',
        read: 'not-yet',
        lookup: outcome.hash ? `/api/stellar/passkey/fee-payer?hash=${outcome.hash}&network=${encodeURIComponent(chain.caip2)}` : null,
      }
      if (outcome.hash) {
        for (const wait of deps.feePayerWaitsMs ?? FEE_PAYER_WAITS_MS) {
          if (wait > 0) await sleep(wait)
          try {
            const read = await accountsFor(chain).readFeePayer(outcome.hash, env)
            if (read.found) {
              feePayer = {
                account: read.feeAccount,
                sourceAccount: read.sourceAccount,
                feeBump: read.feeBump,
                feeChargedStroops: read.feeChargedStroops,
                status: read.status,
                who: feePayerWho(read.feeAccount, signer),
                read: 'live',
              }
              break
            }
          } catch {
            // A read that fails is the same as one that has not landed yet: the page asks again.
          }
        }
      }
      sendJson(res, 200, {
        success: true,
        // The kit reads `data` when it is nested and the root otherwise; both are given.
        data: { transactionId: outcome.transactionId, status: outcome.status, hash: outcome.hash },
        transactionId: outcome.transactionId,
        hash: outcome.hash,
        status: outcome.status,
        ...(outcome.hash ? { explorerUrl: txUrl(chain, outcome.hash) } : {}),
        relayer: PASSKEY_RELEASE.relayerName,
        network: chain.caip2,
        rule: pre.rule,
        vault: pre.vault,
        summary: pre.summary,
        fee: feeBlock,
        feePayer,
        note: 'Accepted by the relayer, which pays the fee and broadcasts from its own channel account. A hash is a submission, not a receipt: read the transaction before recording anything as settled.',
      })
      return true
    }
    sendJson(res, httpStatus >= 400 ? httpStatus : 409, {
      success: false,
      error: outcome.error,
      ...(outcome.code ? { code: outcome.code, errorCode: outcome.code } : {}),
      data: outcome.data,
      relayer: PASSKEY_RELEASE.relayerName,
      network: chain.caip2,
      rule: pre.rule,
      vault: pre.vault,
      fee: feeBlock,
    })
    return true
  }

  // ── POST /api/stellar/passkey/vault/deploy - a vault owned by the smart account ─
  if (req.method === 'POST' && url.pathname === '/api/stellar/passkey/vault/deploy') {
    const body = (await readBody(req).catch(() => null)) as { network?: unknown } | null
    const gate = chainOf(body?.network)
    if (!gate.ok) return refuseChain(gate, 'ok')
    const chain = gate.chain
    const token = chain.settlementTokens?.[0]
    if (!token) {
      sendJson(res, 400, { ok: false, code: 'bad_request', reason: `${chain.caip2} declares no settlement token, so there is nothing a vault could hold` })
      return true
    }
    const caps = passkeyCaps(chain)
    const plan = passkeyDeployPlan(body, token.decimals, caps, chain.caip2)
    if (!plan.ok) {
      sendJson(res, 400, { ok: false, code: 'bad_request', reason: plan.reason, network: chain.caip2, caps: { ...caps } })
      return true
    }

    // The owner, read live before anything is spent: the registry's account code, and one
    // rule holding exactly the passkey this browser named. A browser can claim any C...
    // address; the account itself is what is believed.
    const sa = chain.contracts.smartAccount
    const reader = accountsFor(chain)
    const [ownerCode, ownerRules] = await Promise.all([
      reader.readCode(plan.owner, env).catch(() => null),
      reader.readRules(plan.owner, env).catch((): SmartAccountRules | null => null),
    ])
    const ownerOk = ownerAccountCheck({
      owner: plan.owner,
      publicKeyHex: plan.ownerPublicKeyHex,
      code: ownerCode,
      rules: ownerRules,
      expected: { wasmHash: sa?.wasmHash, webauthnVerifier: sa?.webauthnVerifier },
    })
    if (!ownerOk.ok) {
      sendJson(res, ownerOk.status, { ok: false, code: ownerOk.code, reason: `${ownerOk.reason}. Nothing was deployed and nothing was spent.`, network: chain.caip2, owner: plan.owner })
      return true
    }

    const operator = signerOf(chain, env)
    const constructorArgs = {
      owner: plan.owner,
      operator,
      token: token.address,
      dailyCapRaw: plan.dailyCapRaw,
      autoApproveMaxRaw: plan.autoApproveMaxRaw,
      dailyCapUsd: plan.dailyCapUsd,
      autoApproveUsd: plan.autoApproveUsd,
    }
    const base = {
      network: chain.id,
      caip2: chain.caip2,
      owner: plan.owner,
      ownerKind: 'smart-account' as const,
      ownerCheck: {
        read: 'live',
        wasmHash: sa?.wasmHash,
        ruleId: ownerOk.ruleId,
        signer: { kind: 'webauthn', verifier: ownerOk.verifier, publicKeyHex: plan.ownerPublicKeyHex },
        note: 'The smart account runs the registry\'s account wasm and its only signer is this passkey, read off the ledger before the deploy.',
      },
      operator,
      // The deploy and the seed are sourced and paid by the operator account, not by the relayer.
      feePayer: operator ? { account: operator, who: 'operator' } : null,
      token: token.address,
      tokenSymbol: token.symbol,
      vaultWasmHash: chain.contracts.spendVaultWasmHash ?? null,
      constructorArgs,
    }
    if (!operator) {
      sendJson(res, 200, {
        ok: false,
        outcome: 'prepared',
        ...base,
        seed: { amountUsd: plan.seedUsd, outcome: 'prepared' },
        reason:
          `${chain.signerEnvVar ?? 'the chain signer'} is not set, so this server has no operator account and nothing was ` +
          'submitted. This is the exact __constructor call it would make, with the operator being whatever account that key decodes to.',
      })
      return true
    }

    // Both budgets are charged here and not earlier: a prepared answer spends nothing, so it
    // must not spend the day's budgets either. The deploy count first, because the operator
    // pays the deploy fee whatever the seed is, and a seedUsd of 0 costs the seed budget
    // nothing. Without the count, that zero seed would be a way to have the operator pay for
    // vault after vault.
    const counted = deploys.charge(chain.caip2, plan.owner, caps)
    if (!counted.ok) {
      res.setHeader('Retry-After', String(counted.retryAfterSeconds))
      sendJson(res, counted.status, { ok: false, code: counted.code, reason: counted.reason, network: chain.caip2, owner: plan.owner, deployBudget: deploys.snapshot(chain.caip2, caps) })
      return true
    }
    const refundDeploy = () => deploys.refund(chain.caip2, plan.owner)

    // Refunded below on every path where the seed does not land.
    const charged = seeds.charge(chain.caip2, plan.seedUsd, caps)
    if (!charged.ok) {
      refundDeploy()
      res.setHeader('Retry-After', String(charged.retryAfterSeconds))
      sendJson(res, charged.status, { ok: false, code: charged.code, reason: charged.reason, network: chain.caip2, seedBudget: seeds.snapshot(chain.caip2, caps) })
      return true
    }
    const refundSeed = () => seeds.refund(chain.caip2, plan.seedUsd)

    const adapter = adapterFor(chain)
    const deployed = await adapter.deployVault(
      { owner: plan.owner, operator, token: token.address, dailyCapRaw: plan.dailyCapRaw, autoApproveMaxRaw: plan.autoApproveMaxRaw },
      env,
    )
    // The count comes back only when nothing was submitted, so nothing was paid: prepared, or
    // refused before submission. A deploy that failed on chain consumed a fee, and a pending
    // one may still land, so both keep their place in the count.
    if (deployed.outcome === 'prepared' || deployed.outcome === 'refused') refundDeploy()
    if (deployed.outcome !== 'settled') {
      const named = deployed.outcome === 'refused' && deployed.contractErrorIsOurs ? errorName(deployed.contractErrorCode) : undefined
      const status = deployed.outcome === 'pending' ? 202 : deployed.outcome === 'prepared' ? 200 : 409
      sendJson(res, status, {
        ok: false,
        outcome: deployed.outcome,
        ...base,
        ...('txHash' in deployed ? { txHash: deployed.txHash, explorerUrl: deployed.explorerUrl } : {}),
        ...('reason' in deployed ? { reason: deployed.reason } : {}),
        // Who refused, when it was this server and not the constructor: the reason says why.
        ...(deployed.outcome === 'refused' && deployed.refusedBy ? { refusedBy: deployed.refusedBy } : {}),
        ...('contractErrorCode' in deployed && deployed.contractErrorCode !== undefined ? { contractErrorCode: deployed.contractErrorCode } : {}),
        ...(named ? { contractErrorName: named } : {}),
        seed: { amountUsd: plan.seedUsd, outcome: 'none', reason: 'no vault was created, so nothing was seeded' },
      })
      refundSeed()
      return true
    }

    // The seed: USDC out of the operator's own account into the new vault, so the demo's
    // pay() has something to move. Only when the account can actually cover it, checked by
    // reading the balance rather than by letting the SAC refuse and paying a fee for it.
    let seed: Record<string, unknown> = { amountUsd: plan.seedUsd, outcome: 'none', reason: 'seedUsd was 0' }
    if (plan.seedUsd > 0) {
      try {
        const balance = await adapter.readTokenBalance(token.address, operator, env)
        if (balance < BigInt(plan.seedRaw)) {
          seed = {
            amountUsd: plan.seedUsd,
            outcome: 'skipped',
            reason: `the operator ${operator} holds ${Number(balance) / 10 ** token.decimals} ${token.symbol}, less than the ${plan.seedUsd} requested, so the vault starts empty. Fund it by any SEP-41 transfer to ${deployed.vault}.`,
          }
          refundSeed()
        } else {
          const moved = await adapter.sacTransferFromSigner(token.address, deployed.vault, plan.seedRaw, env)
          // Only a settled transfer keeps the charge. Anything else means the USDC is still
          // ours, and a budget that counted it would shrink for money that never moved.
          if (moved.outcome !== 'settled') refundSeed()
          seed = {
            amountUsd: plan.seedUsd,
            outcome: moved.outcome,
            ...('txHash' in moved ? { txHash: moved.txHash, explorerUrl: moved.explorerUrl } : {}),
            ...('ledger' in moved ? { ledger: moved.ledger } : {}),
            ...('reason' in moved ? { reason: moved.reason } : {}),
            ...(moved.outcome === 'refused' && moved.refusedBy ? { refusedBy: moved.refusedBy } : {}),
          }
        }
      } catch (e) {
        refundSeed()
        seed = { amountUsd: plan.seedUsd, outcome: 'error', reason: `the seed transfer was not attempted: ${e instanceof Error ? e.message : String(e)}` }
      }
    }

    // owner() read back from the new vault, so the page shows the chain's answer rather than
    // the argument we passed. A read that fails says so; it does not undo a settled deploy.
    let ownerReadBack: Record<string, unknown>
    try {
      const v = await adapter.readVault(deployed.vault, env)
      ownerReadBack = { read: 'live', owner: v.owner, matches: v.owner.trim() === plan.owner, operator: v.operator }
    } catch (e) {
      ownerReadBack = { read: 'failed', owner: null, matches: null, reason: e instanceof Error ? e.message : String(e) }
    }

    sendJson(res, 200, {
      ok: true,
      outcome: 'settled',
      ...base,
      vault: deployed.vault,
      explorerUrl: addressUrl(chain, deployed.vault),
      deploy: { txHash: deployed.txHash, explorerUrl: deployed.explorerUrl, ledger: deployed.ledger },
      ownerReadBack,
      seed,
      note:
        `Vault ${deployed.vault} is owned by the smart account ${plan.owner} and operated by ${operator}. The owner's ` +
        'passkey signs set_policy, set_allowed, set_frozen and withdraw through the smart account (relayed via POST /api/stellar/passkey/relay); ' +
        'the operator signs pay() (POST /api/stellar/passkey/agent-pay), only inside the owner\'s policy. The vault starts with its ' +
        'allowlist OFF, and agent-pay refuses to pay from it until the owner turns the allowlist on with set_policy; from then on ' +
        'pay() reaches only payees the owner allowlisted with set_allowed.' +
        (chain.testnet ? ' Testnet: a reset takes all of this with it.' : ''),
    })
    return true
  }

  // ── POST /api/stellar/passkey/allowlist/plan - KYA decision onto the allowlist ──
  if (req.method === 'POST' && url.pathname === '/api/stellar/passkey/allowlist/plan') {
    const body = (await readBody(req).catch(() => null)) as { network?: unknown } | null
    const gate = chainOf(body?.network)
    if (!gate.ok) return refuseChain(gate, 'ok')
    const chain = gate.chain
    const want = allowlistRequest(body)
    if (!want.ok) {
      sendJson(res, 400, { ok: false, code: 'bad_request', reason: want.reason })
      return true
    }

    const bound = bindPayeeToAgent({ agentId: want.agentId, payee: want.payee, agents: agents(), linkedSubjects: linkedSubjects(want.payee) })
    let decision: RiskDecisionName | null = null
    let riskLevel: string | null = null
    let reasons: string[] = UNBOUND_PAYEE_REASONS
    let signals: unknown = null
    let agent: { id: string; name: string } | null = null
    if (bound.agentId) {
      try {
        const r = await risk(bound.agentId, { payee: want.payee })
        decision = r.decision
        riskLevel = r.risk
        reasons = r.reasons
        signals = r.signals
      } catch (e) {
        sendJson(res, 502, { ok: false, code: 'risk_unavailable', reason: `risk_check for ${bound.agentId} did not answer: ${e instanceof Error ? e.message : String(e)}. Nothing was planned.` })
        return true
      }
      const row = agents().find((a) => a.id === bound.agentId)
      agent = row ? { id: row.id, name: row.name } : { id: bound.agentId, name: bound.agentId }
    }
    const plan = allowlistPlan(decision, want.payee, reasons)
    sendJson(res, 200, {
      ok: true,
      network: chain.id,
      caip2: chain.caip2,
      contract: want.contract,
      payee: want.payee,
      agent,
      binding: bound.binding,
      bindingNote: bound.note,
      decision: plan.decision,
      risk: riskLevel ?? (plan.decision === 'WARN' ? 'medium' : null),
      reasons,
      signals,
      chainAction: plan.chainAction,
      serverWarning: plan.serverWarning,
      enforcement: plan.enforcement,
      source: bound.agentId ? 'risk_check (mcp/src/asp/tools.ts), the same scorer the paid tool serves' : 'no agent, so no scorer ran',
      note: 'This endpoint writes nothing on chain. The chainAction, when there is one, is signed by the vault owner (the passkey) client-side and relayed through POST /api/stellar/passkey/relay.',
      checkedAt: new Date().toISOString(),
    })
    return true
  }

  // ── POST /api/stellar/passkey/agent-pay - the agent side, through pay() ────────
  if (req.method === 'POST' && url.pathname === '/api/stellar/passkey/agent-pay') {
    const body = (await readBody(req).catch(() => null)) as { network?: unknown } | null
    const gate = chainOf(body?.network)
    if (!gate.ok) return refuseChain(gate, 'ok')
    const chain = gate.chain
    const payCaps = passkeyCaps(chain)
    const plan = passkeyAgentPayPlan(body, tokenDecimals(chain), payCaps, chain.caip2)
    if (!plan.ok) {
      sendJson(res, 400, { ok: false, code: 'bad_request', reason: plan.reason, network: chain.caip2, maxUsd: payCaps.agentPayMaxUsd })
      return true
    }
    const adapter = adapterFor(chain)
    const base = { network: chain.id, caip2: chain.caip2, contract: plan.contract, to: plan.to, amountUsd: plan.amountUsd, amountRaw: plan.amountRaw }
    // Every vault the registry records, not just the relay's flagship list: the SOW 2 evidence
    // vaults are owned by keys or passkeys whose owner calls are real, and none of them is a
    // vault a stranger should be able to have our operator key pay from.
    const flagship = operatorRefusedVaults(chain)
    const expectedWasmHash = chain.contracts.smartAccount?.wasmHash
    // The vault builds we published for this network, and the token every vault this flow
    // deploys holds (the deploy route's own choice), both from the registry.
    const vaultBuilds = chain.contracts.knownVaultWasmHashes
    const expectedToken = chain.settlementTokens?.[0]?.address

    // A recorded vault is refused before anything else, prepared answer included: the
    // exact pay() call on it is not something this public endpoint should hand out either.
    if (flagship.includes(plan.contract)) {
      const g = operatorGate(plan.contract, { flagship, signer: null, vaultCode: null, vaultBuilds, expectedToken, live: null, ownerCode: null, expectedWasmHash })
      if (!g.ok) {
        sendJson(res, g.status, { ok: false, ...base, code: g.code, reason: g.reason })
        return true
      }
    }

    const signer = signerOf(chain, env)
    if (!signer) {
      const prepared = await adapter.policyPay(plan.contract, plan.to, plan.amountRaw, env)
      sendJson(res, 200, { ok: false, ...base, outcome: prepared.outcome, ...('reason' in prepared ? { reason: prepared.reason } : {}), note: 'No operator key is configured, so this is the exact pay() call and nothing was submitted.' })
      return true
    }
    // The vault's code first, off its instance entry, because every view after it is the
    // contract's own account of itself: the views are read only from one of our builds.
    let vaultCode: Awaited<ReturnType<PasskeyAdapter['readExecutableWasmHash']>> | null = null
    let readError: string | null = null
    try {
      vaultCode = await adapter.readExecutableWasmHash(plan.contract, env)
    } catch (e) {
      readError = e instanceof Error ? e.message : String(e)
    }
    let live: { owner: string; operator: string; token: string; allowlistEnabled: boolean } | null = null
    if (spendVaultCodeVerdict(plan.contract, vaultCode, vaultBuilds).ok) {
      try {
        const v = await adapter.readVault(plan.contract, env)
        // The allowlist flag is read in the same call as the owner, operator and token, and
        // anything but a literal true is off: the gate fails closed on it.
        live = { owner: v.owner, operator: v.operator, token: v.token, allowlistEnabled: v.allowlistEnabled === true }
      } catch (e) {
        readError = e instanceof Error ? e.message : String(e)
      }
    }
    const owner = live?.owner.trim() ?? ''
    const ownerCode =
      live && live.operator.trim() === signer && live.token.trim() === expectedToken && isContractId(owner) ? await codeOf(chain, owner) : null
    const g = operatorGate(plan.contract, { flagship, signer, vaultCode, vaultBuilds, expectedToken, live, ownerCode, expectedWasmHash })
    if (!g.ok) {
      sendJson(res, g.status, { ok: false, ...base, code: g.code, reason: readError && g.code === 'rpc_error' ? `${g.reason} (${readError})` : g.reason })
      return true
    }

    const outcome = await adapter.policyPay(plan.contract, plan.to, plan.amountRaw, env)
    const named = outcome.outcome === 'refused' && outcome.contractErrorIsOurs ? errorName(outcome.contractErrorCode) : undefined
    const status = outcome.outcome === 'settled' ? 200 : outcome.outcome === 'pending' ? 202 : outcome.outcome === 'prepared' ? 200 : 409
    sendJson(res, status, {
      ok: outcome.outcome === 'settled',
      ...base,
      outcome: outcome.outcome,
      operator: signer,
      owner: g.owner,
      // pay() is sourced and paid by the operator account, never by the relayer.
      feePayer: { account: signer, who: 'operator' },
      ...('txHash' in outcome ? { txHash: outcome.txHash, explorerUrl: outcome.explorerUrl } : {}),
      ...('ledger' in outcome ? { ledger: outcome.ledger } : {}),
      ...('reason' in outcome ? { reason: outcome.reason } : {}),
      ...('contractErrorCode' in outcome && outcome.contractErrorCode !== undefined ? { contractErrorCode: outcome.contractErrorCode } : {}),
      ...(outcome.outcome === 'refused' && outcome.contractErrorIsOurs !== undefined ? { contractErrorIsOurs: outcome.contractErrorIsOurs } : {}),
      ...(named ? { contractErrorName: named } : {}),
      // Who refused, when it was not the vault: this server before signing, or the network after.
      ...(outcome.outcome === 'refused' && outcome.refusedBy ? { refusedBy: outcome.refusedBy } : {}),
      ...(outcome.outcome === 'refused' && outcome.rejection ? { rejection: outcome.rejection } : {}),
      note:
        outcome.outcome === 'settled'
          ? 'In the ledger and successful: the vault paid under the policy its owner set.'
          : outcome.outcome === 'refused'
            ? refusedPayNote(outcome)
            : outcome.outcome === 'failed'
              ? 'The transaction landed and FAILED: it consumed a fee and moved nothing. This is the on-chain form of the same refusal.'
              : outcome.outcome === 'pending'
                ? 'Submitted and not in a ledger yet. It stays valid for its full timeout; do not retry it and do not record it as failed.'
                : 'Nothing was submitted.',
    })
    return true
  }

  return false
}
