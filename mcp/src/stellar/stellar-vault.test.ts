import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Keypair, StrKey } from '@stellar/stellar-sdk'

import { CHAINS } from '../chains/index.js'
import { OWNER_METHODS } from '../chains/stellar/adapter.js'
import {
  LEDGER_CLOSE_SECONDS,
  OWNER_ACTIONS,
  authorizeOwnerCall,
  chooseStellarVaultOwner,
  isOwnerAction,
  ledgerTtl,
  ownerCallPlan,
  TtlCache,
  VAULT_ROLE_LABELS,
  amountOf,
  isAllowedBody,
  knownBuildOf,
  registryVaultSlots,
  toRawUnits,
  usableDecimals,
  VAULT_DECIMALS_MAX,
  VAULT_STATE_SHOWN_MAX,
  vaultReadBody,
  vaultReport,
  vaultStateProblem,
  type RawVaultState,
  type VaultStateView,
} from './stellar-vault.js'

/**
 * The rules behind the two owner-signing endpoints, tested where they are pure.
 *
 * These endpoints are a RELAY: the server builds a transaction it cannot sign, the owner's
 * wallet signs it, and the server broadcasts it. A relay is only as safe as what it
 * refuses, and almost everything below is a refusal. The positive cases are here so the
 * refusals are not passing by accident.
 */

const stellar = CHAINS.find((c) => c.id === 'stellar-testnet')!
const VAULT = stellar.contracts.spendVault as string
const DECIMALS = stellar.settlementTokens?.[0]?.decimals ?? 7

// ── the call plan ────────────────────────────────────────────────────────────────

test('the six actions are exactly the six the adapter will build, in the same spelling', () => {
  // Two lists of six strings in two modules is a drift hazard, and the drift would be
  // silent: an action this module allows and the adapter does not would 500 at the last
  // step, and the reverse would be a method nobody checked against the allowlist.
  assert.deepEqual([...OWNER_ACTIONS], [...OWNER_METHODS])
  // `pay` is deliberately absent: that is the agent operator's call and the server signs it
  // itself. Relaying it here would be a second, unauthenticated door into the same money.
  assert.equal(isOwnerAction('pay'), false)
  assert.equal(isOwnerAction('upgrade'), false)
})

test('a USD amount becomes base units at the token\'s own precision, not at six', () => {
  // Stellar settles at 7 decimals and every EVM stablecoin here at 6. A cap converted at
  // the wrong precision is a 10x mispricing in whichever direction hurts more.
  assert.equal(toRawUnits(1, 7), '10000000')
  assert.equal(toRawUnits(0.25, 7), '2500000')
  assert.equal(toRawUnits(1, 6), '1000000')
  assert.equal(toRawUnits(0, 7), '0')
})

test('set_policy builds three arguments and refuses to guess the allowlist flag', () => {
  const ok = ownerCallPlan('set_policy', { dailyCapUsd: 25, autoApproveUsd: 5, allowlistEnabled: true }, DECIMALS)
  assert.equal(ok.ok, true)
  if (!ok.ok) return
  assert.deepEqual(ok.args, [
    { kind: 'i128', value: '250000000' },
    { kind: 'i128', value: '50000000' },
    { kind: 'bool', value: true },
  ])
  // An omitted boolean would turn somebody's allowlist off. That is a decision, not an
  // omission, so it has to be sent rather than defaulted.
  const guessed = ownerCallPlan('set_policy', { dailyCapUsd: 25, autoApproveUsd: 5 }, DECIMALS)
  assert.equal(guessed.ok, false)
  if (!guessed.ok) assert.match(guessed.reason, /allowlistEnabled/)
})

test('a cap of zero, or one that rounds to zero, is refused because the contract reads it as no cap', () => {
  // 1e-8 is above 0 in dollars and 0 raw units at 7 decimals.
  for (const bad of [0, 1e-8, -1, Number.NaN, Number.POSITIVE_INFINITY, '25', null]) {
    const r = ownerCallPlan('set_policy', { dailyCapUsd: bad, autoApproveUsd: 5, allowlistEnabled: false }, DECIMALS)
    assert.equal(r.ok, false, `${String(bad)} must not be accepted as a cap`)
    const c = ownerCallPlan('set_policy', { dailyCapUsd: 5, autoApproveUsd: bad, allowlistEnabled: false }, DECIMALS)
    assert.equal(c.ok, false, `${String(bad)} must not be accepted as a ceiling`)
  }
})

test('a payment of zero is refused here, because the contract refuses it there', () => {
  // InvalidAmount: the Soroban port refuses `amount == 0` where the Solidity original
  // transferred nothing and emitted a Paid event anyway. Catching it before the network
  // means the caller gets the reason instead of a simulation failure.
  const zero = ownerCallPlan('owner_pay', { to: Keypair.random().publicKey(), amountUsd: 0 }, DECIMALS)
  assert.equal(zero.ok, false)
  if (!zero.ok) assert.match(zero.reason, /InvalidAmount/)
})

