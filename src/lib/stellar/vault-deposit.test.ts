/**
 * Adding USDC to a vault, as the page builds it: one transfer on the network's USDC contract
 * from the connected account to the vault, the amount in base units at 7 decimals, every
 * refusal that stops a deposit before a wallet is asked, and the ceiling that holds on
 * mainnet only.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Keypair, scValToNative } from '@stellar/stellar-sdk'
import { STELLAR_VAULT_BUILDS, type StellarVaultBuild } from './vault-builds.generated.ts'
import {
  REAL_MONEY_DEPOSIT_CEILING,
  TOKEN_ERROR_NAMES,
  TX_TIMEOUT_SECONDS,
  VAULT_ERROR_NAMES,
  buildDepositTx,
  depositArgs,
  depositCeiling,
  depositCeilingSentence,
  depositFieldProblem,
  inclusionFeeFor,
  planDeposit,
  tokenRefusalReason,
  type DepositInput,
  type DepositPlan,
  type DepositRefusalCode,
  type TokenBalance,
} from './vault-tx.ts'

const testnet = STELLAR_VAULT_BUILDS.find((b) => b.caip2 === 'stellar:testnet') as StellarVaultBuild
const pubnet = STELLAR_VAULT_BUILDS.find((b) => b.caip2 === 'stellar:pubnet') as StellarVaultBuild
const OWNER = Keypair.random().publicKey()
const STRANGER = Keypair.random().publicKey()
const VAULT = 'CCIXF5QYNXDNJRTDCJFA6G3ABFDWMJDFJ35ERFTYSQQ4T46KDYHSHFGB'

const holds = (units: bigint): TokenBalance => ({ state: 'read', raw: units })

/** A deposit that nothing is wrong with, on the given network; `over` breaks one thing at a time. */
const input = (build: StellarVaultBuild, over: Partial<DepositInput> = {}): DepositInput => ({
  build,
  vault: VAULT,
  depositor: OWNER,
  owner: OWNER,
  amount: '0.05',
  walletNetwork: build.caip2,
  balance: holds(50_000_000n),
  ...over,
})

function planned(build: StellarVaultBuild, over: Partial<DepositInput> = {}): DepositPlan {
  const r = planDeposit(input(build, over))
  assert.equal(r.ok, true, r.ok ? '' : r.reason)
  return (r as { ok: true; plan: DepositPlan }).plan
}

function refused(build: StellarVaultBuild, over: Partial<DepositInput>): { code: DepositRefusalCode; reason: string } {
  const r = planDeposit(input(build, over))
  assert.equal(r.ok, false, 'the plan accepted what it must refuse')
  return r as { ok: false; code: DepositRefusalCode; reason: string }
}

type Decoded = {
  type: string
  func: { type: string; invokeContract?: { contractAddress: unknown; functionName: unknown; args: Parameters<typeof scValToNative>[0][] } }
}

test('a deposit is one transfer on the network USDC contract: from the sender, to the vault, the amount, in that order', () => {
  for (const build of [testnet, pubnet]) {
    const p = planned(build)
    const tx = buildDepositTx(p, { accountId: OWNER, sequence: '41' })
    assert.equal(tx.source, OWNER, 'the sender is the transaction source and so the fee payer')
    assert.equal(tx.networkPassphrase, build.networkPassphrase)
    assert.equal(tx.sequence, '42')
    assert.equal(tx.fee, inclusionFeeFor(build.networkPassphrase), 'the base fee on testnet, the mainnet ceiling on real money')
    assert.equal(tx.operations.length, 1, 'one operation and nothing riding along')
    assert.equal(tx.signatures.length, 0, 'the builder never signs')
    const maxTime = Number(tx.timeBounds?.maxTime)
    assert.ok(maxTime > Date.now() / 1000 && maxTime <= Date.now() / 1000 + TX_TIMEOUT_SECONDS + 5, 'the envelope carries a short time bound')

    const op = tx.operations[0] as unknown as Decoded
    assert.equal(op.type, 'invokeHostFunction')
    const invoke = op.func.invokeContract!
    assert.equal(String(invoke.functionName), 'transfer')
    // The contract called is the token the generated table records for this network, and not the vault.
    assert.match(JSON.stringify(invoke.contractAddress), new RegExp(build.token!.address))
    assert.doesNotMatch(JSON.stringify(invoke.contractAddress), new RegExp(VAULT))
    assert.deepEqual(invoke.args.map((a) => scValToNative(a)), [OWNER, VAULT, 500_000n])
    assert.deepEqual(depositArgs(p).map((a) => scValToNative(a)), [OWNER, VAULT, 500_000n])
  }
  assert.notEqual(testnet.token!.address, pubnet.token!.address, 'each network has its own USDC contract')
})

