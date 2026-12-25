import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { Address, FeeBumpTransaction, Keypair, Operation, StrKey, TransactionBuilder, nativeToScVal, xdr } from '@stellar/stellar-sdk'

import { CHAINS } from '../chains/index.js'
import { errorName, type CallOutcome, type VaultState } from '../chains/stellar/adapter.js'
import { networkPassphrase } from '../chains/stellar/client.js'
import { ARCHIVE_FROZEN_BEFORE, AUTH_V2_FACTS, V2_PASSKEY, WITH_DELEGATES } from '../chains/stellar/fixtures/auth-v2-fixtures.js'
import { PASSKEY_SET_POLICY } from '../chains/stellar/fixtures/tx-evidence-fixtures.js'
import { inspectRelayPayload } from '../chains/stellar/relay.js'
import type { ContractCode, FeePayerRead, SmartAccountReader, SmartAccountRules } from '../chains/stellar/smart-account.js'
import { __resetPlatformStateForTests } from '../platform.js'
import { createDeployBudget, createRelayBudget, createSeedBudget, passkeyCaps, type PasskeyRelayLimits } from '../stellar/stellar-passkey.js'
import { createBudgetPersistence } from '../stellar/stellar-passkey-budgets.js'
import { handleStellarPasskeyRoutes, type PasskeyAdapter, type PasskeyRouteDeps } from './stellar-passkey-routes.js'
import type { RouteCtx } from './shared.js'

/**
 * The passkey surface at the boundary a browser actually codes against.
 *
 * Everything with a decision in it is tested in ../stellar-passkey.test.ts, where it is
 * pure. What is left here is the part a pure test cannot see: that the XDR a real client
 * sends decodes into the shape those rules were written against, which status code each
 * refusal carries, and, above all, that a refusal happens BEFORE the relayer is called or
 * the ledger is read.
 *
 * That last one is the property rather than a testing convenience. These endpoints sit in
 * front of no session, so a request nobody should be able to make must not cost us a fee, a
 * round trip, or a use of our credential. Every fetch and every adapter call below is
 * counted, and the refusal cases assert the counts are zero.
 *
 * Every key here is generated at runtime. A seed-shaped literal never appears in this repo,
 * even a fake one, because the history scan cannot tell the difference; the same goes for
 * anything that would read as WebAuthn credential material, which is why the authorization
 * entries below carry scvVoid where a real signature would be.
 */

__resetPlatformStateForTests()

const testnet = CHAINS.find((c) => c.id === 'stellar-testnet')!
const pubnet = CHAINS.find((c) => c.id === 'stellar')!
const WASM = testnet.contracts.smartAccount!.wasmHash
const VERIFIER = testnet.contracts.smartAccount!.webauthnVerifier
const TOKEN = testnet.settlementTokens![0]!.address

const contractId = (): string => StrKey.encodeContract(randomBytes(32))
const accountId = (): string => Keypair.random().publicKey()

// ── the request and response the handler sees ────────────────────────────────────

function fakeRes() {
  const out: { status?: number; body?: Record<string, unknown> } = {}
  return {
    out,
    res: {
      setHeader: () => {},
      writeHead(status: number) {
        out.status = status
        return this
      },
      end: (payload?: string) => {
        if (payload) out.body = JSON.parse(payload) as Record<string, unknown>
      },
    } as never,
  }
}

async function call(method: 'GET' | 'POST', path: string, body: unknown, deps: PasskeyRouteDeps = {}) {
  const { out, res } = fakeRes()
  const req = {
    method,
    headers: {},
    on(event: string, cb: (arg?: unknown) => void) {
      if (event === 'data' && body !== undefined) cb(Buffer.from(JSON.stringify(body)))
      if (event === 'end') cb()
      return this
    },
  } as never
  const ctx: RouteCtx = { req, res, url: new URL(`http://localhost${path}`), caller: null, callerId: undefined }
  const handled = await handleStellarPasskeyRoutes(ctx, deps)
  return { handled, status: out.status, body: (out.body ?? {}) as Record<string, unknown> }
}

// ── hand-built XDR, the same structures the smart-account kit sends ──────────────

function invokeFunc(contract: string, method: string, args: xdr.ScVal[] = []): xdr.HostFunction {
  return xdr.HostFunction.hostFunctionTypeInvokeContract(
    new xdr.InvokeContractArgs({
      contractAddress: new Address(contract).toScAddress(),
      functionName: method,
      args,
    }),
  )
}

/** The kit's `execute(target, target_fn, target_args)` on a smart account. */
function executeFunc(smartAccount: string, target: string, targetFn: string): xdr.HostFunction {
  return invokeFunc(smartAccount, 'execute', [
    xdr.ScVal.scvAddress(new Address(target).toScAddress()),
    xdr.ScVal.scvSymbol(targetFn),
    xdr.ScVal.scvVec([nativeToScVal(true)]),
  ])
}

/** One OpenZeppelin `Signer::External(verifier, key_data)`, as the kit encodes it. */
const externalSigner = (verifier: string, keyData: Buffer) =>
  xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('External'), xdr.ScVal.scvAddress(new Address(verifier).toScAddress()), xdr.ScVal.scvBytes(keyData)])
/** The kit's key data: the 65-byte point (0x04 first), then a credential id. Generated at runtime. */
const passkeyKeyData = () => Buffer.concat([Buffer.from([4]), randomBytes(64), randomBytes(20)])
/** The account constructor's `(signers, policies)` exactly as the kit sends it: one passkey, no policy. */
const accountArgs = (verifier: string, policies: xdr.ScMapEntry[] = []): xdr.ScVal[] => [xdr.ScVal.scvVec([externalSigner(verifier, passkeyKeyData())]), xdr.ScVal.scvMap(policies)]

function deployFunc(deployer: string, wasmHex: string, constructorArgs: xdr.ScVal[] = accountArgs(VERIFIER)): xdr.HostFunction {
  const op = Operation.createCustomContract({
    address: new Address(deployer),
    wasmHash: Buffer.from(wasmHex, 'hex'),
    salt: randomBytes(32),
    constructorArgs,
  })
  return xdr.expectUnionVariant(op.body, 'invokeHostFunction').invokeHostFunctionOp.hostFunction
}

function authorizedFn(func: xdr.HostFunction): xdr.SorobanAuthorizedFunction {
  return func.type === 'hostFunctionTypeInvokeContract'
    ? xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(func.invokeContract)
    : xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeCreateContractV2HostFn(xdr.expectUnionVariant(func, 'hostFunctionTypeCreateContractV2').createContractV2)
}

/** An entry authorizing exactly `func`. `who` null means source-account credentials. */
function authEntry(func: xdr.HostFunction, who: string | null, subs: xdr.SorobanAuthorizedInvocation[] = []): xdr.SorobanAuthorizationEntry {
  return new xdr.SorobanAuthorizationEntry({
    credentials: who
      ? xdr.SorobanCredentials.sorobanCredentialsAddress(
          new xdr.SorobanAddressCredentials({
            address: new Address(who).toScAddress(),
            nonce: 7n,
            signatureExpirationLedger: 99,
            // A real entry carries the passkey's assertion here. Nothing in this repo ever
            // needs one, so it is void: the relay checks WHAT is authorized, and the host
            // checks the signature.
            signature: xdr.ScVal.scvVoid(),
          }),
        )
      : xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({ function: authorizedFn(func), subInvocations: subs }),
  })
}

const relayBody = (func: xdr.HostFunction, auth: xdr.SorobanAuthorizationEntry[], extra: Record<string, unknown> = {}) => ({
  func: func.toXDR('base64'),
  auth: auth.map((a) => a.toXDR('base64')),
  ...extra,
})

/**
 * The same entry on a CAP-71 arm: `v2` is ADDRESS_V2, `delegates` is ADDRESS_WITH_DELEGATES
 * with one delegate. The signatures stay void, as above.
 */
function onCap71Arm(entry: xdr.SorobanAuthorizationEntry, arm: 'v2' | 'delegates'): xdr.SorobanAuthorizationEntry {
  const ca = xdr.expectUnionVariant(entry.credentials, 'sorobanCredentialsAddress').address
  const credentials =
    arm === 'v2'
      ? xdr.SorobanCredentials.sorobanCredentialsAddressV2(ca)
      : xdr.SorobanCredentials.sorobanCredentialsAddressWithDelegates(
          new xdr.SorobanAddressCredentialsWithDelegates({
            addressCredentials: ca,
            delegates: [new xdr.SorobanDelegateSignature({ address: new Address(accountId()).toScAddress(), signature: xdr.ScVal.scvVoid(), nestedDelegates: [] })],
          }),
        )
  return new xdr.SorobanAuthorizationEntry({ credentials, rootInvocation: entry.rootInvocation })
}

/** The kit's { func, auth } carrier for one recorded transaction's only operation. */
function carrierOf(envelopeXdr: string): { func: string; auth: string[] } {
  const env = xdr.TransactionEnvelope.fromXDR(envelopeXdr, 'base64')
  const tx = env.type === 'envelopeTypeTxFeeBump' ? env.feeBump.tx.innerTx.v1.tx : xdr.expectUnionVariant(env, 'envelopeTypeTx').v1.tx
  const op = xdr.expectUnionVariant(tx.operations[0].body, 'invokeHostFunction').invokeHostFunctionOp
  return { func: op.hostFunction.toXDR('base64'), auth: op.auth.map((a) => a.toXDR('base64')) }
}

// ── stubs that count what they were asked to do ──────────────────────────────────

const vaultState = (over: Partial<VaultState> = {}): VaultState => ({
  owner: contractId(),
  operator: accountId(),
  token: TOKEN,
  decimals: 7,
  dailyCapRaw: '50000000',
  autoApproveMaxRaw: '10000000',
  frozen: false,
  allowlistEnabled: true,
  sessionKeyExpiry: '0',
  day: '20355',
  spentTodayRaw: '0',
  balanceRaw: '30000000',
  ...over,
})

type Spy = { reads: string[]; fetches: string[]; codes: string[]; rules: string[]; vaultCodes: string[] }

/** A P-256 point's shape (0x04 and 64 bytes), generated at runtime. Nothing here verifies it. */
const KEY = `04${randomBytes(64).toString('hex')}`
/** The live read of a demo smart account: deployed, running the registry's account wasm. */
const DEMO_CODE: ContractCode = { ledger: 1, found: true, executable: 'wasm', wasmHash: WASM, archived: false }
/** The live read of a demo vault's own instance: the build the registry deploys on testnet today. */
const VAULT_CODE: Awaited<ReturnType<PasskeyAdapter['readExecutableWasmHash']>> = {
  ledger: 1,
  found: true,
  executable: 'wasm',
  wasmHash: testnet.contracts.spendVaultWasmHash!,
  liveUntilLedger: 9_000,
  archived: false,
}
/** One Default rule whose only signer is the passkey KEY (with a credential id after the point). */
const ONE_PASSKEY: SmartAccountRules = {
  count: 1,
  rules: [{ id: 0, name: 'primary', contextType: 'default', signers: [{ kind: 'external', verifier: VERIFIER, keyHex: `${KEY}${'ab'.repeat(20)}` }], policies: [], validUntil: null }],
  removed: [],
}

function reader(spy: Spy, over: Partial<SmartAccountReader> = {}): SmartAccountReader {
  return {
    readCode: async (c: string) => {
      spy.codes.push(c)
      return DEMO_CODE
    },
    readRules: async (c: string) => {
      spy.rules.push(c)
      return ONE_PASSKEY
    },
    readFeePayer: async (): Promise<FeePayerRead> => ({ found: false, status: 'NOT_FOUND', ledger: null }),
    ...over,
  }
}

function stubs(over: Partial<PasskeyAdapter> = {}, accounts: Partial<SmartAccountReader> = {}): { deps: PasskeyRouteDeps; spy: Spy; signer: string } {
  const spy: Spy = { reads: [], fetches: [], codes: [], rules: [], vaultCodes: [] }
  const signer = accountId()
  const adapter: PasskeyAdapter = {
    readVault: async (vault: string) => {
      spy.reads.push(vault)
      return vaultState({ operator: signer })
    },
    // Every vault here runs the build the registry deploys today unless a test says otherwise.
    readExecutableWasmHash: async (vault: string) => {
      spy.vaultCodes.push(vault)
      return VAULT_CODE
    },
    // The relay's narrow read answers from the same double as readVault, so a test that
    // describes a vault once has described it for both. It asks `this`, not the object
    // built here, because several tests spread this adapter and replace readVault on the copy.
    async readVaultParties(this: PasskeyAdapter, vault: string) {
      const v = await this.readVault(vault, {})
      return { owner: v.owner, operator: v.operator, token: v.token, ledger: v.ledger ?? 0 }
    },
    deployVault: async () => ({ outcome: 'refused', contract: '<new>', method: '__constructor', args: [], network: testnet.caip2, reason: 'no stub' }),
    readTokenBalance: async () => 0n,
    sacTransferFromSigner: async () => ({ outcome: 'refused', contract: TOKEN, method: 'transfer', args: [], network: testnet.caip2, reason: 'no stub' }),
    policyPay: async () => ({ outcome: 'refused', contract: '', method: 'pay', args: [], network: testnet.caip2, reason: 'no stub' }),
    ...over,
  }
  return {
    spy,
    signer,
    deps: {
      env: {},
      adapter: () => adapter,
      accounts: () => reader(spy, accounts),
      feePayerWaitsMs: [0],
      // One attempt per live read, so a test that counts reads counts requests.
      relayReadRetryWaitsMs: [],
      signerAddress: () => signer,
      fetch: (async (url: string) => {
        spy.fetches.push(String(url))
        throw new Error('this test must not reach the relayer')
      }) as unknown as typeof fetch,
      agents: () => [],
      linkedSubjects: () => [],
      deployBudget: createDeployBudget(),
    },
  }
}

// ── the group's own boundary ─────────────────────────────────────────────────────

test('a path this group does not own is passed on, not swallowed', async () => {
  const r = await call('POST', '/api/stellar/vault/prepare', {})
  assert.equal(r.handled, false, 'returning true here would shadow the vault relay')
})

// ── status ───────────────────────────────────────────────────────────────────────

test('status says what is configured, names the key variable, and carries no credential', async () => {
  const { deps } = stubs()
  const r = await call('GET', '/api/stellar/passkey/status', undefined, deps)
  assert.equal(r.status, 200)
  const relayer = r.body.relayer as Record<string, unknown>
  assert.equal(relayer.product, 'OpenZeppelin Relayer (Channels)')
  assert.equal(relayer.keyVar, 'X402_STELLAR_TESTNET_OZ_KEY')
  assert.equal(relayer.keyConfigured, false, 'an empty env must read as unconfigured, never as ready')
  assert.equal(r.body.realMoney, false, 'testnet must say plainly that it is not real money')
  assert.equal((r.body.smartAccount as Record<string, unknown>).wasmHash, WASM)
  assert.equal(JSON.stringify(r.body).includes('Bearer '), false)
})

test('status answers about pubnet, and says first that it is real money', async () => {
  const { deps } = stubs()
  const r = await call('GET', '/api/stellar/passkey/status?network=stellar', undefined, deps)
  assert.equal(r.status, 200)
  assert.equal(r.body.network, 'stellar:pubnet')
  assert.equal(r.body.realMoney, true)
  // The pubnet key is a different variable from the testnet one, and confusing them is how
  // a mainnet relay ends up unconfigured while the status page claims it is ready.
  assert.equal((r.body.relayer as Record<string, unknown>).keyVar, 'X402_STELLAR_PUBNET_OZ_KEY')
  const caps = r.body.caps as Record<string, number>
  assert.equal(caps.seedDailyTotalUsd, 1, 'pubnet publishes the tight seed ceiling')
  assert.ok(caps.seedUsdDefault <= 0.01)
})

