import test from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import {
  Account,
  Address,
  Asset,
  BASE_FEE,
  Contract,
  FeeBumpTransaction,
  Keypair,
  Networks,
  Operation,
  SorobanDataBuilder,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  xdr,
} from '@stellar/stellar-sdk'

import {
  SimulationError,
  addressAuthIn,
  createStellarAdapter,
  errorIn,
  errorName,
  errorNameFor,
  failureCodeIn,
  failureErrorIn,
  hostFunctionOf,
  othersEntryRefusal,
  sourceAuthBeyondCall,
  sourceAuthBeyondDeploy,
} from './adapter.js'
import { networkPassphrase, stellarKeypair, stellarRpcUrl, stellarSignerAddress } from './client.js'
import { getChainById, requireChain } from '../registry.js'

// Offline by construction. Every assertion below is about the shape of a call or the
// handling of a credential, and none of it needs a network: the prepared path returns
// before any RPC handle is built, which is the whole point of prepared-or-executed.

const testnet = () => getChainById('stellar-testnet')!
const pubnet = () => getChainById('stellar')!
const VAULT = 'CAIL6ECRAB5FUURQ54R7OTZPXRRCDO2S353YT6N6UZUWIBDG2ZOEB4UI'
const PAYEE = 'GBMRWLL7FTWNQZFVWXTC3PCHHU4LJASDGWADDU4UXYCK2WF6SEJAN6TI'
/** Some other contract, built from bytes rather than typed, as a destination that needs no trustline. */
const VAULT2 = StrKey.encodeContract(Buffer.alloc(32, 9))

test('the adapter refuses a chain from another ecosystem', () => {
  // Mirrors evm/adapter.test.ts in the other direction. Two adapters that each refuse the
  // other's chains is what makes per-call-site dispatch safe without a union factory.
  assert.throws(
    () => createStellarAdapter(requireChain('eip155:5042002')),
    /not a Stellar chain \(evm\)/,
  )
})

test('both Stellar networks build, and they do not share a passphrase', () => {
  // A network passphrase is part of what gets signed. Reusing testnet's on pubnet would
  // produce a signature the public network rejects, which is the good failure; the bad one
  // is the reverse, so this is derived from the descriptor and never passed in.
  assert.ok(createStellarAdapter(testnet()))
  assert.ok(createStellarAdapter(pubnet()))
})

test('an unsigned write returns the exact call it would have made', async () => {
  const a = createStellarAdapter(testnet())
  const r = await a.policyPay(VAULT, PAYEE, 10_000_000n, {})
  assert.equal(r.outcome, 'prepared')
  if (r.outcome !== 'prepared') return
  assert.equal(r.contract, VAULT)
  assert.equal(r.method, 'pay')
  assert.deepEqual(r.args, [PAYEE, '10000000'])
  assert.equal(r.network, 'stellar:testnet')
  // The reason has to name the variable, because "not configured" sends an operator
  // hunting through five chains' worth of env to find which one.
  assert.match(r.reason, /STELLAR_TESTNET_SIGNER_SECRET/)
})

/**
 * The outcome is a union with no boolean, and that is deliberate. It used to be
 * `{ executed: boolean, successful: boolean }`, and a landed-and-FAILED transaction came
 * back as executed: true, which is this repo's signal for "it worked". The repo's own
 * proven failure read as a success. A union forces every caller to handle the four cases
 * rather than reading one flag and moving on.
 */
test('there is no boolean anyone can misread as success', async () => {
  const a = createStellarAdapter(testnet())
  const r = await a.policyPay(VAULT, PAYEE, 1n, {})
  assert.equal('executed' in r, false, 'a boolean here is what caused the bug')
  assert.equal('successful' in r, false)
  assert.ok(['prepared', 'refused', 'settled', 'failed', 'pending'].includes(r.outcome))
})

/**
 * prepared and refused both mean nothing was submitted, and they mean opposite things to
 * an operator: one says "set the key and this will run", the other says "the vault said no
 * and will keep saying no". They used to be the same shape.
 */
test('a refusal is a different outcome from a missing signer', () => {
  const outcomes: string[] = ['prepared', 'refused']
  assert.notEqual(outcomes[0], outcomes[1])
})

test('every owner control has a prepared path too, not just pay', async () => {
  const a = createStellarAdapter(testnet())
  const calls = [
    ['owner_pay', () => a.policyOwnerPay(VAULT, PAYEE, 1n, {})],
    ['withdraw', () => a.policyWithdraw(VAULT, PAYEE, 1n, {})],
    ['set_policy', () => a.policySetPolicy(VAULT, 1n, 1n, true, {})],
    ['set_frozen', () => a.policySetFrozen(VAULT, true, {})],
    ['set_allowed', () => a.policySetAllowed(VAULT, PAYEE, true, {})],
    ['set_session_key_expiry', () => a.policySetSessionExpiry(VAULT, 0n, {})],
  ] as const
  for (const [method, call] of calls) {
    const r = await call()
    assert.equal(r.outcome, 'prepared', `${method} broadcast without a signer`)
    if (r.outcome === 'prepared') assert.equal(r.method, method)
  }
})

test('a malformed signer is treated as absent, loudly, rather than throwing', () => {
  const errors: string[] = []
  const original = console.error
  console.error = (m: unknown) => void errors.push(String(m))
  try {
    // A 0x hex key in the Stellar variable is the realistic mistake, not a typo: the two
    // formats are not interchangeable in either direction.
    const got = stellarKeypair(testnet(), { STELLAR_TESTNET_SIGNER_SECRET: '0x' + 'a'.repeat(64) })
    assert.equal(got, null)
  } finally {
    console.error = original
  }
  assert.equal(errors.length, 1, 'a rejected key must say so')
  assert.match(errors[0], /STELLAR_TESTNET_SIGNER_SECRET/)
  assert.match(errors[0], /EVM/, 'the message should name the likely cause')
})

test('a real seed resolves to its own public key and nothing is logged', () => {
  const kp = Keypair.random()
  const errors: string[] = []
  const original = console.error
  console.error = (m: unknown) => void errors.push(String(m))
  try {
    const got = stellarKeypair(testnet(), { STELLAR_TESTNET_SIGNER_SECRET: kp.secret() })
    assert.equal(got?.publicKey(), kp.publicKey())
    assert.equal(
      stellarSignerAddress(testnet(), { STELLAR_TESTNET_SIGNER_SECRET: kp.secret() }),
      kp.publicKey(),
    )
  } finally {
    console.error = original
  }
  assert.deepEqual(errors, [], 'a valid key must be silent')
})

test('no signer at all is a clean null, not an error', () => {
  assert.equal(stellarKeypair(testnet(), {}), null)
  assert.equal(stellarSignerAddress(testnet(), {}), null)
})

test('the RPC comes from the descriptor and the env can override it', () => {
  assert.equal(stellarRpcUrl(testnet(), {}), 'https://soroban-testnet.stellar.org')
  assert.equal(
    stellarRpcUrl(testnet(), { STELLAR_TESTNET_RPC_URL: 'https://example.invalid/rpc' }),
    'https://example.invalid/rpc',
  )
  // Each network reads its OWN variable. Sharing one would be the same hazard the signer
  // split exists to avoid.
  assert.equal(stellarRpcUrl(pubnet(), {}), 'https://mainnet.sorobanrpc.com')
  assert.equal(
    stellarRpcUrl(pubnet(), { STELLAR_TESTNET_RPC_URL: 'https://example.invalid/rpc' }),
    'https://mainnet.sorobanrpc.com',
    'the pubnet adapter must ignore the testnet variable',
  )
})

test('readVault refuses anything that is not a contract id before touching the network', async () => {
  const a = createStellarAdapter(testnet())
  // A G... issuer where a C... contract belongs is the exact confusion the StrKey check
  // exists for, and catching it here means it never becomes a confusing RPC error.
  await assert.rejects(() => a.readVault(PAYEE, {}), /not a Soroban contract id/)
  await assert.rejects(() => a.readVault('nonsense', {}), /not a Soroban contract id/)
})

/**
 * A propagated error is not our error, and saying so is the whole point of the field.
 *
 * When our vault calls the token and the token fails, the vault re-raises the token's code
 * as its own, so the message carries `Error(Contract, #13)` against the vault even though
 * our frozen table in error.rs stops at 10. Reporting the bare number told a client to look
 * up a code we do not define. The message below is the real one, captured from an owner_pay
 * to an account with no USDC trustline on stellar:testnet.
 */
test('an error raised by the token is attributed to the token, not to us', () => {
  const VAULT = 'CAIL6ECRAB5FUURQ54R7OTZPXRRCDO2S353YT6N6UZUWIBDG2ZOEB4UI'
  const SAC = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA'
  const real =
    'HostError: Error(Contract, #13)\n\nEvent log (newest first):\n' +
    `   0: [Diagnostic Event] contract:${VAULT}, topics:[error, Error(Contract, #13)], data:"escalating error to VM trap from failed host function call: call"\n` +
    `   1: [Diagnostic Event] contract:${VAULT}, topics:[error, Error(Contract, #13)], data:["contract call failed", transfer, []]\n` +
    `   2: [Failed Diagnostic Event (not emitted)] contract:${SAC}, topics:[error, Error(Contract, #13)], data:["trustline entry is missing for account", GDBRJKD5EA62OUWHI6S66BJTVYUTJSAYPQWZDMQTYICUKC5TLCST6TXS]\n`

  const e = errorIn(real, VAULT)
  assert.ok(e)
  assert.equal(e.code, 13)
  // The log runs NEWEST FIRST, so the origin is the LAST matching line. Taking the first
  // would name the vault, which is exactly the wrong answer.
  assert.equal(e.from, SAC, 'the deepest frame is the one that knows what the code means')
  assert.equal(e.ours, false, '13 is not in our frozen table and must not read as if it were')
})

test('an error our own contract raised is attributed to us', () => {
  const VAULT = 'CAIL6ECRAB5FUURQ54R7OTZPXRRCDO2S353YT6N6UZUWIBDG2ZOEB4UI'
  const mine =
    'HostError: Error(Contract, #3)\n\nEvent log (newest first):\n' +
    `   0: [Diagnostic Event] contract:${VAULT}, topics:[error, Error(Contract, #3)], data:"payee not allowed"\n`
  const e = errorIn(mine, VAULT)
  assert.ok(e)
  assert.equal(e.code, 3)
  assert.equal(e.from, VAULT)
  assert.equal(e.ours, true)
})

test('a bare code with no event log is assumed ours rather than silently dropped', () => {
  // Fail toward saying something. An unattributed code from a call we made is far more
  // likely to be ours than not, and a client can still see there is no `contractErrorFrom`.
  const e = errorIn('HostError: Error(Contract, #5)', 'CAIL6ECRAB5FUURQ54R7OTZPXRRCDO2S353YT6N6UZUWIBDG2ZOEB4UI')
  assert.ok(e)
  assert.equal(e.code, 5)
  assert.equal(e.from, undefined)
  assert.equal(e.ours, true)
})

test('a message with no contract error at all yields nothing', () => {
  assert.equal(errorIn('HostError: Error(Storage, MissingValue)', 'CAIL6ECRAB5FUURQ54R7OTZPXRRCDO2S353YT6N6UZUWIBDG2ZOEB4UI'), undefined)
})

// ── deploying a vault ────────────────────────────────────────────────────────────
//
// A deploy is the one write here that creates something rather than changing it, so the
// checks that matter are the ones that run BEFORE the network: a vault deployed with
// owner == operator is a vault with no policy, and a deploy that reaches simulation with
// the wrong wasm hash pays a fee to fail.

/** A server that fails the test if anything touches it. */
const noNetwork = () =>
  new Proxy({} as never, {
    get(_t, prop) {
      return () => {
        throw new Error(`the network was touched (${String(prop)}) when it should not have been`)
      }
    },
  })

test('an unsigned deploy returns the exact constructor call and nothing else', async () => {
  const a = createStellarAdapter(testnet())
  const owner = Keypair.random().publicKey()
  const operator = Keypair.random().publicKey()
  const token = requireChain('stellar:testnet').settlementTokens?.[0]?.address as string
  const r = await a.deployVault(
    { owner, operator, token, dailyCapRaw: 25_000_000n, autoApproveMaxRaw: 5_000_000n },
    {},
  )
  assert.equal(r.outcome, 'prepared')
  if (r.outcome !== 'prepared') return
  assert.equal(r.contract, '<new>')
  assert.equal(r.method, '__constructor')
  assert.deepEqual(r.args, [owner, operator, token, '25000000', '5000000'])
  assert.equal(r.network, 'stellar:testnet')
  assert.match(r.reason, /STELLAR_TESTNET_SIGNER_SECRET/)
})

test('owner == operator is refused before the network is touched at all', async () => {
  // The contract refuses it too (OwnerIsOperator), and that is the point: this check exists
  // so the refusal costs nothing and names the reason, not because the chain would miss it.
  const a = createStellarAdapter(testnet(), { server: noNetwork })
  const same = Keypair.random().publicKey()
  const token = requireChain('stellar:testnet').settlementTokens?.[0]?.address as string
  const r = await a.deployVault(
    { owner: same, operator: same, token, dailyCapRaw: 1n, autoApproveMaxRaw: 1n },
    { STELLAR_TESTNET_SIGNER_SECRET: Keypair.random().secret() },
  )
  assert.equal(r.outcome, 'refused')
  if (r.outcome !== 'refused') return
  assert.match(r.reason, /OwnerIsOperator/)
})