test('an expiry of zero is refused, and the refusal says what zero actually means', () => {
  // The thing people get backwards: 0 is NO time bound at all, which is an operator whose
  // authority never lapses, the opposite of a session key.
  const r = ownerCallPlan('set_session_key_expiry', { expiryUnix: 0 }, DECIMALS)
  assert.equal(r.ok, false)
  if (!r.ok) assert.match(r.reason, /never lapses/)
  // A fractional or negative expiry is not a UNIX second.
  assert.equal(ownerCallPlan('set_session_key_expiry', { expiryUnix: 1.5 }, DECIMALS).ok, false)
  assert.equal(ownerCallPlan('set_session_key_expiry', { expiryUnix: -1 }, DECIMALS).ok, false)
})

test('an address argument accepts an account or a contract, and nothing else', () => {
  const g = Keypair.random().publicKey()
  assert.equal(ownerCallPlan('set_allowed', { payee: g, allowed: true }, DECIMALS).ok, true)
  assert.equal(ownerCallPlan('set_allowed', { payee: VAULT, allowed: true }, DECIMALS).ok, true)
  // A 0x address is not an address on this chain at all, and writing one to the allowlist
  // would create an entry no payee can ever match.
  assert.equal(ownerCallPlan('set_allowed', { payee: '0x000000000000000000000000000000000000dEaD', allowed: true }, DECIMALS).ok, false)
})

test('every action produces only argument kinds the adapter knows how to convert', () => {
  const g = Keypair.random().publicKey()
  const plans = [
    ownerCallPlan('set_policy', { dailyCapUsd: 1, autoApproveUsd: 1, allowlistEnabled: false }, DECIMALS),
    ownerCallPlan('set_frozen', { frozen: true }, DECIMALS),
    ownerCallPlan('set_allowed', { payee: g, allowed: false }, DECIMALS),
    ownerCallPlan('set_session_key_expiry', { expiryUnix: 1 }, DECIMALS),
    ownerCallPlan('withdraw', { to: g, amountUsd: 1 }, DECIMALS),
    ownerCallPlan('owner_pay', { to: g, amountUsd: 1 }, DECIMALS),
  ]
  assert.equal(plans.length, OWNER_ACTIONS.length, 'every action needs a case here')
  for (const p of plans) {
    assert.equal(p.ok, true)
    if (!p.ok) continue
    for (const a of p.args) assert.ok(['i128', 'u64', 'bool', 'address'].includes(a.kind), `unknown kind ${a.kind}`)
  }
})

// ── who may ask ──────────────────────────────────────────────────────────────────

const baseAuth = (over: Partial<Parameters<typeof authorizeOwnerCall>[0]>) => {
  const owner = Keypair.random().publicKey()
  return authorizeOwnerCall({
    source: owner,
    contract: VAULT,
    caller: owner,
    callerIsWallet: true,
    linkedWallets: [],
    registryVaults: [VAULT],
    ownedVaults: [],
    liveOwner: owner,
    ...over,
  })
}

test('the owner of a registry vault, signed in with that wallet, is allowed', () => {
  assert.deepEqual(baseAuth({}), { ok: true })
})

test('a wallet linked to the account counts, even when the session is an email', () => {
  // Signing in with a magic link and linking a Stellar wallet is a normal way to hold one,
  // and refusing it would mean the feature only works for wallet sign-ins.
  const owner = Keypair.random().publicKey()
  const r = authorizeOwnerCall({
    source: owner,
    contract: VAULT,
    caller: 'someone@example.test',
    callerIsWallet: false,
    linkedWallets: [owner],
    registryVaults: [VAULT],
    ownedVaults: [],
    liveOwner: owner,
  })
  assert.deepEqual(r, { ok: true })
})

test('REFUSAL: a source that is not the caller\'s own wallet is never relayed for', () => {
  // The open-relay case. A correctly signed transaction from a stranger is still a
  // transaction we would be the sender of, and being the sender is not a neutral act.
  const stranger = Keypair.random().publicKey()
  const r = baseAuth({ source: stranger, liveOwner: stranger })
  assert.equal(r.ok, false)
  if (r.ok) return
  assert.equal(r.code, 'not_your_wallet')
  assert.equal(r.status, 403)
})

test('REFUSAL: a contract we do not know is not addressable, however well the caller signs', () => {
  const owner = Keypair.random().publicKey()
  const r = authorizeOwnerCall({
    source: owner,
    contract: 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA',
    caller: owner,
    callerIsWallet: true,
    linkedWallets: [],
    registryVaults: [VAULT],
    ownedVaults: [],
    liveOwner: owner,
  })
  assert.equal(r.ok, false)
  if (r.ok) return
  assert.equal(r.code, 'unknown_vault')
  assert.equal(r.status, 404)
})

