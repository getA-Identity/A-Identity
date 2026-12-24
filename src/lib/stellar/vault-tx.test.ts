/**
 * The wallet-path transaction builders, as they ship: what a deploy and an owner call carry
 * (arguments, source account, network), the coded mainnet limits, and the refusal to create a
 * new vault from the first contract version.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Keypair, scValToNative } from '@stellar/stellar-sdk'
import { STELLAR_VAULT_BUILDS, type StellarVaultBuild } from './vault-builds.generated.ts'
import {
  BASE_FEE_STROOPS,
  REAL_MONEY_INCLUSION_STROOPS,
  RETIRED_VAULT_VERSIONS,
  TX_TIMEOUT_SECONDS,
  buildDeployTx,
  buildOwnerCallTx,
  contractErrorIn,
  inclusionFeeFor,
  limitProblem,
  ownerCallArgs,
  parseUnits,
  planDeploy,
  vaultContractId,
  type DeployPlan,
} from './vault-tx.ts'

const testnet = STELLAR_VAULT_BUILDS.find((b) => b.caip2 === 'stellar:testnet') as StellarVaultBuild
const pubnet = STELLAR_VAULT_BUILDS.find((b) => b.caip2 === 'stellar:pubnet') as StellarVaultBuild
const OWNER = Keypair.random().publicKey()
const AGENT = Keypair.random().publicKey()
const PAYEE = Keypair.random().publicKey()
const VAULT = 'CCIXF5QYNXDNJRTDCJFA6G3ABFDWMJDFJ35ERFTYSQQ4T46KDYHSHFGB'
const SALT = new Uint8Array(32).fill(7)

/** A pubnet row as it will read once a current build is recorded there. */
const pubnetOpened = (): StellarVaultBuild => ({
  ...pubnet,
  newVaultWasmHash: 'ab'.repeat(32),
  newVaultVersion: 'v0.1.2',
  newVaultClosedReason: null,
  knownBuilds: [...pubnet.knownBuilds, { hash: 'ab'.repeat(32), version: 'v0.1.2', retiredForNewVaults: false }],
})

function plan(build: StellarVaultBuild, over: Partial<{ owner: string; operator: string; dailyCap: string; perPayment: string }> = {}): DeployPlan {
  const r = planDeploy({ build, owner: OWNER, operator: AGENT, dailyCap: '1', perPayment: '0.25', ...over })
  assert.equal(r.ok, true, r.ok ? '' : r.reason)
  return (r as { ok: true; plan: DeployPlan }).plan
}

type Decoded = {
  type: string
  func: {
    type: string
    createContractV2?: { contractIdPreimage: { type: string }; executable: { type: string; wasmHash: { value: Uint8Array } }; constructorArgs: Parameters<typeof scValToNative>[0][] }
    invokeContract?: { contractAddress: unknown; functionName: unknown; args: Parameters<typeof scValToNative>[0][] }
  }
}
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')

test('the generated table: testnet offers the current build, and both networks carry the passphrase they sign under', () => {
  assert.equal(testnet.realMoney, false)
  assert.equal(testnet.networkPassphrase, 'Test SDF Network ; September 2015')
  assert.match(testnet.newVaultWasmHash ?? '', /^[0-9a-f]{64}$/)
  assert.equal(testnet.newVaultLimits, null, 'a test network has no coded limits')
  assert.equal(pubnet.realMoney, true)
  assert.equal(pubnet.networkPassphrase, 'Public Global Stellar Network ; September 2015')
  assert.deepEqual(pubnet.newVaultLimits, { dailyCap: '1', perPayment: '0.25' })
  // The build a new vault is created from is never a retired one, on any network.
  for (const b of STELLAR_VAULT_BUILDS) {
    if (!b.newVaultWasmHash) continue
    const published = b.knownBuilds.find((k) => k.hash === b.newVaultWasmHash)
    assert.ok(published, `${b.caip2}: the new-vault build is not among the published builds`)
    assert.equal(published.retiredForNewVaults, false, `${b.caip2}: the new-vault build is a retired one`)
    assert.ok(!RETIRED_VAULT_VERSIONS.includes(b.newVaultVersion ?? ''))
  }
})