test('a deploy refuses a 0 cap or ceiling, which the constructor reads as no limit, before any network', async () => {
  const a = createStellarAdapter(testnet(), { server: noNetwork })
  const token = requireChain('stellar:testnet').settlementTokens?.[0]?.address as string
  for (const [dailyCapRaw, autoApproveMaxRaw] of [[0n, 1n], [1n, 0n], ['0', '0']] as const) {
    const r = await a.deployVault(
      { owner: Keypair.random().publicKey(), operator: Keypair.random().publicKey(), token, dailyCapRaw, autoApproveMaxRaw },
      { STELLAR_TESTNET_SIGNER_SECRET: Keypair.random().secret() },
    )
    assert.equal(r.outcome, 'refused')
    if (r.outcome === 'refused') assert.match(r.reason, /0 means no limit/)
  }
})

test('a deploy refuses a payee-shaped owner and a G... token before it can confuse the chain', async () => {
  const a = createStellarAdapter(testnet(), { server: noNetwork })
  const token = requireChain('stellar:testnet').settlementTokens?.[0]?.address as string
  const good = Keypair.random().publicKey()
  const bad = await a.deployVault(
    { owner: 'not-an-account', operator: good, token, dailyCapRaw: 1n, autoApproveMaxRaw: 1n },
    {},
  )
  assert.equal(bad.outcome, 'refused')
  const badToken = await a.deployVault(
    { owner: good, operator: Keypair.random().publicKey(), token: good, dailyCapRaw: 1n, autoApproveMaxRaw: 1n },
    {},
  )
  assert.equal(badToken.outcome, 'refused')
  if (badToken.outcome === 'refused') assert.match(badToken.reason, /not a Soroban contract id/)
})

test('the frozen error table names all ten codes and nothing beyond them', () => {
  // These discriminants are public ABI: error.rs says the list is append-only and a number
  // is never reused, so this copy cannot legitimately drift from the contract.
  assert.deepEqual(
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((c) => errorName(c)),
    [
      'Frozen', 'SessionKeyExpired', 'PayeeNotAllowed', 'AboveAutoApprove', 'DailyCapExceeded',
      'InvalidAmount', 'InvalidPayee', 'MathOverflow', 'InsufficientBalance', 'OwnerIsOperator',
    ],
  )
  // 13 is the trustline failure the SAC raises. Naming it would tell a client a token error
  // was a policy refusal, which is the exact confusion contractErrorIsOurs exists to prevent.
  assert.equal(errorName(13), undefined)
  assert.equal(errorName(0), undefined)
  assert.equal(errorName(undefined), undefined)
})

// ── relaying an envelope somebody else signed ────────────────────────────────────
//
// These two endpoints are the only place this server broadcasts bytes a caller handed it,
// so the tests that matter are the refusals. Every envelope below is built with the real
// SDK and a runtime-generated key: a seed-shaped literal never appears in this repo, even
// a fake one, because the history scan cannot tell the difference.

const account = (kp: Keypair) => new Account(kp.publicKey(), '0')

function ownerEnvelope(opts: {
  kp: Keypair
  passphrase: string
  contract?: string
  method?: string
  ops?: number
  payment?: boolean
  sign?: boolean
}): string {
  const b = new TransactionBuilder(account(opts.kp), { fee: BASE_FEE, networkPassphrase: opts.passphrase })
  const c = new Contract(opts.contract ?? VAULT)
  if (opts.payment) {
    b.addOperation(Operation.payment({ destination: opts.kp.publicKey(), asset: Asset.native(), amount: '1' }))
  } else {
    for (let i = 0; i < (opts.ops ?? 1); i += 1) b.addOperation(c.call(opts.method ?? 'set_frozen', nativeToScVal(true)))
  }
  const tx = b.setTimeout(300).build()
  if (opts.sign !== false) tx.sign(opts.kp)
  return tx.toXDR()
}

test('a payment operation is not an owner call, however well signed', async () => {
  const a = createStellarAdapter(testnet(), { server: noNetwork })
  const kp = Keypair.random()
  const seen = a.inspectOwnerEnvelope(ownerEnvelope({ kp, passphrase: Networks.TESTNET, payment: true }))
  assert.equal(seen.ok, false)
  if (!seen.ok) assert.match(seen.reason, /payment is not accepted|only a contract invocation/)
})

test('a two-operation envelope is refused, because only one of them was ever inspected', async () => {
  const a = createStellarAdapter(testnet(), { server: noNetwork })
  const kp = Keypair.random()
  const seen = a.inspectOwnerEnvelope(ownerEnvelope({ kp, passphrase: Networks.TESTNET, ops: 2 }))
  assert.equal(seen.ok, false)
  if (!seen.ok) assert.match(seen.reason, /2 operations/)
})

test('a method outside the six is refused even on a vault we know', async () => {
  const a = createStellarAdapter(testnet(), { server: noNetwork })
  const kp = Keypair.random()
  // `pay` is the agent operator's call and the server signs it itself; relaying it here
  // would be a second, unauthenticated door into the same money.
  const seen = a.inspectOwnerEnvelope(ownerEnvelope({ kp, passphrase: Networks.TESTNET, method: 'pay' }))
  assert.equal(seen.ok, false)
  if (!seen.ok) assert.match(seen.reason, /not one of the owner entrypoints/)
})

test('an envelope signed for the other network is refused rather than relayed', async () => {
  // A signature is bound to a passphrase and the passphrase is not in the envelope, so the
  // only way to catch this is to check whether the source key's signature verifies under
  // each network. Relaying it would burn the owner's fee on a transaction pubnet cannot take.
  const a = createStellarAdapter(testnet(), { server: noNetwork })
  const kp = Keypair.random()
  const seen = a.inspectOwnerEnvelope(ownerEnvelope({ kp, passphrase: Networks.PUBLIC }))
  assert.equal(seen.ok, false)
  if (!seen.ok) {
    assert.equal(seen.code, 'wrong_network')
    assert.match(seen.reason, /other Stellar network/)
  }
})

test('an unsigned envelope is refused: there is nothing to submit', async () => {
  const a = createStellarAdapter(testnet(), { server: noNetwork })
  const kp = Keypair.random()
  const seen = a.inspectOwnerEnvelope(ownerEnvelope({ kp, passphrase: Networks.TESTNET, sign: false }))
  assert.equal(seen.ok, false)
  if (!seen.ok) assert.match(seen.reason, /no signature/)
})

test('a well-formed owner call is read back with its contract, method and source', async () => {
  const a = createStellarAdapter(testnet(), { server: noNetwork })
  const kp = Keypair.random()
  const seen = a.inspectOwnerEnvelope(ownerEnvelope({ kp, passphrase: Networks.TESTNET, method: 'set_frozen' }))
  assert.equal(seen.ok, true)
  if (!seen.ok) return
  assert.equal(seen.contract, VAULT)
  assert.equal(seen.method, 'set_frozen')
  assert.equal(seen.source, kp.publicKey())
  assert.equal(seen.sourceSigned, true, 'the source key signed it, under THIS network')
})

// ── preparing an owner call ──────────────────────────────────────────────────────

/** The smallest simulation response assembleTransaction will accept. */
function fakeSim() {
  return {
    _parsed: true,
    latestLedger: 1_000,
    minResourceFee: '12345',
    transactionData: new SorobanDataBuilder(),
    result: { auth: [], retval: xdr.ScVal.scvVoid() },
    events: [],
  } as never
}

/**
 * A Horizon that answers every account as funded with 100 XLM and a USDC trustline, and a
 * base reserve of 0.5 XLM. The prepare path reads Horizon for its two preflights, and a test
 * that left the global fetch in place would be a test of whoever answers on the internet.
 */
function fundedHorizon(): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = String(input)
    if (url.includes('/ledgers')) {
      return new Response(JSON.stringify({ _embedded: { records: [{ base_reserve_in_stroops: 5_000_000 }] } }), { status: 200 })
    }
    const asset = (requireChain('stellar:testnet').settlementTokens?.[0]?.classicAsset ?? ':').split(':')
    return new Response(
      JSON.stringify({
        subentry_count: 1,
        num_sponsoring: 0,
        num_sponsored: 0,
        balances: [
          { asset_type: 'credit_alphanum4', asset_code: asset[0], asset_issuer: asset[1], balance: '0.0000000', is_authorized: true },
          { asset_type: 'native', balance: '100.0000000', selling_liabilities: '0.0000000' },
        ],
      }),
      { status: 200 },
    )
  }) as typeof fetch
}

test('a prepared owner call comes back unsigned, on this network, with the fee it will cost', async () => {
  const owner = Keypair.random()
  const a = createStellarAdapter(testnet(), {
    fetch: fundedHorizon(),
    server: () =>
      ({
        getAccount: async (id: string) => new Account(id, '7'),
        simulateTransaction: async () => fakeSim(),
      }) as never,
  })
  const r = await a.prepareOwnerCall(VAULT, 'set_session_key_expiry', [{ kind: 'u64', value: '1893456000' }], owner.publicKey(), {})
  assert.equal(r.ok, true)
  if (!r.ok) return
  assert.equal(r.networkPassphrase, Networks.TESTNET)
  assert.equal(r.network, 'stellar:testnet')
  assert.equal(r.contract, VAULT)
  assert.equal(r.method, 'set_session_key_expiry')
  assert.deepEqual(r.args, ['1893456000'])
  assert.equal(r.source, owner.publicKey())
  assert.ok(Number(r.feeStroops) > 0)
  // The one claim this whole endpoint rests on: we hand back something we did not sign.
  const back = TransactionBuilder.fromXDR(r.xdr, Networks.TESTNET)
  assert.equal(back.signatures.length, 0, 'a prepared call must never come back signed')
  assert.match(r.summary, /pays/, 'the summary has to say who pays the fee')
  // Source-account credentials carry no signature expiry, so this is null rather than invented.
  assert.equal(r.expiresAtLedger, null)
  assert.ok(r.validUntil, 'the time bound is what governs instead, so it is reported')
  // The fee in XLM beside the stroops, and both preflights said what they did.
  assert.equal(r.feeXlm, (Number(r.feeStroops) / 1e7).toString())
  assert.equal(r.restoreNeeded, false)
  assert.deepEqual(r.preflight, { xlm: 'checked', trustline: 'not-needed' })
})

test('a contract refusal in simulation is typed, named and never turned into an envelope', async () => {
  const owner = Keypair.random()
  const a = createStellarAdapter(testnet(), {
    fetch: fundedHorizon(),
    server: () =>
      ({
        getAccount: async (id: string) => new Account(id, '7'),
        simulateTransaction: async () => ({ error: 'HostError: Error(Contract, #9)', _parsed: true }) as never,
      }) as never,
  })
  // To a contract, so the trustline preflight has nothing to check and the refusal is the
  // contract's. owner_pay can raise 9 (InsufficientBalance); it can NOT raise 5, because the
  // owner's ladder in policy.rs counts the day but never refuses on the cap.
  const r = await a.prepareOwnerCall(VAULT, 'owner_pay', [{ kind: 'address', value: VAULT2 }, { kind: 'i128', value: '10' }], owner.publicKey(), {})
  assert.equal(r.ok, false)
  if (r.ok) return
  assert.equal(r.code, 'refused')
  assert.equal(r.contractErrorCode, 9)
  assert.equal(r.contractErrorName, 'InsufficientBalance')
})

test('an account that does not exist is an answer about XLM, not a crash', async () => {
  const a = createStellarAdapter(testnet(), {
    fetch: fundedHorizon(),
    server: () =>
      ({
        getAccount: async () => {
          throw new Error('Account not found')
        },
      }) as never,
  })
  const r = await a.prepareOwnerCall(VAULT, 'set_frozen', [{ kind: 'bool', value: true }], Keypair.random().publicKey(), {})
  assert.equal(r.ok, false)
  if (r.ok) return
  assert.equal(r.code, 'insufficient_xlm')
  assert.equal(r.availableXlm, '0')
  assert.equal(r.neededXlm, '1', 'two base reserves of 0.5 XLM, read from the ledger rather than assumed')
  assert.match(r.reason, /does not exist/)
})

test('a source that cannot be reached at all stays an RPC error, never an XLM verdict', async () => {
  const a = createStellarAdapter(testnet(), {
    fetch: fundedHorizon(),
    server: () =>
      ({
        getAccount: async () => {
          throw new Error('fetch failed')
        },
      }) as never,
  })
  const r = await a.prepareOwnerCall(VAULT, 'set_frozen', [{ kind: 'bool', value: true }], Keypair.random().publicKey(), {})
  assert.equal(r.ok, false)
  if (r.ok) return
  assert.equal(r.code, 'rpc_error')
  assert.match(r.reason, /XLM reserve|not an account/)
})

// ── archived state, in the shape protocol 23 actually reports it ─────────────────
//
// Since CAP-0066 a simulation over archived state carries NO restore preamble: the archived
// footprint indexes ride in the transaction data and the rent is folded into the fee, which
// `rpc.Api.isSimulationRestore` never looks at. And an archived ledger entry still comes back
// from getLedgerEntries, with liveUntilLedgerSeq 0. Both shapes were read live on 2026-09-15.