test('the amount is converted to base units at 7 decimals with no floats, and more places than the token has is refused', () => {
  assert.equal(testnet.token!.decimals, 7)
  const cases: [string, bigint][] = [
    ['0.05', 500_000n],
    ['1', 10_000_000n],
    ['0.0000001', 1n],
    ['12.3456789', 123_456_789n],
    [' 0.5 ', 5_000_000n],
    ['0.1', 1_000_000n],
    ['0.7', 7_000_000n],
  ]
  for (const [typed, raw] of cases) {
    const p = planned(testnet, { amount: typed, balance: holds(10n ** 15n) })
    assert.equal(p.amountRaw, raw, typed)
  }
  assert.equal(planned(testnet, { amount: '0.0500000' }).amount, '0.05', 'the amount is restated without trailing zeros')
  for (const typed of ['0.00000001', '1e3', '', 'abc', '1,5', '.5', '5.', '0x10', '1 000']) {
    const r = refused(testnet, { amount: typed })
    assert.equal(r.code, 'bad_amount', `"${typed}"`)
    assert.match(r.reason, /plain number with at most 7 decimal places/)
  }
})

test('zero and anything below it is refused with one sentence', () => {
  for (const typed of ['0', '0.0', '0.0000000', '-1', '-0.05']) {
    const r = refused(testnet, { amount: typed })
    assert.equal(r.code, 'zero_amount', `"${typed}"`)
    assert.equal(r.reason, 'The amount must be above zero.')
  }
})

test('the ceiling of one deposit holds on mainnet and nowhere else', () => {
  assert.equal(REAL_MONEY_DEPOSIT_CEILING, '1')
  assert.equal(depositCeiling(pubnet), '1')
  assert.equal(depositCeiling(testnet), null, 'a test network has no ceiling')
  assert.equal(depositCeilingSentence(pubnet), 'On mainnet this page adds at most 1 USDC in one deposit.')
  assert.equal(depositCeilingSentence(testnet), null)

  // Exactly the ceiling is allowed; one base unit above it is not.
  assert.equal(planned(pubnet, { amount: '1' }).amountRaw, 10_000_000n)
  for (const typed of ['1.0000001', '2', '1000']) {
    const r = refused(pubnet, { amount: typed, balance: holds(10n ** 15n) })
    assert.equal(r.code, 'over_ceiling', typed)
    assert.equal(r.reason, 'On mainnet this page adds at most 1 USDC in one deposit.')
  }
  // The same amounts are planned on testnet, where only the balance limits them.
  for (const typed of ['1.0000001', '2', '1000']) assert.equal(planned(testnet, { amount: typed, balance: holds(10n ** 15n) }).realMoney, false)

  // A plan object made by hand does not get past the builder either.
  const overMainnet: DepositPlan = { ...planned(pubnet), amountRaw: 10_000_001n }
  assert.throws(() => buildDepositTx(overMainnet, { accountId: OWNER, sequence: '1' }), /at most 1 USDC in one deposit/)
  const sameOnTestnet: DepositPlan = { ...planned(testnet), amountRaw: 10_000_001n }
  assert.equal(buildDepositTx(sameOnTestnet, { accountId: OWNER, sequence: '1' }).operations.length, 1)
})