test('a deploy is sourced by the owner account, on the plan network, from the current build', () => {
  const p = plan(testnet)
  const { tx, contractId } = buildDeployTx(p, { accountId: OWNER, sequence: '41' }, SALT)
  assert.equal(tx.source, OWNER, 'the owner account is the transaction source and so the fee payer')
  assert.equal(tx.networkPassphrase, testnet.networkPassphrase)
  assert.equal(tx.sequence, '42')
  assert.equal(tx.operations.length, 1)
  assert.equal(tx.signatures.length, 0, 'the builder never signs')
  const maxTime = Number(tx.timeBounds?.maxTime)
  assert.ok(maxTime > Date.now() / 1000 && maxTime <= Date.now() / 1000 + TX_TIMEOUT_SECONDS + 5, 'the envelope carries a short time bound')

  const op = tx.operations[0] as unknown as Decoded
  assert.equal(op.type, 'invokeHostFunction')
  assert.equal(op.func.type, 'hostFunctionTypeCreateContractV2')
  const create = op.func.createContractV2!
  assert.equal(create.contractIdPreimage.type, 'contractIdPreimageFromAddress')
  assert.equal(create.executable.type, 'contractExecutableWasm')
  assert.equal(hex(create.executable.wasmHash.value), testnet.newVaultWasmHash)
  assert.equal(contractId, vaultContractId(testnet.networkPassphrase, OWNER, SALT))
  assert.match(contractId, /^C[A-Z2-7]{55}$/)
})

test('the constructor arguments are owner, operator, token, daily cap, per-payment limit, in base units', () => {
  const { tx } = buildDeployTx(plan(testnet), { accountId: OWNER, sequence: '1' }, SALT)
  const args = (tx.operations[0] as unknown as Decoded).func.createContractV2!.constructorArgs.map((a) => scValToNative(a))
  assert.deepEqual(args, [OWNER, AGENT, testnet.token!.address, 10_000_000n, 2_500_000n])
})

test('a deploy that is not sourced by the owner is refused, and so is a salt of the wrong length', () => {
  const p = plan(testnet)
  assert.throws(() => buildDeployTx(p, { accountId: AGENT, sequence: '1' }, SALT), /owner account/)
  assert.throws(() => buildDeployTx(p, { accountId: OWNER, sequence: '1' }, new Uint8Array(16)), /32 bytes/)
})

test('the same deployer and salt give a different vault address on each network', () => {
  assert.notEqual(vaultContractId(testnet.networkPassphrase, OWNER, SALT), vaultContractId(pubnet.networkPassphrase, OWNER, SALT))
  assert.notEqual(vaultContractId(testnet.networkPassphrase, OWNER, SALT), vaultContractId(testnet.networkPassphrase, AGENT, SALT))
})

test('mainnet today: the attested v0.1.3 build is recorded, so a dust deploy is planned from it, and a network without a build stays closed', () => {
  // The build a new mainnet vault gets is the one the registry records last. Update this test
  // and the readiness page together when that changes.
  assert.equal(pubnet.newVaultVersion, 'v0.1.3')
  assert.equal(pubnet.newVaultWasmHash, '554219a7c98aba903476fe2244bac0046435ac26841ef20028c506799b28b9bf')
  assert.equal(pubnet.newVaultClosedReason, null)
  const p = plan(pubnet)
  assert.equal(p.realMoney, true)
  assert.equal(p.version, 'v0.1.3')
  // The same row with no build recorded offers nothing, and says why in the one sentence.
  const closedRow: StellarVaultBuild = { ...pubnet, newVaultWasmHash: null, newVaultVersion: null, newVaultClosedReason: 'New vaults on mainnet open when the current contract version is uploaded there.' }
  const r = planDeploy({ build: closedRow, owner: OWNER, operator: AGENT, dailyCap: '1', perPayment: '0.25' })
  assert.deepEqual(r, { ok: false, code: 'closed', reason: 'New vaults on mainnet open when the current contract version is uploaded there.' })
})

test('a new vault is never created from the first contract version, even when a table names it as the new build', () => {
  const old = pubnet.knownBuilds.find((k) => k.version === 'v0.1.0')
  assert.ok(old, 'the v0.1.0 build left the pubnet list')
  const doctored: StellarVaultBuild = { ...pubnet, newVaultWasmHash: old.hash, newVaultVersion: 'v0.1.2', newVaultClosedReason: null }
  const r = planDeploy({ build: doctored, owner: OWNER, operator: AGENT, dailyCap: '1', perPayment: '0.25' })
  assert.equal(r.ok, false)
  assert.equal((r as { code: string }).code, 'retired_build')
  const labelled: StellarVaultBuild = { ...doctored, newVaultVersion: 'v0.1.0' }
  assert.equal((planDeploy({ build: labelled, owner: OWNER, operator: AGENT, dailyCap: '1', perPayment: '0.25' }) as { code: string }).code, 'retired_build')
  // And the builder itself refuses a plan that carries the retired label.
  assert.throws(() => buildDeployTx({ ...plan(testnet), version: 'v0.1.0' }, { accountId: OWNER, sequence: '1' }, SALT), /never created from v0\.1\.0/)
})

