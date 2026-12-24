#!/usr/bin/env node
/**
 * The scripted reference journey on Stellar (SOW 3, D1): one run, seven steps, every on-chain
 * step with a transaction hash, and a JSON and Markdown report written from what the network
 * answered.
 *
 *   1. an owner key (in the browser this is the wallet; here an env-gated key, or on testnet a
 *      freshly generated throwaway funded by Friendbot)
 *   2. the owner creates its own vault from the network's current wasm hash, its own account
 *      sourcing and paying the deploy, then sets the limits and the allowlist and deposits
 *   3. the agent checks the payee: the vault's on-ledger allowlist, plus the Stellar payee
 *      check (GET /api/stellar/payee-check) when the backend serves it
 *   4. the agent buys one x402 check from our Stellar rail with USDC paid FROM THE VAULT
 *      (vault.pay, then the hash is redeemed on the rail's `settled` scheme)
 *   5. a payment outside the limit is SUBMITTED and refused by the ledger: a FAILED
 *      transaction carrying the contract's typed error
 *   6. the owner freezes, and the agent's next payment is refused
 *   7. the owner unfreezes and withdraws the rest
 *
 * HOW THE REFUSALS GET A HASH
 *
 * Soroban clients simulate first, and a call the contract refuses fails in simulation, so
 * normally nothing is submitted and no transaction exists (scripts/stellar-prove-revert.mjs
 * tells that story in full). A refusal has a hash only when the payment was valid when the
 * agent built it and invalid when the ledger applied it. This script gets there without the
 * owner touching the policy:
 *
 *   step 5: the agent builds TWO payments against the same ledger state, the purchase (A) and
 *           a second one (B) at the per-payment ceiling. Each is inside the policy alone.
 *           A lands (that is step 4). B then lands on top of A, takes the UTC day over the
 *           daily cap, and the ledger refuses it with DailyCapExceeded.
 *   step 6: the agent builds a small valid payment (C) and holds it, the owner freezes, C is
 *           submitted and the ledger refuses it with Frozen.
 *
 * Beside each of those the script also records what a plain attempt gets: a refusal in
 * simulation, labeled SIMULATED, with no hash. That row is context, never evidence.
 *
 * PREPARED OR EXECUTED (project law)
 *
 * Without --execute, or without the keys this network needs, nothing is signed and nothing is
 * submitted: the script prints the exact call of every step, labeled PREPARED, and exits 0.
 *
 *   node scripts/stellar-journey.mjs --network testnet            (PREPARED)
 *   node scripts/stellar-journey.mjs --network testnet --execute  (runs, throwaway keys)
 *   node scripts/stellar-journey.mjs --network pubnet             (PREPARED)
 *
 * Keys, read from the environment by NAME and never printed:
 *   testnet  STELLAR_JOURNEY_TESTNET_OWNER_SECRET, STELLAR_JOURNEY_TESTNET_AGENT_SECRET
 *            Both optional. With neither set, --execute generates two throwaway keys, funds
 *            them from Friendbot and buys test USDC on the testnet order book. The throwaway
 *            seeds are never printed or written, so that run cannot be resumed, only re-run.
 *   pubnet   STELLAR_JOURNEY_PUBNET_OWNER_SECRET, STELLAR_JOURNEY_PUBNET_AGENT_SECRET
 *            Both required, and --execute also needs --i-understand-real-money. The owner
 *            account must already hold the deposit in USDC and XLM for fees; nothing is
 *            generated, funded or swapped on pubnet.
 *
 * Pubnet guards, checked before anything touches the network:
 *   - the v0.1.0 vault code is refused for a new vault, and so is any hash the chain registry
 *     does not record as a published build;
 *   - every amount is capped at dust: deposit at most 0.05 USDC, daily cap at most 1 USDC,
 *     per payment at most 0.25 USDC (the same caps apply on testnet, so a rehearsal is the
 *     run it rehearses).
 *
 * Options: --wasm-hash <hex> (default: the registry's spendVaultWasmHash for the network),
 * --deposit, --daily-cap, --per-payment (USDC, decimal), --base-url <backend>, --tool
 * <verify_agent|...>, --agent <id sent to the tool>, --out <path prefix for .json and .md>,
 * --payee-check report-only (record a DENY from the payee check instead of stopping on it).
 * --note "free text" (recorded in the report's found list, for what the run itself cannot know).
 *
 * WALLET OWNER MODE (--vault <C...>)
 *
 * The owner steps happen in a browser wallet and this script plays only the agent, on a vault
 * that already exists. In the wallet the owner creates the vault with the agent key typed as
 * its agent key (operator), sets the limits with the allowlist on, allows the rail's receiving
 * account, deposits, and later freezes, unfreezes and withdraws. The script never holds an
 * owner key and signs none of those steps.
 *
 *   node scripts/stellar-journey.mjs --network testnet --vault C...            (PREPARED)
 *   node scripts/stellar-journey.mjs --network testnet --vault C... --execute  (agent steps)
 *   node scripts/stellar-journey.mjs --network pubnet --vault C... --execute --i-understand-real-money
 *
 *   - Keys: only STELLAR_JOURNEY_<NET>_AGENT_SECRET is read, on both networks, and it must be
 *     the key the vault names as its operator. An owner secret, if set, is ignored.
 *   - The policy is read from the vault on the ledger, not from --daily-cap, --per-payment or
 *     --deposit, and --wasm-hash is not used (no vault is created). The same dust caps apply
 *     to what is read: daily cap at most 1 USDC, per payment at most 0.25 USDC. Anything that
 *     would stop the journey is said in one sentence before a single transaction is sent.
 *   - Steps 3, 4, 5 and the refusal of step 6 are done by the script as in the full mode.
 *     Steps 2a to 2d, 6a, 7a and 7b are the owner's own transactions, found on the ledger
 *     (the owner account's transactions on Horizon, decoded from the envelope) and listed
 *     with their real hashes. A step that cannot be found is listed as NOT_FOUND, never
 *     with an invented hash.
 *   - The freeze: after step 5 the script builds the next payment, holds it, prints
 *     "NOW FREEZE THE VAULT IN YOUR WALLET" and waits up to --wait-freeze seconds (default
 *     780) for the vault to read frozen, then submits the held payment, which the ledger
 *     refuses with Frozen. It then prints "NOW UNFREEZE AND WITHDRAW IN YOUR WALLET" and
 *     waits up to --wait-withdraw seconds (default 900) for a balance of 0, not frozen.
 *     A wait that runs out ends the run INCOMPLETE, which is not the same as FAIL.
 *
 * Needs: cd mcp && npm run build (the chain registry and the error table are read from dist).
 */
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(HERE, '../..')

const argv = process.argv.slice(2)
const flag = (name) => argv.includes(`--${name}`)
const arg = (name, def = '') => {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : def
}
const fail = (msg) => {
  console.error(`error: ${msg}`)
  process.exit(1)
}

let CHAINS, getChainById, sorobanServer, networkPassphrase, horizonUrl, txUrl, addressUrl, errorIn, errorName, failureErrorIn, READ_ONLY_SOURCE, createStellarAdapter
let sdk
try {
  ;({ CHAINS, getChainById } = await import('../dist/chains/registry.js'))
  ;({ sorobanServer, networkPassphrase, horizonUrl } = await import('../dist/chains/stellar/client.js'))
  ;({ txUrl, addressUrl } = await import('../dist/chains/explorer.js'))
  ;({ errorIn, errorName, failureErrorIn, READ_ONLY_SOURCE, createStellarAdapter } = await import('../dist/chains/stellar/adapter.js'))
  sdk = await import('@stellar/stellar-sdk')
} catch (e) {
  fail(`mcp/dist not built or a dependency is missing (${e instanceof Error ? e.message : String(e)}). Run: cd mcp && npm run build`)
}
const { Account, Address, Asset, Contract, Keypair, Operation, StrKey, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr } = sdk
const { hash: sha256Of } = sdk // wallet owner mode only: the host's own rule for a contract id

// ── arguments ─────────────────────────────────────────────────────────────────────

const NETWORK = arg('network')
if (NETWORK !== 'testnet' && NETWORK !== 'pubnet') fail('--network must be testnet or pubnet')
const chain = getChainById(NETWORK === 'pubnet' ? 'stellar' : 'stellar-testnet')
if (!chain || chain.ecosystem !== 'stellar') fail('the chain registry has no Stellar entry for that network')
const PUBNET = !chain.testnet
const token = chain.settlementTokens?.[0]
if (!token) fail(`${chain.name} declares no settlement token`)
const DECIMALS = token.decimals

const BASE_URL = (arg('base-url') || 'https://a-identity-backend.onrender.com').replace(/\/+$/, '')
const TOOL = arg('tool') || 'verify_agent'
const TOOL_AGENT = arg('agent') || '#849980'
const PAYEE_CHECK_REPORT_ONLY = arg('payee-check') === 'report-only'

// Wallet owner mode (--vault): the owner signs every owner step in a browser wallet, and this
// script plays only the agent on a vault that already exists.
const VAULT = arg('vault')
if (flag('vault') && !VAULT) fail('--vault needs the vault contract id (C..., 56 characters)')
if (VAULT && !StrKey.isValidContract(VAULT)) fail(`--vault ${VAULT} is not a Soroban contract id (C..., 56 characters)`)
const ATTACH = Boolean(VAULT)
const HELD_PAYMENT_TIMEOUT = 900 // seconds the payment held for the freeze stays valid
const waitArg = (name, def, max) => {
  const given = arg(name)
  if (!given) return def
  if (!/^\d+$/.test(given) || Number(given) > max) fail(`--${name} must be a whole number of seconds, at most ${max}`)
  return Number(given)
}
// Below the held payment's timeout, with room to submit it.
const WAIT_FREEZE = waitArg('wait-freeze', 780, HELD_PAYMENT_TIMEOUT - 60)
const WAIT_WITHDRAW = waitArg('wait-withdraw', 900, 3600)
const OWNER_SIGNED = "the owner's wallet (not this script)"

const toRaw = (s, name) => {
  if (!/^\d+(\.\d{1,7})?$/.test(s)) fail(`--${name} must be a decimal USDC amount with at most ${DECIMALS} decimals`)
  const [w, f = ''] = s.split('.')
  return BigInt(w) * 10n ** BigInt(DECIMALS) + BigInt(f.padEnd(DECIMALS, '0'))
}
const human = (raw) => {
  const n = BigInt(raw)
  const s = (n < 0n ? -n : n).toString().padStart(DECIMALS + 1, '0')
  const out = `${s.slice(0, -DECIMALS)}.${s.slice(-DECIMALS)}`.replace(/\.?0+$/, '')
  return (n < 0n ? '-' : '') + out
}

// Dust by design. The caps are the same on both networks so a rehearsal is the run it rehearses.
const CAPS = { deposit: toRaw('0.05', 'deposit'), 'daily-cap': toRaw('1', 'daily-cap'), 'per-payment': toRaw('0.25', 'per-payment') }
const DEPOSIT = toRaw(arg('deposit') || '0.05', 'deposit')
const DAILY_CAP = toRaw(arg('daily-cap') || '0.01', 'daily-cap')
const PER_PAYMENT = toRaw(arg('per-payment') || '0.01', 'per-payment')
for (const [name, v] of [['deposit', DEPOSIT], ['daily-cap', DAILY_CAP], ['per-payment', PER_PAYMENT]]) {
  if (v <= 0n) fail(`--${name} must be above 0 (in this contract 0 means no limit)`)
  if (v > CAPS[name]) fail(`--${name} ${human(v)} is above the journey's cap of ${human(CAPS[name])} USDC. The journey runs on dust, on every network.`)
}
if (PER_PAYMENT > DAILY_CAP) fail('--per-payment must not be above --daily-cap')

// ── the wasm: never v0.1.0 for a new vault, never an unrecorded build on pubnet ──────

const wasmHash = (arg('wasm-hash') || chain.contracts.spendVaultWasmHash || '').toLowerCase()
const allKnown = CHAINS.filter((c) => c.ecosystem === 'stellar').flatMap((c) => c.contracts.knownVaultWasmHashes ?? [])
const knownBuild = allKnown.find((k) => k.hash.toLowerCase() === wasmHash)
const wasmBlock = !/^[0-9a-f]{64}$/.test(wasmHash)
  ? 'no wasm hash: the registry names none for this network, so pass --wasm-hash <64 hex>'
  : knownBuild?.version === 'v0.1.0'
    ? `wasm ${wasmHash} is the v0.1.0 build. New vaults deploy the current version only, so this script refuses it. ` +
      (arg('wasm-hash') ? '' : `The registry still names v0.1.0 as ${chain.name}'s vault code, which means no current-version code is recorded on this network yet: upload it, record its hash in the registry, then pass --wasm-hash.`)
    : PUBNET && !knownBuild
      ? `wasm ${wasmHash} is not a build the chain registry records (knownVaultWasmHashes). On pubnet a vault is never created from bytes without a release receipt.`
      : ''

