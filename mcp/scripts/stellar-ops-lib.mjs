/**
 * Shared reads and the ONE place the Stellar operations thresholds live.
 *
 * Three scripts import this file: stellar-vault-archival.mjs (the rent watch),
 * stellar-key-calendar.mjs (the key and balance calendar) and stellar-event-alerts.mjs
 * (the event alerts). docs/chains/stellar-operations.mdx quotes the numbers below, so a
 * change here is a change to published copy and the page moves in the same commit.
 *
 * Everything in this file is READ-ONLY on chain: ledger entry reads, simulations, Horizon
 * account reads and the backend's public status endpoint. No signer, no secret, nothing
 * submitted. Chain ids, RPC and Horizon hosts and contract ids come from the chain
 * registry (mcp/dist/chains), never from a literal here.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { Address, xdr } from '@stellar/stellar-sdk'

import { CHAINS, createStellarAdapter } from '../dist/chains/index.js'
import { readHorizonAccount, sorobanServer } from '../dist/chains/stellar/client.js'

/** Thresholds, in one place. Keyed by CAIP-2 where the two networks differ. */
export const THRESHOLDS = {
  /** Red this many days before the EARLIEST expiry of any watched ledger entry. */
  rentWarnDays: 45,
  /** Seconds per ledger close, measured on both networks 2026-10-11 (432,000 ledgers in 25 days). */
  closeSeconds: 5,
  /** Alert when an x402 fee payer holds less XLM than this (total balance, reserve included). */
  feePayerMinXlm: { 'stellar:pubnet': 2, 'stellar:testnet': 100 },
  /** Alert on a single payment at or above this many USDC (a vault Paid event, or a transfer to the x402 payTo). */
  largePaymentUsdc: { 'stellar:pubnet': 0.25, 'stellar:testnet': 2 },
  /** Alert when the flagship vault holds this many USDC or less. 0 is the bar the public copy sets. */
  flagshipVaultMinUsdc: 0,
  /** Alert this many days before an agent (session) key expiry a vault carries on chain. */
  agentKeyWarnDays: 14,
  /** RPC event retention is about 7 days; a first run without a cursor looks back this far at most. */
  eventLookbackLedgers: 6 * 17280,
  /** The first-run lookback for transfers to the x402 payTo: one day. Six days of pubnet USDC took 277 s to scan on 2026-12-24. */
  transferLookbackLedgers: 17280,
  /** Ledgers re-read at the start of every event scan. Free, because an alert is opened once per event id. */
  eventOverlapLedgers: 12,
}

export const BACKEND = (process.env.BASE ?? 'https://a-identity-backend.onrender.com').replace(/\/+$/, '')

export const STELLAR_CHAINS = CHAINS.filter((c) => c.ecosystem === 'stellar')

const CONTRACT_ID = /^C[A-Z2-7]{55}$/

/** The vault slots a Stellar chain descriptor can carry, with the label each row prints. */
const VAULT_SLOTS = [
  ['spendVault', 'flagship vault'],
  ['walletOwnedVault', 'wallet-owned vault'],
  ['devicePasskeyVault', 'device-passkey vault'],
  ['passkeyVault', 'passkey rehearsal vault'],
]

/** Every vault the registry publishes for a chain. The first one is the flagship. */
export function registryVaults(chain) {
  const out = []
  for (const [slot, label] of VAULT_SLOTS) {
    const id = chain.contracts?.[slot]
    if (typeof id === 'string' && CONTRACT_ID.test(id)) out.push({ id, label, slot, flagship: slot === 'spendVault' })
  }
  return out
}

/**
 * Vault ids named by the release receipts under soroban/releases, by network.
 *
 * A receipt says which network it is for in `network` (a CAIP-2 id) or in its file name.
 * Only keys that name a vault are read (`contractId` at the top level, or under `vault`),
 * so a token, a verifier or a smart account in the same file is never mistaken for one.
 */