// ── the relay, fail-closed ───────────────────────────────────────────────────────

test('the relay refuses a body that is neither of the kit\'s two shapes', async () => {
  const { deps, spy } = stubs()
  for (const body of [{}, { func: 'x' }, { auth: ['x'] }, { func: 'x', auth: ['y'], xdr: 'z' }]) {
    const r = await call('POST', '/api/stellar/passkey/relay', body, deps)
    assert.equal(r.status, 400, JSON.stringify(body))
    assert.equal(r.body.success, false)
  }
  assert.deepEqual(spy.fetches, [], 'a malformed body must never reach the relayer')
})

test('the relay serves pubnet, and answers prepared while the MAINNET key is unset', async () => {
  const { deps, spy } = stubs()
  // The account code and the verifier the registry names for PUBNET: since 2026-12-24 both
  // networks instantiate the same v0.8.0 account code, each under its own verifier
  // instance, and the relay checks hash and verifier per network.
  const func = deployFunc(accountId(), pubnet.contracts.smartAccount!.wasmHash, accountArgs(pubnet.contracts.smartAccount!.webauthnVerifier))
  const r = await call('POST', '/api/stellar/passkey/relay', relayBody(func, [authEntry(func, accountId())], { network: 'stellar' }), deps)
  // Not a refusal any more, and not a broadcast either: with no pubnet key the relay says
  // exactly what it would have posted and posts nothing, which is the same prepared shape
  // every other write in this codebase takes when a credential is missing.
  // 501 with outcome prepared is this codebase's established shape for a missing
  // credential, not an error: the call is validated, the exact payload is returned, and
  // nothing is posted. The only thing that had to change for pubnet is WHICH key is named.
  assert.equal(r.status, 501)
  assert.equal(r.body.outcome, 'prepared')
  assert.equal(r.body.success, false)
  assert.match(String(r.body.reason ?? ''), /X402_STELLAR_PUBNET_OZ_KEY/)
  assert.deepEqual(spy.fetches, [], 'nothing may reach a relayer we have no key for')
})

test('func that is not XDR at all is refused with what is wrong, and costs nothing', async () => {
  const { deps, spy } = stubs()
  const r = await call('POST', '/api/stellar/passkey/relay', { func: 'this is not base64 XDR', auth: [] }, deps)
  assert.equal(r.status, 400)
  assert.match(String(r.body.error), /HostFunction/)
  assert.deepEqual(spy.fetches, [])
  assert.deepEqual(spy.reads, [])
})

test('a smart-account deploy against the registry\'s wasm hash is accepted, and without a key it is prepared', async () => {
  const { deps, spy } = stubs()
  const deployer = accountId()
  const func = deployFunc(deployer, WASM)
  const body = relayBody(func, [authEntry(func, deployer)])
  const r = await call('POST', '/api/stellar/passkey/relay', body, deps)
  // Prepared-or-executed: the request was understood and accepted, and nothing was posted.
  assert.equal(r.status, 501)
  assert.equal(r.body.success, false)
  assert.equal(r.body.outcome, 'prepared')
  assert.equal(r.body.rule, 'smart-account-deploy')
  assert.match(String(r.body.reason), /X402_STELLAR_TESTNET_OZ_KEY is unset/)
  // The payload is the exact thing that would be posted, with the key named, not carried.
  const payload = r.body.payload as Record<string, unknown>
  assert.deepEqual(payload.body, { params: { func: body.func, auth: body.auth } })
  assert.equal((payload.headers as Record<string, string>).Authorization, 'Bearer <X402_STELLAR_TESTNET_OZ_KEY>')
  assert.match(String(payload.url), /channels\.openzeppelin\.com/)
  assert.deepEqual(spy.fetches, [], 'a prepared answer forwards nothing')
})

test('REFUSAL: a deploy of any other wasm is not paid for, however well it is signed', async () => {
  const { deps, spy } = stubs()
  const deployer = accountId()
  const func = deployFunc(deployer, 'ab'.repeat(32))
  const r = await call('POST', '/api/stellar/passkey/relay', relayBody(func, [authEntry(func, deployer)]), deps)
  assert.equal(r.status, 400)
  assert.match(String(r.body.error), /only executable this relay pays to create/)
  assert.deepEqual(spy.fetches, [])
})