test('a wallet on another network, or one that reports none, is refused before anything is built', () => {
  const other = refused(testnet, { walletNetwork: 'stellar:pubnet' })
  assert.equal(other.code, 'wrong_network')
  assert.match(other.reason, /not on this vault's network \(Stellar testnet\)/)
  const reverse = refused(pubnet, { walletNetwork: 'stellar:testnet' })
  assert.equal(reverse.code, 'wrong_network')
  assert.match(reverse.reason, /not on this vault's network \(Stellar mainnet\)/)
  assert.equal(refused(testnet, { walletNetwork: 'Test SDF Future Network ; October 2022' }).code, 'wrong_network')
  const silent = refused(testnet, { walletNetwork: null })
  assert.equal(silent.code, 'wallet_network_unknown')
  assert.match(silent.reason, /does not report which network/)
})

test('what the sender holds is read from the ledger: too little is refused, no trustline is refused, and a failed read is never a zero', () => {
  const short = refused(testnet, { amount: '0.05', balance: holds(499_999n) })
  assert.equal(short.code, 'insufficient_balance')
  assert.equal(short.reason, 'The sending account holds 0.0499999 USDC, which is less than the 0.05 USDC entered.')
  assert.equal(planned(testnet, { amount: '0.05', balance: holds(500_000n) }).amountRaw, 500_000n, 'exactly the balance can be sent')

  const empty = refused(testnet, { balance: holds(0n) })
  assert.equal(empty.code, 'insufficient_balance')
  assert.match(empty.reason, /holds 0 USDC/)

  const none = refused(testnet, { balance: { state: 'no_trustline' } })
  assert.equal(none.code, 'no_trustline')
  assert.match(none.reason, /no USDC trustline/)

  // null is "the read failed". It refuses with its own code and sentence, apart from a balance of 0.
  const unread = refused(testnet, { balance: null })
  assert.equal(unread.code, 'balance_unread')
  assert.match(unread.reason, /could not be read from the ledger/)
  assert.notEqual(unread.code, empty.code)
})

test('a vault that is not a contract, a sender that is not an account, and a network with no USDC contract are refused', () => {
  assert.equal(refused(testnet, { vault: OWNER }).code, 'bad_vault')
  assert.equal(refused(testnet, { vault: '' }).code, 'bad_vault')
  assert.equal(refused(testnet, { depositor: VAULT }).code, 'bad_depositor')
  assert.equal(refused(testnet, { depositor: 'G123' }).code, 'bad_depositor')
  assert.equal(refused({ ...testnet, token: null }, {}).code, 'no_token')
  assert.equal(depositFieldProblem({ build: { ...testnet, token: null }, amount: '1', balance: undefined })?.code, 'no_token')
})

test('the refusals come in the order a person can fix them: the amount, then the wallet, then the balance', () => {
  const everythingWrong = { amount: '0', walletNetwork: 'stellar:pubnet', balance: null }
  assert.equal(refused(testnet, everythingWrong).code, 'zero_amount')
  assert.equal(refused(testnet, { ...everythingWrong, amount: '0.05' }).code, 'wrong_network')
  assert.equal(refused(testnet, { ...everythingWrong, amount: '0.05', walletNetwork: 'stellar:testnet' }).code, 'balance_unread')
  // On mainnet the ceiling is part of the amount, so it is named before the wallet is.
  assert.equal(refused(pubnet, { amount: '5', walletNetwork: 'stellar:testnet', balance: null }).code, 'over_ceiling')
})

test('anyone can add money: a sender who is not the owner is planned, and the plan says who it is', () => {
  assert.equal(planned(testnet, { depositor: OWNER, owner: OWNER }).depositorIsOwner, true)
  const stranger = planned(testnet, { depositor: STRANGER, owner: OWNER })
  assert.equal(stranger.depositorIsOwner, false)
  assert.equal(stranger.depositor, STRANGER)
  assert.deepEqual(depositArgs(stranger).map((a) => scValToNative(a)), [STRANGER, VAULT, 500_000n], 'the money leaves the sender, not the owner')
  assert.equal(planned(testnet, { depositor: STRANGER, owner: null }).depositorIsOwner, null, 'an unknown owner is not guessed')
  assert.equal(planned(testnet, { depositor: STRANGER, owner: undefined }).depositorIsOwner, null)
})

test('the transaction is sourced by the sender itself: another source account is refused', () => {
  const p = planned(testnet)
  assert.throws(() => buildDepositTx(p, { accountId: STRANGER, sequence: '1' }), /sourced by the sending account itself/)
  assert.throws(() => buildDepositTx({ ...p, amountRaw: 0n }, { accountId: OWNER, sequence: '1' }), /above zero/)
  assert.throws(() => buildDepositTx({ ...p, vault: OWNER }, { accountId: OWNER, sequence: '1' }), /contract id/)
})

test('the field check is the amount and balance half of the plan, and says nothing about the wallet', () => {
  const field = (amount: string, balance: TokenBalance | null | undefined, build = testnet) => depositFieldProblem({ build, amount, balance })
  assert.equal(field('0.05', holds(500_000n)), null)
  assert.equal(field('abc', holds(500_000n))?.code, 'bad_amount')
  assert.equal(field('0', holds(500_000n))?.code, 'zero_amount')
  assert.equal(field('2', holds(10n ** 15n), pubnet)?.code, 'over_ceiling')
  assert.equal(field('2', holds(10n ** 15n)), null, 'no ceiling on testnet')
  assert.equal(field('0.06', holds(500_000n))?.code, 'insufficient_balance')
  assert.equal(field('0.05', { state: 'no_trustline' })?.code, 'no_trustline')
  assert.equal(field('0.05', null)?.code, 'balance_unread')
  // undefined means "not read yet": the amount is still judged, the balance is not.
  assert.equal(field('0.05', undefined), null)
  assert.equal(field('0', undefined)?.code, 'zero_amount')
  // Each sentence is the plan's own, word for word.
  assert.equal(field('0.06', holds(500_000n))?.reason, refused(testnet, { amount: '0.06', balance: holds(500_000n) }).reason)
  assert.equal(field('2', holds(10n ** 15n), pubnet)?.reason, refused(pubnet, { amount: '2', balance: holds(10n ** 15n) }).reason)
})

test('a transfer the token refuses is named from the token errors, which are not the vault errors', () => {
  assert.equal(TOKEN_ERROR_NAMES[10], 'BalanceError')
  assert.equal(TOKEN_ERROR_NAMES[13], 'TrustlineMissingError')
  assert.notEqual(TOKEN_ERROR_NAMES[10], VAULT_ERROR_NAMES[10], 'error 10 means something else in the vault')
  assert.match(tokenRefusalReason(10, 'USDC'), /USDC contract refused this transfer in simulation: the sending account does not hold that much USDC\. Nothing was signed\./)
  assert.match(tokenRefusalReason(13, 'USDC'), /has no USDC trustline\. Nothing was signed\./)
  assert.match(tokenRefusalReason(4, 'USDC'), /\(token error 4\)\. Nothing was signed\./)
  for (const code of [4, 10, 13]) assert.doesNotMatch(tokenRefusalReason(code, 'USDC'), /vault/i)
})