test('mainnet, once a current build is recorded: the dust policy passes and anything above it is refused', () => {
  const open = pubnetOpened()
  const p = plan(open)
  assert.equal(p.realMoney, true)
  assert.equal(p.networkPassphrase, 'Public Global Stellar Network ; September 2015')
  assert.equal(p.token.address, pubnet.token!.address)
  const { tx } = buildDeployTx(p, { accountId: OWNER, sequence: '1' }, SALT)
  assert.equal(tx.networkPassphrase, 'Public Global Stellar Network ; September 2015')

  const refused = (dailyCap: string, perPayment: string) => planDeploy({ build: open, owner: OWNER, operator: AGENT, dailyCap, perPayment }) as { ok: boolean; code?: string }
  assert.equal(refused('1.0000001', '0.25').code, 'over_limit')
  assert.equal(refused('1', '0.2500001').code, 'over_limit')
  assert.equal(refused('50', '10').code, 'over_limit')
  assert.equal(refused('1', '0.25').ok, true)
  assert.equal(refused('0.5', '0.1').ok, true)
  // The same amounts are fine on a test network, which has no coded limits.
  assert.equal(planDeploy({ build: testnet, owner: OWNER, operator: AGENT, dailyCap: '50', perPayment: '10' }).ok, true)
  assert.equal(limitProblem(open, 10_000_000n, 2_500_000n), null)
  assert.match(limitProblem(open, 10_000_001n, 2_500_000n) ?? '', /daily cap of at most 1 USDC/)
  assert.match(limitProblem(open, 10_000_000n, 2_500_001n) ?? '', /per-payment limit of at most 0\.25 USDC/)
  assert.equal(limitProblem(testnet, 10n ** 12n, 10n ** 12n), null)
  // 0 means NO LIMIT in the contract, so it is never inside the mainnet limits; a test network has none.
  assert.match(limitProblem(open, 0n, 2_500_000n) ?? '', /NO LIMIT/)
  assert.match(limitProblem(open, 10_000_000n, 0n) ?? '', /NO LIMIT/)
  assert.equal(limitProblem(testnet, 0n, 0n), null)
  // Limits with no token to read them against refuse, they do not pass.
  assert.match(limitProblem({ ...open, token: null }, 1n, 1n) ?? '', /cannot be read/)
})

test('a real-money envelope offers the mainnet ceiling for inclusion, and a testnet one the base fee', () => {
  assert.equal(inclusionFeeFor(pubnet.networkPassphrase), REAL_MONEY_INCLUSION_STROOPS)
  assert.equal(inclusionFeeFor(testnet.networkPassphrase), BASE_FEE_STROOPS)
  assert.ok(BigInt(REAL_MONEY_INCLUSION_STROOPS) > BigInt(BASE_FEE_STROOPS), 'the mainnet offer is above the base fee a ledger passed over')
  assert.ok(BigInt(REAL_MONEY_INCLUSION_STROOPS) <= 1_000_000n, 'and it stays a small fraction of one XLM')

  // The deploy: one operation, so the envelope fee before simulation is the offer itself.
  const onMainnet = buildDeployTx(plan(pubnetOpened()), { accountId: OWNER, sequence: '1' }, SALT).tx
  const onTestnet = buildDeployTx(plan(testnet), { accountId: OWNER, sequence: '1' }, SALT).tx
  assert.equal(onMainnet.fee, REAL_MONEY_INCLUSION_STROOPS)
  assert.equal(onTestnet.fee, BASE_FEE_STROOPS)

  // Every owner call takes the same offer, freeze and withdraw included.
  for (const call of [
    { method: 'set_frozen', frozen: true },
    { method: 'withdraw', to: OWNER, amountRaw: 5n },
  ] as const) {
    const source = { accountId: OWNER, sequence: '1' }
    assert.equal(buildOwnerCallTx({ networkPassphrase: pubnet.networkPassphrase, contract: VAULT, source, call }).fee, REAL_MONEY_INCLUSION_STROOPS)
    assert.equal(buildOwnerCallTx({ networkPassphrase: testnet.networkPassphrase, contract: VAULT, source, call }).fee, BASE_FEE_STROOPS)
  }
})