test('REFUSAL: a smart-account deploy whose constructor names a foreign verifier, a policy, or other arguments is not paid for', async () => {
  // Decoded from the real XDR: the constructor would call the verifier and the policy
  // contract it names, under our relayer's fee, with no authorization entry to catch it.
  const { deps, spy } = stubs()
  const policy = new xdr.ScMapEntry({ key: xdr.ScVal.scvAddress(new Address(contractId()).toScAddress()), val: xdr.ScVal.scvVoid() })
  const cases: [xdr.ScVal[], RegExp][] = [
    [accountArgs(contractId()), /External signer under C/],
    [accountArgs(VERIFIER, [policy]), /1 polic\(ies\)/],
    [[nativeToScVal(true)], /do not decode as the OpenZeppelin account's/],
    [[xdr.ScVal.scvVec([externalSigner(VERIFIER, passkeyKeyData()), externalSigner(VERIFIER, passkeyKeyData())]), xdr.ScVal.scvMap([])], /installs 2 signer/],
  ]
  for (const [args, why] of cases) {
    const deployer = accountId()
    const func = deployFunc(deployer, WASM, args)
    const r = await call('POST', '/api/stellar/passkey/relay', relayBody(func, [authEntry(func, deployer)]), { ...deps, env: { X402_STELLAR_TESTNET_OZ_KEY: 'test-key-value' } })
    assert.equal(r.status, 400)
    assert.equal(r.body.success, false)
    assert.match(String(r.body.error), why)
  }
  assert.deepEqual(spy.fetches, [], 'a constructor this relay does not accept must never reach the relayer')
})

test('REFUSAL: an authorization entry that names a DIFFERENT call cannot ride along', async () => {
  const { deps, spy } = stubs()
  const smartAccount = contractId()
  const vault = contractId()
  const func = executeFunc(smartAccount, vault, 'set_policy')
  // Signed authority for a withdraw, presented alongside a set_policy.
  const wrong = authEntry(executeFunc(smartAccount, vault, 'withdraw'), smartAccount)
  const r = await call('POST', '/api/stellar/passkey/relay', relayBody(func, [wrong]), deps)
  assert.equal(r.status, 400)
  assert.match(String(r.body.error), /authorizes something other than this exact/)
  assert.deepEqual(spy.reads, [], 'a refusal on the payload must not cost a ledger read')
})

test('REFUSAL: execute() carrying pay is refused, because pay is the operator\'s call', async () => {
  const { deps } = stubs()
  const smartAccount = contractId()
  const vault = contractId()
  const func = executeFunc(smartAccount, vault, 'pay')
  const r = await call('POST', '/api/stellar/passkey/relay', relayBody(func, [authEntry(func, smartAccount)]), deps)
  assert.equal(r.status, 400)
  assert.match(String(r.body.error), /only a vault owner entrypoint is relayed/)
})

test('REFUSAL: a source-account authorization would be the relayer authorizing itself', async (t) => {
  const { deps } = stubs()
  const smartAccount = contractId()
  const func = executeFunc(smartAccount, contractId(), 'set_frozen')
  const r = await call('POST', '/api/stellar/passkey/relay', relayBody(func, [authEntry(func, null)]), deps)
  assert.equal(r.status, 400)
  assert.match(String(r.body.error), /channel account/)

  await t.test('delegated: an entry with delegated signers is refused at 400 before any read or relayer call', async () => {
    const { deps: d, spy } = stubs()
    const account = contractId()
    const exec = executeFunc(account, contractId(), 'set_frozen')
    const out = await call('POST', '/api/stellar/passkey/relay', relayBody(exec, [onCap71Arm(authEntry(exec, account), 'delegates')]), d)
    assert.equal(out.status, 400)
    assert.equal(out.body.code, 'bad_request')
    assert.match(String(out.body.error), /delegated signers \(CAP-71 ADDRESS_WITH_DELEGATES\)/)
    assert.deepEqual(spy.reads, [])
    assert.deepEqual(spy.fetches, [])
  })

  // Real third-party transactions on each arm, through the decoder the route runs first.
  await t.test('the decoder names each credential arm of real transactions, with the address that signs', () => {
    const labels = (r: { envelopeXdr: string }) => {
      const seen = inspectRelayPayload(testnet, carrierOf(r.envelopeXdr))
      assert.equal(seen.ok, true, seen.ok ? '' : seen.reason)
      return seen.ok ? seen.auth.map((a) => ({ credentials: a.credentials, address: a.address })) : []
    }
    assert.deepEqual(labels(V2_PASSKEY), [{ credentials: 'address-v2', address: AUTH_V2_FACTS.V2_PASSKEY.smartAccount }])
    assert.deepEqual(labels(WITH_DELEGATES), [{ credentials: 'address-with-delegates', address: AUTH_V2_FACTS.WITH_DELEGATES.account }])
    // Our own 2026-09-19 passkey set_policy, on the legacy arm, reads as it always did.
    const legacy = inspectRelayPayload(testnet, carrierOf(PASSKEY_SET_POLICY.envelope_xdr))
    assert.equal(legacy.ok, true)
    if (legacy.ok) assert.deepEqual(legacy.auth.map((a) => a.credentials), ['address'])
  })

  // Every invokeHostFunction we cited before the relay read CAP-71 arms (the archive records
  // written 2026-10-01 to 2026-10-04, ARCHIVE_FROZEN_BEFORE) keeps its label: no entry there
  // gains a new one.
  await t.test('unchanged: every archived authorization keeps its relay label', () => {
    const dir = new URL('../../../soroban/releases/tx-archive/', import.meta.url)
    const counts: Record<string, number> = {}
    for (const chainId of ['stellar', 'stellar-testnet']) {
      const chain = CHAINS.find((c) => c.id === chainId)!
      for (const f of readdirSync(new URL(`${chainId}/`, dir)).filter((n) => n.endsWith('.json')).sort()) {
        const rec = JSON.parse(readFileSync(new URL(`${chainId}/${f}`, dir), 'utf8')) as { envelopeXdr: string; archivedAt: string }
        if (rec.archivedAt >= ARCHIVE_FROZEN_BEFORE) continue
        const parsed = TransactionBuilder.fromXDR(rec.envelopeXdr, networkPassphrase(chain))
        const inner = parsed instanceof FeeBumpTransaction ? parsed.innerTransaction : parsed
        for (const op of inner.operations) {
          if (op.type !== 'invokeHostFunction') continue
          const seen = inspectRelayPayload(chain, { func: op.func.toXDR('base64'), auth: (op.auth ?? []).map((a) => a.toXDR('base64')) })
          assert.equal(seen.ok, true, seen.ok ? '' : seen.reason)
          if (seen.ok) for (const a of seen.auth) counts[a.credentials] = (counts[a.credentials] ?? 0) + 1
        }
      }
    }
    assert.deepEqual(counts, { 'source-account': 44, address: 28 })
  })
})

test('REFUSAL: a vault this server does not operate is not one it will pay for', async () => {
  const { deps, spy } = stubs({ readVault: async (v: string) => { spy.reads.push(v); return vaultState() } })
  const smartAccount = contractId()
  const vault = contractId()
  const func = executeFunc(smartAccount, vault, 'set_allowed')
  const r = await call('POST', '/api/stellar/passkey/relay', relayBody(func, [authEntry(func, smartAccount)]), deps)
  assert.equal(r.status, 403)
  assert.equal(r.body.code, 'not_our_vault')
  assert.deepEqual(spy.reads, [vault], 'the operator is read live, from the vault the request names')
  assert.deepEqual(spy.fetches, [])
})

test('REFUSAL: a vault read that does not answer stops the request at 502', async (t) => {
  const { deps, spy } = stubs({ readVault: async () => { throw new Error('ETIMEDOUT') } })
  const smartAccount = contractId()
  const func = executeFunc(smartAccount, contractId(), 'set_policy')
  const r = await call('POST', '/api/stellar/passkey/relay', relayBody(func, [authEntry(func, smartAccount)]), deps)
  assert.equal(r.status, 502)
  assert.equal(r.body.code, 'rpc_error')
  assert.deepEqual(spy.fetches, [])

  await t.test('it is asked again first, and the refusal carries what the RPC said last', async () => {
    let asked = 0
    const { deps: d, spy: s } = stubs({
      readVaultParties: async () => {
        asked += 1
        throw new Error(`owner: HostError: Error(Storage, MissingValue)\n   attempt ${asked}`)
      },
    })
    const out = await call('POST', '/api/stellar/passkey/relay', relayBody(func, [authEntry(func, smartAccount)]), { ...d, relayReadRetryWaitsMs: [0, 0] })
    assert.equal(out.status, 502)
    assert.equal(out.body.code, 'rpc_error')
    assert.equal(asked, 3, 'one read and two further attempts')
    assert.match(String(out.body.reason), /could not be read on chain, so the call was not forwarded\. The check is never skipped: an unreadable vault is a reason to stop\./)
    assert.match(String(out.body.reason), /The read was tried 3 times; asking again is safe\. Its last answer: owner: HostError: Error\(Storage, MissingValue\) attempt 3$/)
    assert.equal(out.body.error, out.body.reason, 'the kit keeps only error off the body, so it says the same')
    assert.deepEqual(s.codes, [], 'no owner is known, so no code is read')
    assert.deepEqual(s.fetches, [], 'and the relayer is never reached')
    // The page reads a relay message that matches this as prepared, which this is not.
    assert.doesNotMatch(String(out.body.reason), /\bis unset\b|and nothing was|\bprepared\b|not configured/i)
  })

  await t.test('a read that answers on the second attempt lets the call through, on the answer it gave', async () => {
    let asked = 0
    const { deps: d, signer } = stubs()
    const adapter = d.adapter!(testnet)
    const recovering: PasskeyRouteDeps = {
      ...d,
      relayReadRetryWaitsMs: [0, 0],
      adapter: () => ({
        ...adapter,
        readVaultParties: async () => {
          asked += 1
          if (asked === 1) throw new Error('socket hang up')
          return { owner: smartAccount, operator: signer, token: TOKEN, ledger: 7 }
        },
      }),
    }
    const out = await call('POST', '/api/stellar/passkey/relay', relayBody(func, [authEntry(func, smartAccount)]), recovering)
    assert.equal(asked, 2, 'it stops asking as soon as it is answered')
    assert.equal(out.status, 501, 'past the decision: only the missing relayer key stops it now')
    assert.equal(out.body.outcome, 'prepared')
  })

  await t.test('a second attempt never turns a refusal into a pass: an answer that refuses is final', async () => {
    let asked = 0
    const { deps: d } = stubs({
      readVaultParties: async () => {
        asked += 1
        return { owner: smartAccount, operator: accountId(), token: TOKEN, ledger: 7 }
      },
    })
    const out = await call('POST', '/api/stellar/passkey/relay', relayBody(func, [authEntry(func, smartAccount)]), { ...d, relayReadRetryWaitsMs: [0, 0] })
    assert.equal(out.status, 403)
    assert.equal(out.body.code, 'not_our_vault')
    assert.equal(asked, 1, 'an answer is not asked for twice')
  })

  await t.test('the relay asks who the vault answers to, and not for its whole state', async () => {
    const { deps: d, signer } = stubs({ readVault: async () => { throw new Error('the relay decides on owner(), operator() and token() alone') } })
    const adapter = d.adapter!(testnet)
    const narrow: PasskeyRouteDeps = { ...d, adapter: () => ({ ...adapter, readVaultParties: async () => ({ owner: smartAccount, operator: signer, token: TOKEN, ledger: 7 }) }) }
    const out = await call('POST', '/api/stellar/passkey/relay', relayBody(func, [authEntry(func, smartAccount)]), narrow)
    assert.equal(out.status, 501)
    assert.equal(out.body.outcome, 'prepared')
  })

  await t.test('an owner code read that does not answer is asked again too, and says so the same way', async () => {
    let asked = 0
    const { deps: d, signer } = stubs(
      { readVault: async () => vaultState({ owner: smartAccount, operator: signer }) },
      {
        readCode: async () => {
          asked += 1
          throw new Error('Request failed with status code 503')
        },
      },
    )
    const out = await call('POST', '/api/stellar/passkey/relay', relayBody(func, [authEntry(func, smartAccount)]), { ...d, relayReadRetryWaitsMs: [0, 0] })
    assert.equal(out.status, 502)
    assert.equal(out.body.code, 'rpc_error')
    assert.equal(asked, 3)
    assert.match(String(out.body.reason), /is not a demo vault: the code of .* could not be read on chain/)
    assert.match(String(out.body.reason), /The read was tried 3 times; asking again is safe\. Its last answer: Request failed with status code 503$/)
  })
})

/** The page's own test for "this relay message means prepared", read from the source it ships in. */
function pagePreparedWords(): RegExp {
  const src = readFileSync(new URL('../../../src/lib/stellar/passkey.ts', import.meta.url), 'utf8')
  const m = /^const PREPARED = \/(.+)\/i$/m.exec(src)
  assert.ok(m, 'src/lib/stellar/passkey.ts no longer declares PREPARED on one line; find it again')
  return new RegExp(m[1], 'i')
}

test('REFUSAL: an owner call on a contract that runs no vault build of ours is refused on its code, before a view is read or anything is forwarded', async (t) => {
  const smartAccount = contractId()
  const vault = contractId()
  // Both vault rules: the kit's execute() through the smart account, and the owner call itself.
  const execute = executeFunc(smartAccount, vault, 'set_policy')
  const direct = invokeFunc(vault, 'set_frozen', [nativeToScVal(true)])
  const bodies: [string, ReturnType<typeof relayBody>][] = [
    ['smart-account-execute', relayBody(execute, [authEntry(execute, smartAccount)])],
    ['owner-call', relayBody(direct, [authEntry(direct, smartAccount)])],
  ]
  const prepared = pagePreparedWords()
  const absent = { ledger: 1, found: false, executable: null, wasmHash: null, liveUntilLedger: null, archived: false }
  type Code = Awaited<ReturnType<PasskeyAdapter['readExecutableWasmHash']>>
  /**
   * A contract whose views are everything a demo vault's would be: our signer as operator and
   * the calling smart account, on the registry's account code, as owner. The request names the
   * contract, so those answers prove nothing, and they must never be asked for. A relayer key
   * is set, so the only thing between this request and a paid forward is the decision.
   */
  const lookalike = (code: () => Promise<Code>, waits: number[] = []) => {
    const made = stubs()
    const base = made.deps.adapter!(testnet) as PasskeyAdapter
    const deps: PasskeyRouteDeps = {
      ...made.deps,
      env: { X402_STELLAR_TESTNET_OZ_KEY: 'test-key-value' },
      relayReadRetryWaitsMs: waits,
      adapter: () => ({
        ...base,
        readExecutableWasmHash: async (v: string) => {
          made.spy.vaultCodes.push(v)
          return code()
        },
        readVault: async (v: string) => {
          made.spy.reads.push(v)
          return vaultState({ owner: smartAccount, operator: made.signer })
        },
      }),
    }
    return { deps, spy: made.spy }
  }

  const cases: [string, Code, string, RegExp][] = [
    ['another wasm', { ...VAULT_CODE, wasmHash: 'ee'.repeat(32) }, 'vault_code_mismatch', /runs wasm e{64}, which is not an AgentSpendPolicy build published for this network/],
    ['the Stellar Asset Contract', { ...VAULT_CODE, executable: 'stellar-asset', wasmHash: null }, 'not_a_spend_vault', /runs the built-in Stellar Asset Contract, not an AgentSpendPolicy vault/],
    ['an entry that does not decode', { ...VAULT_CODE, executable: null, wasmHash: null }, 'not_a_spend_vault', /runs an executable this server cannot decode, not an AgentSpendPolicy vault/],
    ['nothing deployed', absent, 'not_a_spend_vault', /nothing is deployed at C[A-Z2-7]{55} on this network, so it is not a spend vault/],
  ]
  for (const [rule, body] of bodies) {
    for (const [label, code, want, words] of cases) {
      const { deps, spy } = lookalike(async () => code)
      const r = await call('POST', '/api/stellar/passkey/relay', body, deps)
      const what = `${rule}, ${label}`
      assert.equal(r.status, 403, what)
      assert.equal(r.body.success, false, what)
      assert.equal(r.body.code, want, what)
      assert.equal(r.body.rule, rule)
      assert.equal(r.body.vault, vault)
      assert.match(String(r.body.reason), words, what)
      assert.match(String(r.body.reason), /Nothing was forwarded\.$/, what)
      assert.equal(r.body.error, r.body.reason, 'the kit keeps only error off the body, so it says the same')
      assert.doesNotMatch(String(r.body.reason), prepared, 'the page reads a relay message that matches this as prepared, which this is not')
      assert.deepEqual(spy.vaultCodes, [vault], `${what}: the code is read from the contract the request names`)
      assert.deepEqual(spy.reads, [], `${what}: no view of it is read`)
      assert.deepEqual(spy.codes, [], `${what}: no owner is known, so no owner code is read`)
      assert.deepEqual(spy.fetches, [], `${what}: and the relayer is never reached`)
    }
  }

  await t.test('the same request on each build the registry records passes the decision, on either network', async () => {
    for (const chain of [testnet, pubnet]) {
      const builds = chain.contracts.knownVaultWasmHashes ?? []
      assert.ok(builds.length > 0, chain.id)
      for (const b of builds) {
        const made = stubs({}, { readCode: async () => ({ ...DEMO_CODE, wasmHash: chain.contracts.smartAccount!.wasmHash }) })
        const base = made.deps.adapter!(chain) as PasskeyAdapter
        const deps: PasskeyRouteDeps = {
          ...made.deps,
          adapter: () => ({
            ...base,
            readExecutableWasmHash: async () => ({ ...VAULT_CODE, wasmHash: b.hash }),
            readVaultParties: async () => ({ owner: smartAccount, operator: made.signer, token: chain.settlementTokens![0]!.address, ledger: 7 }),
          }),
        }
        const r = await call('POST', `/api/stellar/passkey/relay?network=${chain.caip2}`, bodies[0][1], deps)
        assert.equal(r.status, 501, `${chain.id} ${b.version}: past the decision, only the missing relayer key stops it`)
        assert.equal(r.body.outcome, 'prepared')
        assert.equal(r.body.vault, vault)
      }
    }
    // A build published for testnet only is not one pubnet ever had from us.
    const testnetOnly = (testnet.contracts.knownVaultWasmHashes ?? []).find((b) => !(pubnet.contracts.knownVaultWasmHashes ?? []).some((p) => p.hash === b.hash))
    assert.ok(testnetOnly, 'testnet records a build pubnet does not')
    const { deps, spy } = lookalike(async () => ({ ...VAULT_CODE, wasmHash: testnetOnly.hash }))
    const onPubnet = await call('POST', '/api/stellar/passkey/relay?network=stellar:pubnet', bodies[0][1], deps)
    assert.equal(onPubnet.status, 403)
    assert.equal(onPubnet.body.code, 'vault_code_mismatch')
    assert.deepEqual(spy.reads, [])
  })

  await t.test('the code is read first, then who the vault answers to, then the owner\'s code', async () => {
    const order: string[] = []
    const made = stubs({}, { readCode: async () => { order.push('owner code'); return DEMO_CODE } })
    const base = made.deps.adapter!(testnet) as PasskeyAdapter
    const deps: PasskeyRouteDeps = {
      ...made.deps,
      adapter: () => ({
        ...base,
        readExecutableWasmHash: async () => { order.push('vault code'); return VAULT_CODE },
        readVaultParties: async () => { order.push('vault parties'); return { owner: smartAccount, operator: made.signer, token: TOKEN, ledger: 7 } },
      }),
    }
    const r = await call('POST', '/api/stellar/passkey/relay', bodies[0][1], deps)
    assert.equal(r.status, 501)
    assert.deepEqual(order, ['vault code', 'vault parties', 'owner code'])
  })

  await t.test('a code read that does not answer is asked again, and stops the request at 502 with what the RPC said last', async () => {
    let asked = 0
    const { deps, spy } = lookalike(async () => {
      asked += 1
      throw new Error(`getLedgerEntries: socket hang up\n   attempt ${asked}`)
    }, [0, 0])
    const r = await call('POST', '/api/stellar/passkey/relay', bodies[0][1], deps)
    assert.equal(r.status, 502)
    assert.equal(r.body.code, 'rpc_error')
    assert.equal(asked, 3, 'one read and two further attempts')
    assert.match(String(r.body.reason), /^the code of C[A-Z2-7]{55} could not be read on chain; the check is never skipped\. Nothing was forwarded\. The read was tried 3 times; asking again is safe\. Its last answer: getLedgerEntries: socket hang up attempt 3$/)
    assert.doesNotMatch(String(r.body.reason), prepared)
    assert.deepEqual(spy.reads, [], 'a view is never read from a contract whose code is unread')
    assert.deepEqual(spy.fetches, [])
  })

  await t.test('an address with nothing at it is asked about again, and the last attempt decides', async () => {
    // A node a few ledgers behind says "nothing here" of a vault deployed seconds ago, so that
    // one answer is asked for again inside the same waits a silent read gets.
    let asked = 0
    const late = lookalike(async () => {
      asked += 1
      return asked < 3 ? absent : VAULT_CODE
    }, [0, 0])
    const passed = await call('POST', '/api/stellar/passkey/relay', bodies[0][1], { ...late.deps, env: {} })
    assert.equal(asked, 3)
    assert.equal(passed.status, 501, 'the vault showed on the third look, so the decision went on to its views and passed')
    assert.deepEqual(late.spy.reads, [vault])

    // Still nothing on the last look: refused, and the refusal says a moment later it may be there.
    asked = 0
    const never = lookalike(async () => {
      asked += 1
      return absent
    }, [0, 0])
    const refused = await call('POST', '/api/stellar/passkey/relay', bodies[0][1], never.deps)
    assert.equal(asked, 3)
    assert.equal(refused.status, 403)
    assert.equal(refused.body.code, 'not_a_spend_vault')
    assert.match(String(refused.body.reason), /so it is not a spend vault\. Nothing was forwarded\. It was looked up 3 times; a contract deployed moments ago can take a few seconds to show, so asking again is safe\.$/)
    assert.doesNotMatch(String(refused.body.reason), prepared)
    assert.deepEqual(never.spy.reads, [])
    assert.deepEqual(never.spy.fetches, [])

    // A look that found nothing and then no answer at all is an unread code, not an absent one.
    asked = 0
    const silent = lookalike(async () => {
      asked += 1
      if (asked === 1) return absent
      throw new Error('ETIMEDOUT')
    }, [0, 0])
    const unread = await call('POST', '/api/stellar/passkey/relay', bodies[0][1], silent.deps)
    assert.equal(asked, 3)
    assert.equal(unread.status, 502)
    assert.equal(unread.body.code, 'rpc_error')
    assert.match(String(unread.body.reason), /The read was tried 3 times; asking again is safe\. Its last answer: ETIMEDOUT$/)

    // Any other answer about the code is final on the first look, like every other answer here.
    asked = 0
    const other = lookalike(async () => {
      asked += 1
      return { ...VAULT_CODE, wasmHash: 'ee'.repeat(32) }
    }, [0, 0])
    const mismatch = await call('POST', '/api/stellar/passkey/relay', bodies[0][1], other.deps)
    assert.equal(mismatch.status, 403)
    assert.equal(mismatch.body.code, 'vault_code_mismatch')
    assert.equal(asked, 1, 'an answer that refuses is not asked for twice')
  })
})

test('REFUSAL: an owner call on a vault of our build around another token is refused before the owner\'s code is read or anything is forwarded', async () => {
  const smartAccount = contractId()
  const vault = contractId()
  // Both vault rules: the kit's execute() through the smart account, and the owner call itself.
  const execute = executeFunc(smartAccount, vault, 'set_policy')
  const direct = invokeFunc(vault, 'set_frozen', [nativeToScVal(true)])
  const bodies: [string, ReturnType<typeof relayBody>][] = [
    ['smart-account-execute', relayBody(execute, [authEntry(execute, smartAccount)])],
    ['owner-call', relayBody(direct, [authEntry(direct, smartAccount)])],
  ]
  const prepared = pagePreparedWords()
  const someToken = contractId()
  for (const chain of [testnet, pubnet]) {
    const registryToken = chain.settlementTokens![0]!.address
    const otherNetworksToken = (chain === testnet ? pubnet : testnet).settlementTokens![0]!.address
    assert.notEqual(registryToken, otherNetworksToken)
    /**
     * Everything else a demo vault answers: one of our builds, our signer as operator, and the
     * calling smart account, on the registry's account code, as owner. Only the token differs.
     */
    const around = (token: string, env: NodeJS.ProcessEnv) => {
      const made = stubs({}, { readCode: async (c: string) => { made.spy.codes.push(c); return { ...DEMO_CODE, wasmHash: chain.contracts.smartAccount!.wasmHash } } })
      const base = made.deps.adapter!(chain) as PasskeyAdapter
      const parties: string[] = []
      const deps: PasskeyRouteDeps = {
        ...made.deps,
        env,
        adapter: () => ({
          ...base,
          readExecutableWasmHash: async () => ({ ...VAULT_CODE, wasmHash: chain.contracts.knownVaultWasmHashes![0]!.hash }),
          readVaultParties: async (v: string) => { parties.push(v); return { owner: smartAccount, operator: made.signer, token, ledger: 7 } },
        }),
      }
      return { deps, spy: made.spy, parties }
    }
    // A relayer key is set, so the decision is all that stands between the request and a paid forward.
    const keyed = { X402_STELLAR_TESTNET_OZ_KEY: 'test-key-value', X402_STELLAR_PUBNET_OZ_KEY: 'test-key-value' }
    const held: [string, string, RegExp][] = [
      ['another token', someToken, new RegExp(`holds the token ${someToken}, read live, and every vault this flow deploys holds ${registryToken}`)],
      ["the other network's settlement token", otherNetworksToken, new RegExp(`holds the token ${otherNetworksToken}, read live`)],
      ['a token that read back empty', '', /holds the token \(none read\), read live/],
    ]
    for (const [rule, body] of bodies) {
      for (const [label, token, words] of held) {
        const what = `${chain.id}, ${rule}, ${label}`
        const { deps, spy, parties } = around(token, keyed)
        const r = await call('POST', `/api/stellar/passkey/relay?network=${chain.caip2}`, body, deps)
        assert.equal(r.status, 403, what)
        assert.equal(r.body.success, false, what)
        assert.equal(r.body.code, 'token_mismatch', what)
        assert.equal(r.body.rule, rule)
        assert.equal(r.body.vault, vault)
        assert.match(String(r.body.reason), words, what)
        assert.match(String(r.body.reason), /so this relay will not pay for calls on it\. Nothing was forwarded\.$/, what)
        assert.equal(r.body.error, r.body.reason, 'the kit keeps only error off the body, so it says the same')
        assert.doesNotMatch(String(r.body.reason), prepared, 'the page reads a relay message that matches this as prepared, which this is not')
        assert.deepEqual(parties, [vault], `${what}: the token is read from the vault the request names, once`)
        assert.deepEqual(spy.codes, [], `${what}: the owner's account code is never read`)
        assert.deepEqual(spy.fetches, [], `${what}: and the relayer is never reached`)
      }
      // The same vault around the registry's token passes the decision: the owner's code is
      // read, and with no relayer key the call comes back as what would have been posted.
      const { deps, spy } = around(registryToken, {})
      const passed = await call('POST', `/api/stellar/passkey/relay?network=${chain.caip2}`, body, deps)
      assert.equal(passed.status, 501, `${chain.id}, ${rule}: past the decision, only the missing relayer key stops it`)
      assert.equal(passed.body.outcome, 'prepared')
      assert.deepEqual(spy.codes, [smartAccount], `${chain.id}, ${rule}: the owner's code is read once the token is the registry's`)
    }
  }
})

test('a passkey-signed owner call on a vault we operate is forwarded, and the answer keeps the kit\'s shape', async (t) => {
  const smartAccount = contractId()
  const vault = contractId()
  const hash = 'a1'.repeat(32)
  const { deps, spy, signer } = stubs()
  const posted: { url?: string; auth?: string; body?: unknown } = {}
  const withKey: PasskeyRouteDeps = {
    ...deps,
    env: { X402_STELLAR_TESTNET_OZ_KEY: 'test-key-value' },
    adapter: () => ({
      ...(deps.adapter!(testnet) as PasskeyAdapter),
      readVault: async (v: string) => {
        spy.reads.push(v)
        return vaultState({ owner: smartAccount, operator: signer })
      },
    }),
    fetch: (async (url: string, init: { headers: Record<string, string>; body: string }) => {
      posted.url = String(url)
      posted.auth = init.headers.Authorization
      posted.body = JSON.parse(init.body)
      return { status: 200, json: async () => ({ success: true, data: { transactionId: 'tx-abc', status: 'submitted', hash } }) }
    }) as unknown as typeof fetch,
  }
  const func = executeFunc(smartAccount, vault, 'set_policy')
  const body = relayBody(func, [authEntry(func, smartAccount)])
  const r = await call('POST', '/api/stellar/passkey/relay', body, withKey)
  assert.equal(r.status, 200)
  assert.equal(r.body.success, true)
  // What the kit's RelayerClient reads: success, and a hash it can poll.
  assert.equal(r.body.hash, hash)
  assert.deepEqual(r.body.data, { transactionId: 'tx-abc', status: 'submitted', hash })
  assert.match(String(r.body.explorerUrl), new RegExp(hash))
  assert.equal(r.body.rule, 'smart-account-execute')
  assert.equal(r.body.vault, vault)
  // And what went out: the key as a real bearer, the kit's object under params, untouched.
  assert.equal(posted.auth, 'Bearer test-key-value')
  assert.deepEqual(posted.body, { params: { func: body.func, auth: body.auth } })
  assert.match(String(posted.url), /channels\.openzeppelin\.com/)

  // A smart-account kit on SDK 17 records the same entry on the ADDRESS_V2 arm. It is read the
  // same way and forwarded untouched; the chain checks its v2 payload when Channels simulates.
  await t.test('ADDRESS_V2: the same owner call signed on the v2 arm is forwarded the same way, bytes untouched', async () => {
    const v2Posted: { body?: unknown } = {}
    const v2Deps: PasskeyRouteDeps = {
      ...withKey,
      fetch: (async (_url: string, init: { body: string }) => {
        v2Posted.body = JSON.parse(init.body)
        return { status: 200, json: async () => ({ success: true, data: { transactionId: 'tx-v2', status: 'submitted', hash } }) }
      }) as unknown as typeof fetch,
    }
    const v2Body = relayBody(func, [onCap71Arm(authEntry(func, smartAccount), 'v2')])
    const v2 = await call('POST', '/api/stellar/passkey/relay', v2Body, v2Deps)
    assert.equal(v2.status, 200, JSON.stringify(v2.body).slice(0, 300))
    assert.equal(v2.body.rule, 'smart-account-execute')
    assert.equal(v2.body.vault, vault)
    assert.deepEqual(v2Posted.body, { params: { func: v2Body.func, auth: v2Body.auth } })
    assert.equal(xdr.SorobanAuthorizationEntry.fromXDR(v2Body.auth[0], 'base64').credentials.type, 'sorobanCredentialsAddressV2')
  })
})

test('a relayer refusal is passed back with its own message and code, not flattened into a 500', async () => {
  const smartAccount = contractId()
  const { deps, spy, signer } = stubs()
  const withKey: PasskeyRouteDeps = {
    ...deps,
    env: { X402_STELLAR_TESTNET_OZ_KEY: 'test-key-value' },
    adapter: () => ({
      ...(deps.adapter!(testnet) as PasskeyAdapter),
      readVault: async (v: string) => {
        spy.reads.push(v)
        return vaultState({ owner: smartAccount, operator: signer })
      },
    }),
    fetch: (async () => ({ status: 400, json: async () => ({ success: false, error: 'SIMULATION_FAILED' }) })) as unknown as typeof fetch,
  }
  const func = executeFunc(smartAccount, contractId(), 'set_allowed')
  const r = await call('POST', '/api/stellar/passkey/relay', relayBody(func, [authEntry(func, smartAccount)]), withKey)
  assert.equal(r.status, 400)
  assert.equal(r.body.success, false)
  assert.equal(r.body.errorCode, 'SIMULATION_FAILED')
})

test('a relayer that cannot be reached is a 502 that says so, never a silent success', async () => {
  const smartAccount = contractId()
  const { deps, spy, signer } = stubs()
  const withKey: PasskeyRouteDeps = {
    ...deps,
    env: { X402_STELLAR_TESTNET_OZ_KEY: 'test-key-value' },
    adapter: () => ({
      ...(deps.adapter!(testnet) as PasskeyAdapter),
      readVault: async (v: string) => {
        spy.reads.push(v)
        return vaultState({ owner: smartAccount, operator: signer })
      },
    }),
    fetch: (async () => {
      throw new Error('getaddrinfo ENOTFOUND')
    }) as unknown as typeof fetch,
  }
  const func = executeFunc(smartAccount, contractId(), 'set_frozen')
  const r = await call('POST', '/api/stellar/passkey/relay', relayBody(func, [authEntry(func, smartAccount)]), withKey)
  assert.equal(r.status, 502)
  assert.equal(r.body.code, 'relayer_unreachable')
  assert.equal(r.body.success, false)
})

// ── what the relay may spend, across everyone ─────────────────────────────

/**
 * The two bounds that exist because this relay spends a credential of ours rather than the
 * caller's own gas, tested at the boundary where the ORDER is the property: the global rate
 * limit has to refuse before the body is read, and the fee reserve has to refuse after the
 * request has been judged relayable but before our key leaves the process. The arithmetic
 * itself is tested in ../stellar-passkey.test.ts, where it is pure.
 */

const tinyLimits: PasskeyRelayLimits = {
  perIp: { bucket: 'passkey-relay', max: 10, windowMs: 60_000 },
  global: { max: 1, windowMs: 60_000 },
  fee: { ceilingStroops: 1_100_000n, dailyStroops: 1_100_000n, windowMs: 86_400_000 },
}

test('REFUSAL: the global rate limit stops the second caller before the body is even read', async () => {
  const { deps, spy } = stubs()
  const withBudget: PasskeyRouteDeps = { ...deps, relayBudget: createRelayBudget(tinyLimits) }
  const func = executeFunc(contractId(), contractId(), 'set_policy')
  const body = relayBody(func, [authEntry(func, contractId())])
  // The first is refused later, on its own merits; what matters is that it was admitted.
  const first = await call('POST', '/api/stellar/passkey/relay', body, withBudget)
  assert.notEqual(first.status, 429, 'the first request in a window must not be rate limited')
  // The second is refused by the limit, and a body it would otherwise have rejected as
  // garbage proves the refusal happened before the body was looked at.
  const second = await call('POST', '/api/stellar/passkey/relay', { nonsense: true }, withBudget)
  assert.equal(second.status, 429)
  assert.equal(second.body.code, 'relay_global_rate_limit')
  assert.equal(second.body.success, false)
  assert.equal(second.body.retryAfterSeconds, 60)
  assert.match(String(second.body.reason), /ALL callers/)
  assert.deepEqual(spy.fetches, [], 'a rate limited request must never reach the relayer')
  assert.deepEqual(spy.reads, [], 'and must never cost a ledger read')
})

test('REFUSAL: the day\'s fee reserve stops the next forward, after the key check and before the key is used', async () => {
  const smartAccount = contractId()
  const vault = contractId()
  const { deps, spy, signer } = stubs()
  let posts = 0
  const withKey: PasskeyRouteDeps = {
    ...deps,
    env: { X402_STELLAR_TESTNET_OZ_KEY: 'test-key-value' },
    relayBudget: createRelayBudget({ ...tinyLimits, global: { max: 50, windowMs: 60_000 } }),
    adapter: () => ({
      ...(deps.adapter!(testnet) as PasskeyAdapter),
      readVault: async (v: string) => {
        spy.reads.push(v)
        return vaultState({ owner: smartAccount, operator: signer })
      },
    }),
    fetch: (async () => {
      posts += 1
      return { status: 200, json: async () => ({ success: true, data: { transactionId: 'tx-1', status: 'submitted', hash: 'e1'.repeat(32) } }) }
    }) as unknown as typeof fetch,
  }
  const send = () => {
    const func = executeFunc(smartAccount, vault, 'set_policy')
    return call('POST', '/api/stellar/passkey/relay', relayBody(func, [authEntry(func, smartAccount)]), withKey)
  }

  const first = await send()
  assert.equal(first.status, 200)
  assert.equal(posts, 1)
  // Channels named no fee, so the whole ceiling stands against the day and says so.
  const fee = first.body.fee as Record<string, unknown>
  assert.equal(fee.reservedStroops, '1100000')
  assert.equal(fee.chargedStroops, null, 'a fee we were not told is null, never 0')
  assert.equal(fee.basis, 'reserved')

  const second = await send()
  assert.equal(second.status, 429)
  assert.equal(second.body.code, 'relay_fee_budget_exhausted')
  assert.equal(posts, 1, 'the relayer key must not be used once the day is committed')
  assert.match(String(second.body.reason), /relayer key was not used/)
  // The refusal publishes the same numbers the status endpoint does, so a caller reading a
  // 429 can see what it is up against.
  assert.equal((second.body.limits as Record<string, unknown>).relaysLeft, 0)
})

test('a relayer refusal that names no transaction hands its reserve back to the day', async () => {
  const smartAccount = contractId()
  const { deps, spy, signer } = stubs()
  const budget = createRelayBudget({ ...tinyLimits, global: { max: 50, windowMs: 60_000 }, fee: { ceilingStroops: 1_100_000n, dailyStroops: 2_200_000n, windowMs: 86_400_000 } })
  const withKey: PasskeyRouteDeps = {
    ...deps,
    env: { X402_STELLAR_TESTNET_OZ_KEY: 'test-key-value' },
    relayBudget: budget,
    adapter: () => ({
      ...(deps.adapter!(testnet) as PasskeyAdapter),
      readVault: async (v: string) => {
        spy.reads.push(v)
        return vaultState({ owner: smartAccount, operator: signer })
      },
    }),
    fetch: (async () => ({ status: 400, json: async () => ({ success: false, error: 'SIMULATION_FAILED' }) })) as unknown as typeof fetch,
  }
  const func = executeFunc(smartAccount, contractId(), 'set_allowed')
  const r = await call('POST', '/api/stellar/passkey/relay', relayBody(func, [authEntry(func, smartAccount)]), withKey)
  assert.equal(r.status, 400)
  assert.equal((r.body.fee as Record<string, unknown>).basis, 'not-broadcast')
  // Nothing was broadcast, so nothing was paid, so the day is whole again. Otherwise a
  // caller sending shape-valid payloads Channels rejects could burn the demo for free.
  assert.equal(budget.snapshot().fee.relaysLeft, 2)
  assert.equal(budget.snapshot().fee.reservedStroops, '0')
})

test('a relayer that never answers keeps its reserve, because we cannot know what it cost', async () => {
  const smartAccount = contractId()
  const { deps, spy, signer } = stubs()
  const budget = createRelayBudget({ ...tinyLimits, global: { max: 50, windowMs: 60_000 }, fee: { ceilingStroops: 1_100_000n, dailyStroops: 2_200_000n, windowMs: 86_400_000 } })
  const withKey: PasskeyRouteDeps = {
    ...deps,
    env: { X402_STELLAR_TESTNET_OZ_KEY: 'test-key-value' },
    relayBudget: budget,
    adapter: () => ({
      ...(deps.adapter!(testnet) as PasskeyAdapter),
      readVault: async (v: string) => {
        spy.reads.push(v)
        return vaultState({ owner: smartAccount, operator: signer })
      },
    }),
    fetch: (async () => {
      throw new Error('getaddrinfo ENOTFOUND')
    }) as unknown as typeof fetch,
  }
  const func = executeFunc(smartAccount, contractId(), 'set_frozen')
  const r = await call('POST', '/api/stellar/passkey/relay', relayBody(func, [authEntry(func, smartAccount)]), withKey)
  assert.equal(r.status, 502)
  assert.equal(r.body.code, 'relayer_unreachable')
  assert.equal((r.body.fee as Record<string, unknown>).basis, 'reserved')
  assert.equal(budget.snapshot().fee.relaysLeft, 1, 'an unknown outcome is charged, not forgiven')
})

test('a request that never reaches the relayer never charges the day', async () => {
  // The order the relay is built around: a payload this gate refuses must not cost a fee
  // reserve, a ledger read, or a use of our key. The reserve is the last thing charged.
  const { deps, spy } = stubs()
  const budget = createRelayBudget(tinyLimits)
  const withBudget: PasskeyRouteDeps = { ...deps, env: { X402_STELLAR_TESTNET_OZ_KEY: 'test-key-value' }, relayBudget: budget }
  const func = invokeFunc(contractId(), 'transfer')
  const r = await call('POST', '/api/stellar/passkey/relay', relayBody(func, [authEntry(func, contractId())]), withBudget)
  assert.equal(r.status, 400, 'transfer is not an owner entrypoint')
  assert.deepEqual(spy.fetches, [])
  assert.equal(budget.snapshot().fee.relaysForwarded, 0, 'a refused request reserves nothing')
  assert.equal(budget.snapshot().fee.relaysLeft, 1)
  // But it did use its place in the global window, which is what a rate limit is for.
  assert.equal(budget.snapshot().global.used, 1)
})

// ── the status endpoint publishes them ─────────────────────────────────

test('status publishes the global limit and the fee reserve, live from the budget being charged', async () => {
  const { deps } = stubs()
  const budget = createRelayBudget()
  const r = await call('GET', '/api/stellar/passkey/status', undefined, { ...deps, relayBudget: budget })
  assert.equal(r.status, 200)
  const limits = r.body.limits as Record<string, Record<string, unknown>>
  assert.equal(limits.perIp.max, 10)
  assert.equal(limits.global.max, 100)
  assert.equal(limits.fee.ceilingStroops, '1100000')
  assert.equal(limits.fee.relaysLeft, 100)
  assert.equal(limits.fee.basis, 'nothing-forwarded')
  assert.match(String(limits.fee.note), /Reserved, not measured/)
  // Reading the status must not consume any of what it reports.
  assert.equal(limits.global.used, 0)
  assert.equal(budget.snapshot().fee.relaysForwarded, 0)
})

// ── the deploy ───────────────────────────────────────────────────────────────────

test('the deploy refuses an account owner and an over-cap policy, before the key is touched', async () => {
  const { deps, spy } = stubs()
  const bad = [
    { owner: accountId(), dailyCapUsd: 5, autoApproveUsd: 1, ownerPublicKey: KEY },
    { owner: contractId(), dailyCapUsd: 50, autoApproveUsd: 1, ownerPublicKey: KEY },
    { owner: contractId(), dailyCapUsd: 5, autoApproveUsd: 5, ownerPublicKey: KEY },
    { owner: contractId(), dailyCapUsd: 5, autoApproveUsd: 1, seedUsd: 5, ownerPublicKey: KEY },
  ]
  for (const body of bad) {
    const r = await call('POST', '/api/stellar/passkey/vault/deploy', body, deps)
    assert.equal(r.status, 400, JSON.stringify(body))
    assert.equal(r.body.code, 'bad_request')
    assert.ok(r.body.caps, 'a refused cap should say what the caps are')
  }
  assert.deepEqual(spy.reads, [])
})

test('the deploy without a signer returns the exact constructor call and submits nothing', async () => {
  const { deps } = stubs()
  const owner = contractId()
  const r = await call('POST', '/api/stellar/passkey/vault/deploy', { owner, dailyCapUsd: 5, autoApproveUsd: 1, ownerPublicKey: KEY }, { ...deps, signerAddress: () => null })
  assert.equal(r.status, 200)
  assert.equal(r.body.ok, false)
  assert.equal(r.body.outcome, 'prepared')
  const args = r.body.constructorArgs as Record<string, unknown>
  assert.equal(args.owner, owner)
  assert.equal(args.operator, null)
  assert.equal(args.token, TOKEN)
  assert.equal(args.dailyCapRaw, '50000000')
  assert.match(String(r.body.reason), /STELLAR_TESTNET_SIGNER_SECRET/)
})

test('a settled deploy reports both hashes, and a seed the operator cannot cover is skipped rather than attempted', async () => {
  const vault = contractId()
  const owner = contractId()
  const { deps, signer } = stubs({
    deployVault: async () => ({ outcome: 'settled', vault, txHash: 'b2'.repeat(32), ledger: 4760409, explorerUrl: `https://stellar.expert/explorer/testnet/tx/${'b2'.repeat(32)}` }),
    // The operator holds less than the seed, which is read rather than discovered by paying
    // a fee for a transfer the SAC would refuse.
    readTokenBalance: async () => 100n,
    sacTransferFromSigner: async () => {
      throw new Error('the seed must not be attempted when the balance cannot cover it')
    },
  })
  const r = await call('POST', '/api/stellar/passkey/vault/deploy', { owner, dailyCapUsd: 5, autoApproveUsd: 1, ownerPublicKey: KEY }, deps)
  assert.equal(r.status, 200)
  assert.equal(r.body.ok, true)
  assert.equal(r.body.vault, vault)
  assert.equal(r.body.ownerKind, 'smart-account')
  assert.equal(r.body.operator, signer)
  assert.equal((r.body.deploy as Record<string, unknown>).ledger, 4760409)
  const seed = r.body.seed as Record<string, unknown>
  assert.equal(seed.outcome, 'skipped')
  assert.match(String(seed.reason), /less than the 0\.2 requested/)
})

test('a deploy the contract refuses is reported as refused, with our own error named', async () => {
  const { deps } = stubs({
    deployVault: async () => ({
      outcome: 'refused',
      contract: '<new>',
      method: '__constructor',
      args: [],
      network: testnet.caip2,
      reason: 'the deploy was refused: Error(Contract, #10)',
      contractErrorCode: 10,
      contractErrorIsOurs: true,
    }),
  })
  const r = await call('POST', '/api/stellar/passkey/vault/deploy', { owner: contractId(), dailyCapUsd: 5, autoApproveUsd: 1, ownerPublicKey: KEY }, deps)
  assert.equal(r.status, 409)
  assert.equal(r.body.ok, false)
  assert.equal(r.body.contractErrorName, 'OwnerIsOperator')
  assert.equal((r.body.seed as Record<string, unknown>).outcome, 'none')
  assert.equal('refusedBy' in r.body, false, 'the constructor refused this one, not this server')
})

test('a deploy or a seed this server declined to sign says who refused it, in the answer and inside the seed', async () => {
  const declined = (what: string) => `the simulation asks this server's key to authorize more than ${what}: a second entry. Nothing was signed or submitted.`
  const body = () => ({ owner: contractId(), dailyCapUsd: 5, autoApproveUsd: 1, ownerPublicKey: KEY })

  // The deploy itself: refused before anything was signed, so the day's count comes back.
  const budget = createDeployBudget()
  const { deps } = stubs({
    deployVault: async () => ({ outcome: 'refused', contract: '<new>', method: '__constructor', args: [], network: testnet.caip2, refusedBy: 'server', reason: declined('this deploy') }),
  })
  const r = await call('POST', '/api/stellar/passkey/vault/deploy', body(), { ...deps, deployBudget: budget, seedBudget: createSeedBudget() })
  assert.equal(r.status, 409)
  assert.equal(r.body.ok, false)
  assert.equal(r.body.outcome, 'refused')
  assert.equal(r.body.refusedBy, 'server')
  assert.equal(r.body.reason, declined('this deploy'))
  assert.equal('contractErrorName' in r.body, false)
  assert.equal('txHash' in r.body, false)
  assert.equal((r.body.seed as Record<string, unknown>).outcome, 'none')
  assert.equal(budget.snapshot(testnet.caip2, passkeyCaps(testnet)).used, 0)

  // The seed transfer after a settled deploy: the vault stands, and the seed says who stopped it.
  const vault = contractId()
  const seeds = createSeedBudget()
  const { deps: seeded } = stubs({
    deployVault: async () => ({ outcome: 'settled', vault, txHash: 'b3'.repeat(32), ledger: 4760410, explorerUrl: `x/${'b3'.repeat(32)}` }),
    readTokenBalance: async () => 10_000_000_000n,
    sacTransferFromSigner: async () => ({ outcome: 'refused', contract: TOKEN, method: 'transfer', args: [], network: testnet.caip2, refusedBy: 'server', reason: declined('transfer') }),
  })
  const s = await call('POST', '/api/stellar/passkey/vault/deploy', body(), { ...seeded, seedBudget: seeds })
  assert.equal(s.status, 200)
  assert.equal(s.body.vault, vault)
  const seed = s.body.seed as Record<string, unknown>
  assert.equal(seed.outcome, 'refused')
  assert.equal(seed.refusedBy, 'server')
  assert.equal(seed.reason, declined('transfer'))
  assert.equal('txHash' in seed, false)
  assert.equal(seeds.snapshot(testnet.caip2, passkeyCaps(testnet)).spentUsd, 0, 'a seed that never moved hands its share of the day back')
})

// ── the agent payment ────────────────────────────────────────────────────────────

test('the agent payment refuses more than a dollar, and a vault this server does not operate', async () => {
  const { deps } = stubs()
  const over = await call('POST', '/api/stellar/passkey/agent-pay', { contract: contractId(), to: accountId(), amountUsd: 5 }, deps)
  assert.equal(over.status, 400)
  assert.equal(over.body.maxUsd, 1)

  // readVault answers with some other operator, which is the live fact that decides.
  const { deps: other } = stubs({ readVault: async () => vaultState() })
  const r = await call('POST', '/api/stellar/passkey/agent-pay', { contract: contractId(), to: accountId(), amountUsd: 0.5 }, other)
  assert.equal(r.status, 403)
  assert.equal(r.body.code, 'not_operator')
})

test('a payment the vault refuses carries the typed error and says why there is no hash', async () => {
  const to = accountId()
  const vault = contractId()
  const { deps, signer } = stubs()
  const refusing: PasskeyRouteDeps = {
    ...deps,
    adapter: () => ({
      ...(deps.adapter!(testnet) as PasskeyAdapter),
      readVault: async () => vaultState({ operator: signer }),
      policyPay: async (): Promise<CallOutcome> => ({
        outcome: 'refused',
        contract: vault,
        method: 'pay',
        args: [to, '5000000'],
        network: testnet.caip2,
        reason: 'the contract refused it before it could be submitted: Error(Contract, #3)',
        contractErrorCode: 3,
        contractErrorIsOurs: true,
      }),
    }),
  }
  const r = await call('POST', '/api/stellar/passkey/agent-pay', { contract: vault, to, amountUsd: 0.5 }, refusing)
  assert.equal(r.status, 409)
  assert.equal(r.body.ok, false)
  assert.equal(r.body.outcome, 'refused')
  assert.equal(r.body.contractErrorCode, 3)
  assert.equal(r.body.contractErrorName, 'PayeeNotAllowed')
  assert.match(String(r.body.note), /refused in simulation, so no transaction exists/)
  assert.equal('refusedBy' in r.body, false)
  assert.equal('rejection' in r.body, false)
})

test('a payment this server declined to sign, or the network turned away, says so and is never worded as refused in simulation', async () => {
  const to = accountId()
  const vault = contractId()
  const { deps, signer } = stubs()
  const pay = (outcome: CallOutcome) =>
    call('POST', '/api/stellar/passkey/agent-pay', { contract: vault, to, amountUsd: 0.5 }, {
      ...deps,
      adapter: () => ({
        ...(deps.adapter!(testnet) as PasskeyAdapter),
        readVault: async () => vaultState({ operator: signer }),
        policyPay: async () => outcome,
      }),
    })
  const shape = { outcome: 'refused' as const, contract: vault, method: 'pay', args: [to, '5000000'], network: testnet.caip2 }

  // The simulation passed, and this server would not sign what it recorded for its key.
  const why = `the simulation asks this server's key (${signer}) to authorize more than pay on ${vault}: the entry for this call also authorizes transfer on ${TOKEN}. Nothing was signed or submitted.`
  const declined = await pay({ ...shape, refusedBy: 'server', reason: why })
  assert.equal(declined.status, 409)
  assert.equal(declined.body.ok, false)
  assert.equal(declined.body.outcome, 'refused')
  assert.equal(declined.body.refusedBy, 'server')
  assert.equal(declined.body.reason, why)
  assert.match(String(declined.body.note), /^This server declined to sign the call, so nothing was signed or submitted and no transaction exists\. The vault refused nothing/)
  assert.equal('rejection' in declined.body, false)

  // The envelope was signed, and the network would not take it.
  const rejected = await pay({
    ...shape,
    rejection: { code: 'bad_seq', resultCode: 'txBadSeq' },
    rejectedHash: 'd4'.repeat(32),
    reason: 'the network rejected the transaction before the ledger: the source account sequence moved since this was built. Nothing landed and no fee was charged.',
  })
  assert.equal(rejected.status, 409)
  assert.equal(rejected.body.outcome, 'refused')
  assert.deepEqual(rejected.body.rejection, { code: 'bad_seq', resultCode: 'txBadSeq' })
  assert.match(String(rejected.body.note), /^The network turned the signed transaction away before any ledger, so nothing landed and nothing moved\. The vault refused nothing/)
  assert.equal('refusedBy' in rejected.body, false)

  for (const r of [declined, rejected]) {
    assert.doesNotMatch(String(r.body.note), /in simulation/, 'the vault refused neither of these')
    assert.equal('contractErrorName' in r.body, false)
    assert.equal('txHash' in r.body, false, 'nothing with a hash is in any ledger')
  }
})

type ProofPay = { settled: boolean; name?: string; code?: number; other?: string; hash?: string }

/**
 * `agentPay` as mcp/scripts/stellar-passkey-proof.mjs ships it, lifted out of the script's
 * source and handed the few names it closes over. The script runs a whole flow against a
 * network as soon as it is loaded, so this is the part of it a test can run.
 */
function proofScriptAgentPay(wired: { postJson?: () => Promise<{ status?: number; body: unknown }>; policyPay?: () => Promise<unknown> }) {
  // Compiled to dist/http/, so the script sits two levels up.
  const script = readFileSync(new URL('../../scripts/stellar-passkey-proof.mjs', import.meta.url), 'utf8')
  const from = script.indexOf('const untypedRefusal = ')
  const to = script.indexOf('const startedAt = ')
  assert.ok(from > 0 && to > from, 'the proof script moved its agent-pay helpers; find them again')
  const make = new Function('backend', 'postJson', 'adapter', 'chain', 'units', 'env', 'errorName', `${script.slice(from, to)}\nreturn agentPay`)
  return make(
    wired.postJson ? 'http://127.0.0.1:1' : null,
    wired.postJson,
    { policyPay: wired.policyPay },
    { caip2: testnet.caip2 },
    (usd: number) => BigInt(Math.round(usd * 1e7)),
    {},
    errorName,
  ) as (vault: string, to: string, usd: number) => Promise<ProofPay>
}

test('the proof script names a refusal that carries no contract error by the answer\'s own reason, and a typed or coded one as before', async () => {
  const to = accountId()
  const vault = contractId()
  const { deps, signer } = stubs()
  const shape = { outcome: 'refused' as const, contract: vault, method: 'pay', args: [to, '5000000'], network: testnet.caip2 }
  const declinedWhy = `the simulation asks this server's key (${signer}) to authorize more than pay on ${vault}: the entry for this call also authorizes transfer on ${TOKEN}. Nothing was signed or submitted.`
  const rejectedWhy = 'the network rejected the transaction before the ledger: the source account sequence moved since this was built. Nothing landed and no fee was charged.'
  const answers: [string, CallOutcome, ProofPay][] = [
    ['this server declined to sign', { ...shape, refusedBy: 'server', reason: declinedWhy }, { settled: false, name: `no contract error: ${declinedWhy}`, code: undefined }],
    ['the network turned the envelope away', { ...shape, rejection: { code: 'bad_seq', resultCode: 'txBadSeq' }, rejectedHash: 'd4'.repeat(32), reason: rejectedWhy }, { settled: false, name: `no contract error: ${rejectedWhy}`, code: undefined }],
    ['the vault refused with one of its typed errors', { ...shape, reason: 'the contract refused it before it could be submitted: Error(Contract, #3)', contractErrorCode: 3, contractErrorIsOurs: true }, { settled: false, name: 'PayeeNotAllowed', code: 3 }],
    ['a contract error that is not the vault\'s own', { ...shape, reason: 'the contract refused it before it could be submitted: Error(Contract, #10)', contractErrorCode: 10, contractErrorIsOurs: false }, { settled: false, name: '#10', code: 10 }],
  ]
  for (const [label, outcome, want] of answers) {
    // Through the backend: the agent-pay route's own answer for that outcome, as the script receives it.
    const answer = await call('POST', '/api/stellar/passkey/agent-pay', { contract: vault, to, amountUsd: 0.5 }, {
      ...deps,
      adapter: () => ({ ...(deps.adapter!(testnet) as PasskeyAdapter), readVault: async () => vaultState({ operator: signer }), policyPay: async () => outcome }),
    })
    assert.equal(answer.body.outcome, 'refused', label)
    const viaBackend = await proofScriptAgentPay({ postJson: async () => ({ status: answer.status, body: answer.body }) })(vault, to, 0.5)
    assert.deepEqual(viaBackend, want, `${label}, through the backend`)
    // Direct: the adapter's outcome itself.
    const direct = await proofScriptAgentPay({ policyPay: async () => outcome })(vault, to, 0.5)
    assert.deepEqual(direct, want, `${label}, direct`)
    // What a stop message prints is never a missing code, and the two refusal records need a
    // typed name that only the vault's own refusal carries.
    assert.doesNotMatch(String(viaBackend.name), /undefined/, label)
    assert.equal(['PayeeNotAllowed', 'Frozen'].includes(String(viaBackend.name)), outcome.outcome === 'refused' && outcome.contractErrorIsOurs === true, label)
  }
  // A refused answer that carries neither a code nor a reason still gets words, not "#undefined".
  const bare = await proofScriptAgentPay({ postJson: async () => ({ status: 409, body: { outcome: 'refused' } }) })(vault, to, 0.5)
  assert.deepEqual(bare, { settled: false, name: 'no contract error: the answer gave no reason', code: undefined })
  // The other arms are as they were: a settled payment, and an answer that is neither.
  const hash = 'c3'.repeat(32)
  assert.deepEqual(await proofScriptAgentPay({ postJson: async () => ({ status: 200, body: { outcome: 'settled', txHash: hash, ledger: 9 } }) })(vault, to, 0.5), { settled: true, hash, ledger: 9 })
  assert.deepEqual(await proofScriptAgentPay({ policyPay: async () => ({ outcome: 'prepared', reason: 'no signer' }) })(vault, to, 0.5), { settled: false, other: 'prepared: no signer' })
})

test('a settled payment reports the hash, the ledger and an explorer link', async () => {
  const vault = contractId()
  const hash = 'c3'.repeat(32)
  const { deps, signer } = stubs()
  const paid: PasskeyRouteDeps = {
    ...deps,
    adapter: () => ({
      ...(deps.adapter!(testnet) as PasskeyAdapter),
      readVault: async () => vaultState({ operator: signer }),
      policyPay: async (): Promise<CallOutcome> => ({ outcome: 'settled', txHash: hash, ledger: 4760415, explorerUrl: `https://stellar.expert/explorer/testnet/tx/${hash}` }),
    }),
  }
  const r = await call('POST', '/api/stellar/passkey/agent-pay', { contract: vault, to: accountId(), amountUsd: 0.5 }, paid)
  assert.equal(r.status, 200)
  assert.equal(r.body.ok, true)
  assert.equal(r.body.txHash, hash)
  assert.equal(r.body.ledger, 4760415)
  assert.equal(r.body.operator, signer)
})

// ── the allowlist plan ───────────────────────────────────────────────────────────

test('an unbound payee is WARN and writes nothing, and no scorer is run for it', async () => {
  const payee = accountId()
  const { deps } = stubs()
  let scored = 0
  const r = await call(
    'POST',
    '/api/stellar/passkey/allowlist/plan',
    { contract: contractId(), payee },
    { ...deps, riskCheck: async () => { scored += 1; throw new Error('unreachable') } },
  )
  assert.equal(r.status, 200)
  assert.equal(r.body.binding, 'none')
  assert.equal(r.body.decision, 'WARN')
  assert.equal(r.body.risk, 'medium')
  assert.equal(r.body.chainAction, null, 'no revoke: nothing is known against this payee')
  assert.equal(scored, 0, 'with no agent there is nothing to score')
  assert.ok(Array.isArray(r.body.reasons) && (r.body.reasons as string[]).length > 0)
})

test('a linked wallet resolves the agent, and ALLOW becomes an on-chain entry', async () => {
  const payee = accountId()
  const { deps } = stubs()
  const r = await call(
    'POST',
    '/api/stellar/passkey/allowlist/plan',
    { contract: contractId(), payee },
    {
      ...deps,
      agents: () => [{ id: 'agent-9', name: 'Auditor', owner: payee.toLowerCase() }],
      linkedSubjects: () => [payee],
      riskCheck: async (agentId: string) => ({ decision: 'ALLOW' as const, risk: 'low', reasons: [`${agentId} is verified`], signals: { kyaVerified: true } }),
    },
  )
  assert.equal(r.status, 200)
  assert.equal(r.body.binding, 'linked-wallet')
  assert.deepEqual(r.body.agent, { id: 'agent-9', name: 'Auditor' })
  assert.equal(r.body.decision, 'ALLOW')
  assert.deepEqual(r.body.chainAction, { method: 'set_allowed', payee, ok: true })
  assert.equal(r.body.serverWarning, null)
  assert.match(String(r.body.source), /risk_check/)
})

test('WARN is server-side only: nothing is planned on chain and the reasons come back', async () => {
  const payee = accountId()
  const { deps } = stubs()
  const r = await call(
    'POST',
    '/api/stellar/passkey/allowlist/plan',
    { contract: contractId(), payee, agentId: 'agent-3' },
    { ...deps, riskCheck: async () => ({ decision: 'WARN' as const, risk: 'medium', reasons: ['Moderate reputation (410)'], signals: {} }) },
  )
  assert.equal(r.status, 200)
  assert.equal(r.body.binding, 'declared')
  assert.equal(r.body.decision, 'WARN')
  assert.equal(r.body.chainAction, null)
  assert.match(String(r.body.serverWarning), /Moderate reputation/)
  // The mapping is published beside the plan, so a client never has to infer it.
  assert.match(String((r.body.enforcement as Record<string, string>).allowlist), /binary/)
})

test('a scorer that does not answer stops the plan at 502 rather than defaulting it', async () => {
  const { deps } = stubs()
  const r = await call(
    'POST',
    '/api/stellar/passkey/allowlist/plan',
    { contract: contractId(), payee: accountId(), agentId: 'agent-4' },
    { ...deps, riskCheck: async () => { throw new Error('RPC down') } },
  )
  assert.equal(r.status, 502)
  assert.equal(r.body.code, 'risk_unavailable')
})

test('the plan refuses a malformed vault or payee before it looks anything up', async () => {
  const { deps } = stubs()
  for (const body of [{ contract: accountId(), payee: accountId() }, { contract: contractId(), payee: 'nope' }, {}]) {
    const r = await call('POST', '/api/stellar/passkey/allowlist/plan', body, deps)
    assert.equal(r.status, 400, JSON.stringify(body))
  }
})

// ── SOW 2 D3: the network, from the body or the relayer URL's query string ───────

test('the relay reads its network from the query string, which is the only place the kit can carry it', async () => {
  const { deps, spy } = stubs()
  const func = deployFunc(accountId(), pubnet.contracts.smartAccount!.wasmHash, accountArgs(pubnet.contracts.smartAccount!.webauthnVerifier))
  const r = await call('POST', '/api/stellar/passkey/relay?network=stellar:pubnet', relayBody(func, [authEntry(func, accountId())]), deps)
  assert.equal(r.status, 501)
  assert.equal(r.body.outcome, 'prepared')
  assert.equal(r.body.network, 'stellar:pubnet')
  assert.match(String(r.body.reason), /X402_STELLAR_PUBNET_OZ_KEY/, 'the pubnet key is the one named, so the query string was read')
  assert.deepEqual(spy.fetches, [])
})

test('REFUSAL: a relay whose body and query string name different networks is refused before decoding', async () => {
  const { deps, spy } = stubs()
  const func = deployFunc(accountId(), WASM)
  const r = await call('POST', '/api/stellar/passkey/relay?network=stellar:testnet', relayBody(func, [authEntry(func, accountId())], { network: 'stellar:pubnet' }), deps)
  assert.equal(r.status, 400)
  assert.equal(r.body.code, 'network_conflict')
  assert.deepEqual(spy.fetches, [])
  assert.deepEqual(spy.reads, [])
})

test('status answers per network, says it is served, and carries no stale testnet-only flag', async () => {
  const { deps } = stubs()
  for (const network of ['stellar:testnet', 'stellar:pubnet']) {
    const r = await call('GET', `/api/stellar/passkey/status?network=${network}`, undefined, deps)
    assert.equal(r.status, 200)
    assert.equal(r.body.network, network)
    assert.equal(r.body.served, true)
    assert.deepEqual([...(r.body.servedNetworks as string[])].sort(), ['stellar:pubnet', 'stellar:testnet'])
    assert.equal('pubnet' in r.body, false)
    assert.equal('testnetOnly' in r.body, false)
    const sa = r.body.smartAccount as Record<string, unknown>
    const chain = network === 'stellar:pubnet' ? pubnet : testnet
    assert.equal(sa.webauthnVerifier, chain.contracts.smartAccount!.webauthnVerifier, 'each network publishes its own verifier')
    const op = r.body.operator as Record<string, unknown>
    assert.equal(op.configured, true)
    assert.equal(typeof op.address, 'string')
  }
})

// ── SOW 2 D3.5: owner actions through the smart account are accepted shapes ──────

test('D3.5: set_frozen, withdraw and set_policy through execute() are relayed shapes on a demo vault', async () => {
  for (const fn of ['set_frozen', 'withdraw', 'set_policy']) {
    const smartAccount = contractId()
    const vault = contractId()
    const { deps, spy, signer } = stubs({
      readVault: async (v: string) => {
        spy.reads.push(v)
        return vaultState({ owner: smartAccount, operator: signer })
      },
    })
    const func = executeFunc(smartAccount, vault, fn)
    const r = await call('POST', '/api/stellar/passkey/relay', relayBody(func, [authEntry(func, smartAccount)]), deps)
    assert.equal(r.status, 501, fn)
    assert.equal(r.body.outcome, 'prepared')
    assert.equal(r.body.rule, 'smart-account-execute')
    assert.deepEqual(spy.vaultCodes, [vault], 'the vault\'s own code is read live, once')
    assert.deepEqual(spy.codes, [smartAccount], 'the owner\'s code is read live before anything is forwarded')
  }
})

test('REFUSAL: an owner call on a vault whose owner runs other code is not relayed, even on a vault we operate', async () => {
  const smartAccount = contractId()
  const { deps, spy, signer } = stubs(
    {
      readVault: async (v: string) => {
        spy.reads.push(v)
        return vaultState({ owner: smartAccount, operator: signer })
      },
    },
    { readCode: async () => ({ ...DEMO_CODE, wasmHash: 'ee'.repeat(32) }) },
  )
  const func = executeFunc(smartAccount, contractId(), 'withdraw')
  const r = await call('POST', '/api/stellar/passkey/relay', relayBody(func, [authEntry(func, smartAccount)]), { ...deps, env: { X402_STELLAR_TESTNET_OZ_KEY: 'test-key-value' } })
  assert.equal(r.status, 403)
  assert.equal(r.body.code, 'smart_account_code_mismatch')
  assert.deepEqual(spy.fetches, [], 'a key we hold must not be used for a vault that is not a demo vault')
})

test('REFUSAL: the relay never pays for an owner call on a recorded flagship vault, and reads nothing to decide that', async () => {
  const { deps, spy } = stubs()
  const smartAccount = contractId()
  const func = executeFunc(smartAccount, testnet.contracts.spendVault!, 'set_policy')
  const r = await call('POST', '/api/stellar/passkey/relay', relayBody(func, [authEntry(func, smartAccount)]), deps)
  assert.equal(r.status, 403)
  assert.equal(r.body.code, 'flagship_vault')
  assert.deepEqual(spy.reads, [])
  assert.deepEqual(spy.codes, [])
  assert.deepEqual(spy.vaultCodes, [], 'not even the vault\'s code: the id alone decides')
})

test('a relayed owner call names who paid its fee, read off the ledger rather than assumed', async () => {
  const smartAccount = contractId()
  const hash = 'd4'.repeat(32)
  const channelFund = accountId()
  const { deps, signer } = stubs(
    { readVault: async () => vaultState({ owner: smartAccount, operator: signer }) },
    {
      readFeePayer: async (): Promise<FeePayerRead> => ({
        found: true,
        status: 'SUCCESS',
        ledger: 5000001,
        feeAccount: channelFund,
        sourceAccount: accountId(),
        feeBump: true,
        feeChargedStroops: '123456',
      }),
    },
  )
  const withKey: PasskeyRouteDeps = {
    ...deps,
    env: { X402_STELLAR_TESTNET_OZ_KEY: 'test-key-value' },
    fetch: (async () => ({ status: 200, json: async () => ({ success: true, data: { transactionId: 't', status: 'submitted', hash } }) })) as unknown as typeof fetch,
  }
  const func = executeFunc(smartAccount, contractId(), 'set_frozen')
  const r = await call('POST', '/api/stellar/passkey/relay', relayBody(func, [authEntry(func, smartAccount)]), withKey)
  assert.equal(r.status, 200)
  const fp = r.body.feePayer as Record<string, unknown>
  assert.equal(fp.account, channelFund)
  assert.equal(fp.who, 'relayer')
  assert.equal(fp.feeBump, true)
  assert.equal(fp.read, 'live')
})

// ── SOW 2 D3.8: a smart account adding a device to itself ───────────────────────

function addRuleFunc(account: string, signers: xdr.ScVal[], contextType = 'Default', policies: xdr.ScMapEntry[] = []): xdr.HostFunction {
  return invokeFunc(account, 'add_context_rule', [
    xdr.ScVal.scvVec([xdr.ScVal.scvSymbol(contextType)]),
    xdr.ScVal.scvString('device 2'),
    xdr.ScVal.scvVoid(),
    xdr.ScVal.scvVec(signers),
    xdr.ScVal.scvMap(policies),
  ])
}
const webauthnSigner = (verifier = VERIFIER) =>
  xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('External'), xdr.ScVal.scvAddress(new Address(verifier).toScAddress()), xdr.ScVal.scvBytes(randomBytes(85))])