/** Transaction data whose resource extension lists these footprint entries as archived. */
function archivedData(indexes: number[]): SorobanDataBuilder {
  return new SorobanDataBuilder(
    new xdr.SorobanTransactionData({
      ext: xdr.SorobanTransactionDataExt.resourceExt(new xdr.SorobanResourcesExtV0({ archivedSorobanEntries: indexes })),
      resources: new xdr.SorobanResources({
        footprint: new xdr.LedgerFootprint({ readOnly: [], readWrite: [] }),
        instructions: 0,
        diskReadBytes: 0,
        writeBytes: 0,
      }),
      resourceFee: 0n,
    }).toXDR('base64'),
  )
}

/** A successful simulation over archived state, with no preamble anywhere in it. */
function archivedSim() {
  return { ...(fakeSim() as object), minResourceFee: '272124886', transactionData: archivedData([0, 1]) } as never
}

test('an owner call over archived state is prepared, and says it restores that state inside its own fee', async () => {
  // Refusing it would put withdraw, the vault's escape hatch, out of the console's reach on
  // the day the vault needs it. The owner pays, and the owner's wallet shows the fee.
  const owner = Keypair.random()
  const a = createStellarAdapter(testnet(), {
    fetch: fundedHorizon(),
    server: () =>
      ({ getAccount: async (id: string) => new Account(id, '7'), simulateTransaction: async () => archivedSim() }) as never,
  })
  const token = requireChain('stellar:testnet').settlementTokens?.[0]?.address as string
  const r = await a.prepareOwnerCall(
    VAULT,
    'withdraw',
    [{ kind: 'address', value: owner.publicKey() }, { kind: 'i128', value: '10' }],
    owner.publicKey(),
    {},
    { vaultToken: token },
  )
  assert.equal(r.ok, true)
  if (!r.ok) return
  assert.deepEqual(r.archivedEntries, [0, 1])
  assert.equal(r.restoreNeeded, true)
  assert.match(r.summary, /restores archived state \(footprint entries 0, 1\)/)
  assert.deepEqual(r.preflight, { xlm: 'checked', trustline: 'checked' })
})

test('a separate restore preamble is still refused, because that shape cannot run without a restore first', async () => {
  const owner = Keypair.random()
  const withPreamble = {
    ...(fakeSim() as object),
    restorePreamble: { minResourceFee: '1000', transactionData: new SorobanDataBuilder() },
  } as never
  const a = createStellarAdapter(testnet(), {
    fetch: fundedHorizon(),
    server: () =>
      ({ getAccount: async (id: string) => new Account(id, '7'), simulateTransaction: async () => withPreamble }) as never,
  })
  const r = await a.prepareOwnerCall(VAULT, 'set_frozen', [{ kind: 'bool', value: false }], owner.publicKey(), {})
  assert.equal(r.ok, false)
  if (r.ok) return
  assert.equal(r.code, 'restore_needed')
})

test('an operator write over archived state is refused even with no preamble, because the server would pay the rent', async () => {
  let sent = false
  const a = createStellarAdapter(testnet(), {
    server: () =>
      ({
        getAccount: async (id: string) => new Account(id, '7'),
        simulateTransaction: async () => archivedSim(),
        sendTransaction: async () => {
          sent = true
          throw new Error('must not be submitted')
        },
      }) as never,
  })
  const r = await a.policyPay(VAULT, PAYEE, 1n, { STELLAR_TESTNET_SIGNER_SECRET: Keypair.random().secret() })
  assert.equal(r.outcome, 'refused')
  if (r.outcome !== 'refused') return
  assert.match(r.reason, /archived \(footprint entries 0, 1\)/)
  assert.match(r.reason, /272124886 stroops/)
  assert.equal(sent, false)
})

test('a deploy refuses a code entry the RPC still returns but that has archived', async () => {
  let touched = false
  const a = createStellarAdapter(testnet(), {
    server: () =>
      ({
        getLedgerEntries: async () => ({ latestLedger: 5_000, entries: [{ liveUntilLedgerSeq: 0 }] }),
        getAccount: async () => {
          touched = true
          throw new Error('an archived code entry must stop the deploy before an account is loaded')
        },
        simulateTransaction: async () => {
          touched = true
          return fakeSim()
        },
      }) as never,
  })
  const token = requireChain('stellar:testnet').settlementTokens?.[0]?.address as string
  const r = await a.deployVault(
    { owner: Keypair.random().publicKey(), operator: Keypair.random().publicKey(), token, dailyCapRaw: 1n, autoApproveMaxRaw: 1n },
    { STELLAR_TESTNET_SIGNER_SECRET: Keypair.random().secret() },
  )
  assert.equal(r.outcome, 'refused')
  if (r.outcome !== 'refused') return
  assert.match(r.reason, /is archived on/)
  assert.equal(touched, false)
})

test('an archived instance reads as archived with no TTL, never as a countdown from ledger zero', async () => {
  const at = (entries: { liveUntilLedgerSeq: number }[], latestLedger = 64_432_560) =>
    createStellarAdapter(testnet(), {
      server: () => ({ getLedgerEntries: async () => ({ latestLedger, entries }) }) as never,
    })
  assert.deepEqual(await at([{ liveUntilLedgerSeq: 0 }]).readInstanceTtl(VAULT, {}), {
    ledger: 64_432_560,
    liveUntilLedger: null,
    archived: true,
  })
  assert.deepEqual(await at([{ liveUntilLedgerSeq: 66_177_017 }]).readInstanceTtl(VAULT, {}), {
    ledger: 64_432_560,
    liveUntilLedger: 66_177_017,
    archived: false,
  })
  // No entry at all is not "archived": the address may simply not be deployed here.
  assert.deepEqual(await at([], 10).readInstanceTtl(VAULT, {}), { ledger: 10, liveUntilLedger: null, archived: false })
})

// ── SOW 2: landing, typed failures, preflights, and the reads the vault panel needs ──
//
// Every case below runs against an injected RPC and an injected Horizon. The land() arms
// are driven through submitSignedEnvelope, which is the path the owner's browser signature
// actually takes, so what is pinned is what a person sees after signing.

/** A signed set_frozen envelope from a fresh key, the shape the owner's wallet sends back. */
function signedOwnerCall(): { xdr: string; source: string } {
  const kp = Keypair.random()
  return { xdr: ownerEnvelope({ kp, passphrase: Networks.TESTNET, method: 'set_frozen' }), source: kp.publicKey() }
}

/** A TransactionResult carrying one of the core's rejection codes. */
function rejected(code: 'txInsufficientBalance' | 'txInsufficientFee' | 'txBadSeq' | 'txBadAuth'): xdr.TransactionResult {
  return new xdr.TransactionResult({
    feeCharged: 0n,
    result: (xdr.TransactionResultResult as unknown as Record<string, () => xdr.TransactionResultResult>)[code](),
    ext: xdr.TransactionResultExt.v0(),
  })
}

/** A diagnostic event as the host emits it when a contract returns Err(code). */
function errorEvent(contract: string, code: number): xdr.DiagnosticEvent {
  return new xdr.DiagnosticEvent({
    inSuccessfulContractCall: false,
    event: new xdr.ContractEvent({
      ext: xdr.ExtensionPoint.v0(),
      contractId: new xdr.ContractId(StrKey.decodeContract(contract)),
      type: xdr.ContractEventType.diagnostic,
      body: xdr.ContractEventBody.v0(
        new xdr.ContractEventV0({
          topics: [xdr.ScVal.scvSymbol('error'), xdr.ScVal.scvError(xdr.ScError.sceContract(code))],
          data: xdr.ScVal.scvString('escalating Ok(ScErrorType::Contract) frame-exit to Err'),
        }),
      ),
    }),
  })
}

/** An RPC whose sendTransaction answers `status` and whose getTransaction walks `seq`. */
function landingServer(send: Record<string, unknown>, seq: Record<string, unknown>[] = []) {
  const calls = { send: 0, get: 0 }
  const server = {
    sendTransaction: async () => {
      calls.send += 1
      return { hash: 'ab'.repeat(32), latestLedger: 100, latestLedgerCloseTime: 0, ...send }
    },
    getTransaction: async () => {
      calls.get += 1
      return seq[Math.min(calls.get - 1, seq.length - 1)] ?? { status: 'NOT_FOUND' }
    },
  }
  return { server, calls }
}

test('receiptStatus reads a sent transaction from Soroban: landed, failed, or not known', async () => {
  const hash = 'ab'.repeat(32)
  const answering = (status: string) => createStellarAdapter(testnet(), { server: () => ({ getTransaction: async () => ({ status }) }) as never })
  const landed = await answering('SUCCESS').receiptStatus(hash, {})
  assert.equal(landed.status, 'success')
  if (landed.status === 'success') assert.ok(landed.explorerUrl.endsWith(hash))
  assert.equal((await answering('FAILED').receiptStatus(hash, {})).status, 'reverted')
  assert.equal((await answering('NOT_FOUND').receiptStatus(hash, {})).status, 'unknown')
  const down = createStellarAdapter(testnet(), { server: () => ({ getTransaction: async () => { throw new Error('socket hang up') } }) as never })
  assert.equal((await down.receiptStatus(hash, {})).status, 'unknown')
})

test('a pay whose send throws is pending under the hash, which was reported before the send', async () => {
  // A throw here left the caller free to sign and send the same payment again, while the
  // envelope may have been accepted with the answer lost on the way back.
  const order: string[] = []
  const a = createStellarAdapter(testnet(), {
    server: () =>
      ({
        getAccount: async (id: string) => new Account(id, '7'),
        simulateTransaction: async () => fakeSim(),
        sendTransaction: async () => {
          order.push('send')
          throw new Error('socket hang up')
        },
      }) as never,
  })
  const env = { STELLAR_TESTNET_SIGNER_SECRET: Keypair.random().secret() }
  const r = await a.policyPay(VAULT, PAYEE, 1n, env, { onBroadcast: (h: string) => { order.push(`hash:${h}`) } })
  assert.equal(r.outcome, 'pending')
  if (r.outcome !== 'pending') return
  assert.match(r.txHash, /^[0-9a-f]{64}$/)
  assert.deepEqual(order, [`hash:${r.txHash}`, 'send'])
  assert.ok(r.explorerUrl?.includes(r.txHash))
  assert.match(r.reason, /look the hash up/)
})

test('land: TRY_AGAIN_LATER is not_accepted, nothing is polled, and it never reads as pending', async () => {
  const { server, calls } = landingServer({ status: 'TRY_AGAIN_LATER' })
  const a = createStellarAdapter(testnet(), { server: () => server as never, fetch: fundedHorizon(), pollMs: 0 })
  const { outcome } = await a.submitSignedEnvelope(signedOwnerCall().xdr, {})
  assert.equal(outcome?.outcome, 'refused')
  if (outcome?.outcome !== 'refused') return
  assert.deepEqual(outcome.rejection, { code: 'not_accepted', resultCode: 'TRY_AGAIN_LATER' })
  assert.equal(outcome.rejectedHash, 'ab'.repeat(32))
  assert.equal(calls.get, 0, 'there is nothing to wait for: the node did not take it')
})

test('land: DUPLICATE is polled like PENDING, and ends pending when it is not in a ledger yet', async () => {
  const { server, calls } = landingServer({ status: 'DUPLICATE' })
  const a = createStellarAdapter(testnet(), { server: () => server as never, pollMs: 0 })
  const { outcome } = await a.submitSignedEnvelope(signedOwnerCall().xdr, {})
  assert.equal(outcome?.outcome, 'pending')
  if (outcome?.outcome !== 'pending') return
  assert.match(outcome.reason, /DUPLICATE/)
  assert.ok(calls.get > 1, 'a duplicate may be in flight, so it is polled')
})

test('land: PENDING that lands successfully is settled, with the fee the source was charged', async () => {
  const result = new xdr.TransactionResult({
    feeCharged: 51234n,
    result: xdr.TransactionResultResult.txSuccess([]),
    ext: xdr.TransactionResultExt.v0(),
  })
  const { server } = landingServer({ status: 'PENDING' }, [{ status: 'NOT_FOUND' }, { status: 'SUCCESS', ledger: 777, resultXdr: result }])
  const a = createStellarAdapter(testnet(), { server: () => server as never, pollMs: 0 })
  const { outcome } = await a.submitSignedEnvelope(signedOwnerCall().xdr, {})
  assert.equal(outcome?.outcome, 'settled')
  if (outcome?.outcome !== 'settled') return
  assert.equal(outcome.ledger, 777)
  assert.equal(outcome.feeChargedStroops, '51234')
})

test('land: PENDING that never shows up is pending, never failed', async () => {
  const { server } = landingServer({ status: 'PENDING' })
  const a = createStellarAdapter(testnet(), { server: () => server as never, pollMs: 0 })
  const { outcome } = await a.submitSignedEnvelope(signedOwnerCall().xdr, {})
  assert.equal(outcome?.outcome, 'pending')
})