test('a vault recorded on an agent the caller owns is addressable even though the registry does not name it', () => {
  const owner = Keypair.random().publicKey()
  const mine = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA'
  const r = authorizeOwnerCall({
    source: owner,
    contract: mine,
    caller: owner,
    callerIsWallet: true,
    linkedWallets: [],
    registryVaults: [VAULT],
    ownedVaults: [mine],
    liveOwner: owner,
  })
  assert.deepEqual(r, { ok: true })
})

test('REFUSAL: the vault\'s LIVE owner decides, not our stored copy of it', () => {
  const caller = Keypair.random().publicKey()
  const actualOwner = Keypair.random().publicKey()
  const r = baseAuth({ source: caller, caller, liveOwner: actualOwner })
  assert.equal(r.ok, false)
  if (r.ok) return
  assert.equal(r.code, 'not_owner')
  assert.equal(r.status, 403)
  assert.ok(r.reason.includes(actualOwner), 'say who the owner actually is, so the caller can act')
})

test('REFUSAL: an owner read that did not answer is a 502, never a pass', () => {
  // Failing open here would let anyone spend our simulation budget building owner calls for
  // vaults they do not own, just by being unlucky with the RPC.
  const r = baseAuth({ liveOwner: null })
  assert.equal(r.ok, false)
  if (r.ok) return
  assert.equal(r.code, 'rpc_error')
  assert.equal(r.status, 502)
})

test('REFUSAL: a malformed source or contract stops at the shape check', () => {
  assert.equal(baseAuth({ source: 'not-an-account' }).ok, false)
  assert.equal(baseAuth({ contract: 'not-a-contract' }).ok, false)
  // A G... where a C... belongs is the exact confusion StrKey's version byte exists for.
  assert.equal(baseAuth({ contract: Keypair.random().publicKey() }).ok, false)
})

// ── the public view ──────────────────────────────────────────────────────────────

test('ledger TTL turns into days and a date, with the conversion stated beside it', () => {
  const day = Math.round(86400 / LEDGER_CLOSE_SECONDS)
  const t = ledgerTtl(1_000_000 + day * 30, 1_000_000, Date.parse('2026-01-01T00:00:00Z'))
  assert.equal(t.remainingLedgers, day * 30)
  assert.ok(Math.abs(t.approxDays - 30) < 0.1, `about thirty days, got ${t.approxDays}`)
  assert.equal(t.archivesAround, '2026-01-31')
  // The number is an estimate from a measured close time, so it never travels without the
  // assumption that produced it.
  assert.match(t.assumption, /per ledger close/)
})

const state = (): VaultStateView => ({
  owner: Keypair.random().publicKey(),
  operator: Keypair.random().publicKey(),
  token: 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA',
  decimals: 7,
  dailyCapUsd: 25,
  autoApproveUsd: 5,
  spentTodayUsd: 0,
  balanceUsd: 1.5,
  frozen: false,
  allowlistEnabled: false,
  sessionKeyExpiry: 0,
})

test('a reachable vault reports its state, its ledger and how long it has left', () => {
  const r = vaultReport(
    stellar,
    VAULT,
    'https://example.test/contract',
    { reachable: true, ledger: 100, checkedAt: '2026-01-01T00:00:00.000Z', state: state(), liveUntilLedger: 100 + 15_360 },
    Date.parse('2026-01-01T00:00:00Z'),
  )
  assert.equal(r.network, 'testnet')
  assert.equal(r.contract, VAULT)
  assert.equal(r.live.reachable, true)
  assert.equal(r.live.ledger, 100)
  assert.ok(r.state)
  assert.ok(r.ttl)
  assert.equal(r.ttl?.remainingLedgers, 15_360)
})

test('an unreachable network is reported, never thrown, and carries no invented state', () => {
  // This endpoint's job is to say what is true right now, and "we could not reach it" is
  // true right now. Failing the whole response because one of two networks is slow tells a
  // reader nothing about the other one.
  const r = vaultReport(stellar, VAULT, 'https://example.test/contract', {
    reachable: false,
    checkedAt: '2026-01-01T00:00:00.000Z',
    reason: 'connect ETIMEDOUT',
  })
  assert.equal(r.live.reachable, false)
  assert.match(r.live.reason ?? '', /ETIMEDOUT/)
  assert.equal(r.state, undefined)
  assert.equal(r.ttl, undefined)
})

test('a vault with no live instance entry says so instead of reporting zero days left', () => {
  // Already archived, or never deployed here. Both are worth saying out loud: "0 days"
  // reads as a countdown that finished normally.
  const r = vaultReport(stellar, VAULT, 'https://example.test/contract', {
    reachable: true,
    ledger: 100,
    checkedAt: '2026-01-01T00:00:00.000Z',
    state: state(),
    liveUntilLedger: null,
  })
  assert.equal(r.ttl, undefined)
  assert.match(r.archived ?? '', /no live instance entry/)
})