test('D3.8: add_context_rule with one passkey, authorized by the account itself, decodes and is relayed', async () => {
  const { deps, spy } = stubs()
  const account = contractId()
  const func = addRuleFunc(account, [webauthnSigner()])
  const r = await call('POST', '/api/stellar/passkey/relay?network=stellar:testnet', relayBody(func, [authEntry(func, account)]), deps)
  assert.equal(r.status, 501, JSON.stringify(r.body))
  assert.equal(r.body.outcome, 'prepared')
  assert.equal(r.body.rule, 'smart-account-admin')
  assert.deepEqual(spy.codes, [account], 'the account\'s own code is read live')
  assert.deepEqual(spy.reads, [], 'adding a device touches no vault')
})

test('D3.8 REFUSAL: a second signer that is not a passkey, or a rule with a policy, is refused from the real XDR', async () => {
  const { deps, spy } = stubs()
  const account = contractId()
  const delegated = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Delegated'), xdr.ScVal.scvAddress(new Address(accountId()).toScAddress())])
  const cases = [
    addRuleFunc(account, [delegated]),
    addRuleFunc(account, [webauthnSigner(contractId())]),
    addRuleFunc(account, [webauthnSigner(), webauthnSigner()]),
    addRuleFunc(account, [webauthnSigner()], 'Default', [new xdr.ScMapEntry({ key: xdr.ScVal.scvAddress(new Address(contractId()).toScAddress()), val: xdr.ScVal.scvVoid() })]),
  ]
  for (const func of cases) {
    const r = await call('POST', '/api/stellar/passkey/relay', relayBody(func, [authEntry(func, account)]), deps)
    assert.equal(r.status, 400)
  }
  const ruleZero = invokeFunc(account, 'add_signer', [xdr.ScVal.scvU32(0), webauthnSigner()])
  const z = await call('POST', '/api/stellar/passkey/relay', relayBody(ruleZero, [authEntry(ruleZero, account)]), deps)
  assert.equal(z.status, 400)
  assert.match(String(z.body.reason), /2-of-2/)
  assert.deepEqual(spy.codes, [], 'a shape refusal costs no ledger read')
})