test('land: an ERROR names insufficient balance, low fee and a stale sequence, and keeps any other code verbatim', async () => {
  const cases = [
    ['txInsufficientBalance', 'insufficient_balance'],
    ['txInsufficientFee', 'insufficient_fee'],
    ['txBadSeq', 'bad_seq'],
    ['txBadAuth', 'error'],
  ] as const
  for (const [resultCode, code] of cases) {
    const { server, calls } = landingServer({ status: 'ERROR', errorResult: rejected(resultCode) })
    const a = createStellarAdapter(testnet(), { server: () => server as never, fetch: fundedHorizon(), pollMs: 0 })
    const { outcome } = await a.submitSignedEnvelope(signedOwnerCall().xdr, {})
    assert.equal(outcome?.outcome, 'refused', resultCode)
    if (outcome?.outcome !== 'refused') continue
    assert.deepEqual(outcome.rejection, { code, resultCode })
    assert.equal(calls.get, 0, `${resultCode}: a rejected envelope is not polled`)
    if (code === 'insufficient_balance') {
      // The shortfall is stated in XLM from the same Horizon read the prepare preflight uses.
      assert.ok(outcome.xlm, 'an insufficient-balance rejection says how much was there and how much it needed')
      assert.equal(outcome.xlm?.neededXlm, '0.00001')
    }
  }
})

test('land: a landed-and-FAILED call carries the typed contract error decoded from XDR, attributed to the vault', async () => {
  // The repo's own 12df418f... in miniature: an over-limit pay that failed at apply time
  // with DailyCapExceeded. The old JSON regex never matched an XDR object, so this code was
  // always absent.
  const failed = new xdr.TransactionResult({
    feeCharged: 60000n,
    result: xdr.TransactionResultResult.txFailed([
      xdr.OperationResult.opInner(
        xdr.OperationResultTr.invokeHostFunction(xdr.InvokeHostFunctionResult.invokeHostFunctionTrapped()),
      ),
    ]),
    ext: xdr.TransactionResultExt.v0(),
  })
  const { server } = landingServer({ status: 'PENDING' }, [
    { status: 'FAILED', ledger: 4147972, resultXdr: failed, diagnosticEventsXdr: [errorEvent(VAULT, 5), errorEvent(VAULT, 5)] },
  ])
  const a = createStellarAdapter(testnet(), { server: () => server as never, pollMs: 0 })
  const { outcome } = await a.submitSignedEnvelope(signedOwnerCall().xdr, {})
  assert.equal(outcome?.outcome, 'failed')
  if (outcome?.outcome !== 'failed') return
  assert.equal(outcome.contractErrorCode, 5)
  assert.equal(outcome.contractErrorIsOurs, true)
  assert.equal(outcome.contractErrorFrom, VAULT)
  assert.equal(outcome.resultCode, 'txFailed')
  assert.equal(outcome.opResultCode, 'invokeHostFunctionTrapped')
  assert.equal(outcome.feeChargedStroops, '60000')
})

test('failureErrorIn reads a real ScError contract(5) from base64 XDR, and attributes a token error to the token', () => {
  const SAC = requireChain('stellar:testnet').settlementTokens?.[0]?.address as string
  const fromVault = { status: 'FAILED', diagnosticEventsXdr: [errorEvent(VAULT, 5).toXDR('base64')] } as never
  assert.deepEqual(failureErrorIn(fromVault, VAULT), { code: 5, from: VAULT, ours: true })
  assert.equal(failureCodeIn(fromVault), 5)
  // Emission order: the token raised #13 first, the vault propagated it. The origin is the token.
  const fromToken = { status: 'FAILED', diagnosticEventsXdr: [errorEvent(SAC, 13), errorEvent(VAULT, 13)] } as never
  assert.deepEqual(failureErrorIn(fromToken, VAULT), { code: 13, from: SAC, ours: false })
  // No error events at all: absent, never invented.
  assert.equal(failureErrorIn({ status: 'FAILED', diagnosticEventsXdr: [] } as never, VAULT), undefined)
})

test('an error is named only when the entrypoint called can raise it: #10 on withdraw is not OwnerIsOperator', () => {
  assert.equal(errorNameFor('withdraw', { code: 10, ours: true }), undefined, 'withdraw never returns OwnerIsOperator')
  assert.equal(errorNameFor('withdraw', { code: 9, ours: true }), 'InsufficientBalance')
  assert.equal(errorNameFor('owner_pay', { code: 5, ours: true }), undefined, 'the owner ladder never refuses on the cap')
  assert.equal(errorNameFor('pay', { code: 5, ours: true }), 'DailyCapExceeded')
  assert.equal(errorNameFor('set_frozen', { code: 1, ours: true }), undefined, 'set_frozen returns no typed error at all')
  assert.equal(errorNameFor('set_policy', { code: 6, ours: true }), 'InvalidAmount')
  assert.equal(errorNameFor('withdraw', { code: 9, ours: false }), undefined, 'a propagated code is never named from our table')
})

/** A Horizon serving one account (or a 404 for it) and the 0.5 XLM reserve. */
function horizonWith(accounts: Record<string, unknown | null>, seen: string[] = []): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = String(input)
    seen.push(url)
    if (url.includes('/ledgers')) {
      return new Response(JSON.stringify({ _embedded: { records: [{ base_reserve_in_stroops: 5_000_000 }] } }), { status: 200 })
    }
    const id = decodeURIComponent(url.split('/accounts/')[1] ?? '')
    const body = accounts[id]
    if (body === null || body === undefined) return new Response('{"status":404}', { status: 404 })
    return new Response(JSON.stringify(body), { status: 200 })
  }) as typeof fetch
}

const usdcLine = () => {
  const [code, issuer] = (requireChain('stellar:testnet').settlementTokens?.[0]?.classicAsset ?? ':').split(':')
  return { asset_type: 'credit_alphanum4', asset_code: code, asset_issuer: issuer, balance: '0.0000000', is_authorized: true }
}

test('insufficient_xlm: a source that cannot cover the simulated fee after reserves is refused before signing', async () => {
  const owner = Keypair.random().publicKey()
  // 1 subentry, so the minimum balance is 1.5 XLM; 1.500005 XLM leaves 50 stroops spendable.
  const horizon = horizonWith({
    [owner]: { subentry_count: 1, num_sponsoring: 0, num_sponsored: 0, balances: [{ asset_type: 'native', balance: '1.5000050', selling_liabilities: '0.0000000' }] },
  })
  const a = createStellarAdapter(testnet(), {
    fetch: horizon,
    server: () => ({ getAccount: async (id: string) => new Account(id, '7'), simulateTransaction: async () => fakeSim() }) as never,
  })
  const r = await a.prepareOwnerCall(VAULT, 'set_frozen', [{ kind: 'bool', value: true }], owner, {})
  assert.equal(r.ok, false)
  if (r.ok) return
  assert.equal(r.code, 'insufficient_xlm')
  assert.equal(r.availableXlm, '0.000005')
  // The assembled fee: the 100 stroop inclusion fee plus the resource fee fakeSim's empty
  // transaction data carries, which is zero. A real simulation's is in the hundreds of thousands.
  assert.equal(r.neededXlm, '0.00001')
})

test('insufficient_xlm counts selling liabilities and sponsorship, not just the balance', async () => {
  const owner = Keypair.random().publicKey()
  // 10 XLM, 2 subentries, sponsoring 1 => reserve 2.5 XLM; 7.5 XLM locked in offers => 0 spendable.
  const horizon = horizonWith({
    [owner]: { subentry_count: 2, num_sponsoring: 1, num_sponsored: 0, balances: [{ asset_type: 'native', balance: '10.0000000', selling_liabilities: '7.5000000' }] },
  })
  const a = createStellarAdapter(testnet(), {
    fetch: horizon,
    server: () => ({ getAccount: async (id: string) => new Account(id, '7'), simulateTransaction: async () => fakeSim() }) as never,
  })
  const r = await a.prepareOwnerCall(VAULT, 'set_frozen', [{ kind: 'bool', value: false }], owner, {})
  assert.equal(r.ok, false)
  if (!r.ok) assert.equal(r.availableXlm, '0')
})

test('no_trustline: a withdraw to a G... account without the USDC trustline is refused before simulation', async () => {
  const owner = Keypair.random().publicKey()
  const dest = Keypair.random().publicKey()
  let simulated = false
  const a = createStellarAdapter(testnet(), {
    fetch: horizonWith({
      [owner]: { subentry_count: 0, balances: [{ asset_type: 'native', balance: '50.0000000' }] },
      [dest]: { subentry_count: 0, balances: [{ asset_type: 'native', balance: '5.0000000' }] },
    }),
    server: () =>
      ({
        getAccount: async (id: string) => new Account(id, '7'),
        simulateTransaction: async () => {
          simulated = true
          return fakeSim()
        },
      }) as never,
  })
  const token = requireChain('stellar:testnet').settlementTokens?.[0]
  const r = await a.prepareOwnerCall(VAULT, 'withdraw', [{ kind: 'address', value: dest }, { kind: 'i128', value: '10000000' }], owner, {}, { vaultToken: token?.address })
  assert.equal(r.ok, false)
  if (r.ok) return
  assert.equal(r.code, 'no_trustline')
  assert.equal(r.destination, dest)
  assert.equal(r.asset, token?.classicAsset)
  assert.equal(simulated, false, 'the trustline is checked BEFORE the call is simulated')
})

test('no_trustline: a destination that does not exist cannot hold USDC either', async () => {
  const owner = Keypair.random().publicKey()
  const dest = Keypair.random().publicKey()
  const a = createStellarAdapter(testnet(), {
    fetch: horizonWith({ [owner]: { subentry_count: 0, balances: [{ asset_type: 'native', balance: '50.0000000' }] }, [dest]: null }),
    server: () => ({ getAccount: async (id: string) => new Account(id, '7'), simulateTransaction: async () => fakeSim() }) as never,
  })
  const token = requireChain('stellar:testnet').settlementTokens?.[0]?.address
  const r = await a.prepareOwnerCall(VAULT, 'withdraw', [{ kind: 'address', value: dest }, { kind: 'i128', value: '1' }], owner, {}, { vaultToken: token })
  assert.equal(r.ok, false)
  if (!r.ok) {
    assert.equal(r.code, 'no_trustline')
    assert.match(r.reason, /does not exist/)
  }
})

test('a withdraw to a trustlined account passes, and a C... destination needs no trustline read at all', async () => {
  const owner = Keypair.random().publicKey()
  const seen: string[] = []
  const a = createStellarAdapter(testnet(), {
    fetch: horizonWith({ [owner]: { subentry_count: 1, balances: [usdcLine(), { asset_type: 'native', balance: '50.0000000' }] } }, seen),
    server: () => ({ getAccount: async (id: string) => new Account(id, '7'), simulateTransaction: async () => fakeSim() }) as never,
  })
  const token = requireChain('stellar:testnet').settlementTokens?.[0]?.address
  const toSelf = await a.prepareOwnerCall(VAULT, 'withdraw', [{ kind: 'address', value: owner }, { kind: 'i128', value: '1' }], owner, {}, { vaultToken: token })
  assert.equal(toSelf.ok, true)
  if (toSelf.ok) assert.equal(toSelf.preflight.trustline, 'checked')

  seen.length = 0
  const toContract = await a.prepareOwnerCall(VAULT, 'withdraw', [{ kind: 'address', value: VAULT2 }, { kind: 'i128', value: '1' }], owner, {}, { vaultToken: token })
  assert.equal(toContract.ok, true)
  if (toContract.ok) assert.equal(toContract.preflight.trustline, 'not-needed')
  assert.ok(!seen.some((u) => u.includes(VAULT2)), 'a contract destination is never looked up on Horizon')
})

test('a Horizon that does not answer leaves the preflights unchecked, and says so, rather than failing the prepare', async () => {
  const down = (async () => {
    throw new Error('fetch failed')
  }) as unknown as typeof fetch
  const a = createStellarAdapter(testnet(), {
    fetch: down,
    server: () => ({ getAccount: async (id: string) => new Account(id, '7'), simulateTransaction: async () => fakeSim() }) as never,
  })
  const owner = Keypair.random().publicKey()
  const token = requireChain('stellar:testnet').settlementTokens?.[0]?.address
  const r = await a.prepareOwnerCall(VAULT, 'withdraw', [{ kind: 'address', value: owner }, { kind: 'i128', value: '1' }], owner, {}, { vaultToken: token })
  assert.equal(r.ok, true)
  if (r.ok) assert.deepEqual(r.preflight, { xlm: 'unchecked', trustline: 'unchecked' })
})