test('the network label comes from the descriptor, so the two chains cannot be swapped', () => {
  const pubnet = CHAINS.find((c) => c.id === 'stellar')!
  const obs = { reachable: false as const, checkedAt: '2026-01-01T00:00:00.000Z', reason: 'x' }
  assert.equal(vaultReport(pubnet, VAULT, 'u', obs).network, 'pubnet')
  assert.equal(vaultReport(stellar, VAULT, 'u', obs).network, 'testnet')
})

test('an instance whose TTL has lapsed is reported ARCHIVED, never as a countdown that ended long ago', () => {
  // The RPC returns an archived entry with liveUntilLedgerSeq 0. That 0 used to reach
  // ledgerTtl, and the public vault view printed an archival date at the dawn of the ledger.
  const lapsed = vaultReport(stellar, VAULT, 'https://example.test/contract', {
    reachable: true,
    ledger: 100,
    checkedAt: '2026-01-01T00:00:00.000Z',
    state: state(),
    liveUntilLedger: 50,
  })
  assert.equal(lapsed.ttl, undefined)
  assert.match(lapsed.archived ?? '', /ARCHIVED/)
  const flagged = vaultReport(stellar, VAULT, 'https://example.test/contract', {
    reachable: true,
    ledger: 100,
    checkedAt: '2026-01-01T00:00:00.000Z',
    state: state(),
    liveUntilLedger: null,
    archived: true,
  })
  assert.equal(flagged.ttl, undefined)
  assert.match(flagged.archived ?? '', /ARCHIVED/)
})

test('a new vault owner is never guessed: explicit, then the wallet session, then the one linked wallet', () => {
  const explicit = Keypair.random().publicKey()
  const session = Keypair.random().publicKey()
  const linkedA = Keypair.random().publicKey()
  const linkedB = Keypair.random().publicKey()
  assert.deepEqual(chooseStellarVaultOwner({ ownerAddress: explicit, caller: session, linkedWallets: [linkedA] }), { ok: true, owner: explicit })
  assert.deepEqual(chooseStellarVaultOwner({ caller: session, linkedWallets: [linkedA, linkedB] }), { ok: true, owner: session })
  assert.deepEqual(chooseStellarVaultOwner({ caller: 'me@example.test', linkedWallets: [linkedA] }), { ok: true, owner: linkedA })
  // REFUSAL: several linked wallets and none named. This used to take the OLDEST link, and
  // the owner is permanent, so a guess here is a vault the caller may never control.
  const several = chooseStellarVaultOwner({ caller: 'me@example.test', linkedWallets: [linkedA, linkedB] })
  assert.equal(several.ok, false)
  if (!several.ok) {
    assert.deepEqual(several.linkedWallets, [linkedA, linkedB])
    assert.match(several.reason, /ownerAddress/)
  }
  // REFUSAL: a malformed ownerAddress is refused, not quietly replaced by another account.
  assert.equal(chooseStellarVaultOwner({ ownerAddress: explicit.slice(0, -1), caller: session, linkedWallets: [linkedA] }).ok, false)
  // REFUSAL: nothing to go on at all.
  assert.equal(chooseStellarVaultOwner({ caller: 'me@example.test', linkedWallets: [] }).ok, false)
})

// ── SOW 2: the single-vault read, the checker, and the known-build gate ──────────

const V010 = '155eb31c1867254eacbf1b7a4755164d15cc6b6f939644705ab6b8df61579239'

test('an Amount is the integer the contract holds and a decimal with trailing zeros trimmed', () => {
  assert.deepEqual(amountOf('100000000', 7), { raw: '100000000', display: '10' })
  assert.deepEqual(amountOf('5000000', 7), { raw: '5000000', display: '0.5' })
  assert.deepEqual(amountOf('1', 7), { raw: '1', display: '0.0000001' })
  assert.deepEqual(amountOf('0', 7), { raw: '0', display: '0' })
  // Larger than a float can hold exactly: string arithmetic, never Number.
  assert.deepEqual(amountOf('123456789012345678901', 7), { raw: '123456789012345678901', display: '12345678901234.5678901' })
})

const rawState = (over: Partial<RawVaultState> = {}): RawVaultState => ({
  owner: Keypair.random().publicKey(),
  operator: Keypair.random().publicKey(),
  token: stellar.settlementTokens?.[0]?.address as string,
  decimals: 7,
  dailyCapRaw: '250000000',
  autoApproveMaxRaw: '50000000',
  frozen: false,
  allowlistEnabled: true,
  sessionKeyExpiry: '0',
  day: '20728',
  spentTodayRaw: '30000000',
  balanceRaw: '1000000000',
  ledger: 4972480,
  ...over,
})