test('D3.8 REFUSAL: an account running other code may not have the relay pay for its signer changes', async () => {
  const { deps } = stubs({}, { readCode: async () => ({ ...DEMO_CODE, found: false, executable: null, wasmHash: null }) })
  const account = contractId()
  const func = addRuleFunc(account, [webauthnSigner()])
  const r = await call('POST', '/api/stellar/passkey/relay', relayBody(func, [authEntry(func, account)]), deps)
  assert.equal(r.status, 403)
  assert.equal(r.body.code, 'not_smart_account')
})

// ── SOW 2 X.4: agent-pay acts only on demo vaults ───────────────────────────────

test('X.4 REFUSAL: agent-pay refuses the flagship testnet vault by id, before any read, even with a signer set', async () => {
  let paid = 0
  const { deps, spy } = stubs({ policyPay: async () => { paid += 1; throw new Error('must not pay') } })
  for (const vault of [testnet.contracts.spendVault!, testnet.contracts.passkeyVault!]) {
    const r = await call('POST', '/api/stellar/passkey/agent-pay', { contract: vault, to: accountId(), amountUsd: 0.1 }, deps)
    assert.equal(r.status, 403)
    assert.equal(r.body.code, 'flagship_vault')
  }
  assert.equal(paid, 0)
  assert.deepEqual(spy.reads, [])
  assert.deepEqual(spy.vaultCodes, [])
})