test('what a person can get wrong in the form is refused before anything is built', () => {
  const code = (over: Partial<{ owner: string; operator: string; dailyCap: string; perPayment: string }>) =>
    (planDeploy({ build: testnet, owner: OWNER, operator: AGENT, dailyCap: '1', perPayment: '0.25', ...over }) as { code?: string }).code
  assert.equal(code({ operator: OWNER }), 'owner_is_operator')
  assert.equal(code({ operator: 'not an account' }), 'bad_operator')
  assert.equal(code({ operator: VAULT }), 'bad_operator', 'a contract id is not an agent key')
  assert.equal(code({ owner: VAULT }), 'bad_owner')
  assert.equal(code({ dailyCap: '0' }), 'zero_limit', 'zero means no limit in the contract')
  assert.equal(code({ perPayment: '0' }), 'zero_limit')
  assert.equal(code({ dailyCap: '-1' }), 'bad_amount')
  assert.equal(code({ dailyCap: '1e3' }), 'bad_amount')
  assert.equal(code({ perPayment: '0.12345678' }), 'bad_amount', 'more decimal places than the token has')
  assert.equal(code({ dailyCap: '1', perPayment: '2' }), 'ceiling_above_cap')
  assert.equal(parseUnits('0.25', 7), 2_500_000n)
  assert.equal(parseUnits(' 1 ', 7), 10_000_000n)
  assert.equal(parseUnits('1.', 7), null)
})

test('each owner call names the contract entrypoint and carries its arguments in the declared order', () => {
  const native = (call: Parameters<typeof ownerCallArgs>[0]) => ownerCallArgs(call).map((a) => scValToNative(a))
  assert.deepEqual(native({ method: 'set_allowed', payee: PAYEE, allowed: true }), [PAYEE, true])
  assert.deepEqual(native({ method: 'set_frozen', frozen: true }), [true])
  assert.deepEqual(native({ method: 'set_frozen', frozen: false }), [false])
  assert.deepEqual(native({ method: 'set_policy', dailyCapRaw: 10_000_000n, perPaymentRaw: 2_500_000n, allowlistEnabled: true }), [10_000_000n, 2_500_000n, true])
  assert.deepEqual(native({ method: 'withdraw', to: OWNER, amountRaw: 5n }), [OWNER, 5n])
  assert.deepEqual(native({ method: 'set_session_key_expiry', expiryUnix: 1 }), [1n])
  assert.throws(() => ownerCallArgs({ method: 'withdraw', to: OWNER, amountRaw: 0n }), /above zero/)
  assert.throws(() => ownerCallArgs({ method: 'set_allowed', payee: 'nobody', allowed: true }), /payee/)
  assert.throws(() => ownerCallArgs({ method: 'set_policy', dailyCapRaw: -1n, perPaymentRaw: 1n, allowlistEnabled: false }), /negative/)

  for (const call of [
    { method: 'set_allowed', payee: PAYEE, allowed: true },
    { method: 'set_frozen', frozen: true },
    { method: 'withdraw', to: OWNER, amountRaw: 5n },
  ] as const) {
    const tx = buildOwnerCallTx({ networkPassphrase: pubnet.networkPassphrase, contract: VAULT, source: { accountId: OWNER, sequence: '7' }, call })
    assert.equal(tx.source, OWNER, 'the owner account is the source, so its envelope signature is the authorization')
    assert.equal(tx.networkPassphrase, pubnet.networkPassphrase)
    assert.equal(tx.signatures.length, 0)
    const invoke = (tx.operations[0] as unknown as Decoded).func.invokeContract!
    assert.equal(String(invoke.functionName), call.method)
    assert.match(JSON.stringify(invoke.contractAddress), new RegExp(VAULT))
  }
  assert.throws(() => buildOwnerCallTx({ networkPassphrase: pubnet.networkPassphrase, contract: OWNER, source: { accountId: OWNER, sequence: '7' }, call: { method: 'set_frozen', frozen: true } }), /contract id/)
  assert.throws(() => buildOwnerCallTx({ networkPassphrase: pubnet.networkPassphrase, contract: VAULT, source: { accountId: VAULT, sequence: '7' }, call: { method: 'set_frozen', frozen: true } }), /owner account/)
})

test('a contract refusal inside a simulation message is read as the typed error the contract declares', () => {
  assert.deepEqual(contractErrorIn('HostError: Error(Contract, #9)\n\nEvent log'), { errorCode: 9, errorName: 'InsufficientBalance' })
  assert.deepEqual(contractErrorIn('Error(Contract, #10)'), { errorCode: 10, errorName: 'OwnerIsOperator' })
  assert.equal(contractErrorIn('Error(Auth, InvalidAction)'), null)
})