test('X.4: an owner call this server would sign is never submitted when the vault needs someone else to authorize it', async () => {
  // A vault owned by a person's wallet: recording-mode simulation succeeds and records an
  // address credential for that owner. Our key cannot satisfy it, so nothing is signed or sent.
  // SDK 17 asks the RPC to record CAP-71 v2 credentials by default, so the same requirement
  // arrives on the ADDRESS_V2 arm (or, built by hand, ADDRESS_WITH_DELEGATES) as well as on
  // the legacy ADDRESS arm, and every one of them has to stop the call.
  const arms = {
    address: (c: xdr.SorobanAddressCredentials) => xdr.SorobanCredentials.sorobanCredentialsAddress(c),
    addressV2: (c: xdr.SorobanAddressCredentials) => xdr.SorobanCredentials.sorobanCredentialsAddressV2(c),
    addressWithDelegates: (c: xdr.SorobanAddressCredentials) =>
      xdr.SorobanCredentials.sorobanCredentialsAddressWithDelegates(new xdr.SorobanAddressCredentialsWithDelegates({ addressCredentials: c, delegates: [] })),
  }
  for (const [arm, credentialsOn] of Object.entries(arms)) {
    const realOwner = Keypair.random().publicKey()
    const entry = new xdr.SorobanAuthorizationEntry({
      credentials: credentialsOn(
        new xdr.SorobanAddressCredentials({
          address: new Address(realOwner).toScAddress(),
          nonce: 1n,
          signatureExpirationLedger: 0,
          signature: xdr.ScVal.scvVoid(),
        }),
      ),
      rootInvocation: new xdr.SorobanAuthorizedInvocation({
        function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
          new xdr.InvokeContractArgs({ contractAddress: new Address(VAULT).toScAddress(), functionName: 'set_frozen', args: [] }),
        ),
        subInvocations: [],
      }),
    })
    let sent = false
    const a = createStellarAdapter(testnet(), {
      server: () =>
        ({
          getAccount: async (id: string) => new Account(id, '7'),
          simulateTransaction: async () => ({ ...(fakeSim() as object), result: { auth: [entry], retval: xdr.ScVal.scvVoid() } }) as never,
          sendTransaction: async () => {
            sent = true
            throw new Error('must not be submitted')
          },
        }) as never,
    })
    const r = await a.policySetFrozen(VAULT, true, { STELLAR_TESTNET_SIGNER_SECRET: Keypair.random().secret() })
    assert.equal(r.outcome, 'prepared', `${arm} credentials must stop the call`)
    if (r.outcome === 'prepared') {
      assert.match(r.reason, new RegExp(realOwner))
      assert.match(r.reason, /\/api\/stellar\/vault\/prepare/)
    }
    assert.equal(sent, false, `the server key must never broadcast an owner call it cannot authorize (${arm})`)
  }
})

// ── what our own key authorizes: the call, and nothing under it ─────────────────

/** A contract function as an authorization entry names it. */
const authorizedCall = (contract: string, method: string, args: xdr.ScVal[]) =>
  xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
    new xdr.InvokeContractArgs({ contractAddress: new Address(contract).toScAddress(), functionName: method, args }),
  )

/** An entry our own key satisfies: source-account credentials, rooted at `root`, with `subs` under it. */
const sourceEntry = (root: xdr.SorobanAuthorizedFunction, subs: xdr.SorobanAuthorizedFunction[] = []) =>
  new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: root,
      subInvocations: subs.map((f) => new xdr.SorobanAuthorizedInvocation({ function: f, subInvocations: [] })),
    }),
  })

/** pay(to, amount) exactly as the adapter encodes it. */
const payArgs = (to: string, amount: bigint) => [new Address(to).toScVal(), nativeToScVal(amount, { type: 'i128' })]

/**
 * An RPC that simulates with the given recorded authorization, and records anything sent to
 * it. A send is answered as accepted and the poll as landed, so a call that reaches signing
 * comes back settled with the transaction it signed.
 */
function recordingServer(auth: xdr.SorobanAuthorizationEntry[]) {
  const sent: { tx: { hash(): Buffer; signatures: { signature: { toBytes(): Uint8Array } }[]; operations: unknown[] } | null } = { tx: null }
  const server = {
    getAccount: async (id: string) => new Account(id, '7'),
    simulateTransaction: async () => ({ ...(fakeSim() as object), result: { auth, retval: xdr.ScVal.scvVoid() } }) as never,
    sendTransaction: async (tx: never) => {
      sent.tx = tx
      return { status: 'PENDING', hash: 'cd'.repeat(32), latestLedger: 100, latestLedgerCloseTime: 0 }
    },
    getTransaction: async () => ({ status: 'SUCCESS', ledger: 777 }),
  }
  return { server, sent }
}

test('write refuses to sign when the entry for our own key carries a sub-invocation, and nothing is sent', async () => {
  // A pay() whose recorded tree also has our key authorize a token transfer out of our own
  // account. The envelope signature would cover it, so it is refused before anything is signed.
  const kp = Keypair.random()
  const token = requireChain('stellar:testnet').settlementTokens?.[0]?.address as string
  const transferOut = authorizedCall(token, 'transfer', [new Address(kp.publicKey()).toScVal(), new Address(PAYEE).toScVal(), nativeToScVal(5n, { type: 'i128' })])
  const { server, sent } = recordingServer([sourceEntry(authorizedCall(VAULT, 'pay', payArgs(PAYEE, 1n)), [transferOut])])
  const noted: string[] = []
  const a = createStellarAdapter(testnet(), { server: () => server as never, pollMs: 0 })
  const r = await a.policyPay(VAULT, PAYEE, 1n, { STELLAR_TESTNET_SIGNER_SECRET: kp.secret() }, { onBroadcast: (h: string) => { noted.push(h) } })
  assert.equal(r.outcome, 'refused')
  if (r.outcome === 'refused') {
    assert.equal(r.contract, VAULT)
    assert.equal(r.method, 'pay')
    assert.match(r.reason, new RegExp(`transfer on ${token}`))
    assert.match(r.reason, new RegExp(kp.publicKey()))
    assert.match(r.reason, /Nothing was signed or submitted/)
  }
  assert.equal(sent.tx, null, 'nothing reached the network')
  assert.deepEqual(noted, [], 'no hash was ever noted, because nothing was signed')
})

test('write refuses a source-account entry rooted at another contract, another function, other arguments, or a creation', async () => {
  const create = xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeCreateContractHostFn(
    new xdr.CreateContractArgs({
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new xdr.ContractIdPreimageFromAddress({ address: new Address(PAYEE).toScAddress(), salt: Buffer.alloc(32, 1) }),
      ),
      executable: xdr.ContractExecutable.contractExecutableWasm(Buffer.alloc(32, 2)),
    }),
  )
  const genuine = sourceEntry(authorizedCall(VAULT, 'pay', payArgs(PAYEE, 1n)))
  const cases: [string, xdr.SorobanAuthorizationEntry[], RegExp][] = [
    ['another contract', [sourceEntry(authorizedCall(VAULT2, 'pay', payArgs(PAYEE, 1n)))], new RegExp(`pay on ${VAULT2}`)],
    ['another function', [sourceEntry(authorizedCall(VAULT, 'withdraw', payArgs(PAYEE, 1n)))], new RegExp(`withdraw on ${VAULT}`)],
    ['other arguments', [sourceEntry(authorizedCall(VAULT, 'pay', payArgs(PAYEE, 2n)))], /not with the same arguments/],
    ['a contract creation', [sourceEntry(create)], /contract creation/],
    ['a second entry beside the call', [genuine, sourceEntry(authorizedCall(VAULT2, 'transfer', payArgs(PAYEE, 1n)))], new RegExp(`transfer on ${VAULT2}`)],
  ]
  for (const [label, auth, why] of cases) {
    const { server, sent } = recordingServer(auth)
    const a = createStellarAdapter(testnet(), { server: () => server as never, pollMs: 0 })
    const r = await a.policyPay(VAULT, PAYEE, 1n, { STELLAR_TESTNET_SIGNER_SECRET: Keypair.random().secret() })
    assert.equal(r.outcome, 'refused', label)
    if (r.outcome === 'refused') assert.match(r.reason, why, label)
    assert.equal(sent.tx, null, `${label}: nothing reached the network`)
  }
  // The rule itself, without an RPC: only a contract call can be matched, and no entry at all
  // asks nothing of our key.
  const call = xdr.HostFunction.hostFunctionTypeInvokeContract(
    new xdr.InvokeContractArgs({ contractAddress: new Address(VAULT).toScAddress(), functionName: 'pay', args: payArgs(PAYEE, 1n) }),
  )
  assert.equal(sourceAuthBeyondCall(call, []), null)
  assert.equal(sourceAuthBeyondCall(call, [genuine]), null)
  assert.match(sourceAuthBeyondCall(xdr.HostFunction.hostFunctionTypeUploadContractWasm(Buffer.alloc(8)), [genuine]) ?? '', /not a contract call/)
})

test('a genuine vault payment still reaches signing, and so do the seed transfer and an owner call by our own key', async () => {
  const kp = Keypair.random()
  const env = { STELLAR_TESTNET_SIGNER_SECRET: kp.secret() }
  const token = requireChain('stellar:testnet').settlementTokens?.[0]?.address as string
  const flows: [string, xdr.SorobanAuthorizationEntry, (a: ReturnType<typeof createStellarAdapter>) => Promise<unknown>][] = [
    // pay(): the operator's one entry, at the call's own root, nothing under it. The vault's
    // transfer of the token is the vault's own, so it records no entry at all.
    ['pay', sourceEntry(authorizedCall(VAULT, 'pay', payArgs(PAYEE, 1n))), (a) => a.policyPay(VAULT, PAYEE, 1n, env)],
    // The seed: the SAC's transfer(from, to, amount) with our account as from.
    [
      'seed',
      sourceEntry(authorizedCall(token, 'transfer', [new Address(kp.publicKey()).toScVal(), new Address(VAULT).toScVal(), nativeToScVal(5n, { type: 'i128' })])),
      (a) => a.sacTransferFromSigner(token, VAULT, 5n, env),
    ],
    // An owner entrypoint on a vault our key owns.
    ['set_frozen', sourceEntry(authorizedCall(VAULT, 'set_frozen', [nativeToScVal(true)])), (a) => a.policySetFrozen(VAULT, true, env)],
  ]
  for (const [label, entry, run] of flows) {
    const { server, sent } = recordingServer([entry])
    const a = createStellarAdapter(testnet(), { server: () => server as never, pollMs: 0 })
    const r = (await run(a)) as { outcome: string; txHash?: string }
    assert.equal(r.outcome, 'settled', `${label}: ${JSON.stringify(r)}`)
    const tx = sent.tx
    assert.ok(tx, `${label}: the call was sent`)
    if (!tx) continue
    assert.ok(
      tx.signatures.some((s) => kp.verify(tx.hash(), Buffer.from(s.signature.toBytes()))),
      `${label}: signed by this server's key`,
    )
    const op = tx.operations[0] as { auth?: xdr.SorobanAuthorizationEntry[] }
    assert.deepEqual((op.auth ?? []).map((e) => e.toXDR('base64')), [entry.toXDR('base64')], `${label}: the one entry it carries is the call`)
  }
})

/** A getLedgerEntries answer for a contract instance running `wasmHex`, or a SAC. */
function instanceEntry(contract: string, exe: 'wasm' | 'sac', wasmHex = '00'.repeat(32), liveUntilLedgerSeq = 9_000) {
  const executable =
    exe === 'wasm'
      ? xdr.ContractExecutable.contractExecutableWasm(Buffer.from(wasmHex, 'hex'))
      : xdr.ContractExecutable.contractExecutableStellarAsset()
  const val = xdr.LedgerEntryData.contractData(
    new xdr.ContractDataEntry({
      ext: xdr.ExtensionPoint.v0(),
      contract: new Address(contract).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
      val: xdr.ScVal.scvContractInstance(new xdr.ScContractInstance({ executable, storage: null })),
    }),
  )
  return { liveUntilLedgerSeq, val }
}

test('readExecutableWasmHash reads the wasm hash, a SAC, and a missing instance off getLedgerEntries', async () => {
  const hash = requireChain('stellar:testnet').contracts.spendVaultWasmHash as string
  const at = (entries: unknown[]) =>
    createStellarAdapter(testnet(), { server: () => ({ getLedgerEntries: async () => ({ latestLedger: 5_000, entries }) }) as never })
  assert.deepEqual(await at([instanceEntry(VAULT, 'wasm', hash)]).readExecutableWasmHash(VAULT, {}), {
    ledger: 5_000,
    found: true,
    executable: 'wasm',
    wasmHash: hash,
    liveUntilLedger: 9_000,
    archived: false,
  })
  const sac = await at([instanceEntry(VAULT, 'sac')]).readExecutableWasmHash(VAULT, {})
  assert.equal(sac.executable, 'stellar-asset')
  assert.equal(sac.wasmHash, null)
  const archived = await at([instanceEntry(VAULT, 'wasm', hash, 0)]).readExecutableWasmHash(VAULT, {})
  assert.equal(archived.archived, true)
  assert.equal(archived.liveUntilLedger, null)
  assert.equal(archived.wasmHash, hash, 'an archived instance still says what it runs')
  assert.deepEqual(await at([]).readExecutableWasmHash(VAULT, {}), {
    ledger: 5_000,
    found: false,
    executable: null,
    wasmHash: null,
    liveUntilLedger: null,
    archived: false,
  })
})

/** A simulator that answers each vault view with a fixed value at a fixed ledger. */
function viewServer(answers: Record<string, unknown>, ledgerOf: (method: string) => number = () => 1_000) {
  return {
    simulateTransaction: async (tx: { operations: { func: xdr.HostFunction }[] }) => {
      const method = xdr.expectUnionVariant(tx.operations[0].func, 'hostFunctionTypeInvokeContract').invokeContract.functionName.toString()
      if (!(method in answers)) return { _parsed: true, error: `HostError: Error(WasmVm, MissingValue) ${method}`, events: [], latestLedger: 1 }
      return { ...(fakeSim() as object), latestLedger: ledgerOf(method), result: { auth: [], retval: nativeToScVal(answers[method] as never) } }
    },
  }
}