test('X.4 REFUSAL: agent-pay will not pay from a vault our key operates when a G... account owns it', async () => {
  let paid = 0
  const { deps, signer } = stubs({
    readVault: async () => vaultState({ owner: accountId(), operator: signer }),
    policyPay: async () => { paid += 1; throw new Error('must not pay') },
  })
  const r = await call('POST', '/api/stellar/passkey/agent-pay', { contract: contractId(), to: accountId(), amountUsd: 0.1 }, deps)
  assert.equal(r.status, 403)
  assert.equal(r.body.code, 'owner_not_contract')
  assert.equal(paid, 0)
})

test('X.4 REFUSAL: agent-pay will not pay from a vault whose smart-account owner runs other code', async () => {
  let paid = 0
  const owner = contractId()
  const { deps, signer, spy } = stubs(
    {
      readVault: async () => vaultState({ owner, operator: signer }),
      policyPay: async () => { paid += 1; throw new Error('must not pay') },
    },
    { readCode: async (c: string) => { spy.codes.push(c); return { ...DEMO_CODE, wasmHash: 'ee'.repeat(32) } } },
  )
  const r = await call('POST', '/api/stellar/passkey/agent-pay', { contract: contractId(), to: accountId(), amountUsd: 0.1 }, deps)
  assert.equal(r.status, 403)
  assert.equal(r.body.code, 'smart_account_code_mismatch')
  assert.deepEqual(spy.codes, [owner])
  assert.equal(paid, 0)
})