const readBody = (state: RawVaultState, over: Partial<Parameters<typeof vaultReadBody>[0]> = {}) =>
  vaultReadBody({
    chain: stellar,
    contract: VAULT,
    state,
    wasmHash: V010,
    ttl: { liveUntilLedger: 5100000, archived: false },
    explorerUrl: 'https://explorer.example/contract/' + VAULT,
    tokenSymbol: 'USDC',
    ledger: 4972480,
    readAt: '2026-10-02T10:00:00.000Z',
    nowMs: Date.parse('2026-10-02T10:00:00.000Z'),
    ...over,
  })

/**
 * [raw, decimals, display] as amountOf answered before it checked its decimals and before it
 * trimmed with a loop: the values the test above uses, zero, negative amounts, an amount with
 * more digits than decimals, one with a zero inside it, and both ends of an i128, each at 0,
 * 1, 7, 18 and 30 decimals. The answers must not move.
 */
const AMOUNT_TABLE: [string, number, string][] = [
  ['0', 0, '0'],
  ['1', 0, '1'],
  ['5000000', 0, '5000000'],
  ['100000000', 0, '100000000'],
  ['123456789012345678901', 0, '123456789012345678901'],
  ['-1', 0, '-1'],
  ['-5000000', 0, '-5000000'],
  ['-123456789012345678901', 0, '-123456789012345678901'],
  ['1000000000000000000000000000000', 0, '1000000000000000000000000000000'],
  ['170141183460469231731687303715884105727', 0, '170141183460469231731687303715884105727'],
  ['-170141183460469231731687303715884105728', 0, '-170141183460469231731687303715884105728'],
  ['10', 0, '10'],
  ['1200', 0, '1200'],
  ['0', 1, '0'],
  ['1', 1, '0.1'],
  ['5000000', 1, '500000'],
  ['100000000', 1, '10000000'],
  ['123456789012345678901', 1, '12345678901234567890.1'],
  ['-1', 1, '-0.1'],
  ['-5000000', 1, '-500000'],
  ['-123456789012345678901', 1, '-12345678901234567890.1'],
  ['1000000000000000000000000000000', 1, '100000000000000000000000000000'],
  ['170141183460469231731687303715884105727', 1, '17014118346046923173168730371588410572.7'],
  ['-170141183460469231731687303715884105728', 1, '-17014118346046923173168730371588410572.8'],
  ['10', 1, '1'],
  ['1200', 1, '120'],
  ['0', 7, '0'],
  ['1', 7, '0.0000001'],
  ['5000000', 7, '0.5'],
  ['100000000', 7, '10'],
  ['123456789012345678901', 7, '12345678901234.5678901'],
  ['-1', 7, '-0.0000001'],
  ['-5000000', 7, '-0.5'],
  ['-123456789012345678901', 7, '-12345678901234.5678901'],
  ['1000000000000000000000000000000', 7, '100000000000000000000000'],
  ['170141183460469231731687303715884105727', 7, '17014118346046923173168730371588.4105727'],
  ['-170141183460469231731687303715884105728', 7, '-17014118346046923173168730371588.4105728'],
  ['10', 7, '0.000001'],
  ['1200', 7, '0.00012'],
  ['0', 18, '0'],
  ['1', 18, '0.000000000000000001'],
  ['5000000', 18, '0.000000000005'],
  ['100000000', 18, '0.0000000001'],
  ['123456789012345678901', 18, '123.456789012345678901'],
  ['-1', 18, '-0.000000000000000001'],
  ['-5000000', 18, '-0.000000000005'],
  ['-123456789012345678901', 18, '-123.456789012345678901'],
  ['1000000000000000000000000000000', 18, '1000000000000'],
  ['170141183460469231731687303715884105727', 18, '170141183460469231731.687303715884105727'],
  ['-170141183460469231731687303715884105728', 18, '-170141183460469231731.687303715884105728'],
  ['10', 18, '0.00000000000000001'],
  ['1200', 18, '0.0000000000000012'],
  ['0', 30, '0'],
  ['1', 30, '0.000000000000000000000000000001'],
  ['5000000', 30, '0.000000000000000000000005'],
  ['100000000', 30, '0.0000000000000000000001'],
  ['123456789012345678901', 30, '0.000000000123456789012345678901'],
  ['-1', 30, '-0.000000000000000000000000000001'],
  ['-5000000', 30, '-0.000000000000000000000005'],
  ['-123456789012345678901', 30, '-0.000000000123456789012345678901'],
  ['1000000000000000000000000000000', 30, '1'],
  ['170141183460469231731687303715884105727', 30, '170141183.460469231731687303715884105727'],
  ['-170141183460469231731687303715884105728', 30, '-170141183.460469231731687303715884105728'],
  ['10', 30, '0.00000000000000000000000000001'],
  ['1200', 30, '0.0000000000000000000000000012'],
]

test('amountOf answers every usable input exactly as before, as a string and as a bigint', () => {
  assert.equal(AMOUNT_TABLE.length, 65)
  for (const [raw, decimals, display] of AMOUNT_TABLE) {
    assert.deepEqual(amountOf(raw, decimals), { raw, display }, `${raw} at ${decimals}`)
    assert.deepEqual(amountOf(BigInt(raw), decimals), { raw, display }, `${raw}n at ${decimals}`)
  }
})