// ── mode ──────────────────────────────────────────────────────────────────────────

const OWNER_ENV = `STELLAR_JOURNEY_${PUBNET ? 'PUBNET' : 'TESTNET'}_OWNER_SECRET`
const AGENT_ENV = `STELLAR_JOURNEY_${PUBNET ? 'PUBNET' : 'TESTNET'}_AGENT_SECRET`
const ownerSecret = process.env[OWNER_ENV]?.trim()
const agentSecret = process.env[AGENT_ENV]?.trim()
// Wallet owner mode needs the agent key alone: the owner signs in the wallet.
const haveKeys = ATTACH ? Boolean(agentSecret) : Boolean(ownerSecret && agentSecret)
if (!ATTACH && Boolean(ownerSecret) !== Boolean(agentSecret)) fail(`set both ${OWNER_ENV} and ${AGENT_ENV}, or neither`)
// A malformed key is named, never echoed, and never reaches a stack trace.
for (const [name, v] of [[OWNER_ENV, ownerSecret], [AGENT_ENV, agentSecret]]) {
  if (v && !StrKey.isValidEd25519SecretSeed(v)) fail(`${name} is set but is not a Stellar secret seed (S...). Its value was not printed.`)
}

const preparedReasons = []
if (!flag('execute')) preparedReasons.push('--execute was not passed')
if (PUBNET && !flag('i-understand-real-money')) preparedReasons.push('--i-understand-real-money was not passed, and pubnet moves real USDC and XLM')
if (!ATTACH && PUBNET && !haveKeys) preparedReasons.push(`${OWNER_ENV} and ${AGENT_ENV} are not both set, and nothing is generated on pubnet`)
if (ATTACH && !haveKeys) preparedReasons.push(`${AGENT_ENV} is not set, and in wallet owner mode the agent key is never a throwaway: it must be the key the vault names as its agent key`)
const EXECUTE = preparedReasons.length === 0
const THROWAWAY = EXECUTE && !haveKeys // testnet only, by the line above

const server = sorobanServer(chain, {})
const PASSPHRASE = networkPassphrase(chain)
const i128 = (n) => nativeToScVal(BigInt(n), { type: 'i128' })
const addr = (a) => new Address(a).toScVal()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const iso = (unix) => (unix ? new Date(Number(unix) * 1000).toISOString() : null)
// Stroops offered for inclusion; the resource fee is added by simulation. Mainnet prices its
// contract lane by demand: on 2026-12-24 a call that offered 100 was never included, so a
// real-money run offers 0.01 XLM at most. A refusal has to be included to fail on the ledger.
const INCLUSION_FEE = PUBNET ? '100000' : '1000'

// ── read-only facts every mode needs ─────────────────────────────────────────────────

async function codeEntry(hash) {
  const key = xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(hash, 'hex') }))
  const res = await server.getLedgerEntries(key)
  const e = res.entries[0]
  return { latestLedger: res.latestLedger, liveUntilLedger: e?.liveUntilLedgerSeq ?? null, live: Boolean(e && typeof e.liveUntilLedgerSeq === 'number' && e.liveUntilLedgerSeq > res.latestLedger) }
}

/** The rail's 402 challenge for this network: the price and the receiving account. Free, signs nothing. */
async function quote() {
  const url = `${BASE_URL}/api/x402/stellar/tools/${TOOL}`
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) })
  const body = await res.json().catch(() => ({}))
  if (res.status !== 402 || !Array.isArray(body.accepts)) return { ok: false, url, status: res.status, reason: `expected HTTP 402 with a challenge, got ${res.status}` }
  const req = body.accepts.find((a) => a.network === chain.caip2)
  if (!req) return { ok: false, url, status: 402, reason: `the challenge offers no ${chain.caip2} option (it offers ${body.accepts.map((a) => a.network).join(', ')})` }
  // The challenge is the seller's word. Corroborate it against the registry before paying it.
  if (req.asset !== token.address) return { ok: false, url, status: 402, reason: `the challenge asks for asset ${req.asset}, not the registry's ${token.symbol} ${token.address}` }
  if (!StrKey.isValidEd25519PublicKey(req.payTo)) return { ok: false, url, status: 402, reason: 'the challenge names a payTo that is not a Stellar account' }
  if (req.extra?.networkPassphrase !== PASSPHRASE) return { ok: false, url, status: 402, reason: 'the challenge names a network passphrase that is not the registry\'s' }
  return { ok: true, url, status: 402, payTo: req.payTo, amountRaw: BigInt(req.maxAmountRequired), settledScheme: body.accepts[0]?.extra?.alsoAccepted?.scheme ?? req.extra?.alsoAccepted?.scheme ?? null }
}

async function payeeCheck(account) {
  const url = `${BASE_URL}/api/stellar/payee-check?account=${account}&network=${encodeURIComponent(chain.caip2)}`
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(30000) })
    if (res.status === 404) return { url, httpStatus: 404, status: 'NOT_DEPLOYED', note: 'The backend answered 404: the Stellar payee check is not deployed on this host yet. Only the on-ledger allowlist was checked.' }
    const body = await res.json().catch(() => ({}))
    if (!res.ok || typeof body.verdict !== 'string') return { url, httpStatus: res.status, status: 'UNAVAILABLE', note: `The payee check answered ${res.status} without a verdict.` }
    return { url, httpStatus: res.status, status: 'ANSWERED', verdict: body.verdict, reasons: body.reasons ?? [], source: body.source ?? null, checkedAt: body.checkedAt ?? null }
  } catch (e) {
    return { url, httpStatus: null, status: 'UNREACHABLE', note: `The payee check could not be reached: ${e instanceof Error ? e.message : String(e)}` }
  }
}

// ── PREPARED: print the exact calls, sign nothing, exit 0 ────────────────────────────

const SALT = randomBytes(32)
function plan({ owner, agent, payTo, priceRaw, vault }) {
  const O = owner ?? `(owner account, from ${OWNER_ENV})`
  const A = agent ?? `(agent account, from ${AGENT_ENV})`
  const P = payTo ?? '(payTo from the 402 challenge)'
  const V = vault ?? '(vault id, derived from the owner and the salt at deploy)'
  const price = priceRaw != null ? priceRaw.toString() : '(amount from the 402 challenge)'
  return [
    { step: '2a', actor: 'owner', what: 'create the vault, sourced and paid by the owner account', call: { source: O, operation: 'createCustomContract', wasmHash, salt: vault ? SALT.toString('hex') : '(32 random bytes, generated at run time)', constructorArgs: { owner: O, operator: A, token: token.address, daily_cap: DAILY_CAP.toString(), auto_approve_max: PER_PAYMENT.toString() } }, expect: 'SUCCESS' },
    { step: '2b', actor: 'owner', what: 'set the limits and turn the allowlist on', call: { source: O, contract: V, function: 'set_policy', args: [DAILY_CAP.toString(), PER_PAYMENT.toString(), true] }, expect: 'SUCCESS' },
    { step: '2c', actor: 'owner', what: 'allow the one payee the agent may pay', call: { source: O, contract: V, function: 'set_allowed', args: [P, true] }, expect: 'SUCCESS' },
    { step: '2d', actor: 'owner', what: `deposit ${human(DEPOSIT)} ${token.symbol} into the vault`, call: { source: O, contract: token.address, function: 'transfer', args: [O, V, DEPOSIT.toString()] }, expect: 'SUCCESS' },
    { step: '3', actor: 'agent', what: 'check the payee before paying', call: { read: [{ contract: V, function: 'is_allowed', args: [P] }, { http: `GET ${BASE_URL}/api/stellar/payee-check?account=${P}&network=${chain.caip2}` }] }, expect: 'is_allowed true; the payee check answers a verdict, or 404 while it is not deployed' },
    { step: '4a', actor: 'agent', what: `pay for one ${TOOL} check from the vault, inside the limit`, call: { source: A, contract: V, function: 'pay', args: [P, price] }, expect: 'SUCCESS' },
    { step: '4b', actor: 'agent', what: 'redeem that payment on the x402 rail and get the check', call: { http: `POST ${BASE_URL}/api/x402/stellar/tools/${TOOL}`, header: 'PAYMENT-SIGNATURE: base64(JSON {x402Version:2, scheme:"exact", network, payload:{txHash, from: vault}})', body: { agentId: TOOL_AGENT } }, expect: 'HTTP 200 with a settlement naming the same hash' },
    { step: '5', actor: 'agent', what: 'a second payment, built beside the first, that takes the day over the daily cap', call: { source: A, contract: V, function: 'pay', args: [P, PER_PAYMENT.toString()] }, expect: 'FAILED on the ledger with the typed error DailyCapExceeded' },
    { step: '6a', actor: 'owner', what: 'freeze the vault', call: { source: O, contract: V, function: 'set_frozen', args: [true] }, expect: 'SUCCESS' },
    { step: '6b', actor: 'agent', what: 'the next payment, built before the freeze and submitted after it', call: { source: A, contract: V, function: 'pay', args: [P, price] }, expect: 'FAILED on the ledger with the typed error Frozen' },
    { step: '7a', actor: 'owner', what: 'unfreeze', call: { source: O, contract: V, function: 'set_frozen', args: [false] }, expect: 'SUCCESS' },
    { step: '7b', actor: 'owner', what: 'withdraw everything the vault still holds', call: { source: O, contract: V, function: 'withdraw', args: [O, '(the vault balance read at that moment)'] }, expect: 'SUCCESS, and the vault balance reads 0' },
  ]
}

if (!EXECUTE) {
  console.log(`PREPARED: nothing was signed and nothing was submitted on ${chain.name} (${chain.caip2}).`)
  for (const r of preparedReasons) console.log(`  because: ${r}`)
  if (ATTACH) await attachPrepared() // wallet owner mode prints its own plan and exits 0
  if (wasmBlock) console.log(`  BLOCKED before any step, even with --execute: ${wasmBlock}`)
  let code = null
  let q = null
  try {
    if (/^[0-9a-f]{64}$/.test(wasmHash)) code = await codeEntry(wasmHash)
  } catch (e) {
    console.log(`  note: the code entry could not be read (${e instanceof Error ? e.message : String(e)})`)
  }
  try {
    q = await quote()
  } catch (e) {
    q = { ok: false, reason: e instanceof Error ? e.message : String(e) }
  }
  const owner = ownerSecret ? Keypair.fromSecret(ownerSecret).publicKey() : undefined
  const agent = agentSecret ? Keypair.fromSecret(agentSecret).publicKey() : undefined
  const out = {
    status: 'PREPARED',
    network: chain.caip2,
    chain: chain.name,
    realMoney: PUBNET,
    reasons: preparedReasons,
    blocked: wasmBlock || null,
    wasm: { hash: wasmHash || null, version: knownBuild?.version ?? null, codeEntry: code, note: code ? (code.live ? 'live read: the code entry is on this network' : 'live read: NO live code entry with this hash on this network') : 'not read' },
    amounts: { depositRaw: DEPOSIT.toString(), dailyCapRaw: DAILY_CAP.toString(), perPaymentRaw: PER_PAYMENT.toString(), decimals: DECIMALS, token: `${token.symbol} ${token.address}` },
    rail: q?.ok ? { live: true, url: q.url, payTo: q.payTo, priceRaw: q.amountRaw.toString() } : { live: false, reason: q?.reason ?? 'not read' },
    keys: { owner: owner ?? `not set (${OWNER_ENV})`, agent: agent ?? `not set (${AGENT_ENV})`, note: PUBNET ? 'pubnet keys are never generated' : 'with neither set, --execute generates throwaway testnet keys and funds them from Friendbot' },
    steps: plan({ owner, agent, payTo: q?.ok ? q.payTo : undefined, priceRaw: q?.ok ? q.amountRaw : undefined }),
    toExecute: PUBNET
      ? `node --env-file=<file holding ${OWNER_ENV} and ${AGENT_ENV}> scripts/stellar-journey.mjs --network pubnet --wasm-hash <current version> --execute --i-understand-real-money`
      : 'node scripts/stellar-journey.mjs --network testnet --execute',
  }
  console.log(JSON.stringify(out, null, 2))
  process.exit(0)
}

// ── EXECUTE ───────────────────────────────────────────────────────────────────────