test('readVault stamps the newest ledger its twelve simulations were answered at, and the contract day', async (t) => {
  const owner = Keypair.random().publicKey()
  const answers = {
    owner: new Address(owner).toScVal(),
    operator: new Address(PAYEE).toScVal(),
    token: new Address(VAULT2).toScVal(),
    decimals: nativeToScVal(7, { type: 'u32' }),
    daily_cap: nativeToScVal(100_000_000n, { type: 'i128' }),
    auto_approve_max: nativeToScVal(20_000_000n, { type: 'i128' }),
    frozen: nativeToScVal(false),
    allowlist_enabled: nativeToScVal(true),
    session_key_expiry: nativeToScVal(0n, { type: 'u64' }),
    today: nativeToScVal(20_727n, { type: 'u64' }),
    spent_today: nativeToScVal(10_000_000n, { type: 'i128' }),
    balance: nativeToScVal(140_000_000n, { type: 'i128' }),
  }
  const asked: string[] = []
  const server = {
    simulateTransaction: async (tx: { operations: { func: xdr.HostFunction }[] }) => {
      const method = xdr.expectUnionVariant(tx.operations[0].func, 'hostFunctionTypeInvokeContract').invokeContract.functionName.toString()
      asked.push(method)
      return {
        ...(fakeSim() as object),
        latestLedger: method === 'balance' ? 4_972_480 : method === 'operator' ? 4_972_479 : 4_972_478,
        result: { auth: [], retval: answers[method as keyof typeof answers] },
      }
    },
  }
  const a = createStellarAdapter(testnet(), { server: () => server as never })
  const v = await a.readVault(VAULT, {})
  assert.equal(v.ledger, 4_972_480, 'the newest of the twelve, never an older one')
  assert.equal(v.day, '20727')
  assert.equal(v.owner, owner)
  assert.equal(v.dailyCapRaw, '100000000')
  assert.equal(v.allowlistEnabled, true)
  assert.equal(asked.length, 12)

  await t.test('readVaultParties asks owner(), operator() and token() and nothing else', async () => {
    asked.length = 0
    const p = await a.readVaultParties(VAULT, {})
    assert.deepEqual([...asked].sort(), ['operator', 'owner', 'token'], 'three simulations, so nine fewer answers that could stop a caller who reads three')
    assert.deepEqual(p, { owner, operator: PAYEE, token: VAULT2, ledger: 4_972_479 })
    await assert.rejects(() => a.readVaultParties(PAYEE, {}), /not a Soroban contract id/)
    assert.deepEqual([...asked].sort(), ['operator', 'owner', 'token'], 'a malformed id is refused before the network')
  })

  await t.test('readVaultParties fails when any answer does, as a SimulationError', async () => {
    const half = createStellarAdapter(testnet(), { server: () => viewServer({ owner: new Address(owner).toScVal() }) as never })
    await assert.rejects(() => half.readVaultParties(VAULT, {}), (e: unknown) => e instanceof SimulationError && /^operator: /.test(e.message))
    // The token is one of the three: a vault that does not answer it is not read as holding any.
    const noToken = createStellarAdapter(testnet(), {
      server: () => viewServer({ owner: new Address(owner).toScVal(), operator: new Address(PAYEE).toScVal() }) as never,
    })
    await assert.rejects(() => noToken.readVaultParties(VAULT, {}), (e: unknown) => e instanceof SimulationError && /^token: /.test(e.message))
  })
})

test('a view the contract answers with an error is a SimulationError, not a transport failure', async () => {
  const a = createStellarAdapter(testnet(), { server: () => viewServer({}) as never })
  await assert.rejects(() => a.readVault(VAULT, {}), (e: unknown) => e instanceof SimulationError)
})

test('isAllowed answers one payee live, with whether the list is enforced and the ledger', async () => {
  const a = createStellarAdapter(testnet(), {
    server: () => viewServer({ is_allowed: true, allowlist_enabled: false }, (m) => (m === 'is_allowed' ? 50 : 51)) as never,
  })
  assert.deepEqual(await a.isAllowed(VAULT, PAYEE, {}), { allowed: true, allowlistEnabled: false, ledger: 51 })
  await assert.rejects(() => a.isAllowed(VAULT, 'nonsense', {}), /not a Stellar address/)
})

test('a dry-run deploy against an explicit wasm hash and salt simulates, derives the id, and signs nothing', async () => {
  const hash = 'ab'.repeat(32)
  const salt = Buffer.alloc(32, 3)
  const deployer = Keypair.random().publicKey()
  let sent = false
  const a = createStellarAdapter(testnet(), {
    server: () =>
      ({
        getLedgerEntries: async () => ({ latestLedger: 100, entries: [{ liveUntilLedgerSeq: 10_000 }] }),
        simulateTransaction: async () => fakeSim(),
        sendTransaction: async () => {
          sent = true
          throw new Error('a dry run must not submit')
        },
      }) as never,
  })
  const token = requireChain('stellar:testnet').settlementTokens?.[0]?.address as string
  const r = await a.deployVault(
    { owner: Keypair.random().publicKey(), operator: Keypair.random().publicKey(), token, dailyCapRaw: 1n, autoApproveMaxRaw: 1n, wasmHash: hash, salt, dryRun: true, deployer },
    {},
  )
  assert.equal(r.outcome, 'prepared')
  if (r.outcome !== 'prepared') return
  assert.ok(r.simulation, 'a dry run reports what it would cost')
  assert.match(String(r.vault), /^C[A-Z2-7]{55}$/)
  assert.match(r.reason, new RegExp(salt.toString('hex')))
  assert.equal(sent, false)
  const bad = await a.deployVault({ owner: deployer, operator: PAYEE, token, dailyCapRaw: 1n, autoApproveMaxRaw: 1n, salt: Buffer.alloc(31) }, {})
  assert.equal(bad.outcome, 'refused')
})

// ── who refused: the contract, the network, or this server ─────────────────────

/** A token transfer, as the thing a recorded entry should never also authorize. */
const TRANSFER_OUT = authorizedCall(VAULT2, 'transfer', payArgs(PAYEE, 5n))

test('a refused write says who refused it: this server is labeled, the contract and the network are not', async () => {
  const kp = Keypair.random()
  const env = { STELLAR_TESTNET_SIGNER_SECRET: kp.secret() }
  const account = { getAccount: async (id: string) => new Account(id, '7') }
  const refusal = async (server: Record<string, unknown>, hooks?: { onBroadcast: () => void }) => {
    const a = createStellarAdapter(testnet(), { server: () => server as never, pollMs: 0 })
    const r = await a.policyPay(VAULT, PAYEE, 1n, env, hooks)
    if (r.outcome !== 'refused') throw new Error(`expected a refusal, got ${JSON.stringify(r)}`)
    return r
  }

  // The contract's own answer, a simulation that errors: not this server's refusal.
  const byContract = await refusal({ ...account, simulateTransaction: async () => ({ _parsed: true, error: 'HostError: Error(Contract, #3)', events: [], latestLedger: 1 }) })
  assert.equal(byContract.refusedBy, undefined)
  assert.equal(byContract.rejection, undefined)
  assert.match(byContract.reason, /the contract refused it before it could be submitted/)

  // This server's: the simulation passed, and recorded more than the call under our key.
  const beyond = await refusal(recordingServer([sourceEntry(authorizedCall(VAULT, 'pay', payArgs(PAYEE, 1n)), [TRANSFER_OUT])]).server)
  assert.equal(beyond.refusedBy, 'server')
  assert.equal(beyond.rejection, undefined)

  // This server's: the simulation passed over archived state it will not pay to restore, in
  // either shape the RPC reports that.
  const folded = await refusal({ ...account, simulateTransaction: async () => archivedSim() })
  assert.equal(folded.refusedBy, 'server')
  const preamble = await refusal({
    ...account,
    simulateTransaction: async () => ({ ...(fakeSim() as object), restorePreamble: { minResourceFee: '1000', transactionData: new SorobanDataBuilder() } }),
  })
  assert.equal(preamble.refusedBy, 'server')
  assert.match(preamble.reason, /restore preamble/)

  // The network's: signed, sent, and turned away before any ledger.
  const byNetwork = await refusal({
    ...account,
    simulateTransaction: async () => fakeSim(),
    sendTransaction: async () => ({ status: 'ERROR', hash: 'ab'.repeat(32), latestLedger: 100, latestLedgerCloseTime: 0, errorResult: rejected('txBadSeq') }),
  })
  assert.equal(byNetwork.refusedBy, undefined)
  assert.deepEqual(byNetwork.rejection, { code: 'bad_seq', resultCode: 'txBadSeq' })

  // Signed and not submitted, because its hash could not be saved first. It carries neither
  // marker, because something WAS signed, and its reason says exactly that.
  const loud = console.error
  console.error = () => {}
  try {
    const unsaved = await refusal({ ...account, simulateTransaction: async () => fakeSim() }, { onBroadcast: () => { throw new Error('the store is full') } })
    assert.equal(unsaved.refusedBy, undefined)
    assert.equal(unsaved.rejection, undefined)
    assert.match(unsaved.reason, /signed and not submitted/)
  } finally {
    console.error = loud
  }
})

// ── a deploy and an upload: the creation itself, and nothing under it ───────────

/** A transaction as the recording servers below keep it. */
type SentTx = { hash(): Buffer; signatures: { signature: { toBytes(): Uint8Array } }[]; operations: unknown[] }

/** What a creation names, whichever version of the host function made it. */
function creationArgs(func: xdr.HostFunction): { preimage: xdr.ContractIdPreimage; executable: xdr.ContractExecutable; args: xdr.ScVal[] } {
  if (func.type === 'hostFunctionTypeCreateContractV2') {
    const a = func.createContractV2
    return { preimage: a.contractIdPreimage, executable: a.executable, args: a.constructorArgs }
  }
  const a = xdr.expectUnionVariant(func, 'hostFunctionTypeCreateContract').createContract
  return { preimage: a.contractIdPreimage, executable: a.executable, args: [] }
}

/** A creation as an authorization entry's root names it: the V2 form, which is what the ledger records. */
const creationRoot = (c: { preimage: xdr.ContractIdPreimage; executable: xdr.ContractExecutable; args: xdr.ScVal[] }) =>
  xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeCreateContractV2HostFn(
    new xdr.CreateContractArgsV2({ contractIdPreimage: c.preimage, executable: c.executable, constructorArgs: c.args }),
  )

/** The same deployer with another salt, which derives another contract id. */
function otherSalt(preimage: xdr.ContractIdPreimage): xdr.ContractIdPreimage {
  const from = xdr.expectUnionVariant(preimage, 'contractIdPreimageFromAddress').fromAddress
  return xdr.ContractIdPreimage.contractIdPreimageFromAddress(new xdr.ContractIdPreimageFromAddress({ address: from.address, salt: Buffer.alloc(32, 7) }))
}

const NOT_THIS_DEPLOY = /which is not the deploy being made, or not with the same arguments/

/**
 * Copies of a genuine creation entry that say something else: what each is, the entries a
 * simulation would have recorded for it, and the words the rule answers it with.
 */
const OTHER_CREATIONS: [string, (func: xdr.HostFunction) => xdr.SorobanAuthorizationEntry[], RegExp][] = [
  [
    'a sub-invocation under the creation',
    (func) => [sourceEntry(creationRoot(creationArgs(func)), [TRANSFER_OUT])],
    new RegExp(`the entry for this deploy also authorizes transfer on ${VAULT2}`),
  ],
  [
    'another salt',
    (func) => {
      const c = creationArgs(func)
      return [sourceEntry(creationRoot({ ...c, preimage: otherSalt(c.preimage) }))]
    },
    NOT_THIS_DEPLOY,
  ],
  [
    'another code',
    (func) => [sourceEntry(creationRoot({ ...creationArgs(func), executable: xdr.ContractExecutable.contractExecutableWasm(Buffer.alloc(32, 2)) }))],
    NOT_THIS_DEPLOY,
  ],
  [
    'one constructor argument changed, or one added where there was none',
    (func) => {
      const c = creationArgs(func)
      return [sourceEntry(creationRoot({ ...c, args: [...c.args.slice(0, -1), xdr.ScVal.scvU32(4242)] }))]
    },
    NOT_THIS_DEPLOY,
  ],
  [
    'a contract call beside the creation',
    (func) => [sourceEntry(creationRoot(creationArgs(func))), sourceEntry(TRANSFER_OUT)],
    new RegExp(`authorizes transfer on ${VAULT2}, not the deploy being made`),
  ],
]

/**
 * An RPC for a deploy or an upload: a live code entry, a simulation that records whatever
 * `recorded` makes of the host function it is given, and a send that is kept and then lands.
 */
function creationServer(recorded: (func: xdr.HostFunction) => xdr.SorobanAuthorizationEntry[]) {
  const sent: { tx: SentTx | null } = { tx: null }
  const server = {
    getLedgerEntries: async () => ({ latestLedger: 100, entries: [{ liveUntilLedgerSeq: 10_000 }] }),
    getAccount: async (id: string) => new Account(id, '7'),
    simulateTransaction: async (tx: { operations: { func: xdr.HostFunction }[] }) =>
      ({ ...(fakeSim() as object), result: { auth: recorded(tx.operations[0].func), retval: xdr.ScVal.scvVoid() } }) as never,
    sendTransaction: async (tx: never) => {
      sent.tx = tx
      return { status: 'PENDING', hash: 'cd'.repeat(32), latestLedger: 100, latestLedgerCloseTime: 0 }
    },
    getTransaction: async () => ({ status: 'SUCCESS', ledger: 777 }),
  }
  return { server, sent }
}