test('decimals are usable from 0 to 30 as whole numbers, and amountOf computes nothing for any other', () => {
  assert.equal(VAULT_DECIMALS_MAX, 30)
  for (const d of [0, 1, 6, 7, 18, 24, 30]) assert.equal(usableDecimals(d), true, String(d))
  const unusable: unknown[] = [31, 60000, 4294967295, NaN, Infinity, -1, -7, 7.5, '7', 7n, null, undefined, [7], {}]
  for (const d of unusable) {
    assert.equal(usableDecimals(d), false, String(d))
    const started = performance.now()
    assert.throws(() => amountOf('250000000', d as number), { name: 'RangeError', message: 'an amount is scaled by a whole number of decimals from 0 to 30' }, String(d))
    const took = performance.now() - started
    assert.ok(took < 1000, `refused before any arithmetic (${took.toFixed(1)} ms for ${String(d)})`)
  }
})

test('a raw state is held to what each view returns, and the first field that is not is named', () => {
  assert.equal(vaultStateProblem(rawState()), null)
  // What a vault of ours can return and still be read: a contract as owner or operator, any
  // usable decimals, a zero, both ends of an i128, any u64 as the expiry, day 0 and the last day.
  const contractId = stellar.contracts.spendVault as string
  const fine: Partial<RawVaultState>[] = [
    { owner: contractId },
    { operator: contractId },
    { decimals: 0 },
    { decimals: 30 },
    { dailyCapRaw: '0', spentTodayRaw: '0', autoApproveMaxRaw: '0', balanceRaw: '0' },
    { balanceRaw: '170141183460469231731687303715884105727' },
    { balanceRaw: '-170141183460469231731687303715884105728' },
    { sessionKeyExpiry: '1790000000' },
    { sessionKeyExpiry: '18446744073709551615' },
    { day: '0' },
    { day: '99999999' },
    { frozen: true, allowlistEnabled: false },
  ]
  for (const over of fine) assert.equal(vaultStateProblem(rawState(over)), null, JSON.stringify(over))
  // The last day the check lets through is the last one the body can turn into a date.
  assert.equal(readBody(rawState({ day: '99999999' })).resetsAt, '+275760-09-13T00:00:00.000Z')
  assert.throws(() => new Date((100_000_000 + 1) * 86_400_000).toISOString(), RangeError)

  const long = 'G'.repeat(300)
  const refused: [Record<string, unknown>, string, string][] = [
    [{ owner: 'not-an-address' }, 'owner', "'not-an-address'"],
    [{ owner: long }, 'owner', 'a string of 300 characters'],
    // The right letters and length for an account, with a checksum that does not match.
    [{ owner: 'G' + 'A'.repeat(55) }, 'owner', 'a string of 56 characters'],
    [{ owner: 7 }, 'owner', '7'],
    [{ owner: null }, 'owner', 'null'],
    [{ operator: '' }, 'operator', "''"],
    [{ operator: ['G'] }, 'operator', 'a list'],
    [{ token: Keypair.random().publicKey() }, 'token', 'a string of 56 characters'],
    [{ token: {} }, 'token', 'a value of type object'],
    [{ decimals: 31 }, 'decimals', '31'],
    [{ decimals: 60000 }, 'decimals', '60000'],
    [{ decimals: 4294967295 }, 'decimals', '4294967295'],
    [{ decimals: NaN }, 'decimals', 'NaN'],
    [{ decimals: -7 }, 'decimals', '-7'],
    [{ decimals: 7.5 }, 'decimals', '7.5'],
    [{ decimals: '7' }, 'decimals', "'7'"],
    [{ dailyCapRaw: '12.5' }, 'dailyCapRaw', "'12.5'"],
    [{ dailyCapRaw: '1e9' }, 'dailyCapRaw', "'1e9'"],
    [{ dailyCapRaw: '' }, 'dailyCapRaw', "''"],
    [{ dailyCapRaw: '0x10' }, 'dailyCapRaw', "'0x10'"],
    [{ dailyCapRaw: '05' }, 'dailyCapRaw', "'05'"],
    [{ dailyCapRaw: '-0' }, 'dailyCapRaw', "'-0'"],
    [{ dailyCapRaw: ' 5' }, 'dailyCapRaw', "' 5'"],
    [{ dailyCapRaw: 250000000 }, 'dailyCapRaw', '250000000'],
    [{ autoApproveMaxRaw: 'abc' }, 'autoApproveMaxRaw', "'abc'"],
    [{ spentTodayRaw: '170141183460469231731687303715884105728' }, 'spentTodayRaw', "'170141183460469231731687303715884105728'"],
    [{ balanceRaw: '-170141183460469231731687303715884105729' }, 'balanceRaw', "'-170141183460469231731687303715884105729'"],
    [{ balanceRaw: '9'.repeat(41) }, 'balanceRaw', 'a string of 41 characters'],
    [{ balanceRaw: '9'.repeat(100_000) }, 'balanceRaw', 'a string of 100000 characters'],
    [{ sessionKeyExpiry: '18446744073709551616' }, 'sessionKeyExpiry', "'18446744073709551616'"],
    [{ sessionKeyExpiry: '-1' }, 'sessionKeyExpiry', "'-1'"],
    [{ sessionKeyExpiry: 'never' }, 'sessionKeyExpiry', "'never'"],
    [{ day: '100000000' }, 'day', "'100000000'"],
    [{ day: '-1' }, 'day', "'-1'"],
    [{ day: 'today' }, 'day', "'today'"],
    [{ day: '1e400' }, 'day', "'1e400'"],
    [{ day: 20728 }, 'day', '20728'],
    [{ frozen: 'false' }, 'frozen', "'false'"],
    [{ allowlistEnabled: 1 }, 'allowlistEnabled', '1'],
  ]
  for (const [over, field, found] of refused) {
    const problem = vaultStateProblem({ ...rawState(), ...over })
    assert.equal(problem?.field, field, JSON.stringify(over).slice(0, 80))
    if (found) assert.equal(problem?.found, found, field)
    assert.ok((problem?.found.length ?? 0) <= VAULT_STATE_SHOWN_MAX + 2, 'a long value is never quoted')
    assert.ok((problem?.expected.length ?? 0) > 0)
  }
  assert.equal(VAULT_STATE_SHOWN_MAX, 40)
  // Nothing it is handed makes it throw: no state at all reads as a state with no owner.
  for (const none of [null, undefined, 7, 'state', []]) assert.equal(vaultStateProblem(none)?.field, 'owner')
})