export function releaseVaults(chain) {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'soroban', 'releases')
  const out = new Map()
  let files = []
  try {
    files = readdirSync(dir).filter((f) => f.endsWith('.json'))
  } catch {
    return []
  }
  const short = chain.caip2.split(':')[1]
  for (const f of files) {
    let j
    try {
      j = JSON.parse(readFileSync(join(dir, f), 'utf8'))
    } catch {
      continue
    }
    const network = typeof j.network === 'string' ? j.network : f.includes(short) ? chain.caip2 : null
    if (network !== chain.caip2) continue
    const ids = [j.contractId, j.vault?.contractId, j.relaySponsoredRun?.vault]
    for (const id of ids) if (typeof id === 'string' && CONTRACT_ID.test(id) && !out.has(id)) out.set(id, f)
  }
  return [...out].map(([id, file]) => ({ id, file }))
}

/** Registry vaults first, then any receipt vault the registry does not name. */
export function publishedVaults(chain) {
  const reg = registryVaults(chain)
  const seen = new Set(reg.map((v) => v.id))
  const extra = releaseVaults(chain)
    .filter((v) => !seen.has(v.id))
    .map((v) => ({ id: v.id, label: `receipt vault (${v.file})`, slot: null, flagship: false }))
  return [...reg, ...extra]
}

const instanceKey = (contract) =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(contract).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
    }),
  )

const codeKey = (hashHex) => xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: Buffer.from(hashHex, 'hex') }))

/** A holder's balance entry on a Stellar Asset Contract: persistent, keyed [Balance, holder]. */
const balanceKey = (sac, holder) =>
  xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(sac).toScAddress(),
      key: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Balance'), new Address(holder).toScVal()]),
      durability: xdr.ContractDataDurability.persistent,
    }),
  )

function wasmHashOf(entry) {
  try {
    const stored = xdr.expectUnionVariant(entry.val, 'contractData').contractData.val
    const exe = xdr.expectUnionVariant(stored, 'scvContractInstance').instance.executable
    return exe.type === 'contractExecutableWasm' ? Buffer.from(exe.wasmHash.toBytes()).toString('hex') : null
  } catch {
    return null
  }
}

export function daysFromLedgers(ledgers) {
  return (ledgers * THRESHOLDS.closeSeconds) / 86400
}

/**
 * Every ledger entry the Stellar journey depends on, for one chain, with its live-until
 * ledger read from the network.
 *
 * Per published vault: its INSTANCE entry, the CODE entry its instance points at, and its
 * USDC BALANCE entry on the settlement token. Then the code entry new vaults instantiate
 * against (spendVaultWasmHash), and, when the registry names a smart account: the account
 * code entry, both verifier instances and the code behind each, plus the instance of any
 * smart account that OWNS a published vault.
 *
 * `whose` says whose entry it is and `pays` who pays to extend it; both are printed and
 * both are the policy in docs/chains/stellar-operations.mdx.
 *
 * `gate` decides whether a row can turn the job red. On pubnet every registry entry gates.
 * Reported and never gating: entries of a vault only a release receipt names (an old
 * rehearsal), and on TESTNET the USDC balance entries, the passkey rehearsal vault and the
 * instances of smart accounts that own a vault. Those lapse between rehearsals by design,
 * the next call restores them inside itself in test money, and a job that is red for
 * months over them would teach people to ignore the pubnet line above it.
 *
 * Row state: 'live' (with liveUntil, days, date), 'archived' (came back with a lapsed
 * TTL), 'missing' (the network returned no entry) or 'unreadable' (the read threw).
 */