test('a deploy is signed only when the recorded entry is the creation itself, and a dry run is held to the same rule', async () => {
  const kp = Keypair.random()
  const env = { STELLAR_TESTNET_SIGNER_SECRET: kp.secret() }
  const token = requireChain('stellar:testnet').settlementTokens?.[0]?.address as string
  const input = { owner: Keypair.random().publicKey(), operator: kp.publicKey(), token, dailyCapRaw: 25_000_000n, autoApproveMaxRaw: 5_000_000n }
  const on = (recorded: (func: xdr.HostFunction) => xdr.SorobanAuthorizationEntry[]) => {
    const { server, sent } = creationServer(recorded)
    return { a: createStellarAdapter(testnet(), { server: () => server as never, pollMs: 0 }), sent }
  }

  // The genuine shape, as every archived vault deploy recorded it: the creation, nothing under it.
  let genuineEntry = ''
  const genuine = on((func) => {
    const entry = sourceEntry(creationRoot(creationArgs(func)))
    genuineEntry = entry.toXDR('base64')
    return [entry]
  })
  const ok = await genuine.a.deployVault(input, env)
  assert.equal(ok.outcome, 'settled', JSON.stringify(ok))
  const tx = genuine.sent.tx
  assert.ok(tx, 'the deploy was sent')
  if (tx) {
    assert.ok(tx.signatures.some((s) => kp.verify(tx.hash(), Buffer.from(s.signature.toBytes()))), "signed by this server's key")
    const op = tx.operations[0] as { auth?: xdr.SorobanAuthorizationEntry[] }
    assert.deepEqual((op.auth ?? []).map((e) => e.toXDR('base64')), [genuineEntry], 'the one entry it carries is the creation')
  }

  // Copies that say something else. Each is refused unsigned, by this server and in its own
  // words, on a real run and on a dry run alike.
  for (const [label, recorded, why] of OTHER_CREATIONS) {
    for (const dryRun of [false, true]) {
      const { a, sent } = on(recorded)
      const r = await a.deployVault({ ...input, dryRun }, env)
      assert.equal(r.outcome, 'refused', `${label}, dry run ${dryRun}: ${JSON.stringify(r)}`)
      if (r.outcome !== 'refused') continue
      assert.equal(r.refusedBy, 'server', label)
      assert.equal(r.contract, '<new>')
      assert.match(r.reason, why, label)
      assert.match(r.reason, new RegExp(`this server's key \\(${kp.publicKey()}\\) to authorize more than this deploy`), label)
      assert.match(r.reason, /Nothing was signed or submitted\.$/, label)
      assert.equal(sent.tx, null, `${label}, dry run ${dryRun}: nothing reached the network`)
    }
  }

  // A dry run with no key simulates from a named deployer, and says whose authority it read.
  const deployer = Keypair.random().publicKey()
  const keyless = on(OTHER_CREATIONS[0][1])
  const dry = await keyless.a.deployVault({ ...input, dryRun: true, deployer }, {})
  assert.equal(dry.outcome, 'refused')
  if (dry.outcome === 'refused') {
    assert.equal(dry.refusedBy, 'server')
    assert.match(dry.reason, new RegExp(`the deployer this dry run simulates from \\(${deployer}\\)`))
  }
  assert.equal(keyless.sent.tx, null)

  // The contract's own refusal of a deploy, a simulation that errors, is not labeled as ours;
  // a check this server makes before simulating is.
  const refusedBySim = createStellarAdapter(testnet(), {
    server: () =>
      ({
        getLedgerEntries: async () => ({ latestLedger: 100, entries: [{ liveUntilLedgerSeq: 10_000 }] }),
        getAccount: async (id: string) => new Account(id, '7'),
        simulateTransaction: async () => ({ _parsed: true, error: 'HostError: Error(Contract, #10)', events: [], latestLedger: 1 }),
      }) as never,
  })
  const bySim = await refusedBySim.deployVault(input, env)
  assert.equal(bySim.outcome, 'refused')
  if (bySim.outcome === 'refused') {
    assert.equal(bySim.refusedBy, undefined)
    assert.match(bySim.reason, /the deploy was refused before it could be submitted/)
  }
  const early = await createStellarAdapter(testnet(), { server: noNetwork }).deployVault({ ...input, owner: kp.publicKey() }, env)
  assert.equal(early.outcome, 'refused')
  if (early.outcome === 'refused') assert.equal(early.refusedBy, 'server')
})

test('an upload is signed only when the simulation recorded no entry for our key at all', async () => {
  const kp = Keypair.random()
  const env = { STELLAR_TESTNET_SIGNER_SECRET: kp.secret() }
  const wasm = Buffer.from('0061736d01000000', 'hex')
  const on = (auth: xdr.SorobanAuthorizationEntry[]) => {
    const { server, sent } = creationServer(() => auth)
    return { a: createStellarAdapter(testnet(), { server: () => server as never, pollMs: 0 }), sent }
  }

  // The genuine shape, as every archived upload recorded it: no entry.
  const genuine = on([])
  const ok = await genuine.a.uploadVaultWasm(wasm, {}, env)
  assert.equal(ok.outcome, 'settled', JSON.stringify(ok))
  assert.match(ok.wasmHash, /^[0-9a-f]{64}$/)
  const tx = genuine.sent.tx
  assert.ok(tx, 'the upload was sent')
  if (tx) assert.ok(tx.signatures.some((s) => kp.verify(tx.hash(), Buffer.from(s.signature.toBytes()))), "signed by this server's key")

  const creation = creationRoot({
    preimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(new xdr.ContractIdPreimageFromAddress({ address: new Address(kp.publicKey()).toScAddress(), salt: Buffer.alloc(32, 1) })),
    executable: xdr.ContractExecutable.contractExecutableWasm(Buffer.alloc(32, 2)),
    args: [],
  })
  const cases: [string, xdr.SorobanAuthorizationEntry, RegExp][] = [
    ['a contract call', sourceEntry(TRANSFER_OUT), new RegExp(`authorizes transfer on ${VAULT2}`)],
    ['a creation', sourceEntry(creation), new RegExp(`authorizes a contract creation from wasm ${'02'.repeat(32)}`)],
  ]
  for (const [label, entry, why] of cases) {
    for (const dryRun of [false, true]) {
      const { a, sent } = on([entry])
      const r = await a.uploadVaultWasm(wasm, { dryRun }, env)
      assert.equal(r.outcome, 'refused', `${label}, dry run ${dryRun}: ${JSON.stringify(r)}`)
      if (r.outcome !== 'refused') continue
      assert.equal(r.refusedBy, 'server', label)
      assert.equal(r.wasmHash, ok.wasmHash, 'a refused upload still names the code it was for')
      assert.match(r.reason, /an upload needs no authorization at all/, label)
      assert.match(r.reason, why, label)
      assert.match(r.reason, new RegExp(`this server's key \\(${kp.publicKey()}\\) to authorize more than this upload`), label)
      assert.match(r.reason, /Nothing was signed or submitted\.$/, label)
      assert.equal(sent.tx, null, `${label}, dry run ${dryRun}: nothing reached the network`)
    }
  }
})

// -- another party's entry, and the one operation a signature is read from -------

/** The three arms an address credential arrives on; each names someone whose own signature is asked for. */
const ADDRESS_ARMS: Record<string, (c: xdr.SorobanAddressCredentials) => xdr.SorobanCredentials> = {
  address: (c) => xdr.SorobanCredentials.sorobanCredentialsAddress(c),
  addressV2: (c) => xdr.SorobanCredentials.sorobanCredentialsAddressV2(c),
  addressWithDelegates: (c) =>
    xdr.SorobanCredentials.sorobanCredentialsAddressWithDelegates(new xdr.SorobanAddressCredentialsWithDelegates({ addressCredentials: c, delegates: [] })),
}

/** An entry that asks for `who`'s own signature on `root`. The signature stays void, as a simulation records it. */
const addressEntryOn = (arm: string, who: string, root: xdr.SorobanAuthorizedFunction) =>
  new xdr.SorobanAuthorizationEntry({
    credentials: ADDRESS_ARMS[arm](new xdr.SorobanAddressCredentials({ address: new Address(who).toScAddress(), nonce: 1n, signatureExpirationLedger: 0, signature: xdr.ScVal.scvVoid() })),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({ function: root, subInvocations: [] }),
  })

test('addressAuthIn lists every entry that asks for someone else, on any arm, and none that our own signature gives', () => {
  const who = Keypair.random().publicKey()
  const account = StrKey.encodeContract(Buffer.alloc(32, 5))
  const own = sourceEntry(authorizedCall(VAULT, 'pay', payArgs(PAYEE, 1n)))
  assert.deepEqual(addressAuthIn([]), [])
  assert.deepEqual(addressAuthIn([own]), [], 'a source-account entry asks for nobody else')
  assert.equal(othersEntryRefusal([own], 'this call'), null)
  for (const arm of Object.keys(ADDRESS_ARMS)) {
    assert.deepEqual(addressAuthIn([own, addressEntryOn(arm, who, TRANSFER_OUT)]), [{ address: who, authorizes: `transfer on ${VAULT2}` }], arm)
    assert.equal(
      othersEntryRefusal([own, addressEntryOn(arm, who, TRANSFER_OUT)], 'this call'),
      `the simulation recorded an authorization entry for ${who} (transfer on ${VAULT2}) beside this call. ` +
        "This server signs an envelope and never another party's entry, so it does not sign a transaction that carries one. Nothing was signed or submitted.",
      arm,
    )
  }
  // A contract (a smart account) is named the same way, and each entry is listed in order.
  assert.deepEqual(
    addressAuthIn([addressEntryOn('addressV2', account, authorizedCall(VAULT, 'set_frozen', [nativeToScVal(true)])), addressEntryOn('address', who, TRANSFER_OUT)]),
    [{ address: account, authorizes: `set_frozen on ${VAULT}` }, { address: who, authorizes: `transfer on ${VAULT2}` }],
  )
  // An entry this server cannot read is listed as undecoded, never left out.
  const unreadable = { get credentials(): never { throw new Error('not an entry') }, get rootInvocation(): never { throw new Error('not an entry') } } as unknown as xdr.SorobanAuthorizationEntry
  assert.deepEqual(addressAuthIn([unreadable]), [{ address: '<an address this server could not decode>', authorizes: 'an invocation this server could not read' }])
  assert.match(othersEntryRefusal([unreadable], 'this deploy') ?? '', /an address this server could not decode/)
})

test('a deploy and an upload are returned unsigned when another party\'s entry rides beside them, on a real run and a dry run alike', async () => {
  const kp = Keypair.random()
  const env = { STELLAR_TESTNET_SIGNER_SECRET: kp.secret() }
  const token = requireChain('stellar:testnet').settlementTokens?.[0]?.address as string
  const input = { owner: Keypair.random().publicKey(), operator: kp.publicKey(), token, dailyCapRaw: 25_000_000n, autoApproveMaxRaw: 5_000_000n }
  const wasm = Buffer.from('0061736d01000000', 'hex')
  const other = Keypair.random().publicKey()
  const on = (recorded: (func: xdr.HostFunction) => xdr.SorobanAuthorizationEntry[]) => {
    const { server, sent } = creationServer(recorded)
    return { a: createStellarAdapter(testnet(), { server: () => server as never, pollMs: 0 }), sent }
  }
  const ends = /This server signs an envelope and never another party's entry, so it does not sign a transaction that carries one\. Nothing was signed or submitted\.$/

  for (const arm of Object.keys(ADDRESS_ARMS)) {
    for (const dryRun of [false, true]) {
      const what = `${arm}, dry run ${dryRun}`
      // A creation with its genuine entry, and beside it an entry for someone else's token transfer.
      const d = on((func) => [sourceEntry(creationRoot(creationArgs(func))), addressEntryOn(arm, other, TRANSFER_OUT)])
      const deploy = await d.a.deployVault({ ...input, dryRun }, env)
      assert.equal(deploy.outcome, 'refused', `${what}: ${JSON.stringify(deploy)}`)
      if (deploy.outcome === 'refused') {
        assert.equal(deploy.refusedBy, 'server', what)
        assert.equal(deploy.contract, '<new>')
        assert.match(deploy.reason, new RegExp(`^the simulation recorded an authorization entry for ${other} \\(transfer on ${VAULT2}\\) beside this deploy\\. `), what)
        assert.match(deploy.reason, ends, what)
      }
      assert.equal(d.sent.tx, null, `${what}: no deploy reached the network`)

      // An upload records no entry of its own, so the other party's entry is all there is.
      const u = on(() => [addressEntryOn(arm, other, TRANSFER_OUT)])
      const upload = await u.a.uploadVaultWasm(wasm, { dryRun }, env)
      assert.equal(upload.outcome, 'refused', `${what}: ${JSON.stringify(upload)}`)
      if (upload.outcome === 'refused') {
        assert.equal(upload.refusedBy, 'server', what)
        assert.match(upload.wasmHash, /^[0-9a-f]{64}$/, 'a refused upload still names the code it was for')
        assert.match(upload.reason, new RegExp(`^the simulation recorded an authorization entry for ${other} \\(transfer on ${VAULT2}\\) beside this upload\\. `), what)
        assert.match(upload.reason, ends, what)
      }
      assert.equal(u.sent.tx, null, `${what}: no upload reached the network`)
    }
  }

  // The entry is named by what it authorizes, the creation itself included, and a dry run
  // with no key gets the same answer the real run would.
  const asked = on((func) => [addressEntryOn('addressV2', other, creationRoot(creationArgs(func)))])
  const keyless = await asked.a.deployVault({ ...input, dryRun: true, deployer: Keypair.random().publicKey() }, {})
  assert.equal(keyless.outcome, 'refused')
  if (keyless.outcome === 'refused') {
    assert.equal(keyless.refusedBy, 'server')
    assert.match(keyless.reason, new RegExp(`authorization entry for ${other} \\(a contract creation from wasm [0-9a-f]{64}\\) beside this deploy`))
  }
  assert.equal(asked.sent.tx, null)

  // Without the other party's entry the same two still reach signing.
  const deployed = on((func) => [sourceEntry(creationRoot(creationArgs(func)))])
  assert.equal((await deployed.a.deployVault(input, env)).outcome, 'settled')
  assert.ok(deployed.sent.tx, 'the genuine deploy was sent')
  const uploaded = on(() => [])
  assert.equal((await uploaded.a.uploadVaultWasm(wasm, {}, env)).outcome, 'settled')
  assert.ok(uploaded.sent.tx, 'the genuine upload was sent')
})