test('the read answers what can still leave today, and when the day resets, from the contract day', () => {
  const b = readBody(rawState())
  assert.equal(b.network, stellar.caip2)
  assert.equal(b.chainId, stellar.id)
  assert.equal(b.realMoney, false)
  assert.deepEqual(b.dailyCap, { raw: '250000000', display: '25' })
  assert.deepEqual(b.spentToday, { raw: '30000000', display: '3' })
  assert.deepEqual(b.remainingToday, { raw: '220000000', display: '22' })
  assert.deepEqual(b.autoApproveMax, { raw: '50000000', display: '5' })
  assert.deepEqual(b.balance, { raw: '1000000000', display: '100' })
  assert.equal(b.day, 20728)
  // Day 20728 runs from 20728 * 86400; the bucket resets at the start of day 20729, in UTC.
  assert.equal(b.resetsAt, new Date(20729 * 86_400_000).toISOString())
  assert.equal(b.ledger, 4972480)
  assert.equal(b.readAt, '2026-10-02T10:00:00.000Z')
  assert.equal(b.knownBuild, true)
  assert.equal(b.build, 'v0.1.0')
  assert.equal(b.role, 'flagship')
  assert.equal(b.ownerKind, 'account')
  assert.equal(b.note, undefined, 'a known, live vault needs no caveat')
})

test('a cap of 0 means no cap, so nothing-left-today is null rather than zero', () => {
  const b = readBody(rawState({ dailyCapRaw: '0', spentTodayRaw: '70000000' }))
  assert.deepEqual(b.dailyCap, { raw: '0', display: '0' })
  assert.equal(b.remainingToday, null)
})

test('spent past the cap (the owner override counts without being refused) floors at 0, never negative', () => {
  const b = readBody(rawState({ dailyCapRaw: '10000000', spentTodayRaw: '30000000' }))
  assert.deepEqual(b.remainingToday, { raw: '0', display: '0' })
})

test('a session key expiry of 0 is never expired; a past one is, and a pubnet read is real money', () => {
  assert.equal(readBody(rawState({ sessionKeyExpiry: '0' })).sessionKeyExpired, false)
  const past = Math.floor(Date.parse('2026-10-01T00:00:00Z') / 1000)
  assert.equal(readBody(rawState({ sessionKeyExpiry: String(past) })).sessionKeyExpired, true)
  const future = Math.floor(Date.parse('2026-11-01T00:00:00Z') / 1000)
  assert.equal(readBody(rawState({ sessionKeyExpiry: String(future) })).sessionKeyExpired, false)
  const pubnet = CHAINS.find((c) => c.id === 'stellar')!
  assert.equal(readBody(rawState(), { chain: pubnet, contract: pubnet.contracts.spendVault as string }).realMoney, true)
})

test('an unknown build and an archived instance each carry a note, never a silent number', () => {
  const b = readBody(rawState(), { wasmHash: 'ab'.repeat(32), ttl: { liveUntilLedger: null, archived: true } })
  assert.equal(b.knownBuild, false)
  assert.equal(b.build, null)
  assert.match(String(b.note), /not an AgentSpendPolicy build we published/)
  assert.match(String(b.note), /archived/)
})