export async function readRentEntries(chain, env = process.env) {
  const server = sorobanServer(chain, env)
  const adapter = createStellarAdapter(chain)
  const token = chain.settlementTokens?.[0]
  const vaults = publishedVaults(chain)
  const want = []
  const add = (kind, subject, id, key, whose, pays, gate = true) => want.push({ kind, subject, id, key, whose, pays, gate })

  const OURS = 'ours'
  const ANYONE = 'anyone can (permissionless); we do'
  for (const v of vaults) {
    const gate = v.slot !== null && !(chain.testnet && v.slot === 'passkeyVault')
    add('instance', v.label, v.id, instanceKey(v.id), OURS, ANYONE, gate)
    if (token) add('balance', `${v.label} ${token.symbol} balance`, v.id, balanceKey(token.address, v.id), OURS, ANYONE, gate && !chain.testnet)
  }
  const sa = chain.contracts?.smartAccount
  if (sa?.webauthnVerifier) add('instance', 'WebAuthn verifier', sa.webauthnVerifier, instanceKey(sa.webauthnVerifier), chain.testnet ? 'ours (instance), OpenZeppelin (code)' : 'third party (smart-account-kit deployment)', ANYONE)
  if (sa?.ed25519Verifier) add('instance', 'Ed25519 verifier', sa.ed25519Verifier, instanceKey(sa.ed25519Verifier), chain.testnet ? 'ours (instance), OpenZeppelin (code)' : 'third party (smart-account-kit deployment)', ANYONE)

  // Owners that are smart accounts. One simulation per vault, and a vault that cannot be
  // read simply contributes no owner row: its own instance row already says what is wrong.
  for (const v of vaults.filter((x) => x.slot !== null)) {
    try {
      const { owner } = await adapter.readVaultParties(v.id, env)
      if (CONTRACT_ID.test(owner) && !want.some((w) => w.kind === 'instance' && w.id === owner)) {
        add('instance', `smart account owning the ${v.label}`, owner, instanceKey(owner), 'the vault owner (their smart account)', 'anyone can (permissionless); the owner, or we do it for a pilot account', !chain.testnet)
      }
    } catch {
      /* reported through the vault's own instance row */
    }
  }

  const rows = []
  const read = async (items) => {
    for (let i = 0; i < items.length; i += 100) {
      const chunk = items.slice(i, i + 100)
      let res
      try {
        res = await server.getLedgerEntries(...chunk.map((c) => c.key))
      } catch (e) {
        for (const c of chunk) rows.push({ ...c, key: undefined, state: 'unreadable', error: e instanceof Error ? e.message : String(e) })
        continue
      }
      const byKey = new Map(res.entries.map((en) => [en.key.toXDR('base64'), en]))
      for (const c of chunk) {
        const en = byKey.get(c.key.toXDR('base64'))
        const row = { ...c, key: undefined, latestLedger: res.latestLedger }
        if (!en) rows.push({ ...row, state: 'missing' })
        else if (typeof en.liveUntilLedgerSeq !== 'number' || en.liveUntilLedgerSeq <= res.latestLedger) {
          // An archived entry keeps its value, so the code it points at is still known.
          rows.push({ ...row, state: 'archived', liveUntil: en.liveUntilLedgerSeq ?? null, wasmHash: c.kind === 'instance' ? wasmHashOf(en) : null })
        }
        else {
          const remaining = en.liveUntilLedgerSeq - res.latestLedger
          rows.push({
            ...row,
            state: 'live',
            liveUntil: en.liveUntilLedgerSeq,
            remainingLedgers: remaining,
            days: daysFromLedgers(remaining),
            date: new Date(Date.now() + remaining * THRESHOLDS.closeSeconds * 1000).toISOString().slice(0, 10),
            wasmHash: c.kind === 'instance' ? wasmHashOf(en) : null,
          })
        }
      }
    }
  }
  await read(want)

  // Second pass: the code entry behind every instance that answered, plus the two hashes
  // the registry names directly. Deduplicated by hash, labeled by everything that uses it.
  const codes = new Map()
  const useCode = (hash, user, whose, gate) => {
    if (!hash) return
    const c = codes.get(hash) ?? { users: [], whose, gate: false }
    c.users.push(user)
    c.gate = c.gate || gate
    codes.set(hash, c)
  }
  for (const r of rows) if (r.kind === 'instance' && r.wasmHash) useCode(r.wasmHash, r.subject, r.whose === OURS ? OURS : 'OpenZeppelin code', r.gate)
  if (chain.contracts?.spendVaultWasmHash) useCode(chain.contracts.spendVaultWasmHash, 'code new vaults instantiate against', OURS, true)
  if (sa?.wasmHash) useCode(sa.wasmHash, 'smart account code new passkey wallets instantiate against', 'OpenZeppelin code', true)
  await read(
    [...codes].map(([hash, c]) => ({
      kind: 'code',
      subject: `code ${hash.slice(0, 8)} (${[...new Set(c.users)].join('; ')})`,
      id: hash,
      key: codeKey(hash),
      whose: c.whose,
      pays: ANYONE,
      gate: c.gate,
    })),
  )
  return rows.map((r) => ({ network: chain.caip2, chainId: chain.id, ...r }))
}