test('X.4 REFUSAL: agent-pay will not pay from a demo vault whose allowlist is off, which is how every vault starts', async () => {
  let paid = 0
  const owner = contractId()
  const { deps, signer } = stubs({
    readVault: async () => vaultState({ owner, operator: signer, allowlistEnabled: false }),
    policyPay: async () => { paid += 1; throw new Error('must not pay') },
  })
  const r = await call('POST', '/api/stellar/passkey/agent-pay', { contract: contractId(), to: accountId(), amountUsd: 0.1 }, deps)
  assert.equal(r.status, 403)
  assert.equal(r.body.code, 'allowlist_off')
  assert.match(String(r.body.reason), /set_policy/)
  assert.equal(paid, 0, 'the operator key must not sign pay() while any payee would pass')
})

test('X.4 REFUSAL: agent-pay refuses the SOW 2 evidence vaults by id, while the relay still serves the D3 owner', async () => {
  // Both slots are unset in the registry today, so the test fills them for its own length
  // and puts them back: the property is that the day ops records them, they are refused.
  const d3 = contractId()
  const d2 = contractId()
  const before = { d3: testnet.contracts.devicePasskeyVault, d2: testnet.contracts.walletOwnedVault }
  testnet.contracts.devicePasskeyVault = d3
  testnet.contracts.walletOwnedVault = d2
  try {
    let paid = 0
    const smartAccount = contractId()
    const { deps, spy, signer } = stubs({
      readVault: async (v: string) => { spy.reads.push(v); return vaultState({ owner: smartAccount, operator: signer }) },
      policyPay: async () => { paid += 1; throw new Error('must not pay') },
    })
    for (const vault of [d3, d2]) {
      const r = await call('POST', '/api/stellar/passkey/agent-pay', { contract: vault, to: accountId(), amountUsd: 0.1 }, deps)
      assert.equal(r.status, 403)
      assert.equal(r.body.code, 'flagship_vault')
    }
    assert.equal(paid, 0)
    assert.deepEqual(spy.reads, [], 'a recorded vault is refused before anything is read')
    // The D3 vault's own owner still gets its owner call relayed: only the operator path refuses it.
    const func = executeFunc(smartAccount, d3, 'set_policy')
    const relayed = await call('POST', '/api/stellar/passkey/relay', relayBody(func, [authEntry(func, smartAccount)]), deps)
    assert.equal(relayed.status, 501, JSON.stringify(relayed.body))
    assert.equal(relayed.body.outcome, 'prepared')
    const status = await call('GET', '/api/stellar/passkey/status', undefined, deps)
    const vaultBlock = status.body.vault as Record<string, string[]>
    assert.ok(vaultBlock.operatorRefused.includes(d3))
    assert.equal(vaultBlock.flagshipRefused.includes(d3), false)
  } finally {
    testnet.contracts.devicePasskeyVault = before.d3
    testnet.contracts.walletOwnedVault = before.d2
    if (before.d3 === undefined) delete testnet.contracts.devicePasskeyVault
    if (before.d2 === undefined) delete testnet.contracts.walletOwnedVault
  }
})

// ── agent-pay reads the vault's own code before its views ───────────────────────

test('agent-pay refuses a contract that runs no vault build of ours before any view is read or anything is signed', async () => {
  // The default views below would pass every later check (our signer as operator, a demo
  // smart account as owner, the registry token, the allowlist on), which is the point: a
  // contract can answer its views any way it likes, so they are never asked.
  type Code = Awaited<ReturnType<PasskeyAdapter['readExecutableWasmHash']>>
  const cases: [string, () => Promise<Code>, string, number][] = [
    ['another wasm', async () => ({ ...VAULT_CODE, wasmHash: 'ee'.repeat(32) }), 'vault_code_mismatch', 403],
    ['a Stellar Asset Contract', async () => ({ ...VAULT_CODE, executable: 'stellar-asset', wasmHash: null }), 'not_a_spend_vault', 403],
    ['nothing deployed', async () => ({ ...VAULT_CODE, found: false, executable: null, wasmHash: null, liveUntilLedger: null }), 'not_a_spend_vault', 403],
    ['an instance that could not be read', async () => { throw new Error('getLedgerEntries did not answer') }, 'rpc_error', 502],
  ]
  for (const [label, readCode, code, status] of cases) {
    let paid = 0
    const { deps, spy } = stubs({
      readExecutableWasmHash: async (v: string) => { spy.vaultCodes.push(v); return readCode() },
      policyPay: async () => { paid += 1; throw new Error('must not pay') },
    })
    const vault = contractId()
    const r = await call('POST', '/api/stellar/passkey/agent-pay', { contract: vault, to: accountId(), amountUsd: 0.1 }, deps)
    assert.equal(r.status, status, `${label}: ${JSON.stringify(r.body)}`)
    assert.equal(r.body.ok, false)
    assert.equal(r.body.code, code, label)
    assert.match(String(r.body.reason), /Nothing was submitted/, label)
    if (code === 'rpc_error') assert.match(String(r.body.reason), /getLedgerEntries did not answer/, 'the read error is kept for the refusal')
    assert.deepEqual(spy.vaultCodes, [vault], `${label}: the code is the one read made`)
    assert.deepEqual(spy.reads, [], `${label}: no view of that contract is read`)
    assert.deepEqual(spy.codes, [], `${label}: nor its owner's code`)
    assert.equal(paid, 0, `${label}: pay() is never reached, so nothing is signed`)
  }
})

test('agent-pay refuses a vault on our own build that holds another token, before anything is signed, on either network', async () => {
  let paid = 0
  const other = contractId()
  const { deps, spy, signer } = stubs({
    readVault: async (v: string) => { spy.reads.push(v); return vaultState({ operator: signer, token: other }) },
    policyPay: async () => { paid += 1; throw new Error('must not pay') },
  })
  const vault = contractId()
  const r = await call('POST', '/api/stellar/passkey/agent-pay', { contract: vault, to: accountId(), amountUsd: 0.1 }, deps)
  assert.equal(r.status, 403, JSON.stringify(r.body))
  assert.equal(r.body.code, 'token_mismatch')
  assert.match(String(r.body.reason), new RegExp(other))
  assert.match(String(r.body.reason), new RegExp(TOKEN))
  assert.deepEqual(spy.reads, [vault])
  assert.deepEqual(spy.codes, [], 'the owner read is not spent on a vault already refused')
  assert.equal(paid, 0)

  // Pubnet checks its own registry token, and its own builds: testnet's USDC is another token
  // there, and testnet's newest build is code pubnet never had from us.
  const pubnetToken = pubnet.settlementTokens![0]!.address
  assert.notEqual(pubnetToken, TOKEN)
  const onPubnet = (wasmHash: string) =>
    stubs({
      readExecutableWasmHash: async () => ({ ...VAULT_CODE, wasmHash }),
      readVault: async () => vaultState({ operator: signer, token: TOKEN }),
      policyPay: async () => { paid += 1; throw new Error('must not pay') },
    })
  const asked = { network: 'stellar', contract: contractId(), to: accountId(), amountUsd: 0.01 }
  const held = await call('POST', '/api/stellar/passkey/agent-pay', asked, { ...onPubnet(pubnet.contracts.spendVaultWasmHash!).deps, signerAddress: () => signer })
  assert.equal(held.status, 403, JSON.stringify(held.body))
  assert.equal(held.body.code, 'token_mismatch')
  assert.match(String(held.body.reason), new RegExp(pubnetToken))
  // A build published for testnet only. Since 2026-12-24 both networks deploy the same attested
  // build, so the fixture is picked from the registry: the first testnet build pubnet never had.
  const onlyOnTestnet = (testnet.contracts.knownVaultWasmHashes ?? []).find((b) => !(pubnet.contracts.knownVaultWasmHashes ?? []).some((p) => p.hash === b.hash))
  assert.ok(onlyOnTestnet, 'no build is testnet-only any more: this refusal needs another fixture')
  const newer = await call('POST', '/api/stellar/passkey/agent-pay', asked, { ...onPubnet(onlyOnTestnet.hash).deps, signerAddress: () => signer })
  assert.equal(newer.status, 403, JSON.stringify(newer.body))
  assert.equal(newer.body.code, 'vault_code_mismatch')
  assert.equal(paid, 0)
})

test('a demo vault on every build the registry records still reaches pay(), on either network: code, then views, then the payment', async () => {
  // Each network on its own terms: its own builds, settlement token and account code, and an
  // amount inside its own cap. Pubnet's cap is a cent, so a cent is what it is asked for.
  const nets = [
    { chain: testnet, named: {}, amountUsd: 0.1, raw: '1000000' },
    { chain: pubnet, named: { network: 'stellar' }, amountUsd: 0.01, raw: '100000' },
  ]
  assert.equal(passkeyCaps(pubnet).agentPayMaxUsd, 0.01, 'the pubnet amount above is the pubnet cap itself')
  assert.notEqual(pubnet.settlementTokens![0]!.address, TOKEN, 'the two networks settle in different token contracts')
  for (const { chain, named, amountUsd, raw } of nets) {
    const builds = chain.contracts.knownVaultWasmHashes ?? []
    assert.ok(builds.length > 0, `${chain.id} records its vault builds`)
    for (const build of builds) {
      const what = `${chain.id} ${build.version}`
      const order: string[] = []
      const vault = contractId()
      const to = accountId()
      const hash = 'c4'.repeat(32)
      const { deps, signer } = stubs(
        {
          readExecutableWasmHash: async (v: string) => { order.push(`code ${v}`); return { ...VAULT_CODE, wasmHash: build.hash } },
          readVault: async (v: string) => { order.push(`views ${v}`); return vaultState({ operator: signer, token: chain.settlementTokens![0]!.address }) },
          policyPay: async (v: string, payee: string, amountRaw: bigint | string): Promise<CallOutcome> => {
            order.push(`pay ${v} ${payee} ${String(amountRaw)}`)
            return { outcome: 'settled', txHash: hash, ledger: 4760415, explorerUrl: `${chain.explorer}/tx/${hash}` }
          },
        },
        // The owner is a smart account on this network's own account code.
        { readCode: async () => ({ ...DEMO_CODE, wasmHash: chain.contracts.smartAccount!.wasmHash }) },
      )
      const r = await call('POST', '/api/stellar/passkey/agent-pay', { ...named, contract: vault, to, amountUsd }, deps)
      assert.equal(r.status, 200, `${what}: ${JSON.stringify(r.body)}`)
      assert.equal(r.body.ok, true, what)
      assert.equal(r.body.caip2, chain.caip2, what)
      assert.equal(r.body.txHash, hash)
      assert.match(String(r.body.explorerUrl), new RegExp(`^${chain.explorer}/tx/`), what)
      assert.deepEqual(order, [`code ${vault}`, `views ${vault}`, `pay ${vault} ${to} ${raw}`], what)
    }
  }
})

// ── SOW 2 D3.3: the deploy verifies its owner on the ledger first ───────────────

test('D3.3 REFUSAL: the deploy reads the owner\'s signers first and refuses a delegated or extra signer, spending nothing', async () => {
  let deployed = 0
  const delegatedRules: SmartAccountRules = {
    count: 1,
    rules: [{ ...ONE_PASSKEY.rules[0], signers: [ONE_PASSKEY.rules[0].signers[0], { kind: 'delegated', address: accountId() }] }],
    removed: [],
  }
  const { deps, spy } = stubs({ deployVault: async () => { deployed += 1; throw new Error('must not deploy') } }, {
    readRules: async (c: string) => { spy.rules.push(c); return delegatedRules },
  })
  const owner = contractId()
  const r = await call('POST', '/api/stellar/passkey/vault/deploy', { owner, ownerPublicKey: KEY, dailyCapUsd: 5, autoApproveUsd: 1 }, deps)
  assert.equal(r.status, 403)
  assert.equal(r.body.code, 'owner_signer_unexpected')
  assert.match(String(r.body.reason), /Nothing was deployed and nothing was spent/)
  assert.deepEqual(spy.rules, [owner])
  assert.equal(deployed, 0)
})