test('the no-owner-actions clause appears only where the gate agrees: never on a registry slot', () => {
  // VAULT is the flagship slot, which the gate lets through on its slot whatever it runs.
  const slot = readBody(rawState(), { wasmHash: 'ab'.repeat(32) })
  assert.equal(slot.role, 'flagship')
  assert.doesNotMatch(String(slot.note), /no owner actions/)
  // A contract in no slot, running unknown code: the console builds nothing for it.
  const loose = StrKey.encodeContract(Buffer.alloc(32, 7))
  const free = readBody(rawState(), { contract: loose, wasmHash: 'ab'.repeat(32) })
  assert.equal(free.role, null)
  assert.match(String(free.note), /the console offers no owner actions on it/)
})

test('the checker has three answers, and an unenforced list is its own state, not a yes', () => {
  const at = { chain: stellar, contract: VAULT, address: Keypair.random().publicKey(), ledger: 1, readAt: 'x' }
  assert.equal(isAllowedBody({ ...at, allowed: true, allowlistEnabled: true }).effective, 'allowed')
  assert.equal(isAllowedBody({ ...at, allowed: false, allowlistEnabled: true }).effective, 'blocked')
  assert.equal(isAllowedBody({ ...at, allowed: false, allowlistEnabled: false }).effective, 'not-enforced')
  assert.equal(isAllowedBody({ ...at, allowed: true, allowlistEnabled: false }).effective, 'not-enforced')
})

test('a known build is matched by hash on its own network only, case-insensitively', () => {
  assert.deepEqual(knownBuildOf(stellar, V010), { known: true, version: 'v0.1.0' })
  assert.deepEqual(knownBuildOf(stellar, V010.toUpperCase()), { known: true, version: 'v0.1.0' })
  assert.deepEqual(knownBuildOf(stellar, 'ab'.repeat(32)), { known: false, version: null })
  assert.deepEqual(knownBuildOf(stellar, null), { known: false, version: null })
})

test('the registry slots carry roles, and the 2026-09-19 vault is labeled a rehearsal, not D3', () => {
  const slots = registryVaultSlots(stellar)
  assert.equal(slots[0].role, 'flagship')
  assert.equal(slots[0].contract, VAULT)
  const rehearsal = slots.find((s) => s.contract === stellar.contracts.passkeyVault)
  assert.equal(rehearsal?.role, 'rehearsal')
  assert.equal(
    VAULT_ROLE_LABELS.rehearsal,
    'Rehearsal: owner calls were signed by a software P-256 key in our own script, not a device passkey. Not SOW 2 D3 evidence.',
  )
  // The D2 vault was deployed and recorded on 2026-10-03 and the D3 vault on 2026-10-04, so
  // each is a row with its own role.
  const d2 = slots.find((s) => s.role === 'wallet-owned')
  assert.ok(stellar.contracts.walletOwnedVault, 'the D2 slot is filled in the registry')
  assert.equal(d2?.contract, stellar.contracts.walletOwnedVault)
  const d3 = slots.find((s) => s.role === 'device-passkey')
  assert.ok(stellar.contracts.devicePasskeyVault, 'the D3 slot is filled in the registry')
  assert.equal(d3?.contract, stellar.contracts.devicePasskeyVault)
})

test('the gate admits a known build outside every list only when its live owner is the caller', () => {
  const me = Keypair.random().publicKey()
  const loose = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA'
  const ask = (over: Partial<Parameters<typeof authorizeOwnerCall>[0]>) =>
    authorizeOwnerCall({
      source: me,
      contract: loose,
      caller: me,
      callerIsWallet: true,
      linkedWallets: [],
      registryVaults: [VAULT],
      ownedVaults: [],
      liveOwner: me,
      ...over,
    })
  assert.deepEqual(ask({ knownBuild: true }), { ok: true })
  const stranger = ask({ knownBuild: true, liveOwner: Keypair.random().publicKey() })
  assert.equal(stranger.ok, false)
  if (!stranger.ok) assert.equal(stranger.code, 'not_owner')
  const unknown = ask({ knownBuild: false })
  assert.equal(unknown.ok, false)
  if (!unknown.ok) {
    assert.equal(unknown.code, 'unknown_vault')
    assert.match(unknown.reason, /knownVaultWasmHashes/)
  }
})

test('the read cache never serves an entry at or past its TTL, and a bust drops only its key', () => {
  let now = 0
  const c = new TtlCache<number>(5_000, () => now)
  c.set('a', 1)
  c.set('b', 2)
  now = 4_999
  assert.equal(c.get('a'), 1)
  c.deleteWhere((k) => k === 'a')
  assert.equal(c.get('a'), undefined)
  assert.equal(c.get('b'), 2)
  now = 5_000
  assert.equal(c.get('b'), undefined, 'exactly five seconds old is already stale')
})