/**
 * The verdict for a set of rent rows: 0 fine, 1 a gating entry is archived, missing or
 * inside the warning window, 2 a gating entry could not be read.
 */
export function rentVerdict(rows, warnDays = THRESHOLDS.rentWarnDays) {
  const gating = rows.filter((r) => r.gate)
  const live = gating.filter((r) => r.state === 'live')
  const earliest = live.reduce((a, r) => (a === null || r.days < a.days ? r : a), null)
  const unreadable = gating.filter((r) => r.state === 'unreadable')
  const gone = gating.filter((r) => r.state === 'archived' || r.state === 'missing')
  const close = live.filter((r) => r.days < warnDays)
  return { earliest, unreadable, gone, close, code: unreadable.length ? 2 : gone.length || close.length ? 1 : 0 }
}

/** GET a JSON document from the backend, retried, because one slow answer is not an outage. */
export async function backendJson(path, attempts = 3) {
  let last
  for (let i = 1; i <= attempts; i += 1) {
    try {
      const res = await fetch(`${BACKEND}${path}`, { signal: AbortSignal.timeout(20000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return await res.json()
    } catch (e) {
      last = e
      if (i < attempts) await new Promise((r) => setTimeout(r, 5000))
    }
  }
  throw last
}

/**
 * The x402 fee payer and payTo per network, as the LIVE backend reports them. Account ids
 * and env var names only; the endpoint publishes no secret and this reads none.
 */
export async function railAccounts() {
  const out = new Map()
  const top = await backendJson('/api/x402/stellar/status')
  for (const n of top.networks ?? []) {
    let payTo = null
    try {
      payTo = (await backendJson(`/api/x402/stellar/status?network=${encodeURIComponent(n.network)}`)).payTo ?? null
    } catch {
      /* payTo stays null and the caller says so */
    }
    out.set(n.network, { feePayer: n.broadcast?.account ?? null, feePayerVar: n.broadcast?.from ?? null, broadcaster: n.broadcaster ?? null, payTo })
  }
  return out
}

/** An account's XLM balance from Horizon: { found, xlm } or { found: false }. Throws when Horizon cannot be read. */
export async function xlmBalance(chain, account) {
  const acct = await readHorizonAccount(chain, account)
  if (!acct.found) return { found: false }
  return { found: true, xlm: Number(acct.nativeStroops) / 1e7 }
}

/** JSON.stringify that survives the bigints scValToNative returns. */
export const jsonSafe = (v) => JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x))

/** Base units to a decimal string, for a token with `decimals` places. */
export function human(raw, decimals) {
  const n = BigInt(raw)
  const neg = n < 0n
  const s = (neg ? -n : n).toString().padStart(decimals + 1, '0')
  const frac = s.slice(-decimals).replace(/0+$/, '')
  return `${neg ? '-' : ''}${s.slice(0, -decimals)}${frac ? `.${frac}` : ''}`
}