// Wallet owner mode creates no vault, so the wasm guards for a NEW vault do not apply to it:
// the code that vault runs is read from the ledger instead (attachRun).
if (!ATTACH && wasmBlock) fail(wasmBlock)
const code = ATTACH ? { live: true, liveUntilLedger: null, latestLedger: null } : await codeEntry(wasmHash)
if (!code.live) fail(`no live code entry for ${wasmHash} on ${chain.name} (latest ledger ${code.latestLedger}). Nothing was submitted.`)

const report = {
  title: PUBNET ? 'Stellar reference journey, MAINNET RUN' : 'Stellar reference journey, TESTNET REHEARSAL',
  disclaimer: PUBNET
    ? 'MAINNET (PUBNET) RUN. REAL USDC AND XLM MOVED, AT DUST AMOUNTS.'
    : 'TESTNET REHEARSAL. TEST MONEY ONLY. THIS RUN COUNTS FOR NOTHING IN THE SOW 3 SUCCESS METRIC, WHICH IS MAINNET ONLY.',
  network: chain.caip2,
  chain: chain.name,
  script: 'mcp/scripts/stellar-journey.mjs',
  startedAt: new Date().toISOString(),
  finishedAt: null,
  verdict: 'INCOMPLETE',
  backend: { baseUrl: BASE_URL, commit: null },
  wasm: { hash: wasmHash, version: knownBuild?.version ?? 'unrecorded', codeLiveUntilLedger: code.liveUntilLedger },
  token: { symbol: token.symbol, contract: token.address, decimals: DECIMALS },
  policy: { depositRaw: DEPOSIT.toString(), dailyCapRaw: DAILY_CAP.toString(), perPaymentRaw: PER_PAYMENT.toString() },
  accounts: { owner: null, agent: null, payTo: null, vault: null, keys: THROWAWAY ? 'throwaway testnet keys generated for this run and funded by Friendbot; the seeds were never printed or stored' : `read from ${OWNER_ENV} and ${AGENT_ENV}` },
  setup: [],
  steps: [],
  found: [],
}
if (arg('note')) report.found.push(`Note recorded by whoever ran this: ${arg('note')}`)

const OUT_PREFIX = (() => {
  const given = arg('out')
  if (given) return resolve(process.cwd(), given)
  const day = report.startedAt.slice(0, 10) + (ATTACH ? '-wallet-owner' : '')
  const base = PUBNET ? resolve(REPO, `reports/stellar-journey/mainnet-runs/pubnet-${day}`) : resolve(REPO, `reports/stellar-journey/rehearsals/testnet-${day}`)
  // A dated record is never overwritten: a second run the same day gets its own time suffix.
  return existsSync(`${base}.json`) ? `${base}-${report.startedAt.slice(11, 19).replace(/:/g, '')}` : base
})()

const row = (list, r) => {
  list.push(r)
  const tag = r.txHash ? ` ${r.txHash}` : ''
  console.log(`[${r.step}] ${r.status}${tag}  ${r.what}${r.typedError ? `  (${r.typedError.name})` : ''}`)
  if (r.explorerUrl) console.log(`      ${r.explorerUrl}`)
  return r
}

/** What a thrown value says. A JSON-RPC error arrives as a bare object, which String() would print as [object Object]. */
const say = (e) => (e instanceof Error ? e.message : typeof e === 'object' && e !== null ? JSON.stringify(e) : String(e))

/**
 * One read, one simulation or one send, tried again when the node itself does not answer.
 *
 * A public RPC node drops a request now and then: on 2026-12-24 mainnet answered one vault read
 * in four with a bare error object. A run that has already moved money must not end on that, so
 * every call that is safe to repeat goes through here: reads, simulations, and the send of an
 * already signed transaction (the same bytes twice are one transaction). A refusal the contract
 * itself gives in simulation is an answer, not a failure of the node, and is never tried again.
 */
async function retry(what, fn, tries = 5) {
  let last
  for (let i = 0; i < tries; i += 1) {
    try {
      return await fn()
    } catch (e) {
      last = e
      if (e instanceof Error && /HostError/.test(e.message)) throw e
      if (i + 1 < tries) await sleep(2000 * (i + 1))
    }
  }
  throw new Error(`${what} did not answer in ${tries} tries: ${say(last)}`)
}

async function waitFor(hash) {
  const read = () => retry('reading the transaction', () => server.getTransaction(hash))
  let got = await read()
  for (let i = 0; i < 60 && got.status === rpc.Api.GetTransactionStatus.NOT_FOUND; i += 1) {
    await sleep(1500)
    got = await read()
  }
  return got
}

/** Submit a signed transaction and describe how it ended, from the network's own answer. */
async function land(tx, calledContract) {
  let sent
  for (let attempt = 0; ; attempt += 1) {
    sent = await retry('sending the transaction', () => server.sendTransaction(tx))
    // A busy node answers TRY_AGAIN_LATER and keeps nothing: the same signed bytes go again.
    if (sent.status === 'TRY_AGAIN_LATER' && attempt < 8) {
      await sleep(4000)
      continue
    }
    if (sent.status !== 'ERROR') break
    // A refusal is believed only after the ledger is asked: a send that went out twice (its first
    // answer lost) is refused as its own repeat once the first one landed, and a node a ledger
    // behind refuses a sequence number that is in fact the next one. So the same bytes go again,
    // twice at most, before the run says the network rejected them.
    const seen = await retry('reading the transaction', () => server.getTransaction(sent.hash)).catch(() => null)
    if (seen && seen.status !== rpc.Api.GetTransactionStatus.NOT_FOUND) break
    if (attempt >= 2) return { landed: false, txHash: sent.hash, onLedger: 'REJECTED_BEFORE_LEDGER', detail: sent.errorResult?.result?.type ?? 'rejected by the node' }
    await sleep(3000)
  }
  const got = await waitFor(sent.hash)
  if (got.status === rpc.Api.GetTransactionStatus.NOT_FOUND) return { landed: false, txHash: sent.hash, onLedger: 'NOT_FOUND', detail: 'not seen within 90 seconds' }
  let fee = null
  try {
    // This SDK's XDR types expose fields as properties (older ones as methods); read either.
    const fc = got.resultXdr.feeCharged
    fee = (typeof fc === 'function' ? fc.call(got.resultXdr) : fc).toString()
  } catch {
    /* an answer without a result keeps a null fee rather than an invented one */
  }
  const out = { landed: true, txHash: sent.hash, onLedger: got.status, ledger: got.ledger ?? null, createdAt: iso(got.createdAt), feeChargedStroops: fee, explorerUrl: txUrl(chain, sent.hash), raw: got }
  if (got.status === rpc.Api.GetTransactionStatus.FAILED && calledContract) {
    const e = failureErrorIn(got, calledContract)
    if (e) out.typedError = { code: e.code, name: (e.ours ? errorName(e.code) : undefined) ?? null, raisedBy: e.from ?? calledContract, source: 'decoded from the failed transaction\'s diagnostic events' }
  }
  return out
}

/** Build one Soroban call with a real footprint (simulate, assemble) and sign it. Throws when simulation refuses. */
async function buildCall(kp, op, sequence) {
  const account = sequence != null ? new Account(kp.publicKey(), sequence) : await retry('reading the account', () => server.getAccount(kp.publicKey()))
  const tx = new TransactionBuilder(account, { fee: INCLUSION_FEE, networkPassphrase: PASSPHRASE }).addOperation(op).setTimeout(600).build()
  const prepared = await retry('simulating the call', () => server.prepareTransaction(tx))
  prepared.sign(kp)
  return prepared
}

/** What a plain client sees for a refused call: a simulation error, no transaction. */
async function simulateRefusal(source, op, calledContract) {
  const account = await retry('reading the account', () => server.getAccount(source))
  const tx = new TransactionBuilder(account, { fee: INCLUSION_FEE, networkPassphrase: PASSPHRASE }).addOperation(op).setTimeout(60).build()
  const sim = await retry('simulating the call', () => server.simulateTransaction(tx))
  if (!rpc.Api.isSimulationError(sim)) return { refused: false }
  const e = errorIn(sim.error, calledContract)
  return { refused: true, code: e?.code ?? null, name: e && e.ours ? (errorName(e.code) ?? null) : null }
}