test('D3.3 REFUSAL: a passkey key that is not the account\'s signer, other account code, or an unreadable account', async () => {
  const cases: [Partial<SmartAccountReader>, string, number, string?][] = [
    [{}, 'owner_key_mismatch', 403, `04${'99'.repeat(64)}`],
    [{ readCode: async () => ({ ...DEMO_CODE, wasmHash: 'ee'.repeat(32) }) }, 'smart_account_code_mismatch', 403],
    [{ readCode: async () => { throw new Error('ETIMEDOUT') } }, 'rpc_error', 502],
    [{ readRules: async () => { throw new Error('ETIMEDOUT') } }, 'rpc_error', 502],
  ]
  for (const [accounts, code, status, key] of cases) {
    const { deps } = stubs({ deployVault: async () => { throw new Error('must not deploy') } }, accounts)
    const r = await call('POST', '/api/stellar/passkey/vault/deploy', { owner: contractId(), ownerPublicKey: key ?? KEY, dailyCapUsd: 5, autoApproveUsd: 1 }, deps)
    assert.equal(r.status, status, code)
    assert.equal(r.body.code, code)
  }
})

test('D3.3: a settled deploy returns the deploy hash, the vault, who paid, the operator and the owner read back', async () => {
  const vault = contractId()
  const owner = contractId()
  const hash = 'e5'.repeat(32)
  const { deps, signer } = stubs({
    deployVault: async () => ({ outcome: 'settled', vault, txHash: hash, ledger: 5000002, explorerUrl: `x/${hash}` }),
    readTokenBalance: async () => 0n,
    readVault: async () => vaultState({ owner, operator: signer }),
  })
  const r = await call('POST', '/api/stellar/passkey/vault/deploy', { owner, ownerPublicKey: KEY, dailyCapUsd: 5, autoApproveUsd: 1, seedUsd: 0 }, deps)
  assert.equal(r.status, 200)
  assert.equal(r.body.vault, vault)
  assert.equal((r.body.deploy as Record<string, unknown>).txHash, hash)
  assert.equal(r.body.operator, signer)
  assert.deepEqual(r.body.feePayer, { account: signer, who: 'operator' })
  assert.equal(r.body.vaultWasmHash, testnet.contracts.spendVaultWasmHash)
  const back = r.body.ownerReadBack as Record<string, unknown>
  assert.equal(back.read, 'live')
  assert.equal(back.owner, owner)
  assert.equal(back.matches, true)
  assert.equal((r.body.ownerCheck as Record<string, unknown>).read, 'live')
  assert.match(String(r.body.note), /starts with its allowlist OFF/, 'the note says what the chain enforces, not what the owner has yet to do')
})

// ── the deploy count: the operator pays every deploy, seeded or not ─────────────

const settledDeploy = (counter: { n: number }) => async () => {
  counter.n += 1
  return { outcome: 'settled' as const, vault: contractId(), txHash: 'a7'.repeat(32), ledger: 5000003, explorerUrl: 'x' }
}

test('REFUSAL: a zero-seed deploy is still counted, and the deploy past the day\'s count is refused before the key signs', async () => {
  const counter = { n: 0 }
  const budget = createDeployBudget()
  const { deps } = stubs({ deployVault: settledDeploy(counter), readTokenBalance: async () => 0n })
  const withBudget: PasskeyRouteDeps = { ...deps, deployBudget: budget }
  const ok = await call('POST', '/api/stellar/passkey/vault/deploy', { owner: contractId(), ownerPublicKey: KEY, dailyCapUsd: 5, autoApproveUsd: 1, seedUsd: 0 }, withBudget)
  assert.equal(ok.status, 200)
  assert.equal(budget.snapshot(testnet.caip2, passkeyCaps(testnet)).used, 1, 'a seedUsd of 0 costs the seed budget nothing, but the deploy is counted')
  // Use up the rest of the day, then ask once more.
  const caps = passkeyCaps(testnet)
  for (let i = 1; i < caps.deployDailyMax; i += 1) budget.charge(testnet.caip2, contractId(), caps)
  const over = await call('POST', '/api/stellar/passkey/vault/deploy', { owner: contractId(), ownerPublicKey: KEY, dailyCapUsd: 5, autoApproveUsd: 1, seedUsd: 0 }, withBudget)
  assert.equal(over.status, 429)
  assert.equal(over.body.code, 'deploy_budget_exhausted')
  assert.match(String(over.body.reason), /paid by the operator account, not by the relayer/)
  assert.equal((over.body.deployBudget as Record<string, unknown>).left, 0)
  assert.equal(counter.n, 1, 'the refused deploy never reached the operator key')
})

test('REFUSAL: the same smart account is not deployed for twice in a window', async () => {
  const counter = { n: 0 }
  const { deps } = stubs({ deployVault: settledDeploy(counter), readTokenBalance: async () => 0n })
  const owner = contractId()
  const body = { owner, ownerPublicKey: KEY, dailyCapUsd: 5, autoApproveUsd: 1, seedUsd: 0 }
  assert.equal((await call('POST', '/api/stellar/passkey/vault/deploy', body, deps)).status, 200)
  const again = await call('POST', '/api/stellar/passkey/vault/deploy', body, deps)
  assert.equal(again.status, 429)
  assert.equal(again.body.code, 'deploy_owner_served')
  assert.equal(counter.n, 1)
})

test('a deploy that was never submitted hands its count back; one that failed on chain keeps it', async () => {
  const caps = passkeyCaps(testnet)
  const refusedBudget = createDeployBudget()
  const { deps } = stubs()
  // The stub's deployVault answers refused: nothing was submitted, so nothing was paid.
  const refused = await call('POST', '/api/stellar/passkey/vault/deploy', { owner: contractId(), ownerPublicKey: KEY, dailyCapUsd: 5, autoApproveUsd: 1 }, { ...deps, deployBudget: refusedBudget })
  assert.equal(refused.status, 409)
  assert.equal(refusedBudget.snapshot(testnet.caip2, caps).used, 0)

  const failedBudget = createDeployBudget()
  const { deps: failing } = stubs({
    deployVault: async () => ({ outcome: 'failed', txHash: 'b8'.repeat(32), ledger: 9, explorerUrl: 'x', reason: 'landed and failed' }) as never,
  })
  const failed = await call('POST', '/api/stellar/passkey/vault/deploy', { owner: contractId(), ownerPublicKey: KEY, dailyCapUsd: 5, autoApproveUsd: 1 }, { ...failing, deployBudget: failedBudget })
  assert.equal(failed.body.outcome, 'failed')
  assert.equal(failedBudget.snapshot(testnet.caip2, caps).used, 1, 'a deploy that landed consumed a fee, so it stays counted')
})

test('status publishes the deploy count beside the seed budget, live from the budget being charged', async () => {
  const { deps } = stubs()
  const budget = createDeployBudget()
  budget.charge(pubnet.caip2, contractId(), passkeyCaps(pubnet))
  const r = await call('GET', '/api/stellar/passkey/status?network=stellar:pubnet', undefined, { ...deps, deployBudget: budget })
  assert.equal(r.status, 200)
  const d = r.body.deployBudget as Record<string, unknown>
  assert.equal(d.network, 'stellar:pubnet')
  assert.equal(d.max, 100)
  assert.equal(d.used, 1)
  assert.equal(d.left, 99)
  assert.equal(d.perOwner, 1)
  assert.match(String(d.note), /paid by the operator account/)
})

// ── the two reads the owner's page makes ────────────────────────────────────────

test('GET vault reads one vault live and says whether its owner is a demo smart account', async () => {
  const owner = contractId()
  const { deps, signer } = stubs({ readVault: async () => vaultState({ owner, operator: signer, frozen: true }) })
  const contract = contractId()
  const r = await call('GET', `/api/stellar/passkey/vault?contract=${contract}&network=stellar:testnet`, undefined, deps)
  assert.equal(r.status, 200)
  assert.equal(r.body.read, 'live')
  assert.equal(r.body.owner, owner)
  assert.equal(r.body.frozen, true)
  assert.equal(r.body.ownerIsDemoSmartAccount, true)
  assert.equal(r.body.operatorIsThisServer, true)
  const bad = await call('GET', '/api/stellar/passkey/vault?contract=nope', undefined, deps)
  assert.equal(bad.status, 400)
})

test('GET fee-payer names the fee-bump outer source from the ledger, and 404s a hash it cannot find', async () => {
  const fund = accountId()
  const hash = 'f6'.repeat(32)
  const { deps, signer } = stubs({}, {
    readFeePayer: async (h: string): Promise<FeePayerRead> =>
      h === hash
        ? { found: true, status: 'SUCCESS', ledger: 7, feeAccount: fund, sourceAccount: accountId(), feeBump: true, feeChargedStroops: '100' }
        : { found: false, status: 'NOT_FOUND', ledger: null },
  })
  const r = await call('GET', `/api/stellar/passkey/fee-payer?hash=${hash}&network=stellar:testnet`, undefined, deps)
  assert.equal(r.status, 200)
  assert.equal(r.body.feeAccount, fund)
  assert.equal(r.body.who, 'relayer')
  assert.equal(r.body.feeBump, true)
  assert.notEqual(r.body.feeAccount, signer)
  const missing = await call('GET', `/api/stellar/passkey/fee-payer?hash=${'00'.repeat(32)}`, undefined, deps)
  assert.equal(missing.status, 404)
  const bad = await call('GET', '/api/stellar/passkey/fee-payer?hash=xyz', undefined, deps)
  assert.equal(bad.status, 400)
})

// ── readiness, from the one URL a reviewer reads ─────────────────────────────────

test('READINESS: status names every step for pubnet, read through the reader, and today two keys are what is missing', async () => {
  const asked: string[] = []
  const { deps, spy } = stubs({}, {
    readWasm: async (hash: string) => {
      asked.push(hash)
      return { ledger: 500, found: true, liveUntilLedger: 9_000, archived: false }
    },
  })
  const relay = createRelayBudget()
  const seed = createSeedBudget()
  const deploy = createDeployBudget()
  let row: unknown = null
  const budgetStore = createBudgetPersistence({
    relay,
    seed,
    deploy,
    load: async () => ({ ok: true, backend: 'postgres', data: row }),
    save: async (data) => {
      row = data
      return { ok: true, backend: 'postgres' }
    },
  })
  const r = await call('GET', '/api/stellar/passkey/status?network=stellar:pubnet', undefined, { ...deps, env: {}, signerAddress: () => null, relayBudget: relay, seedBudget: seed, deployBudget: deploy, budgetStore })
  assert.equal(r.status, 200)
  const pubnet = CHAINS.find((c) => c.id === 'stellar')!
  assert.deepEqual(asked, [pubnet.contracts.smartAccount!.wasmHash], 'the account code is read by the hash the registry names')
  assert.ok(spy.codes.includes(pubnet.contracts.smartAccount!.webauthnVerifier), 'and the verifier is read at the id the registry names')
  const readiness = r.body.readiness as Record<string, unknown>
  const steps = readiness.steps as { id: string; ready: boolean; note: string }[]
  assert.deepEqual(
    steps.map((s) => [s.id, s.ready]),
    [
      ['relayKey', false],
      ['operatorKey', false],
      ['accountCodeCurrent', true],
      ['verifierReachable', true],
      ['budgetStorePersistent', true],
    ],
  )
  assert.equal(readiness.everyStepReady, false)
  assert.equal(readiness.relay, false, 'the fields the page already reads keep their meaning')
  assert.equal(readiness.operator, false)
  assert.match(String(readiness.summary), /relay key, operator key/)
  assert.match(String((readiness.feePayer as Record<string, string>).passkeyTransactions), /openzeppelin-channels/)

  // With both keys set the same URL reads "every step ready", and not before.
  const ready = await call('GET', '/api/stellar/passkey/status?network=stellar:pubnet', undefined, {
    ...deps,
    env: { X402_STELLAR_PUBNET_OZ_KEY: 'k' },
    signerAddress: () => accountId(),
    relayBudget: relay,
    seedBudget: seed,
    deployBudget: deploy,
    budgetStore,
  })
  const rr = ready.body.readiness as Record<string, unknown>
  assert.equal(rr.everyStepReady, true, JSON.stringify(rr.steps))
  assert.match(String(rr.summary), /^Every step ready on stellar:pubnet/)
  assert.equal(JSON.stringify(ready.body).includes('"k"'), false, 'the key itself is never in the answer')
})

test('READINESS: a ledger read that fails is carried into the answer as not ready, and status still answers', async () => {
  const { deps } = stubs({}, {
    readWasm: async () => {
      throw new Error('rpc timed out')
    },
    readCode: async () => {
      throw new Error('rpc timed out')
    },
  })
  const r = await call('GET', '/api/stellar/passkey/status?network=stellar:pubnet', undefined, deps)
  assert.equal(r.status, 200, 'a reviewer reading this URL during an RPC outage gets an answer, not a 5xx')
  const steps = (r.body.readiness as Record<string, unknown>).steps as { id: string; ready: boolean; note: string }[]
  const byId = Object.fromEntries(steps.map((s) => [s.id, s]))
  assert.equal(byId.accountCodeCurrent.ready, false)
  assert.match(byId.accountCodeCurrent.note, /rpc timed out/)
  assert.equal(byId.verifierReachable.ready, false)
  assert.equal(byId.budgetStorePersistent.ready, false, 'no store was handed in, so none is claimed')
})

test('READINESS: a ledger read that never answers is bounded, reported as not ready, and never held open', async () => {
  const never = new Promise<never>(() => {})
  const { deps } = stubs({}, { readWasm: () => never, readCode: () => never })
  const started = Date.now()
  const r = await call('GET', '/api/stellar/passkey/status?network=stellar:pubnet', undefined, { ...deps, readinessReadTimeoutMs: 25 })
  assert.ok(Date.now() - started < 5_000, 'the page waits for this answer before it enables anything, so it must come')
  assert.equal(r.status, 200)
  const readiness = r.body.readiness as Record<string, unknown>
  const byId = Object.fromEntries((readiness.steps as { id: string; ready: boolean; note: string }[]).map((s) => [s.id, s]))
  assert.equal(byId.accountCodeCurrent.ready, false)
  assert.match(byId.accountCodeCurrent.note, /no answer within 25 ms/)
  assert.equal(byId.verifierReachable.ready, false)
  assert.equal(readiness.everyStepReady, false)
})

test('READINESS: a reader that throws before it returns a promise is a failed read, and its words are cut to one bounded line', async () => {
  const { deps } = stubs({}, {
    readWasm: () => {
      throw new Error(`boom\n${'x'.repeat(2_000)}`)
    },
  })
  const r = await call('GET', '/api/stellar/passkey/status?network=stellar:pubnet', undefined, deps)
  assert.equal(r.status, 200)
  const steps = (r.body.readiness as Record<string, unknown>).steps as { id: string; ready: boolean; note: string }[]
  const code = steps.find((s) => s.id === 'accountCodeCurrent')!
  assert.equal(code.ready, false)
  assert.equal(code.note.includes('\n'), false)
  assert.ok(code.note.length < 600, String(code.note.length))
})