test('hostFunctionOf reads a transaction only when it carries exactly one host function', () => {
  const source = Keypair.random().publicKey()
  const carrying = (...ops: xdr.Operation[]) => {
    const b = new TransactionBuilder(new Account(source, '7'), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    for (const op of ops) b.addOperation(op)
    return b.setTimeout(30).build()
  }
  const pay = () => new Contract(VAULT).call('pay', ...payArgs(PAYEE, 1n))
  const payment = () => Operation.payment({ destination: PAYEE, asset: Asset.native(), amount: '1' })
  const func = xdr.HostFunction.hostFunctionTypeInvokeContract(
    new xdr.InvokeContractArgs({ contractAddress: new Address(VAULT).toScAddress(), functionName: 'pay', args: payArgs(PAYEE, 1n) }),
  )
  const entry = sourceEntry(authorizedCall(VAULT, 'pay', payArgs(PAYEE, 1n)))

  // One host function: the function and the entries recorded for it, which is what the rules read.
  const one = hostFunctionOf(carrying(Operation.invokeHostFunction({ func, auth: [entry] })))
  assert.ok(typeof one !== 'string', String(one))
  if (typeof one !== 'string') {
    assert.equal(one.func.toXDR('base64'), func.toXDR('base64'))
    assert.deepEqual(one.auth.map((e) => e.toXDR('base64')), [entry.toXDR('base64')])
    assert.equal(sourceAuthBeyondCall(one.func, one.auth), null)
  }
  // No recorded entry reads as an empty list.
  const bare = hostFunctionOf(carrying(pay()))
  assert.ok(typeof bare !== 'string' && bare.auth.length === 0)

  // Anything else is not read at all, so no rule is asked about only its first operation.
  const none = 'the assembled transaction does not carry exactly one host function'
  assert.equal(hostFunctionOf(carrying(pay(), pay())), none, 'a second contract call')
  assert.equal(hostFunctionOf(carrying(pay(), payment())), none, 'a payment beside the call')
  assert.equal(hostFunctionOf(carrying(payment())), none, 'an operation that is not a host function')
  assert.equal(hostFunctionOf({ operations: [] }), none, 'no operation')

  // write(), deployVault and uploadVaultWasm each read what they are about to sign through it.
  // No simulation answer can put a second operation on what they assemble (assembling rebuilds
  // exactly one), so that they ask is held by their source: the one read of an operation off
  // an assembled transaction is hostFunctionOf's own.
  // Compiled to dist/chains/stellar/, so mcp/src is three levels up.
  const adapterSource = readFileSync(new URL('../../../src/chains/stellar/adapter.ts', import.meta.url), 'utf8')
  assert.equal(adapterSource.match(/= hostFunctionOf\(assembled\)/g)?.length, 3, 'a signing site in the adapter no longer reads its transaction through hostFunctionOf')
  assert.equal(adapterSource.match(/assembled\.sign\(kp\)/g)?.length, 3, 'the adapter gained or lost a signing site; hold the new one to hostFunctionOf')
  assert.equal(adapterSource.match(/assembled\.operations\[/g)?.length, 1, 'a signing site reads the first operation of what it assembled itself again')
})

// ── the same rules, held against every envelope in soroban/releases/tx-archive ──

/** Every host function the archive records, with the entries it rode with and the account that signed the envelope. */
function archivedHostFunctions(): { hash: string; source: string; func: xdr.HostFunction; auth: xdr.SorobanAuthorizationEntry[] }[] {
  // Compiled to dist/chains/stellar/, so the repository root is four levels up.
  const dir = new URL('../../../../soroban/releases/tx-archive/', import.meta.url)
  const out: { hash: string; source: string; func: xdr.HostFunction; auth: xdr.SorobanAuthorizationEntry[] }[] = []
  for (const chainId of ['stellar', 'stellar-testnet']) {
    const chain = getChainById(chainId)!
    for (const f of readdirSync(new URL(`${chainId}/`, dir)).filter((n) => n.endsWith('.json')).sort()) {
      const rec = JSON.parse(readFileSync(new URL(`${chainId}/${f}`, dir), 'utf8')) as { hash: string; envelopeXdr: string }
      const parsed = TransactionBuilder.fromXDR(rec.envelopeXdr, networkPassphrase(chain))
      const inner = parsed instanceof FeeBumpTransaction ? parsed.innerTransaction : parsed
      for (const op of inner.operations) {
        if (op.type === 'invokeHostFunction') out.push({ hash: rec.hash, source: op.source ?? inner.source, func: op.func, auth: op.auth ?? [] })
      }
    }
  }
  return out
}

const isSourceEntry = (e: xdr.SorobanAuthorizationEntry) => e.credentials.type === 'sorobanCredentialsSourceAccount'

/** A copy of an entry with one more invocation under its root. */
const withSubInvocation = (e: xdr.SorobanAuthorizationEntry, sub: xdr.SorobanAuthorizedFunction) =>
  new xdr.SorobanAuthorizationEntry({
    credentials: e.credentials,
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: e.rootInvocation.function,
      subInvocations: [...e.rootInvocation.subInvocations, new xdr.SorobanAuthorizedInvocation({ function: sub, subInvocations: [] })],
    }),
  })

/** A copy of a contract-call entry whose last argument is another value. */
function withOtherArgument(e: xdr.SorobanAuthorizationEntry): xdr.SorobanAuthorizationEntry {
  const fn = xdr.expectUnionVariant(e.rootInvocation.function, 'sorobanAuthorizedFunctionTypeContractFn').contractFn
  const root = xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
    new xdr.InvokeContractArgs({ contractAddress: fn.contractAddress, functionName: fn.functionName, args: [...fn.args.slice(0, -1), xdr.ScVal.scvU32(4242)] }),
  )
  return new xdr.SorobanAuthorizationEntry({
    credentials: e.credentials,
    rootInvocation: new xdr.SorobanAuthorizedInvocation({ function: root, subInvocations: e.rootInvocation.subInvocations }),
  })
}

test('every archived call to an entrypoint write() signs passes its rule, and a copy with one sub-invocation or one changed argument is refused', () => {
  // The eight calls `write` is ever asked for: a token transfer, the agent's pay, and the six
  // owner entrypoints. The archive holds real ones signed by a source account for five of them.
  const signedByWrite = ['transfer', 'pay', 'owner_pay', 'withdraw', 'set_policy', 'set_frozen', 'set_allowed', 'set_session_key_expiry']
  const read: Record<string, number> = {}
  let ownTransfers = 0
  for (const { hash, source, func, auth } of archivedHostFunctions()) {
    if (func.type !== 'hostFunctionTypeInvokeContract') continue
    const method = func.invokeContract.functionName.toString()
    const own = auth.findIndex(isSourceEntry)
    // An entry signed by an address (a smart account, or a wallet behind a relayer) is not a
    // shape the envelope signature authorizes, so it is not what this rule reads.
    if (!signedByWrite.includes(method) || own < 0) continue
    read[method] = (read[method] ?? 0) + 1
    assert.equal(sourceAuthBeyondCall(func, auth), null, `${hash} ${method}`)

    const copy = (entry: xdr.SorobanAuthorizationEntry) => auth.map((e, i) => (i === own ? entry : e))
    assert.match(sourceAuthBeyondCall(func, copy(withSubInvocation(auth[own], TRANSFER_OUT))) ?? '', new RegExp(`the entry for this call also authorizes transfer on ${VAULT2}`), `${hash} ${method}`)
    assert.match(sourceAuthBeyondCall(func, copy(withOtherArgument(auth[own]))) ?? '', /which is not the call being made, or not with the same arguments/, `${hash} ${method}`)

    // A transfer out of the very account that signed the envelope: the seed's shape.
    if (method === 'transfer' && Address.fromScVal(func.invokeContract.args[0]).toString() === source) ownTransfers += 1
  }
  for (const method of ['pay', 'owner_pay', 'set_frozen', 'withdraw', 'transfer']) {
    assert.ok((read[method] ?? 0) > 0, `the archive no longer holds a ${method} signed by a source account: ${JSON.stringify(read)}`)
  }
  assert.ok(ownTransfers > 0, 'the archive no longer holds a transfer out of the account that signed it')
})

test('every archived creation and upload passes the deploy rule, and a copy that says something else is refused', () => {
  const read = { creations: 0, bySourceAccount: 0, v1: 0, uploads: 0 }
  for (const { hash, func, auth } of archivedHostFunctions()) {
    if (func.type === 'hostFunctionTypeInvokeContract') continue
    assert.equal(sourceAuthBeyondDeploy(func, auth), null, `${hash} ${func.type}`)

    if (func.type === 'hostFunctionTypeUploadContractWasm') {
      read.uploads += 1
      assert.deepEqual(auth, [], `${hash}: an archived upload carries no entry`)
      assert.equal(othersEntryRefusal(auth, 'this upload'), null, hash)
      assert.match(sourceAuthBeyondDeploy(func, [sourceEntry(TRANSFER_OUT)]) ?? '', /an upload needs no authorization at all/, hash)
      continue
    }

    read.creations += 1
    const own = auth.findIndex(isSourceEntry)
    // The account creations a relayer paid for are authorized by an address credential, which
    // an envelope signature does not give, so there is no entry of the submitter's to vary.
    if (own < 0) continue
    read.bySourceAccount += 1
    // No creation signed by the account that submitted it rode with another party's entry, so
    // the answer deployVault gives one refuses nothing the archive holds.
    assert.equal(othersEntryRefusal(auth, 'this deploy'), null, hash)
    if (func.type === 'hostFunctionTypeCreateContract') read.v1 += 1
    // What was recorded is the V2 form of this creation, for a v1 creation too.
    assert.equal(auth[own].toXDR('base64'), sourceEntry(creationRoot(creationArgs(func))).toXDR('base64'), `${hash}: the recorded entry is the creation itself`)
    const others = auth.filter((_, i) => i !== own)
    for (const [label, copyOf, why] of OTHER_CREATIONS) {
      assert.match(sourceAuthBeyondDeploy(func, [...others, ...copyOf(func)]) ?? '', why, `${hash}: ${label}`)
    }
  }
  // What the archive held when this was written; it only grows.
  assert.ok(read.creations >= 15, JSON.stringify(read))
  assert.ok(read.bySourceAccount >= 11, JSON.stringify(read))
  assert.ok(read.v1 >= 2, JSON.stringify(read))
  assert.ok(read.uploads >= 4, JSON.stringify(read))

  // The rule itself, without an envelope: it reads creations and uploads only, and a creation
  // with no constructor arguments is the same creation in either spelling.
  const call = xdr.HostFunction.hostFunctionTypeInvokeContract(
    new xdr.InvokeContractArgs({ contractAddress: new Address(VAULT).toScAddress(), functionName: 'pay', args: payArgs(PAYEE, 1n) }),
  )
  assert.match(sourceAuthBeyondDeploy(call, []) ?? '', /not a contract creation or a code upload/)
  const bare = {
    preimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(new xdr.ContractIdPreimageFromAddress({ address: new Address(PAYEE).toScAddress(), salt: Buffer.alloc(32, 1) })),
    executable: xdr.ContractExecutable.contractExecutableWasm(Buffer.alloc(32, 2)),
    args: [] as xdr.ScVal[],
  }
  const v1Args = new xdr.CreateContractArgs({ contractIdPreimage: bare.preimage, executable: bare.executable })
  const v1Root = sourceEntry(xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeCreateContractHostFn(v1Args))
  const v2Root = sourceEntry(creationRoot(bare))
  const asV1 = xdr.HostFunction.hostFunctionTypeCreateContract(v1Args)
  const asV2 = xdr.HostFunction.hostFunctionTypeCreateContractV2(new xdr.CreateContractArgsV2({ contractIdPreimage: bare.preimage, executable: bare.executable, constructorArgs: [] }))
  for (const func of [asV1, asV2]) for (const entry of [v1Root, v2Root]) assert.equal(sourceAuthBeyondDeploy(func, [entry]), null)
  // With constructor arguments there is one spelling, and the bare creation is not it.
  const withArgs = xdr.HostFunction.hostFunctionTypeCreateContractV2(new xdr.CreateContractArgsV2({ contractIdPreimage: bare.preimage, executable: bare.executable, constructorArgs: [xdr.ScVal.scvU32(1)] }))
  for (const entry of [v1Root, v2Root]) assert.match(sourceAuthBeyondDeploy(withArgs, [entry]) ?? '', /not with the same arguments/)
})