async function view(contract, fn, args = []) {
  const tx = new TransactionBuilder(new Account(READ_ONLY_SOURCE, '0'), { fee: INCLUSION_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(new Contract(contract).call(fn, ...args))
    .setTimeout(60)
    .build()
  const sim = await retry('simulating the call', () => server.simulateTransaction(tx))
  if (rpc.Api.isSimulationError(sim)) throw new Error(`${fn} could not be read: ${sim.error}`)
  return scValToNative(sim.result.retval)
}

const strip = (r) => {
  const { raw: _raw, landed: _landed, onLedger, ...rest } = r
  return { ...rest, onLedger }
}

/** Record one on-chain step. `expect` is SUCCESS or FAILED; anything else ends the journey as a failure of the journey. */
async function chainStep({ step, actor, what, call, tx, calledContract, expect, expectError, caption }) {
  const r = await land(tx, calledContract)
  const matched = r.landed && r.onLedger === expect && (!expectError || r.typedError?.name === expectError)
  const status = !matched ? 'UNEXPECTED' : expect === 'FAILED' ? 'REFUSED_ON_LEDGER' : 'SUCCESS'
  // The caption says what the step showed, so a step that did not end as expected carries none:
  // the run 1 report of 2026-12-24 printed "the ledger refused the payment with Frozen" for a
  // payment that never reached a ledger.
  row(report.steps, { step, actor, what, status, expected: expectError ? `${expect} with ${expectError}` : expect, call, caption: matched ? (caption ?? null) : null, ...strip(r) })
  if (!matched) throw new Error(`step ${step} ended ${r.onLedger}${r.typedError ? ` (${r.typedError.name ?? `#${r.typedError.code}`})` : ''}${r.detail ? `: ${r.detail}` : ''}, expected ${expect}${expectError ? ` with ${expectError}` : ''}`)
  return r
}

function writeReport() {
  report.finishedAt = new Date().toISOString()
  mkdirSync(dirname(OUT_PREFIX), { recursive: true })
  writeFileSync(`${OUT_PREFIX}.json`, JSON.stringify(report, null, 2) + '\n')
  const link = (r) => (r.txHash && r.explorerUrl ? `[${r.txHash.slice(0, 12)}...](${r.explorerUrl})` : 'no transaction')
  const cell = (s) => String(s ?? '').replace(/\|/g, '/').replace(/\n/g, ' ')
  const table = (rows) =>
    ['| Step | Who | What | Result | Typed error | Transaction | Ledger | Fee (stroops) | Closed at (UTC) |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- |']
      .concat(rows.map((r) => `| ${r.step} | ${r.actor} | ${cell(r.what)} | ${r.status} | ${r.typedError ? `${r.typedError.name ?? ''} (#${r.typedError.code})` : ''} | ${link(r)} | ${r.ledger ?? ''} | ${r.feeChargedStroops ?? ''} | ${r.createdAt ?? ''} |`))
      .join('\n')
  const captions = report.steps.filter((r) => r.explorerUrl && r.caption).map((r) => `- Step ${r.step}, ${r.explorerUrl} : ${r.caption}`)
  const md = [
    `# ${report.title}, ${report.startedAt.slice(0, 10)}`,
    '',
    `**${report.disclaimer}**`,
    '',
    `Written by \`${report.script}\` from what the network answered. Verdict of this run: **${report.verdict}**.`,
    '',
    `- Network: ${report.chain} (\`${report.network}\`)`,
    `- Started ${report.startedAt}, finished ${report.finishedAt}`,
    `- Vault code: \`${report.wasm.hash}\` (${report.wasm.version}), live until ledger ${report.wasm.codeLiveUntilLedger}`,
    `- Vault: ${report.accounts.vault ? `[\`${report.accounts.vault}\`](${addressUrl(chain, report.accounts.vault)})` : 'not created'}`,
    `- Owner: ${report.accounts.owner ? `[\`${report.accounts.owner}\`](${addressUrl(chain, report.accounts.owner)})` : 'none'}`,
    `- Agent (operator): ${report.accounts.agent ? `[\`${report.accounts.agent}\`](${addressUrl(chain, report.accounts.agent)})` : 'none'}`,
    `- Payee (the rail's receiving account): ${report.accounts.payTo ? `[\`${report.accounts.payTo}\`](${addressUrl(chain, report.accounts.payTo)})` : 'none'}`,
    `- Keys: ${report.accounts.keys}`,
    ATTACH
      ? `- Policy, read from the vault on the ledger: daily cap ${human(report.policy.dailyCapRaw)}, per payment ${human(report.policy.perPaymentRaw)} ${report.token.symbol}, allowlist ${report.policy.allowlistEnabled ? 'on' : 'off'}; at the start the vault held ${human(report.policy.balanceAtStartRaw ?? 0)} and had spent ${human(report.policy.spentTodayAtStartRaw ?? 0)} ${report.token.symbol} that UTC day`
      : `- Policy: deposit ${human(report.policy.depositRaw)}, daily cap ${human(report.policy.dailyCapRaw)}, per payment ${human(report.policy.perPaymentRaw)} ${report.token.symbol}`,
    `- Backend: ${report.backend.baseUrl} (commit ${report.backend.commit ?? 'not read'})`,
    '',
    '## The journey',
    '',
    'SUCCESS is a transaction the ledger applied. REFUSED_ON_LEDGER is a transaction the ledger included and FAILED with the contract\'s own typed error, which is the expected result of that step. READ is a live read with no transaction. SIMULATED is a refusal that exists only in simulation: context, never evidence.',
    '',
    ...(ATTACH
      ? [
          'Wallet owner mode: the rows whose actor is the owner (2a to 2d, 6a, 7a, 7b) were signed by the owner in a browser wallet, not by this script. The script found them on the ledger afterwards, in the owner account\'s transactions on Horizon, and decoded each from its envelope. NOT_FOUND means the script could not find that transaction, and NOT_RUN means a step the script did not reach; neither carries a hash.',
          '',
        ]
      : []),
    table(report.steps),
    '',
    ...(captions.length ? ['### How to read each link', '', ...captions, ''] : []),
    ...(report.setup.length ? ['## Setup (not part of the journey)', '', table(report.setup), ''] : []),
    '## Found during this run',
    '',
    ...(report.found.length ? report.found.map((f) => `- ${f}`) : ['- Nothing broke.']),
    '',
    `The machine-readable record of this run is the JSON file beside this one.`,
    '',
  ].join('\n')
  writeFileSync(`${OUT_PREFIX}.md`, md)
  console.log(`report: ${OUT_PREFIX}.json`)
  console.log(`report: ${OUT_PREFIX}.md`)
}

async function classicTx(kp, ops, step, what) {
  const account = await server.getAccount(kp.publicKey())
  const b = new TransactionBuilder(account, { fee: INCLUSION_FEE, networkPassphrase: PASSPHRASE })
  for (const op of ops) b.addOperation(op)
  const tx = b.setTimeout(600).build()
  tx.sign(kp)
  const r = await land(tx)
  row(report.setup, { step, actor: 'owner', what, status: r.onLedger === 'SUCCESS' ? 'SUCCESS' : 'UNEXPECTED', ...strip(r) })
  if (r.onLedger !== 'SUCCESS') throw new Error(`setup ${step} ended ${r.onLedger}${r.detail ? `: ${r.detail}` : ''}`)
}

async function usdcBalance(account) {
  try {
    return BigInt(await view(token.address, 'balance', [addr(account)]))
  } catch {
    return 0n // no trustline reads as a missing entry, which is a balance of nothing
  }
}

// ── WALLET OWNER MODE (--vault) ───────────────────────────────────────────────────────
//
// The owner signs in a browser wallet and this script plays only the agent. Everything from
// here to the full run below serves that mode alone; the full mode calls none of it. The two
// functions the PREPARED branch reaches (attachPrepared, attachFacts and what they call) use
// only names declared above that branch.

/** The wasm hash a deployed contract runs, read from its own instance entry. Null when it cannot be read. */
async function contractWasmHash(contractId) {
  try {
    const res = await server.getLedgerEntries(new Contract(contractId).getFootprint())
    const exe = res.entries[0]?.val?.contractData?.val?.instance?.executable
    return exe?.type === 'contractExecutableWasm' ? Buffer.from(exe.wasmHash.toBytes()).toString('hex') : null
  } catch {
    return null
  }
}

/**
 * What would stop the journey on this vault, each as one sentence that says what the owner
 * changes in the wallet. Empty means the agent steps can run. Read-only: decides on values
 * the caller already read.
 */
function attachBlockers({ q, state, stateError, payToAllowed, agentPub }) {
  if (!state) return [`The vault ${VAULT} could not be read on ${chain.name} (${stateError ?? 'no answer'}). Check the contract id and the network.`]
  if (!q.ok) return [`The x402 rail did not offer a payable challenge, so the journey cannot reach step 4: ${q.reason}.`]
  const U = token.symbol
  const out = []
  const cap = BigInt(state.dailyCapRaw)
  const per = BigInt(state.autoApproveMaxRaw)
  const bal = BigInt(state.balanceRaw)
  const spent = BigInt(state.spentTodayRaw)
  const PRICE = q.amountRaw
  if (state.token !== token.address) out.push(`The vault moves the token ${state.token}, not ${chain.name}'s ${U} (${token.address}): create a vault for ${U} in the wallet.`)
  if (agentPub && state.operator !== agentPub)
    out.push(`The vault names ${state.operator} as its agent key, and ${AGENT_ENV} holds the key of ${agentPub}. The agent key is fixed when a vault is created: create a new vault in the wallet with ${agentPub} typed as the agent key, or put this vault's agent key in ${AGENT_ENV}.`)
  if (state.frozen) out.push('The vault is frozen: unfreeze it in the wallet, then run again.')
  const expiry = BigInt(state.sessionKeyExpiry)
  if (expiry !== 0n && expiry < BigInt(Math.floor(Date.now() / 1000)) + 3600n)
    out.push(`The agent key's session ends at ${iso(expiry)}, too soon for this run: in the wallet, move the session expiry at least an hour ahead or set it to 0 for no expiry.`)
  if (!state.allowlistEnabled) out.push(`The vault's allowlist is off: in the wallet, set the limits with the allowlist on, and allow the payee ${q.payTo}.`)
  else if (payToAllowed !== true) out.push(`The rail's receiving account ${q.payTo} is not on the vault's allowlist: allow it in the wallet.`)
  if (cap === 0n) out.push(`The vault has no daily cap (0 means no limit in this contract): set a daily cap of at most ${human(CAPS['daily-cap'])} ${U} in the wallet.`)
  else if (cap > CAPS['daily-cap']) out.push(`The vault's daily cap is ${human(cap)} ${U}, above the journey's dust cap of ${human(CAPS['daily-cap'])}: lower the daily cap in the wallet. The journey runs on dust, on every network.`)
  if (per === 0n) out.push(`The vault has no per-payment limit (0 means no limit in this contract): set one of at most ${human(CAPS['per-payment'])} ${U} in the wallet.`)
  else if (per > CAPS['per-payment'])
    out.push(`The vault's per-payment limit is ${human(per)} ${U}, above the journey's dust cap of ${human(CAPS['per-payment'])}: lower it in the wallet. The refused payment of step 5 is built at that limit, so it has to be dust.`)
  if (per !== 0n && PRICE > per) out.push(`The check costs ${human(PRICE)} ${U}, above the vault's per-payment limit of ${human(per)}: raise the per-payment limit in the wallet to at least ${human(PRICE)}.`)
  // The arithmetic of steps 4 to 6, only once the limits themselves are in range.
  if (cap !== 0n && per !== 0n && cap <= CAPS['daily-cap'] && per <= CAPS['per-payment'] && PRICE <= per) {
    const fits = cap - spent // what the day still allows
    if (spent + PRICE * 2n > cap)
      out.push(`The vault has spent ${human(spent)} ${U} this UTC day, and two checks of ${human(PRICE)} would pass the daily cap of ${human(cap)}, so the payment of step 6 could not be built: raise the daily cap in the wallet, or run after 00:00 UTC.`)
    else if (spent + per > cap)
      out.push(`A payment at the per-payment limit (${human(per)} ${U}) no longer fits the daily cap of ${human(cap)} after the ${human(spent)} spent this UTC day, so the refused payment of step 5 could not be built: in the wallet, set the per-payment limit to ${human(fits)} or raise the daily cap.`)
    else if (spent + PRICE + per <= cap)
      out.push(`The limits leave room for a second payment at the ceiling (${human(spent)} spent, one check of ${human(PRICE)} and one payment of ${human(per)} stay within the daily cap of ${human(cap)} ${U}), so step 5 would not be refused: in the wallet, ${fits <= CAPS['per-payment'] ? `set the per-payment limit to ${human(fits)}` : `lower the daily cap to ${human(spent + per)}`}.`)
    const need = per > PRICE * 2n ? per : PRICE * 2n
    if (bal < need) out.push(`The vault holds ${human(bal)} ${U}, and the journey needs ${human(need)} in it (the refused payment is built at the per-payment limit and must be valid on its own): deposit at least ${human(need - bal)} more in the wallet.`)
  }
  return out
}

/** Everything the agent can know before it signs: the rail's quote, the vault as the ledger has it, and what would stop the run. */
async function attachFacts(agentPub) {
  let q
  try {
    q = await quote()
  } catch (e) {
    q = { ok: false, reason: e instanceof Error ? e.message : String(e) }
  }
  let state = null
  let stateError = null
  try {
    state = await retry('reading the vault', () => createStellarAdapter(chain).readVault(VAULT, {}), 4)
  } catch (e) {
    stateError = say(e)
  }
  const vaultWasm = await contractWasmHash(VAULT)
  const build = vaultWasm ? allKnown.find((k) => k.hash.toLowerCase() === vaultWasm) : undefined
  let payToAllowed = null
  if (state && q.ok) {
    try {
      payToAllowed = (await view(VAULT, 'is_allowed', [addr(q.payTo)])) === true
    } catch {
      payToAllowed = null
    }
  }
  return { q, state, stateError, vaultWasm, build, payToAllowed, blockers: attachBlockers({ q, state, stateError, payToAllowed, agentPub }) }
}

/** The whole journey in this mode, in order: who does each step, and where. Signs nothing. */
function attachPlan({ owner, agentPub, payTo, priceRaw, ceilingRaw }) {
  const O = owner ?? '(the owner account the vault names)'
  const A = agentPub ?? `(agent account, from ${AGENT_ENV})`
  const P = payTo ?? '(payTo from the 402 challenge)'
  const price = priceRaw != null ? priceRaw.toString() : '(amount from the 402 challenge)'
  const ceiling = ceilingRaw != null ? ceilingRaw.toString() : "(the vault's per-payment limit)"
  const wallet = (step, what) => ({ step, actor: 'owner', where: 'a browser wallet', signedBy: OWNER_SIGNED, what, expect: 'SUCCESS, found on the ledger afterwards and listed with its hash' })
  return [
    wallet('2a', `create the vault with ${A} typed as the agent key`),
    wallet('2b', 'set the limits with the allowlist on'),
    wallet('2c', `allow the payee ${P}`),
    wallet('2d', 'deposit'),
    { step: '3', actor: 'agent', what: 'check the payee before paying', call: { read: [{ contract: VAULT, function: 'is_allowed', args: [P] }, { http: `GET ${BASE_URL}/api/stellar/payee-check?account=${P}&network=${chain.caip2}` }] }, expect: 'is_allowed true; the payee check answers a verdict, or 404 while it is not deployed' },
    { step: '4a', actor: 'agent', what: `pay for one ${TOOL} check from the vault, inside the limit`, call: { source: A, contract: VAULT, function: 'pay', args: [P, price] }, expect: 'SUCCESS' },
    { step: '4b', actor: 'agent', what: 'redeem that payment on the x402 rail and get the check', call: { http: `POST ${BASE_URL}/api/x402/stellar/tools/${TOOL}`, header: 'PAYMENT-SIGNATURE: base64(JSON {x402Version:2, scheme:"exact", network, payload:{txHash, from: vault}})', body: { agentId: TOOL_AGENT } }, expect: 'HTTP 200 with a settlement naming the same hash' },
    { step: '5', actor: 'agent', what: "a second payment at the vault's per-payment limit, built beside the first, that takes the day over the daily cap", call: { source: A, contract: VAULT, function: 'pay', args: [P, ceiling] }, expect: 'FAILED on the ledger with the typed error DailyCapExceeded' },
    wallet('6a', `freeze the vault, when this script prints NOW FREEZE THE VAULT IN YOUR WALLET (it waits up to ${WAIT_FREEZE} seconds)`),
    { step: '6b', actor: 'agent', what: 'the next payment, built before the freeze and submitted after it', call: { source: A, contract: VAULT, function: 'pay', args: [P, price] }, expect: 'FAILED on the ledger with the typed error Frozen' },
    wallet('7a', `unfreeze, when this script prints NOW UNFREEZE AND WITHDRAW IN YOUR WALLET (it waits up to ${WAIT_WITHDRAW} seconds)`),
    wallet('7b', `withdraw everything the vault still holds to ${O}`),
  ]
}

/** PREPARED in wallet owner mode: the vault's live state, what would stop the run, and the plan. Signs nothing, exits 0. */
async function attachPrepared() {
  const agentPub = agentSecret ? Keypair.fromSecret(agentSecret).publicKey() : undefined
  const f = await attachFacts(agentPub)
  const s = f.state
  const out = {
    status: 'PREPARED',
    mode: 'wallet-owner',
    network: chain.caip2,
    chain: chain.name,
    realMoney: PUBNET,
    reasons: preparedReasons,
    blocked: f.blockers.length ? f.blockers : null,
    vault: {
      id: VAULT,
      url: addressUrl(chain, VAULT),
      note: s ? 'live read of the vault (simulation, no transaction)' : `the vault could not be read: ${f.stateError}`,
      owner: s?.owner ?? null,
      agentKey: s?.operator ?? null,
      token: s?.token ?? null,
      dailyCapRaw: s?.dailyCapRaw ?? null,
      perPaymentRaw: s?.autoApproveMaxRaw ?? null,
      allowlistEnabled: s?.allowlistEnabled ?? null,
      frozen: s?.frozen ?? null,
      balanceRaw: s?.balanceRaw ?? null,
      spentTodayRaw: s?.spentTodayRaw ?? null,
      sessionKeyExpiry: s?.sessionKeyExpiry ?? null,
      readAtLedger: s?.ledger ?? null,
      payeeAllowed: f.payToAllowed,
      wasm: { hash: f.vaultWasm, version: f.build?.version ?? (f.vaultWasm ? 'unrecorded' : null), source: "read from the vault's own instance entry" },
    },
    amounts: { decimals: DECIMALS, token: `${token.symbol} ${token.address}`, dustCaps: { dailyCapRaw: CAPS['daily-cap'].toString(), perPaymentRaw: CAPS['per-payment'].toString() } },
    rail: f.q.ok ? { live: true, url: f.q.url, payTo: f.q.payTo, priceRaw: f.q.amountRaw.toString() } : { live: false, reason: f.q.reason ?? 'not read' },
    keys: { agent: agentPub ?? `not set (${AGENT_ENV})`, owner: 'never read by this script: the owner signs in a browser wallet', note: ownerSecret ? `${OWNER_ENV} is set and ignored in this mode` : 'the agent key is never generated in this mode: it must be the key the vault names as its agent key' },
    steps: attachPlan({ owner: s?.owner, agentPub, payTo: f.q.ok ? f.q.payTo : undefined, priceRaw: f.q.ok ? f.q.amountRaw : undefined, ceilingRaw: s ? BigInt(s.autoApproveMaxRaw) : undefined }),
    toExecute: PUBNET
      ? `node --env-file=<file holding ${AGENT_ENV}> scripts/stellar-journey.mjs --network pubnet --vault ${VAULT} --execute --i-understand-real-money`
      : `node --env-file=<file holding ${AGENT_ENV}> scripts/stellar-journey.mjs --network testnet --vault ${VAULT} --execute`,
  }
  if (f.blockers.length) for (const b of f.blockers) console.log(`  BLOCKED before any step, even with --execute: ${b}`)
  console.log(JSON.stringify(out, null, 2))
  process.exit(0)
}

/**
 * As buildCall, with a longer validity: the payment the agent holds while the owner freezes in the wallet.
 *
 * The sequence is handed in, never read here. Right after the refused payment lands, a public RPC
 * node can still answer with the sequence from before it: on 2026-12-24 mainnet did, the held
 * payment was built on a number the refusal had already used, and the node rejected it with
 * txBadSeq before any ledger saw it. The run knows the number: the purchase and the refusal took
 * the two before it.
 */
async function buildHeldCall(kp, op, sequence) {
  if (sequence == null) throw new Error('the held payment needs the sequence the run has reached')
  const account = new Account(kp.publicKey(), sequence)
  const tx = new TransactionBuilder(account, { fee: INCLUSION_FEE, networkPassphrase: PASSPHRASE }).addOperation(op).setTimeout(HELD_PAYMENT_TIMEOUT).build()
  const prepared = await retry('simulating the call', () => server.prepareTransaction(tx))
  prepared.sign(kp)
  return prepared
}

/** Ask `done` every 3 seconds for up to `seconds`. A read that fails counts as not yet, never as done. */
async function pollUntil(seconds, done) {
  const until = Date.now() + seconds * 1000
  for (;;) {
    try {
      if (await done()) return true
    } catch {
      /* a failed read is not an answer */
    }
    if (Date.now() + 3000 > until) return false
    await sleep(3000)
  }
}

const createMatchCache = new Map() // tx hash -> how a contract creation was matched to the vault

/** One invoke-host-function operation of the owner's, named when it concerns this vault. Null when it does not. */
async function classifyOwnerOp(op, txHash) {
  const func = op.func
  if (func.type === 'hostFunctionTypeInvokeContract') {
    const ic = func.invokeContract
    const contract = Address.fromScAddress(ic.contractAddress).toString()
    const fn = ic.functionName.toString()
    const args = ic.args.map((a) => {
      try {
        return scValToNative(a)
      } catch {
        return undefined
      }
    })
    if (contract === VAULT) {
      if (fn === 'set_policy') return { kind: 'set_policy', call: { contract, function: fn, args: [String(args[0]), String(args[1]), args[2] === true] } }
      if (fn === 'set_allowed') return { kind: 'set_allowed', payee: String(args[0]), allowed: args[1] === true, call: { contract, function: fn, args: [String(args[0]), args[1] === true] } }
      if (fn === 'set_frozen') return { kind: args[0] === true ? 'freeze' : 'unfreeze', call: { contract, function: fn, args: [args[0] === true] } }
      if (fn === 'withdraw') return { kind: 'withdraw', to: String(args[0]), amountRaw: String(args[1]), call: { contract, function: fn, args: [String(args[0]), String(args[1])] } }
      return null
    }
    if (contract === token.address && fn === 'transfer' && String(args[1]) === VAULT) return { kind: 'deposit', from: String(args[0]), amountRaw: String(args[2]), call: { contract, function: fn, args: [String(args[0]), String(args[1]), String(args[2])] } }
    return null
  }
  if (func.type !== 'hostFunctionTypeCreateContractV2' && func.type !== 'hostFunctionTypeCreateContract') return null
  const create = func.type === 'hostFunctionTypeCreateContractV2' ? func.createContractV2 : func.createContract
  // The host's own rule: sha256 over the contract-id preimage (deployer and salt) bound to the network id.
  const derived = StrKey.encodeContract(sha256Of(xdr.HashIdPreimage.envelopeTypeContractId(new xdr.HashIdPreimageContractId({ networkId: sha256Of(Buffer.from(PASSPHRASE)), contractIdPreimage: create.contractIdPreimage })).toXDR()))
  if (derived !== VAULT) return null
  if (!createMatchCache.has(txHash)) {
    let matchedBy = 'the contract id derived from the deployer and the salt in the envelope equals the vault (the RPC no longer holds this transaction, so its return value was not read)'
    try {
      const got = await server.getTransaction(txHash)
      if (got.status === rpc.Api.GetTransactionStatus.SUCCESS && got.returnValue) {
        const made = Address.fromScVal(got.returnValue).toString()
        matchedBy = made === VAULT ? 'the contract id derived from the deployer and the salt in the envelope, and the return value of the transaction on the RPC, both equal the vault' : `the derived contract id equals the vault, but the RPC return value reads ${made}`
      }
    } catch {
      /* the derivation stands on its own */
    }
    createMatchCache.set(txHash, matchedBy)
  }
  const exe = create.executable
  const args = (create.constructorArgs ?? []).map((a) => {
    try {
      return scValToNative(a)
    } catch {
      return undefined
    }
  })
  return {
    kind: 'create',
    wasmHash: exe.type === 'contractExecutableWasm' ? Buffer.from(exe.wasmHash.toBytes()).toString('hex') : null,
    matchedBy: createMatchCache.get(txHash),
    call: { operation: 'createCustomContract', constructorArgs: args.length === 5 ? { owner: String(args[0]), operator: String(args[1]), token: String(args[2]), daily_cap: String(args[3]), auto_approve_max: String(args[4]) } : `${args.length} arguments` },
  }
}

/**
 * The owner account's own successful transactions that concern this vault, newest first, read
 * from Horizon and decoded from each envelope. Nothing here is taken on anyone's word: a row
 * exists only when the envelope the ledger holds names this vault.
 */
async function ownerVaultHistory(owner) {
  if (!StrKey.isValidEd25519PublicKey(owner)) return { ok: false, reason: 'the owner is a contract (a passkey smart account), which has no account transaction list on Horizon to read', scanned: 0, txs: [] }
  const url = `${horizonUrl(chain)}/accounts/${owner}/transactions?order=desc&limit=200&include_failed=false`
  let records
  try {
    const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(30000) })
    if (!res.ok) return { ok: false, url, reason: `Horizon answered ${res.status} for the owner account's transactions`, scanned: 0, txs: [] }
    records = (await res.json())?._embedded?.records ?? []
  } catch (e) {
    return { ok: false, url, reason: `Horizon could not be read for the owner account's transactions (${e instanceof Error ? e.message : String(e)})`, scanned: 0, txs: [] }
  }
  const txs = []
  for (const rec of records) {
    if (rec.successful === false || typeof rec.envelope_xdr !== 'string') continue
    try {
      const parsed = TransactionBuilder.fromXDR(rec.envelope_xdr, PASSPHRASE)
      const inner = parsed.innerTransaction ?? parsed // a fee bump carries the owner's transaction inside
      for (const op of inner.operations ?? []) {
        if (op.type !== 'invokeHostFunction') continue
        const hit = await classifyOwnerOp(op, rec.hash)
        if (hit) txs.push({ ...hit, txHash: rec.hash, ledger: Number(rec.ledger) || null, createdAt: rec.created_at ?? null, feeChargedStroops: rec.fee_charged != null ? String(rec.fee_charged) : null, source: inner.source, feeAccount: rec.fee_account ?? null, feeBump: Boolean(parsed.innerTransaction) })
      }
    } catch {
      /* an envelope this SDK cannot decode is skipped, never guessed at */
    }
  }
  return { ok: true, url, scanned: records.length, txs }
}

async function attachRun() {
  let code = 0
  const incomplete = []
  const agent = Keypair.fromSecret(agentSecret)
  const agentPub = agent.publicKey()
  report.mode = 'wallet-owner'
  report.title = PUBNET ? 'Stellar reference journey, MAINNET RUN, owner in a browser wallet' : 'Stellar reference journey, TESTNET REHEARSAL, owner in a browser wallet'
  report.disclaimer += ' WALLET OWNER MODE: the owner steps (create the vault, limits, allowlist, deposit, freeze, unfreeze, withdraw) were signed by the owner in a browser wallet and are read back from the ledger; this script signed the agent steps only.'
  report.accounts.keys = `only the agent key was read from the environment (${AGENT_ENV}); the owner signs in a browser wallet and this script never holds an owner key`
  report.accounts.agent = agentPub
  report.accounts.vault = VAULT
  try {
    console.log(report.disclaimer)
    if (ownerSecret) console.log(`note: ${OWNER_ENV} is set and ignored in wallet owner mode: the owner signs in the wallet.`)
    const ignored = ['deposit', 'daily-cap', 'per-payment', 'wasm-hash'].filter((n) => arg(n))
    if (ignored.length) console.log(`note: ${ignored.map((n) => `--${n}`).join(', ')} ${ignored.length === 1 ? 'is' : 'are'} ignored in wallet owner mode: the policy and the code are read from the vault on the ledger.`)

    const health = await fetch(`${BASE_URL}/health`, { signal: AbortSignal.timeout(30000) }).then((r) => r.json()).catch(() => null)
    report.backend.commit = health?.commitShort ?? null

    // ── everything read before anything is signed ──────────────────────────────────
    const f = await attachFacts(agentPub)
    const q = f.q
    const state0 = f.state
    if (q.ok) report.accounts.payTo = q.payTo
    const live = f.vaultWasm ? await codeEntry(f.vaultWasm).catch(() => null) : null
    report.wasm = { hash: f.vaultWasm ?? 'not read', version: f.build?.version ?? (f.vaultWasm ? 'unrecorded' : 'not read'), codeLiveUntilLedger: live?.liveUntilLedger ?? null, source: "read from the vault's own instance entry on the ledger" }
    if (state0) {
      report.accounts.owner = state0.owner
      report.policy = {
        source: 'read from the vault on the ledger, not from options',
        depositRaw: state0.balanceRaw, // the full mode's field, kept so both shapes read alike: here it is the balance at the start
        dailyCapRaw: state0.dailyCapRaw,
        perPaymentRaw: state0.autoApproveMaxRaw,
        allowlistEnabled: state0.allowlistEnabled,
        balanceAtStartRaw: state0.balanceRaw,
        spentTodayAtStartRaw: state0.spentTodayRaw,
        vaultDay: state0.day,
        sessionKeyExpiry: state0.sessionKeyExpiry,
        readAtLedger: state0.ledger ?? null,
      }
    }
    console.log(`network ${chain.name} (${chain.caip2}), vault ${VAULT}, wasm ${report.wasm.hash} (${report.wasm.version})`)
    if (f.blockers.length) throw new Error(`${f.blockers.join(' ')} Nothing was submitted.`)
    if (!f.vaultWasm) report.found.push("The wasm hash the vault runs could not be read from its instance entry, so the report does not name the vault's code version.")
    else if (!f.build) report.found.push(`The vault runs wasm ${f.vaultWasm}, which the chain registry does not record as a published build.`)

    const payTo = q.payTo
    const PRICE = q.amountRaw
    const CAP = BigInt(state0.dailyCapRaw)
    const CEILING = BigInt(state0.autoApproveMaxRaw)
    const SPENT = BigInt(state0.spentTodayRaw)
    const owner = state0.owner
    const v = new Contract(VAULT)
    const U = token.symbol
    const P = attachPlan({ owner, agentPub, payTo, priceRaw: PRICE, ceilingRaw: CEILING })
    const callOf = (s) => P.find((p) => p.step === s).call

    // ── the owner's transactions, found on the ledger ──────────────────────────────
    let history = await ownerVaultHistory(owner)
    /** The newest owner transaction `pick` accepts. `fresh` reads Horizon again first, and more tries wait for it: Horizon can trail the RPC by a few seconds. */
    const findOwnerTx = async (pick, tries = 1, fresh = false) => {
      for (let i = 0; i < tries; i += 1) {
        if (i > 0) await sleep(3000)
        if (fresh || i > 0) history = await ownerVaultHistory(owner)
        const hit = history.txs.find(pick)
        if (hit) return hit
      }
      return null
    }
    const ownerRow = (step, what, tx, caption, extra = {}) => {
      if (tx) {
        return row(report.steps, {
          step, actor: 'owner', what, status: 'SUCCESS', expected: "SUCCESS, signed in the owner's wallet", signedBy: OWNER_SIGNED,
          foundBy: "the owner account's transactions on Horizon, decoded from the envelope", call: { source: tx.source, ...tx.call }, caption,
          txHash: tx.txHash, ledger: tx.ledger, createdAt: tx.createdAt, feeChargedStroops: tx.feeChargedStroops, feeAccount: tx.feeAccount, feeBump: tx.feeBump, explorerUrl: txUrl(chain, tx.txHash), ...extra, onLedger: 'SUCCESS',
        })
      }
      const why = history.ok ? `no such transaction among the ${history.scanned} most recent successful transactions of the owner account` : history.reason
      report.found.push(`Step ${step}: the owner's transaction was not found on the ledger (${why}). The row carries no hash.`)
      incomplete.push(`step ${step} was not found on the ledger`)
      return row(report.steps, { step, actor: 'owner', what, status: 'NOT_FOUND', expected: "SUCCESS, signed in the owner's wallet", signedBy: OWNER_SIGNED, note: why })
    }

    // ── step 1: the owner, read from the vault ─────────────────────────────────────
    row(report.steps, { step: '1', actor: 'owner', what: 'the owner account, read from the vault on the ledger; the owner signs in a browser wallet and this script holds no owner key', status: 'READ', expected: 'the owner the vault names', account: owner, accountUrl: addressUrl(chain, owner), signedBy: OWNER_SIGNED })

    // ── step 2: what the owner did in the wallet before this run ───────────────────
    const created = await findOwnerTx((t) => t.kind === 'create')
    ownerRow('2a', created ? `the owner created its own vault in a browser wallet, from wasm ${(created.wasmHash ?? 'unread').slice(0, 8)} (${report.wasm.version}); the owner account sourced the deploy` : 'the owner created its own vault in a browser wallet', created, 'SUCCESS: the vault was created by the owner account itself, signed in the wallet.', created ? { vault: VAULT, matchedBy: created.matchedBy } : {})
    const policySet = await findOwnerTx((t) => t.kind === 'set_policy')
    ownerRow('2b', policySet ? `the owner set the limits (daily cap ${human(policySet.call.args[0])}, per payment ${human(policySet.call.args[1])} ${U}) with the allowlist ${policySet.call.args[2] ? 'on' : 'off'}` : 'the owner set the limits and turned the allowlist on', policySet, 'SUCCESS: limits set in the wallet.')
    const allowedTx = await findOwnerTx((t) => t.kind === 'set_allowed' && t.payee === payTo && t.allowed)
    ownerRow('2c', 'the owner put the one payee on the allowlist', allowedTx, 'SUCCESS: the payee was allowed in the wallet.')
    const deposits = history.txs.filter((t) => t.kind === 'deposit')
    ownerRow('2d', deposits[0] ? `the owner deposited ${human(deposits[0].amountRaw)} ${U} into the vault` : 'the owner deposited into the vault', deposits[0] ?? null, 'SUCCESS: the deposit, signed in the wallet.', deposits.length > 1 ? { otherDeposits: deposits.slice(1).map((d) => ({ txHash: d.txHash, amountRaw: d.amountRaw })) } : {})

    // ── step 3: the agent checks the payee ─────────────────────────────────────────
    const allowed = await view(VAULT, 'is_allowed', [addr(payTo)])
    const strangerAllowed = await view(VAULT, 'is_allowed', [addr(READ_ONLY_SOURCE)])
    const pc = await payeeCheck(payTo)
    const denied = pc.status === 'ANSWERED' && pc.verdict === 'DENY'
    row(report.steps, {
      step: '3', actor: 'agent', what: "the agent checks the payee before paying: the vault's on-ledger allowlist, and the Stellar payee check",
      status: allowed === true && strangerAllowed === false && !(denied && !PAYEE_CHECK_REPORT_ONLY) ? 'READ' : 'UNEXPECTED',
      expected: 'is_allowed(payee) true, is_allowed(an account that was never added) false',
      call: callOf('3'),
      allowlist: { source: 'live read of the vault (simulation, no transaction)', payee: payTo, isAllowed: allowed, anAccountNeverAdded: READ_ONLY_SOURCE, thatAccountIsAllowed: strangerAllowed },
      payeeCheck: pc,
    })
    if (pc.status !== 'ANSWERED') report.found.push(`Step 3: the Stellar payee check did not answer a verdict (${pc.status}, ${pc.url}). ${pc.note} The journey went on with the on-ledger allowlist alone.`)
    if (allowed !== true || strangerAllowed !== false) throw new Error('the on-ledger allowlist did not read as expected: the payee must be allowed and an account nobody added must not be')
    if (denied && !PAYEE_CHECK_REPORT_ONLY) throw new Error(`the payee check answered DENY for ${payTo} (${(pc.reasons ?? []).join('; ')}), so the agent does not pay`)
    if (denied) report.found.push(`Step 3: the payee check answered DENY for the rail's own receiving account (${(pc.reasons ?? []).join('; ')}); the run went on because --payee-check report-only was passed.`)

    // ── steps 4 and 5: two payments built against the same ledger state ────────────
    // As in the full mode: A is the purchase, B a second payment at the vault's own ceiling.
    // Each is inside the policy alone; B lands on top of A and the ledger refuses it.
    const agentAccount = await retry('reading the agent account', () => server.getAccount(agentPub))
    const seq = BigInt(agentAccount.sequenceNumber())
    const payA = await buildCall(agent, v.call('pay', addr(payTo), i128(PRICE)), seq.toString())
    const payB = await buildCall(agent, v.call('pay', addr(payTo), i128(CEILING)), (seq + 1n).toString())

    const paid = await chainStep({ step: '4a', actor: 'agent', what: `the agent pays ${human(PRICE)} ${U} for one ${TOOL} check FROM THE VAULT, inside the limit`, call: callOf('4a'), calledContract: VAULT, tx: payA, expect: 'SUCCESS', caption: `SUCCESS: ${human(PRICE)} ${U} leaves the vault for the payee, through the policy.` })

    const header = Buffer.from(JSON.stringify({ x402Version: 2, scheme: 'exact', network: chain.caip2, payload: { txHash: paid.txHash, from: VAULT } })).toString('base64')
    let served = null
    let lostAnswer = null
    for (let i = 0; i < 6; i += 1) {
      let res
      try {
        res = await fetch(q.url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'PAYMENT-SIGNATURE': header }, body: JSON.stringify({ agentId: TOOL_AGENT }), signal: AbortSignal.timeout(90000) })
      } catch (e) {
        // The payment is on the ledger by now, so an answer lost on the way is asked for again.
        lostAnswer = say(e)
        served = { httpStatus: null, body: { reason: `no answer from the rail: ${lostAnswer}` } }
        await sleep(4000)
        continue
      }
      const body = await res.json().catch(() => ({}))
      served = { httpStatus: res.status, body }
      if (res.status === 200) break
      if (res.status !== 402 && res.status !== 202) break
      await sleep(4000)
    }
    const settlement = served.body?.settlement ?? served.body?.result?._meta?.settlement ?? served.body?._meta?.settlement ?? null
    // One payment is redeemed once. When the rail redeemed it and its answer was lost on the way,
    // asking again gets "already redeemed": the check was paid for and the run goes on, with
    // that said in the report rather than hidden behind a plain SUCCESS.
    const redeemedUnseen = lostAnswer != null && served.httpStatus !== 200 && /already been redeemed/i.test(JSON.stringify(served.body ?? {}))
    if (redeemedUnseen) report.found.push(`Step 4b: the rail's first answer was lost on the way (${lostAnswer}). Asked again, the rail said this payment had already been redeemed, so the check was paid for and redeemed, and its answer never reached the agent.`)
    const servedOk = served.httpStatus === 200 || redeemedUnseen
    row(report.steps, {
      step: '4b', actor: 'agent', what: `the agent redeems that payment on the x402 rail and is served the ${TOOL} check`,
      status: servedOk ? 'SUCCESS' : 'UNEXPECTED', expected: 'HTTP 200', call: callOf('4b'),
      http: { url: q.url, status: served.httpStatus, settlement, reason: servedOk ? null : (served.body?.reason ?? served.body?.error ?? null) },
      txHash: paid.txHash, explorerUrl: paid.explorerUrl, ledger: paid.ledger, feeChargedStroops: null, createdAt: paid.createdAt,
      caption: null,
    })
    if (!servedOk) throw new Error(`the rail answered ${served.httpStatus} for a payment that landed (${served.body?.reason ?? served.body?.error ?? 'no reason given'})`)

    const simB = await simulateRefusal(agentPub, v.call('pay', addr(payTo), i128(CEILING)), VAULT).catch(() => ({ refused: false })) // context only: never ends the run
    const refusedB = await chainStep({
      step: '5', actor: 'agent', what: `a payment outside the limit: ${human(CEILING)} more ${U} would take the day to ${human(SPENT + PRICE + CEILING)}, over the ${human(CAP)} daily cap. Submitted, and refused by the ledger`,
      call: callOf('5'), calledContract: VAULT, tx: payB, expect: 'FAILED', expectError: 'DailyCapExceeded',
      caption: 'FAILED is the evidence here, not a bug: the ledger included the payment and the vault refused it with DailyCapExceeded. No USDC moved.',
    })
    row(report.steps, { step: '5-sim', actor: 'agent', what: 'the same payment tried the plain way: refused in simulation, so no transaction exists', status: 'SIMULATED', expected: 'a simulation refusal with DailyCapExceeded', typedError: simB.refused ? { code: simB.code, name: simB.name, source: 'simulation only' } : null, note: 'Context only. A refusal that exists only in simulation is not evidence; the row above is.' })

    // ── step 6: the owner freezes in the wallet, the agent's held payment is refused ──
    // seq is the agent account before the purchase: the purchase took seq + 1 and the refusal seq + 2
    // (a failed transaction uses its number too), so the held payment is built on seq + 2 and carries seq + 3.
    const payC = await buildHeldCall(agent, v.call('pay', addr(payTo), i128(PRICE)), (seq + 2n).toString())
    console.log(`NOW FREEZE THE VAULT IN YOUR WALLET (the script waits up to ${WAIT_FREEZE} seconds)`)
    const frozenSeen = await pollUntil(WAIT_FREEZE, async () => (await view(VAULT, 'frozen')) === true)
    if (!frozenSeen) {
      const why = `the vault did not read frozen within ${WAIT_FREEZE} seconds, so the payment the agent held was never submitted`
      row(report.steps, { step: '6a', actor: 'owner', what: 'the owner freezes the vault in the wallet', status: 'NOT_FOUND', expected: "SUCCESS, signed in the owner's wallet", signedBy: OWNER_SIGNED, note: why })
      row(report.steps, { step: '6b', actor: 'agent', what: "the agent's next payment, built before the freeze and submitted after it", status: 'NOT_RUN', expected: 'FAILED with Frozen', call: callOf('6b'), note: why })
      report.found.push(`Step 6: ${why}. Steps 6 and 7 did not happen in this run. The vault still holds the owner's money; the owner can withdraw it in the wallet at any time.`)
      incomplete.push('the freeze was not seen in time')
      throw Object.assign(new Error(why), { incomplete: true })
    }
    // The held payment is the evidence and it has a deadline, so it goes out first; the
    // owner's freeze is looked up on the ledger right after and listed before it.
    const rC = await land(payC, VAULT)
    const freezeTx = await findOwnerTx((t) => t.kind === 'freeze' && (refusedB.ledger == null || t.ledger == null || t.ledger >= refusedB.ledger), 10, true)
    ownerRow('6a', 'the owner froze the vault in the wallet', freezeTx, 'SUCCESS: the freeze, signed in the wallet.')
    const matchedC = rC.landed && rC.onLedger === 'FAILED' && rC.typedError?.name === 'Frozen'
    row(report.steps, {
      step: '6b', actor: 'agent', what: `the agent's next payment (${human(PRICE)} ${U}, inside every limit, built before the freeze) is submitted and refused by the ledger`,
      status: matchedC ? 'REFUSED_ON_LEDGER' : 'UNEXPECTED', expected: 'FAILED with Frozen', call: callOf('6b'),
      caption: matchedC ? "FAILED is the evidence here, not a bug: the vault is frozen, so the ledger refused the agent's payment with Frozen. No USDC moved." : null, ...strip(rC),
    })
    if (!matchedC) throw new Error(`step 6b ended ${rC.onLedger}${rC.typedError ? ` (${rC.typedError.name ?? `#${rC.typedError.code}`})` : ''}${rC.detail ? `: ${rC.detail}` : ''}, expected FAILED with Frozen`)
    const simC = await simulateRefusal(agentPub, v.call('pay', addr(payTo), i128(PRICE)), VAULT).catch(() => ({ refused: false })) // context only: never ends the run
    const frozenRead = await view(VAULT, 'frozen').catch(() => null)
    row(report.steps, { step: '6-sim', actor: 'agent', what: 'a fresh payment while frozen: refused in simulation, so no transaction exists', status: 'SIMULATED', expected: 'a simulation refusal with Frozen', typedError: simC.refused ? { code: simC.code, name: simC.name, source: 'simulation only' } : null, frozenReadsAs: frozenRead, note: 'Context only.' })

    // ── step 7: the owner unfreezes and withdraws in the wallet ────────────────────
    console.log(`NOW UNFREEZE AND WITHDRAW IN YOUR WALLET (the script waits up to ${WAIT_WITHDRAW} seconds)`)
    const emptied = await pollUntil(WAIT_WITHDRAW, async () => (await view(VAULT, 'frozen')) === false && BigInt(await view(VAULT, 'balance')) === 0n)
    const after = (t) => rC.ledger == null || t.ledger == null || t.ledger >= rC.ledger
    const unfreezeTx = await findOwnerTx((t) => t.kind === 'unfreeze' && after(t), emptied ? 10 : 1, true)
    ownerRow('7a', 'the owner unfroze the vault in the wallet', unfreezeTx, 'SUCCESS: the unfreeze, signed in the wallet.')
    const withdrawTx = await findOwnerTx((t) => t.kind === 'withdraw' && after(t), emptied ? 10 : 1, true)
    const withdrawals = history.txs.filter((t) => t.kind === 'withdraw' && after(t))
    ownerRow('7b', withdrawTx ? `the owner withdrew ${human(withdrawTx.amountRaw)} ${U} to ${withdrawTx.to === owner ? 'its own account' : withdrawTx.to}` : 'the owner withdrew the rest in the wallet', withdrawTx, withdrawTx ? `SUCCESS: ${human(withdrawTx.amountRaw)} ${U} left the vault, signed in the wallet.` : null, withdrawals.length > 1 ? { otherWithdrawals: withdrawals.slice(1).map((w) => ({ txHash: w.txHash, amountRaw: w.amountRaw })) } : {})
    const state = await retry('reading the vault back', () => createStellarAdapter(chain).readVault(VAULT, {}))
    const asExpected = BigInt(state.balanceRaw) === 0n && state.frozen === false
    row(report.steps, { step: '7-read', actor: 'anyone', what: 'the vault read back after the journey', status: 'READ', expected: 'balance 0, not frozen', asExpected, vaultState: { balanceRaw: state.balanceRaw, frozen: state.frozen, spentTodayRaw: state.spentTodayRaw, dailyCapRaw: state.dailyCapRaw, autoApproveMaxRaw: state.autoApproveMaxRaw, allowlistEnabled: state.allowlistEnabled, owner: state.owner, operator: state.operator, readAtLedger: state.ledger ?? null } })
    if (!asExpected) {
      report.found.push(`Step 7: within ${WAIT_WITHDRAW} seconds the vault did not read as unfrozen and empty. It read frozen ${state.frozen}, balance ${human(state.balanceRaw)} ${U}. The money is the owner's and can be withdrawn in the wallet at any time; this run ends without step 7.`)
      incomplete.push('the unfreeze and the withdrawal were not seen in time')
    }

    report.verdict = report.steps.some((s) => s.status === 'UNEXPECTED') ? 'FAIL' : incomplete.length ? 'INCOMPLETE' : 'PASS'
    if (report.verdict !== 'PASS') code = report.verdict === 'FAIL' ? 1 : 2
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    if (e && e.incomplete) {
      report.verdict = report.steps.some((s) => s.status === 'UNEXPECTED') ? 'FAIL' : 'INCOMPLETE'
      console.error(`journey INCOMPLETE: ${msg}`)
      code = report.verdict === 'FAIL' ? 1 : 2
    } else {
      report.verdict = 'FAIL'
      report.error = msg
      report.found.push(`The run stopped: ${msg}`)
      console.error(`journey FAILED: ${msg}`)
      code = 1
    }
  }
  if (incomplete.length) report.incomplete = incomplete
  report.counts = {
    success: report.steps.filter((s) => s.status === 'SUCCESS' && s.step !== '4b').length,
    refusedOnLedger: report.steps.filter((s) => s.status === 'REFUSED_ON_LEDGER').length,
    unexpected: report.steps.filter((s) => s.status === 'UNEXPECTED').length,
    notFound: report.steps.filter((s) => s.status === 'NOT_FOUND').length,
    notRun: report.steps.filter((s) => s.status === 'NOT_RUN').length,
    signedInTheOwnersWallet: report.steps.filter((s) => s.status === 'SUCCESS' && s.signedBy === OWNER_SIGNED).length,
    signedByThisScript: report.steps.filter((s) => s.actor === 'agent' && s.txHash && s.step !== '4b').length,
  }
  writeReport()
  console.log(`verdict: ${report.verdict}`)
  process.exit(code)
}

if (ATTACH) await attachRun() // wallet owner mode writes its own report and exits

// ── the full run: the script holds both keys ──────────────────────────────────────────

let exitCode = 0
try {
  console.log(report.disclaimer)
  console.log(`network ${chain.name} (${chain.caip2}), wasm ${wasmHash} (${report.wasm.version})`)

  // ── the rail, read before anything is spent ────────────────────────────────────
  const health = await fetch(`${BASE_URL}/health`, { signal: AbortSignal.timeout(30000) }).then((r) => r.json()).catch(() => null)
  report.backend.commit = health?.commitShort ?? null
  const q = await quote()
  if (!q.ok) throw new Error(`the x402 rail did not offer a payable challenge, so the journey cannot reach step 4: ${q.reason}. Nothing was submitted.`)
  const payTo = q.payTo
  const PRICE = q.amountRaw
  report.accounts.payTo = payTo
  if (PRICE <= 0n) throw new Error('the challenge names a price that is not above 0. Nothing was submitted.')
  // Steps 5 and 6 build their payments by simulation, which also reads the vault balance: one
  // at the per-payment ceiling while the vault holds the deposit, one check after the first.
  if (PER_PAYMENT > DEPOSIT || PRICE * 2n > DEPOSIT) throw new Error('the deposit does not cover the payments the journey builds (one at the per-payment ceiling, then a second check), so steps 5 and 6 could not build them once the vault is funded: raise --deposit or lower --per-payment. Nothing was submitted.')
  if (PRICE > PER_PAYMENT) throw new Error(`the check costs ${human(PRICE)}, above the per-payment limit ${human(PER_PAYMENT)}. Nothing was submitted.`)
  if (PRICE + PER_PAYMENT <= DAILY_CAP) throw new Error('the limits leave room for a second payment at the ceiling, so step 5 would not be refused: lower --daily-cap or raise --per-payment. Nothing was submitted.')
  if (PRICE * 2n > DAILY_CAP) throw new Error('the daily cap does not cover two checks, so step 6 could not build its payment. Nothing was submitted.')

  // ── step 1: the owner key ──────────────────────────────────────────────────────
  const owner = ownerSecret ? Keypair.fromSecret(ownerSecret) : Keypair.random()
  const agent = agentSecret ? Keypair.fromSecret(agentSecret) : Keypair.random()
  if (owner.publicKey() === agent.publicKey()) throw new Error('owner and agent are the same key; the contract refuses that (OwnerIsOperator)')
  report.accounts.owner = owner.publicKey()
  report.accounts.agent = agent.publicKey()

  if (THROWAWAY) {
    for (const [who, kp] of [['owner', owner], ['agent', agent]]) {
      const res = await fetch(`${chain.faucet}/?addr=${kp.publicKey()}`, { signal: AbortSignal.timeout(60000) })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(`Friendbot did not fund the ${who} account (${res.status})`)
      const hash = body.hash ?? body.id ?? null
      row(report.setup, { step: `s1-${who}`, actor: 'friendbot', what: `Friendbot creates and funds the throwaway ${who} account`, status: 'SUCCESS', txHash: hash, explorerUrl: hash ? txUrl(chain, hash) : null, ledger: body.ledger ?? null, feeChargedStroops: null, createdAt: body.created_at ?? null })
    }
  }
  // Step 1 says READ, so both accounts are really read before anything is spent: an agent
  // account that does not exist would otherwise stop the run after the vault is funded.
  for (const [who, kp] of [['owner', owner], ['agent', agent]]) {
    let lastError = null
    for (let i = 0; i < 5; i += 1) {
      lastError = await server.getAccount(kp.publicKey()).then(() => null, (e) => e)
      if (!lastError) break
      await sleep(2000)
    }
    if (lastError) throw new Error(`the ${who} account ${kp.publicKey()} could not be read from the ledger (${lastError instanceof Error ? lastError.message : String(lastError)}). It must exist and hold XLM for fees. No vault was created.`)
  }
  row(report.steps, { step: '1', actor: 'owner', what: THROWAWAY ? 'the owner key: a fresh throwaway key (in the browser this is the wallet)' : `the owner key, read from ${OWNER_ENV} (in the browser this is the wallet)`, status: 'READ', expected: 'an account that exists on the ledger', account: owner.publicKey(), accountUrl: addressUrl(chain, owner.publicKey()) })

  // Test money on testnet only: a trustline, then test USDC bought on the testnet order book.
  let ownerUsdc = await usdcBalance(owner.publicKey())
  if (ownerUsdc < DEPOSIT) {
    if (PUBNET) throw new Error(`the owner account holds ${human(ownerUsdc)} ${token.symbol}, less than the ${human(DEPOSIT)} deposit. Nothing is bought or swapped on pubnet: fund the owner account and run again. Nothing was submitted.`)
    const [codeName, issuer] = token.classicAsset.split(':')
    const usdc = new Asset(codeName, issuer)
    const need = human(DEPOSIT - ownerUsdc)
    await classicTx(owner, [Operation.changeTrust({ asset: usdc }), Operation.pathPaymentStrictReceive({ sendAsset: Asset.native(), sendMax: '50', destination: owner.publicKey(), destAsset: usdc, destAmount: need })], 's2', `test money: the owner opens a ${token.symbol} trustline and buys ${need} test ${token.symbol} on the testnet order book`)
    ownerUsdc = await usdcBalance(owner.publicKey())
    if (ownerUsdc < DEPOSIT) throw new Error('the owner still holds too little test USDC after the order-book purchase')
  }

  // ── step 2: the owner creates its own vault, sets limits and allowlist, deposits ──
  const deployOp = Operation.createCustomContract({
    address: new Address(owner.publicKey()),
    wasmHash: Buffer.from(wasmHash, 'hex'),
    salt: SALT,
    constructorArgs: [addr(owner.publicKey()), addr(agent.publicKey()), addr(token.address), i128(DAILY_CAP), i128(PER_PAYMENT)],
  })
  const deployed = await chainStep({
    step: '2a', actor: 'owner', what: `the owner creates its own vault from wasm ${wasmHash.slice(0, 8)} (${report.wasm.version}); the owner account sources and pays the deploy`,
    call: plan({ owner: owner.publicKey(), agent: agent.publicKey(), payTo, priceRaw: PRICE, vault: 'x' })[0].call,
    tx: await buildCall(owner, deployOp), expect: 'SUCCESS', caption: 'SUCCESS: the vault is created by the owner account itself.',
  })
  const vault = Address.fromScVal(deployed.raw.returnValue).toString()
  report.accounts.vault = vault
  report.steps[report.steps.length - 1].vault = vault
  const P = plan({ owner: owner.publicKey(), agent: agent.publicKey(), payTo, priceRaw: PRICE, vault })
  const callOf = (s) => P.find((p) => p.step === s).call
  const v = new Contract(vault)

  await chainStep({ step: '2b', actor: 'owner', what: `the owner sets the limits (daily cap ${human(DAILY_CAP)}, per payment ${human(PER_PAYMENT)} ${token.symbol}) and turns the allowlist on`, call: callOf('2b'), tx: await buildCall(owner, v.call('set_policy', i128(DAILY_CAP), i128(PER_PAYMENT), nativeToScVal(true))), expect: 'SUCCESS', caption: 'SUCCESS: limits set, allowlist on.' })
  await chainStep({ step: '2c', actor: 'owner', what: 'the owner puts the one payee on the allowlist', call: callOf('2c'), tx: await buildCall(owner, v.call('set_allowed', addr(payTo), nativeToScVal(true))), expect: 'SUCCESS', caption: 'SUCCESS: the payee is allowed.' })
  await chainStep({ step: '2d', actor: 'owner', what: `the owner deposits ${human(DEPOSIT)} ${token.symbol} into the vault`, call: callOf('2d'), tx: await buildCall(owner, new Contract(token.address).call('transfer', addr(owner.publicKey()), addr(vault), i128(DEPOSIT))), expect: 'SUCCESS', caption: 'SUCCESS: the deposit.' })

  // ── step 3: the agent checks the payee ─────────────────────────────────────────
  const allowed = await view(vault, 'is_allowed', [addr(payTo)])
  const strangerAllowed = await view(vault, 'is_allowed', [addr(agent.publicKey())])
  const pc = await payeeCheck(payTo)
  const denied = pc.status === 'ANSWERED' && pc.verdict === 'DENY'
  row(report.steps, {
    step: '3', actor: 'agent', what: 'the agent checks the payee before paying: the vault\'s on-ledger allowlist, and the Stellar payee check',
    status: allowed === true && strangerAllowed === false && !(denied && !PAYEE_CHECK_REPORT_ONLY) ? 'READ' : 'UNEXPECTED',
    expected: 'is_allowed(payee) true, is_allowed(an account that was never added) false',
    call: callOf('3'),
    allowlist: { source: 'live read of the vault (simulation, no transaction)', payee: payTo, isAllowed: allowed, anAccountNeverAdded: agent.publicKey(), thatAccountIsAllowed: strangerAllowed },
    payeeCheck: pc,
  })
  if (pc.status !== 'ANSWERED') report.found.push(`Step 3: the Stellar payee check did not answer a verdict (${pc.status}, ${pc.url}). ${pc.note} The journey went on with the on-ledger allowlist alone.`)
  if (allowed !== true || strangerAllowed !== false) throw new Error('the on-ledger allowlist did not read as it was set')
  if (denied && !PAYEE_CHECK_REPORT_ONLY) throw new Error(`the payee check answered DENY for ${payTo} (${(pc.reasons ?? []).join('; ')}), so the agent does not pay`)
  if (denied) report.found.push(`Step 3: the payee check answered DENY for the rail's own receiving account (${(pc.reasons ?? []).join('; ')}); the run went on because --payee-check report-only was passed.`)

  // ── steps 4 and 5: two payments built against the same ledger state ────────────
  // A is the purchase. B is a second payment at the ceiling. Each is inside the policy
  // alone, so each simulates clean and gets a real footprint. A lands; B then lands on top
  // of it, takes the day over the daily cap, and the ledger itself refuses it.
  const agentAccount = await server.getAccount(agent.publicKey())
  const seq = BigInt(agentAccount.sequenceNumber())
  const payA = await buildCall(agent, v.call('pay', addr(payTo), i128(PRICE)), seq.toString())
  const payB = await buildCall(agent, v.call('pay', addr(payTo), i128(PER_PAYMENT)), (seq + 1n).toString())

  const paid = await chainStep({ step: '4a', actor: 'agent', what: `the agent pays ${human(PRICE)} ${token.symbol} for one ${TOOL} check FROM THE VAULT, inside the limit`, call: callOf('4a'), calledContract: vault, tx: payA, expect: 'SUCCESS', caption: `SUCCESS: ${human(PRICE)} ${token.symbol} leaves the vault for the payee, through the policy.` })

  // Redeem the hash on the rail's `settled` scheme. A fresh hash can be a ledger ahead of
  // the host's own RPC, so "payment not found" is retried a few times before it is believed.
  const header = Buffer.from(JSON.stringify({ x402Version: 2, scheme: 'exact', network: chain.caip2, payload: { txHash: paid.txHash, from: vault } })).toString('base64')
  let served = null
  for (let i = 0; i < 6; i += 1) {
    const res = await fetch(q.url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'PAYMENT-SIGNATURE': header }, body: JSON.stringify({ agentId: TOOL_AGENT }), signal: AbortSignal.timeout(90000) })
    const body = await res.json().catch(() => ({}))
    served = { httpStatus: res.status, body }
    if (res.status === 200) break
    if (res.status !== 402 && res.status !== 202) break
    await sleep(4000)
  }
  const settlement = served.body?.settlement ?? served.body?.result?._meta?.settlement ?? served.body?._meta?.settlement ?? null
  // HTTP 200 alone would also be the answer of a route that served for free. The step claims
  // the check was paid from the vault, so the rail's own settlement has to name this hash and
  // this vault as the payer.
  const settledHere = String(settlement?.transaction ?? '').toLowerCase() === paid.txHash.toLowerCase() && settlement?.payer === vault
  const servedOk = served.httpStatus === 200 && settledHere
  const servedReason = servedOk ? null : served.httpStatus === 200 ? 'HTTP 200, but the answer carries no settlement naming this hash with the vault as payer' : (served.body?.reason ?? served.body?.error ?? null)
  row(report.steps, {
    step: '4b', actor: 'agent', what: `the agent redeems that payment on the x402 rail and is served the ${TOOL} check`,
    status: servedOk ? 'SUCCESS' : 'UNEXPECTED', expected: 'HTTP 200 with a settlement naming the same hash and the vault as payer', call: callOf('4b'),
    http: { url: q.url, status: served.httpStatus, settlement, reason: servedReason },
    txHash: paid.txHash, explorerUrl: paid.explorerUrl, ledger: paid.ledger, feeChargedStroops: null, createdAt: paid.createdAt,
    caption: null,
  })
  if (!servedOk) throw new Error(`the rail answered ${served.httpStatus} for a payment that landed (${servedReason ?? 'no reason given'})`)

  const simB = await simulateRefusal(agent.publicKey(), v.call('pay', addr(payTo), i128(PER_PAYMENT)), vault)
  await chainStep({
    step: '5', actor: 'agent', what: `a payment outside the limit: ${human(PER_PAYMENT)} more ${token.symbol} would take the day to ${human(PRICE + PER_PAYMENT)}, over the ${human(DAILY_CAP)} daily cap. Submitted, and refused by the ledger`,
    call: callOf('5'), calledContract: vault, tx: payB, expect: 'FAILED', expectError: 'DailyCapExceeded',
    caption: 'FAILED is the evidence here, not a bug: the ledger included the payment and the vault refused it with DailyCapExceeded. No USDC moved.',
  })
  row(report.steps, { step: '5-sim', actor: 'agent', what: 'the same payment tried the plain way: refused in simulation, so no transaction exists', status: simB.refused ? 'SIMULATED' : 'UNEXPECTED', expected: 'a simulation refusal with DailyCapExceeded', typedError: simB.refused ? { code: simB.code, name: simB.name, source: 'simulation only' } : null, note: 'Context only. A refusal that exists only in simulation is not evidence; the row above is.' })

  // ── step 6: the owner freezes, the agent's next payment is refused ─────────────
  const payC = await buildCall(agent, v.call('pay', addr(payTo), i128(PRICE)))
  await chainStep({ step: '6a', actor: 'owner', what: 'the owner freezes the vault', call: callOf('6a'), tx: await buildCall(owner, v.call('set_frozen', nativeToScVal(true))), expect: 'SUCCESS', caption: 'SUCCESS: the freeze.' })
  await chainStep({
    step: '6b', actor: 'agent', what: `the agent's next payment (${human(PRICE)} ${token.symbol}, inside every limit, built before the freeze) is submitted and refused by the ledger`,
    call: callOf('6b'), calledContract: vault, tx: payC, expect: 'FAILED', expectError: 'Frozen',
    caption: 'FAILED is the evidence here, not a bug: the vault is frozen, so the ledger refused the agent\'s payment with Frozen. No USDC moved.',
  })
  const simC = await simulateRefusal(agent.publicKey(), v.call('pay', addr(payTo), i128(PRICE)), vault)
  const frozenRead = await view(vault, 'frozen')
  row(report.steps, { step: '6-sim', actor: 'agent', what: 'a fresh payment while frozen: refused in simulation, so no transaction exists', status: simC.refused ? 'SIMULATED' : 'UNEXPECTED', expected: 'a simulation refusal with Frozen', typedError: simC.refused ? { code: simC.code, name: simC.name, source: 'simulation only' } : null, frozenReadsAs: frozenRead, note: 'Context only.' })

  // ── step 7: the owner unfreezes and withdraws the rest ─────────────────────────
  await chainStep({ step: '7a', actor: 'owner', what: 'the owner unfreezes the vault', call: callOf('7a'), tx: await buildCall(owner, v.call('set_frozen', nativeToScVal(false))), expect: 'SUCCESS', caption: 'SUCCESS: the unfreeze.' })
  const rest = BigInt(await view(vault, 'balance'))
  const expectedRest = DEPOSIT - PRICE
  if (rest !== expectedRest) report.found.push(`Step 7: the vault held ${human(rest)} before the withdrawal, not the expected ${human(expectedRest)} (deposit minus one check).`)
  await chainStep({ step: '7b', actor: 'owner', what: `the owner withdraws the rest, ${human(rest)} ${token.symbol}, to its own account`, call: { ...callOf('7b'), args: [owner.publicKey(), rest.toString()] }, calledContract: vault, tx: await buildCall(owner, v.call('withdraw', addr(owner.publicKey()), i128(rest))), expect: 'SUCCESS', caption: `SUCCESS: ${human(rest)} ${token.symbol} returns to the owner.` })
  const state = await createStellarAdapter(chain).readVault(vault, {})
  row(report.steps, { step: '7-read', actor: 'anyone', what: 'the vault read back after the journey', status: BigInt(state.balanceRaw) === 0n && state.frozen === false ? 'READ' : 'UNEXPECTED', expected: 'balance 0, not frozen', vaultState: { balanceRaw: state.balanceRaw, frozen: state.frozen, spentTodayRaw: state.spentTodayRaw, dailyCapRaw: state.dailyCapRaw, autoApproveMaxRaw: state.autoApproveMaxRaw, allowlistEnabled: state.allowlistEnabled, owner: state.owner, operator: state.operator, readAtLedger: state.ledger ?? null } })
  if (BigInt(state.balanceRaw) !== 0n) throw new Error(`the vault still holds ${human(state.balanceRaw)} after the withdrawal`)

  report.verdict = report.steps.some((s) => s.status === 'UNEXPECTED') ? 'FAIL' : 'PASS'
} catch (e) {
  report.verdict = 'FAIL'
  report.error = e instanceof Error ? e.message : String(e)
  report.found.push(`The run stopped: ${report.error}`)
  console.error(`journey FAILED: ${report.error}`)
  exitCode = 1
}
report.counts = {
  success: report.steps.filter((s) => s.status === 'SUCCESS' && s.step !== '4b').length,
  refusedOnLedger: report.steps.filter((s) => s.status === 'REFUSED_ON_LEDGER').length,
  unexpected: report.steps.filter((s) => s.status === 'UNEXPECTED').length,
}
writeReport()
console.log(`verdict: ${report.verdict}`)
process.exit(exitCode)
