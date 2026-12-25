import { test } from 'node:test'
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
  Operation,
  SorobanDataBuilder,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  xdr,
  type Transaction,
} from '@stellar/stellar-sdk'
import {
  forwarderHookData,
  evmAddressToBytes32,
  contractStrkeyToBytes32,
  usdcUnits6,
  units7From6,
  cctpSide,
  maxFeeFor,
  irisHost,
  irisTxHash,
  bridgeEvmToStellar,
  bridgeStellarToEvm,
  bridgeCctp,
  cctpStellarStatus,
  bridgeExecuteGate,
  bridgeSigningRefusal,
  evmBridgeKey,
  ZERO_BYTES32,
  type BridgeResult,
  type CctpDeps,
  type CctpSide,
  type IrisMessage,
} from '../cctp-stellar.js'
import { CHAINS, getChainById, type ChainDescriptor } from '../chains/index.js'
import { networkPassphrase } from '../chains/stellar/client.js'
import { FORMER_OPERATING_WALLET, RETIRED_COMPROMISED, type RetiredAddress } from '../chains/retired.js'
import { privateKeyToAccount } from 'viem/accounts'
import { handleCctpRoutes } from '../http/cctp-routes.js'
import type { RouteCtx } from '../http/shared.js'

/**
 * The CCTP Stellar path, dry. Two things it must never get wrong, because Circle's
 * reference says the funds are then gone: a Stellar recipient goes in the hook data with
 * the forwarder in BOTH address slots, and the hook bytes are laid out exactly as Circle's
 * builder writes them. Everything else is prepared-or-executed discipline and the
 * registry declarations being what Circle's pages say.
 */

const arc = getChainById('arc')!
const stellarTestnet = getChainById('stellar-testnet')!
const EVM_KEY = '0x' + '11'.repeat(32)
const EVM_ADDR = '0x2222222222222222222222222222222222222222'
const G = Keypair.random().publicKey()
const SEED = Keypair.random().secret()
const BURN_TX = '0x' + 'ab'.repeat(32)
const MESSAGE = '0x' + 'cd'.repeat(80)
const ATTESTATION = '0x' + 'ef'.repeat(65)

test('the forwarder hook data is laid out exactly as Circle\'s builder writes it', () => {
  const hex = forwarderHookData(G)
  const buf = Buffer.from(hex.slice(2), 'hex')
  assert.equal(buf.length, 32 + 56)
  assert.ok(buf.subarray(0, 24).every((b) => b === 0), 'magic bytes are zero')
  assert.equal(buf.readUInt32BE(24), 0, 'version 0')
  assert.equal(buf.readUInt32BE(28), 56, 'length of a G... StrKey')
  assert.equal(buf.subarray(32).toString('utf8'), G)
  assert.throws(() => forwarderHookData('GNOTAKEY'), /forward recipient/)
  assert.throws(() => forwarderHookData(EVM_ADDR), /forward recipient/)
})

test('address payloads: an EVM address is left-padded, a Stellar contract is its raw 32 bytes', async () => {
  assert.equal(evmAddressToBytes32(EVM_ADDR), '0x' + '0'.repeat(24) + '2222222222222222222222222222222222222222')
  assert.throws(() => evmAddressToBytes32(G))
  const forwarder = stellarTestnet.contracts.cctp!.forwarder!
  const got = await contractStrkeyToBytes32(forwarder)
  assert.equal(got, '0x' + Buffer.from(StrKey.decodeContract(forwarder)).toString('hex'))
  assert.equal(got.length, 66)
  await assert.rejects(contractStrkeyToBytes32(G))
})

test('six-decimal message units and seven-decimal Stellar subunits never meet through a float', () => {
  assert.equal(usdcUnits6(0.2), 200000n)
  assert.equal(usdcUnits6(0.001), 1000n)
  assert.equal(units7From6(200000n), 2000000n)
  assert.equal(units7From6(123456n), 1234560n)
})

test('maxFee is Circle\'s basis points of the amount with a tenth of headroom, and zero when the tier is zero', () => {
  assert.equal(maxFeeFor(1_000_000n, [{ finalityThreshold: 1000, minimumFee: 0 }, { finalityThreshold: 2000, minimumFee: 0 }], 2000), 0n)
  // 15 bps of 1 USDC = 1500 units, plus a tenth and one.
  assert.equal(maxFeeFor(1_000_000n, [{ finalityThreshold: 1000, minimumFee: 15 }, { finalityThreshold: 2000, minimumFee: 0 }], 1000), 1651n)
  assert.equal(maxFeeFor(1_000_000n, [], 2000), 0n)
})

test('Iris: one host per environment, and only hex hashes are lowercased', () => {
  assert.equal(irisHost(true), 'https://iris-api-sandbox.circle.com')
  assert.equal(irisHost(false), 'https://iris-api.circle.com')
  assert.equal(irisTxHash('0xABCD'), '0xabcd')
  assert.equal(irisTxHash('5Kbase58SignatureCase'), '5Kbase58SignatureCase')
})

test('a side needs a domain, Circle-verified contracts and USDC; the registry says which chains have them', () => {
  const a = cctpSide('arc')
  assert.ok(!('error' in a))
  assert.equal(a.domain, 26)
  assert.equal(a.usdcDecimals, 6)
  const s = cctpSide('stellar-testnet')
  assert.ok(!('error' in s))
  assert.equal(s.domain, 27)
  assert.equal(s.usdcDecimals, 7)
  assert.match(s.usdc, /^C/)
  assert.ok(s.contracts.forwarder)
  const rh = cctpSide('rhchain')
  assert.ok('error' in rh)
  assert.match(rh.error, /no CCTP domain|no CCTP contracts/)
  assert.ok('error' in cctpSide('nope'))
  assert.ok('error' in cctpSide('algorand'))
})

test('every registry CCTP declaration is Circle\'s: one EVM address set per environment, C... ids and a forwarder on Stellar, domains and citations present', () => {
  const declared = CHAINS.filter((c) => c.contracts.cctp)
  for (const id of ['arc', 'base', 'arbitrum', 'stellar', 'stellar-testnet']) assert.ok(declared.some((c) => c.id === id), `${id} declares CCTP`)
  const evmMain = declared.filter((c) => c.ecosystem === 'evm' && !c.testnet)
  const evmTest = declared.filter((c) => c.ecosystem === 'evm' && c.testnet)
  for (const group of [evmMain, evmTest]) {
    const tm = new Set(group.map((c) => c.contracts.cctp!.tokenMessenger.toLowerCase()))
    const mt = new Set(group.map((c) => c.contracts.cctp!.messageTransmitter.toLowerCase()))
    assert.equal(tm.size, 1, 'Circle deploys one TokenMessengerV2 address per environment')
    assert.equal(mt.size, 1, 'Circle deploys one MessageTransmitterV2 address per environment')
  }
  for (const c of declared) {
    assert.notEqual(c.cctpDomain, null, `${c.id}: a CCTP domain`)
    assert.match(c.contracts.cctp!.verified, /developers\.circle\.com\/cctp/, `${c.id}: cites Circle's page`)
    if (c.ecosystem === 'stellar') {
      for (const k of ['tokenMessenger', 'messageTransmitter', 'forwarder'] as const) assert.ok(StrKey.isValidContract(c.contracts.cctp![k] as string), `${c.id}: ${k} is a C... id`)
      assert.equal(c.cctpDomain, 27)
    } else {
      assert.match(c.contracts.cctp!.tokenMessenger, /^0x[0-9a-fA-F]{40}$/)
      assert.equal(c.contracts.cctp!.forwarder, undefined, `${c.id}: a forwarder is a Stellar thing`)
    }
  }
  assert.equal(getChainById('arbitrum')!.cctpDomain, 3)
  assert.equal(getChainById('base')!.cctpDomain, 6)
})

// ── dry flows ─────────────────────────────────────────────────────────────────────

/** Every call the fakes were asked to make: the two that sign, and each Iris request and wait. */
type Log = {
  evmWrites: { functionName: string; args: unknown[]; to: string }[]
  stellarInvokes: { contract: string; method: string; args: unknown[] }[]
  /** Message lookups (GET /v2/messages). */
  irisCalls: number
  /** Fee lookups (GET /v2/burn/USDC/fees). */
  irisFeeCalls: number
  sleeps: number
}

function fakes(
  over: {
    allowance?: bigint
    balance?: bigint
    /** What each message lookup answers, in order; the last repeats. Null is Iris holding nothing for the hash. */
    iris?: (IrisMessage | null)[]
    /** Every message lookup throws this instead of answering. */
    irisError?: string
    env?: NodeJS.ProcessEnv
    stellarStatus?: 'success' | 'failed'
  } = {},
): { deps: CctpDeps; log: Log } {
  const log: Log = { evmWrites: [], stellarInvokes: [], irisCalls: 0, irisFeeCalls: 0, sleeps: 0 }
  const irisSeq = over.iris ?? [{ status: 'complete', message: MESSAGE, attestation: ATTESTATION, eventNonce: '0x01' }]
  const deps: CctpDeps = {
    env: over.env ?? ({ CCTP_EVM_SIGNER_KEY: EVM_KEY, CCTP_STELLAR_TESTNET_SECRET: SEED } as NodeJS.ProcessEnv),
    sleep: async () => { log.sleeps += 1 },
    now: (() => { let t = 0; return () => (t += 1000) })(),
    irisMaxWaitMs: 10_000,
    irisPollMs: 1,
    evm: {
      allowance: async () => over.allowance ?? 0n,
      balance: async () => over.balance ?? 10_000_000n,
      signerAddress: async () => EVM_ADDR,
      write: async (_s, _k, call) => { log.evmWrites.push({ functionName: call.functionName, args: call.args, to: call.to }); return { txHash: BURN_TX, status: 'success', blockNumber: '1' } },
    },
    stellar: {
      currentLedger: async () => 1000,
      balance: async () => over.balance ?? 10_000_000n,
      publicKey: (s) => Keypair.fromSecret(s).publicKey(),
      invoke: async (_s, _k, call) => { log.stellarInvokes.push(call); return { txHash: 'f'.repeat(64), status: over.stellarStatus ?? 'success', ledger: 5 } },
    },
    iris: {
      fees: async () => { log.irisFeeCalls += 1; return [{ finalityThreshold: 1000, minimumFee: 0 }, { finalityThreshold: 2000, minimumFee: 0 }] },
      message: async () => {
        const m = irisSeq[Math.min(log.irisCalls, irisSeq.length - 1)]
        log.irisCalls += 1
        if (over.irisError) throw new Error(over.irisError)
        return m
      },
    },
  }
  return { deps, log }
}

test('EVM -> Stellar without execute is fully prepared: forwarder in both slots, recipient in the hook, nothing sent', async () => {
  const { deps, log } = fakes()
  const r = await bridgeEvmToStellar({ from: 'arc', to: 'stellar-testnet', amountUsd: 0.2, recipient: G }, deps)
  assert.ok(!('error' in r))
  assert.equal(r.executed, false)
  assert.equal(r.amountUnits6, '200000')
  assert.equal(r.steps.length, 4)
  assert.ok(r.steps.every((s) => s.state === 'prepared'))
  const burn = r.steps[1]
  assert.equal(burn.function, 'depositForBurnWithHook')
  const forwarder32 = await contractStrkeyToBytes32(stellarTestnet.contracts.cctp!.forwarder!)
  assert.equal(burn.args![2], forwarder32, 'mintRecipient is the forwarder')
  assert.equal(burn.args![4], forwarder32, 'destinationCaller is the forwarder')
  assert.equal(burn.args![1], 27)
  assert.equal(burn.args![7], forwarderHookData(G))
  assert.equal(log.evmWrites.length, 0)
  assert.equal(log.stellarInvokes.length, 0)
})

test('the recipient defaults to the Stellar bridging signer, and is refused when neither exists', async () => {
  const { deps } = fakes()
  const r = await bridgeEvmToStellar({ from: 'arc', to: 'stellar-testnet', amountUsd: 0.2 }, deps)
  assert.ok(!('error' in r))
  assert.equal(r.recipient, Keypair.fromSecret(SEED).publicKey())
  const none = await bridgeEvmToStellar({ from: 'arc', to: 'stellar-testnet', amountUsd: 0.2 }, { ...deps, env: {} as NodeJS.ProcessEnv })
  assert.ok('error' in none)
  assert.match(none.error, /recipient/)
})

test('mainnet is refused without the opt-in, a testnet-mainnet mix always, and the cap always', async () => {
  const { deps } = fakes()
  const main = await bridgeEvmToStellar({ from: 'base', to: 'stellar', amountUsd: 1, recipient: G, execute: true }, deps)
  assert.ok('error' in main)
  assert.match(main.error, /CCTP_STELLAR_ALLOW_MAINNET/)
  const dry = await bridgeEvmToStellar({ from: 'base', to: 'stellar', amountUsd: 1, recipient: G }, deps)
  assert.ok(!('error' in dry), 'a dry mainnet run is allowed: it broadcasts nothing')
  const mix = await bridgeEvmToStellar({ from: 'arc', to: 'stellar', amountUsd: 1, recipient: G }, deps)
  assert.ok('error' in mix)
  const big = await bridgeEvmToStellar({ from: 'arc', to: 'stellar-testnet', amountUsd: 50, recipient: G }, deps)
  assert.ok('error' in big)
  assert.match(big.error, /cap/)
})

test('EVM -> Stellar executed: allowance reused, burn confirmed, Iris polled to complete, mint_and_forward submitted once', async () => {
  const { deps, log } = fakes({ allowance: 10_000_000n, iris: [{ status: 'pending_confirmations' }, { status: 'complete', message: MESSAGE, attestation: ATTESTATION, eventNonce: '0x07' }] })
  const r = await bridgeEvmToStellar({ from: 'arc', to: 'stellar-testnet', amountUsd: 0.2, recipient: G, execute: true }, deps)
  assert.ok(!('error' in r))
  assert.equal(r.executed, true)
  assert.equal(r.reason, undefined)
  assert.equal(r.steps[0].state, 'skipped')
  assert.equal(r.steps[1].state, 'confirmed')
  assert.equal(r.steps[1].txHash, BURN_TX)
  assert.match(r.steps[1].explorerUrl!, new RegExp(`^${arc.explorer}/tx/`))
  assert.equal(r.steps[2].state, 'confirmed')
  assert.equal(r.steps[3].state, 'confirmed')
  assert.equal(r.steps[3].contract, stellarTestnet.contracts.cctp!.forwarder)
  assert.equal(log.evmWrites.length, 1)
  assert.equal(log.evmWrites[0].functionName, 'depositForBurnWithHook')
  assert.equal(log.stellarInvokes.length, 1)
  assert.equal(log.stellarInvokes[0].method, 'mint_and_forward')
  assert.equal(log.irisCalls, 2)
  assert.deepEqual(r.attested, { message: MESSAGE, attestation: ATTESTATION, eventNonce: '0x07' })
})

test('EVM -> Stellar executed without a Stellar signer stops after attestation with the mint prepared and the payload attached', async () => {
  const { deps, log } = fakes({ env: { CCTP_EVM_SIGNER_KEY: EVM_KEY } as NodeJS.ProcessEnv })
  const r = await bridgeEvmToStellar({ from: 'arc', to: 'stellar-testnet', amountUsd: 0.2, recipient: G, execute: true }, deps)
  assert.ok(!('error' in r))
  assert.equal(r.executed, true)
  assert.equal(r.steps[3].state, 'prepared')
  assert.deepEqual(r.steps[3].args, [MESSAGE, ATTESTATION])
  assert.match(r.reason ?? '', /prepared, not submitted/)
  assert.equal(log.stellarInvokes.length, 0)
})

test('an insufficient balance and a burn that reverts both stop before anything else, and say so', async () => {
  const poor = await bridgeEvmToStellar({ from: 'arc', to: 'stellar-testnet', amountUsd: 0.2, recipient: G, execute: true }, fakes({ balance: 1n }).deps)
  assert.ok(!('error' in poor))
  assert.equal(poor.executed, false)
  assert.match(poor.reason ?? '', /holds 1 USDC units/)
  const { deps, log } = fakes({ allowance: 10_000_000n })
  deps.evm!.write = async (_s, _k, call) => { log.evmWrites.push({ functionName: call.functionName, args: call.args, to: call.to }); return { txHash: BURN_TX, status: 'reverted' } }
  const rev = await bridgeEvmToStellar({ from: 'arc', to: 'stellar-testnet', amountUsd: 0.2, recipient: G, execute: true }, deps)
  assert.ok(!('error' in rev))
  assert.equal(rev.executed, false)
  assert.match(rev.reason ?? '', /burn reverted/)
  assert.equal(log.irisCalls, 0)
})

test('Iris not completing inside the window leaves the leg pending with the burn hash to resume from', async () => {
  const { deps } = fakes({ allowance: 10_000_000n, iris: [{ status: 'pending_confirmations', delayReason: 'insufficient_fee' }] })
  const r = await bridgeEvmToStellar({ from: 'arc', to: 'stellar-testnet', amountUsd: 0.2, recipient: G, execute: true }, deps)
  assert.ok(!('error' in r))
  assert.equal(r.executed, true)
  const iris = r.steps.find((s) => s.name === 'Iris attestation')!
  assert.equal(iris.state, 'pending')
  assert.equal(iris.detail?.burnTx, BURN_TX)
  assert.equal(iris.detail?.delayReason, 'insufficient_fee')
  assert.match(r.reason ?? '', /resumeBurnTx/)
  // Resuming skips the burn and goes straight to Iris.
  const { deps: d2, log } = fakes({ allowance: 10_000_000n })
  const resumed = await bridgeEvmToStellar({ from: 'arc', to: 'stellar-testnet', amountUsd: 0.2, recipient: G, execute: true, resumeBurnTx: BURN_TX }, d2)
  assert.ok(!('error' in resumed))
  assert.equal(log.evmWrites.length, 0)
  assert.equal(resumed.steps[0].reason, 'resumed from an earlier burn')
  assert.equal(resumed.steps[2].state, 'confirmed')
})

test('Stellar -> EVM executed: SAC approve with a short expiry, deposit_for_burn in seven-decimal subunits to the padded recipient, receiveMessage on the transmitter', async () => {
  const { deps, log } = fakes()
  const r = await bridgeStellarToEvm({ from: 'stellar-testnet', to: 'arc', amountUsd: 0.15, execute: true }, deps)
  assert.ok(!('error' in r), JSON.stringify(r))
  assert.equal(r.executed, true)
  assert.equal(r.reason, undefined)
  assert.equal(r.recipient, EVM_ADDR, 'defaults to the EVM signer')
  assert.equal(log.stellarInvokes.length, 2)
  assert.equal(log.stellarInvokes[0].method, 'approve')
  assert.equal(log.stellarInvokes[0].contract, cctpSide('stellar-testnet') && (cctpSide('stellar-testnet') as { usdc: string }).usdc)
  assert.equal(log.stellarInvokes[1].method, 'deposit_for_burn')
  assert.equal(log.stellarInvokes[1].contract, stellarTestnet.contracts.cctp!.tokenMessenger)
  const burn = r.steps.find((s) => s.name === 'deposit_for_burn')!
  assert.equal(burn.args![1], '1500000', 'seven-decimal subunits')
  assert.equal(burn.args![2], 26)
  assert.equal(burn.args![3], evmAddressToBytes32(EVM_ADDR))
  assert.equal(burn.args![5], ZERO_BYTES32, 'permissionless mint')
  assert.equal(burn.args![7], 2000)
  assert.equal((r.steps.find((s) => s.name.includes('approve'))!.detail as { expiryLedger: number }).expiryLedger, 1100)
  assert.equal(log.evmWrites.length, 1)
  assert.equal(log.evmWrites[0].functionName, 'receiveMessage')
  assert.equal(log.evmWrites[0].to, arc.contracts.cctp!.messageTransmitter)
  assert.deepEqual(log.evmWrites[0].args, [MESSAGE, ATTESTATION])
  assert.equal(r.steps[r.steps.length - 1].state, 'confirmed')
})

test('Stellar -> EVM never mints to a retired address: refused before any Iris, Stellar or EVM call, passed in or not', async () => {
  for (const r of RETIRED_COMPROMISED) {
    for (const spelled of [r.checksum, r.address]) {
      const { deps, log } = fakes()
      const out = await bridgeStellarToEvm({ from: 'stellar-testnet', to: 'arc', amountUsd: 0.15, recipient: spelled, execute: true }, deps)
      assert.ok('error' in out, JSON.stringify(out))
      assert.equal(out.error, `recipient is ${r.label}, which A-Identity retired on ${r.retiredOn}: nothing is minted to it`)
      assert.deepEqual([log.irisCalls, log.stellarInvokes.length, log.evmWrites.length], [0, 0, 0])
    }
  }
})

test('a bridging key whose address is retired reads as unset: no signer, no default recipient', (t) => {
  t.mock.method(console, 'error', () => {})
  // No test holds a retired key, so a test key stands in for one through the lookup evmBridgeKey takes.
  const standIn = privateKeyToAccount(EVM_KEY as `0x${string}`).address
  const lookup = (a: string): RetiredAddress | null => (a.toLowerCase() === standIn.toLowerCase() ? FORMER_OPERATING_WALLET : null)
  const env = { CCTP_EVM_SIGNER_KEY: EVM_KEY } as NodeJS.ProcessEnv
  assert.equal(evmBridgeKey(env, lookup), undefined, 'a retired key signs nothing and defaults nothing')
  assert.equal(evmBridgeKey(env), EVM_KEY, 'a key that is not retired is still the bridging key')
  assert.equal(evmBridgeKey({ CCTP_EVM_SIGNER_KEY: `  ${EVM_KEY}\n` } as NodeJS.ProcessEnv), EVM_KEY, 'trimmed as before')
  assert.equal(evmBridgeKey({} as NodeJS.ProcessEnv), undefined)
})

test('Stellar -> EVM: a refused approve stops the leg; no burn, no Iris', async () => {
  const { deps, log } = fakes({ stellarStatus: 'failed' })
  const r = await bridgeStellarToEvm({ from: 'stellar-testnet', to: 'arc', amountUsd: 0.15, execute: true }, deps)
  assert.ok(!('error' in r))
  assert.equal(r.executed, false)
  assert.match(r.reason ?? '', /approve failed/)
  assert.equal(log.stellarInvokes.length, 1)
  assert.equal(log.irisCalls, 0)
})

test('bridgeCctp routes by the source ecosystem, and both directions refuse a wrong pairing', async () => {
  const { deps } = fakes()
  const a = await bridgeCctp({ from: 'stellar-testnet', to: 'arc', amountUsd: 0.1 }, deps)
  assert.ok(!('error' in a) && a.direction === 'stellar-to-evm')
  const b = await bridgeCctp({ from: 'arc', to: 'stellar-testnet', amountUsd: 0.1, recipient: G }, deps)
  assert.ok(!('error' in b) && b.direction === 'evm-to-stellar')
  assert.ok('error' in (await bridgeEvmToStellar({ from: 'stellar-testnet', to: 'arc', amountUsd: 0.1 }, deps)))
  assert.ok('error' in (await bridgeStellarToEvm({ from: 'arc', to: 'stellar-testnet', amountUsd: 0.1 }, deps)))
  assert.ok('error' in (await bridgeCctp({ from: 'nope', to: 'arc', amountUsd: 0.1 }, deps)))
})

test('the status names every CCTP side, its Circle contracts, and whether a signer is present, without leaking one', () => {
  const s = cctpStellarStatus({} as NodeJS.ProcessEnv)
  assert.equal(s.mainnetAllowed, false)
  assert.equal(s.maxUsd, 5)
  for (const id of ['arc', 'base', 'arbitrum', 'stellar', 'stellar-testnet']) assert.ok(s.sides.some((x) => x.chain === id), id)
  assert.ok(s.sides.every((x) => x.signer.configured === false))
  const withKeys = cctpStellarStatus({ CCTP_EVM_SIGNER_KEY: EVM_KEY, CCTP_STELLAR_TESTNET_SECRET: SEED } as NodeJS.ProcessEnv)
  const st = withKeys.sides.find((x) => x.chain === 'stellar-testnet')!
  assert.equal(st.signer.configured, true)
  assert.equal(st.signer.address, Keypair.fromSecret(SEED).publicKey())
  assert.equal(JSON.stringify(withKeys).includes(SEED), false)
  assert.equal(JSON.stringify(withKeys).includes(EVM_KEY.slice(2)), false)
  const arcSide = withKeys.sides.find((x) => x.chain === 'arc')!
  assert.equal(arcSide.signer.from, 'CCTP_EVM_SIGNER_KEY')
  assert.equal(arcSide.signer.configured, true)
  // The chain's own signer is not a bridging key, so it never shows up as one.
  const chainKeyOnly = cctpStellarStatus({ ARC_SIGNER_KEY: EVM_KEY } as NodeJS.ProcessEnv)
  assert.equal(chainKeyOnly.sides.find((x) => x.chain === 'arc')!.signer.configured, false)
})

test('the chain\'s own signer never bridges: without CCTP_EVM_SIGNER_KEY every EVM step stays prepared, both ways', async () => {
  // The hole this closes: with no dedicated key on the host, the EVM side fell back to the
  // chain signer, so an executed bridge burned USDC from ARC_SIGNER_KEY.
  const onlyChainKey = { ARC_SIGNER_KEY: EVM_KEY, CCTP_STELLAR_TESTNET_SECRET: SEED } as NodeJS.ProcessEnv
  const out = fakes({ env: onlyChainKey })
  const toStellar = await bridgeEvmToStellar({ from: 'arc', to: 'stellar-testnet', amountUsd: 0.2, recipient: G, execute: true }, out.deps)
  assert.ok(!('error' in toStellar))
  assert.equal(toStellar.executed, false)
  assert.match(toStellar.reason ?? '', /CCTP_EVM_SIGNER_KEY is not set/)
  assert.equal(out.log.evmWrites.length, 0)

  const back = fakes({ env: onlyChainKey })
  const toEvm = await bridgeStellarToEvm({ from: 'stellar-testnet', to: 'arc', amountUsd: 0.15, recipient: EVM_ADDR, execute: true }, back.deps)
  assert.ok(!('error' in toEvm))
  const mint = toEvm.steps[toEvm.steps.length - 1]
  assert.equal(mint.state, 'prepared')
  assert.match(mint.reason ?? '', /CCTP_EVM_SIGNER_KEY is not set/)
  assert.equal(back.log.evmWrites.length, 0)
})

test('only an operator named in CCTP_BRIDGE_OPERATORS may make the server execute a bridge', () => {
  const evm = '0x' + 'AbCd'.repeat(10)
  const g = Keypair.random().publicKey()
  // Unset means nobody, the safe default for a route that spends a server key.
  assert.equal(bridgeExecuteGate(g, {} as NodeJS.ProcessEnv).ok, false)
  const env = { CCTP_BRIDGE_OPERATORS: ` ${evm}, ${g} ,Ops@Example.test` } as NodeJS.ProcessEnv
  assert.equal(bridgeExecuteGate(undefined, env).ok, false)
  assert.equal(bridgeExecuteGate(Keypair.random().publicKey(), env).ok, false)
  // Sessions store an EVM address and an email lowercased, so both match however they were listed.
  assert.equal(bridgeExecuteGate(evm.toLowerCase(), env).ok, true)
  assert.equal(bridgeExecuteGate('ops@example.test', env).ok, true)
  // A StrKey is case-significant base32: exact, or nothing.
  assert.equal(bridgeExecuteGate(g, env).ok, true)
  assert.equal(bridgeExecuteGate(g.toLowerCase(), env).ok, false)
})

test('the bridge route refuses to EXECUTE for a verified caller who is not an operator, before any work', async () => {
  const saved = process.env.CCTP_BRIDGE_OPERATORS
  delete process.env.CCTP_BRIDGE_OPERATORS
  try {
    const out: { status?: number; body?: Record<string, unknown> } = {}
    const res = {
      setHeader: () => undefined,
      writeHead(status: number) {
        out.status = status
        return this
      },
      end: (payload?: string) => {
        if (payload) out.body = JSON.parse(payload) as Record<string, unknown>
      },
    } as never
    const body = { from: 'arc', to: 'stellar-testnet', amountUsd: 0.2, recipient: G, execute: true }
    const req = {
      method: 'POST',
      headers: {},
      on(event: string, cb: (arg?: unknown) => void) {
        if (event === 'data') cb(Buffer.from(JSON.stringify(body)))
        if (event === 'end') cb()
        return this
      },
    } as never
    const stranger = Keypair.random().publicKey()
    const ctx: RouteCtx = {
      req,
      res,
      url: new URL('http://localhost/api/cctp/stellar/bridge'),
      caller: { subject: stranger, method: 'wallet' } as never,
      callerId: stranger,
    }
    assert.equal(await handleCctpRoutes(ctx), true)
    assert.equal(out.status, 403)
    assert.match(String(out.body?.error), /CCTP_BRIDGE_OPERATORS/)
    assert.match(String(out.body?.error), /without execute/)
  } finally {
    if (saved !== undefined) process.env.CCTP_BRIDGE_OPERATORS = saved
  }
})

// -- a request without execute signs nothing ---------------------------------------

/** Both bridging keys, on both networks, so a missing key is never what stops a call. */
const ALL_KEYS = { CCTP_EVM_SIGNER_KEY: EVM_KEY, CCTP_STELLAR_TESTNET_SECRET: SEED, CCTP_STELLAR_PUBNET_SECRET: SEED } as NodeJS.ProcessEnv
/** A Stellar transaction hash, as a burn on that side is named. */
const STELLAR_BURN_TX = '9a'.repeat(32)

type Resume = {
  label: string
  burnTx: string
  run: (extra: { execute?: unknown }, deps: CctpDeps) => Promise<BridgeResult | { error: string }>
  /** The step names this direction's burn and mint carry, and the contract the mint is on. */
  burn: string
  mint: string
  mintContract: string
  /** Why anyone may submit the prepared mint. */
  open: RegExp
}

/** Each direction resumed from a burn that already happened, with both keys set. */
const RESUMES: Resume[] = [
  {
    label: 'EVM -> Stellar',
    burnTx: BURN_TX,
    run: (extra, deps) => bridgeEvmToStellar({ from: 'arc', to: 'stellar-testnet', amountUsd: 0.2, recipient: G, resumeBurnTx: BURN_TX, ...(extra as { execute?: boolean }) }, deps),
    burn: 'depositForBurnWithHook',
    mint: 'mint_and_forward on CctpForwarder',
    mintContract: stellarTestnet.contracts.cctp!.forwarder!,
    open: /; mint_and_forward is permissionless, so anyone may submit this call$/,
  },
  {
    label: 'Stellar -> EVM',
    burnTx: STELLAR_BURN_TX,
    run: (extra, deps) => bridgeStellarToEvm({ from: 'stellar-testnet', to: 'arc', amountUsd: 0.15, recipient: EVM_ADDR, resumeBurnTx: STELLAR_BURN_TX, ...(extra as { execute?: boolean }) }, deps),
    burn: 'deposit_for_burn',
    mint: 'receiveMessage on MessageTransmitterV2',
    mintContract: arc.contracts.cctp!.messageTransmitter,
    open: /; a burn this bridge makes leaves destinationCaller zero, so anyone may submit this$/,
  },
]

/** Anything but `execute: true`: absent, false, and two values a looser reading would take as yes. */
const NOT_EXECUTE: unknown[] = [undefined, false, 'true', 1]

const statesOf = (r: BridgeResult) => r.steps.map((s) => [s.name, s.state])
const signedAndWaited = (log: Log) => ({ evmWrites: log.evmWrites.length, stellarInvokes: log.stellarInvokes.length, irisLookups: log.irisCalls, sleeps: log.sleeps })
const ONE_LOOKUP_NOTHING_SIGNED = { evmWrites: 0, stellarInvokes: 0, irisLookups: 1, sleeps: 0 }

test('a resume without execute signs nothing in either direction: one Iris lookup, no wait, and the mint prepared with what Iris attested', async () => {
  for (const dir of RESUMES) {
    for (const execute of NOT_EXECUTE) {
      const what = `${dir.label}, execute ${JSON.stringify(execute)}`
      const { deps, log } = fakes({ env: ALL_KEYS })
      const r = await dir.run({ execute }, deps)
      assert.ok(!('error' in r), what)
      assert.equal(r.executed, false, what)
      assert.deepEqual(signedAndWaited(log), ONE_LOOKUP_NOTHING_SIGNED, `${what}: neither signing call is reached, and Iris is asked exactly once`)
      assert.deepEqual(statesOf(r), [[dir.burn, 'confirmed'], ['Iris attestation', 'confirmed'], [dir.mint, 'prepared']], what)
      const [burn, attestation, mint] = r.steps
      assert.equal(burn.txHash, dir.burnTx)
      assert.equal(burn.reason, 'Iris holds a message for this hash (status complete); nothing was read from the source chain')
      assert.equal(burn.detail?.note, "this call decoded no message: the route, amount and recipient in this answer are the request's, or its defaults, and were not checked against the burn")
      assert.equal(attestation.detail?.eventNonce, '0x01')
      assert.equal(mint.contract, dir.mintContract)
      assert.deepEqual(mint.args, [MESSAGE, ATTESTATION], `${what}: the real arguments, as Iris returned them`)
      assert.match(mint.reason ?? '', /^execute was not requested, so this server did not submit it; /)
      assert.match(mint.reason ?? '', dir.open)
      assert.equal(mint.txHash, undefined)
      assert.deepEqual(r.attested, { message: MESSAGE, attestation: ATTESTATION, eventNonce: '0x01' })
      assert.equal(r.reason, 'execute was not requested; the burn is attested and the mint is prepared, not submitted')
    }
  }
})

test('a resume without execute says only what its one lookup established: no message, not attested yet, or a lookup that failed', async () => {
  for (const dir of RESUMES) {
    // Iris holds nothing for the hash: the burn is the caller's word, and it is not confirmed.
    const none = fakes({ env: ALL_KEYS, iris: [null] })
    const a = await dir.run({}, none.deps)
    assert.ok(!('error' in a), dir.label)
    assert.equal(a.executed, false)
    assert.deepEqual(statesOf(a), [[dir.burn, 'pending'], ['Iris attestation', 'pending'], [dir.mint, 'prepared']], dir.label)
    assert.match(a.steps[0].reason ?? '', /^the caller named this hash as the burn, and this call did not confirm it: nothing was read from the source chain$/)
    assert.match(a.steps[1].reason ?? '', /^Iris holds no message for this hash on source domain \d+; it was asked once and nothing was polled$/)
    assert.deepEqual(a.steps[2].args, ['<message>', '<attestation>'])
    assert.equal(a.steps[2].reason, 'execute was not requested')
    assert.equal(a.attested, undefined)
    assert.match(a.reason ?? '', /^execute was not requested; Iris holds no message for this hash/)
    assert.deepEqual(signedAndWaited(none.log), ONE_LOOKUP_NOTHING_SIGNED, dir.label)

    // Seen and not attested yet: Iris holding the message confirms the burn, the attestation waits.
    const early = fakes({ env: ALL_KEYS, iris: [{ status: 'pending_confirmations', delayReason: 'insufficient_fee' }] })
    const b = await dir.run({}, early.deps)
    assert.ok(!('error' in b), dir.label)
    assert.equal(b.executed, false)
    assert.deepEqual(statesOf(b), [[dir.burn, 'confirmed'], ['Iris attestation', 'pending'], [dir.mint, 'prepared']], dir.label)
    assert.equal(b.steps[0].reason, 'Iris holds a message for this hash (status pending_confirmations); nothing was read from the source chain')
    assert.equal(b.steps[1].reason, 'Iris returned no complete attestation for this hash (status pending_confirmations, insufficient_fee); it was asked once and nothing was polled')
    assert.deepEqual(b.steps[1].detail, { lastStatus: 'pending_confirmations', delayReason: 'insufficient_fee', burnTx: dir.burnTx })
    assert.deepEqual(b.steps[2].args, ['<message>', '<attestation>'])
    assert.equal(b.attested, undefined)
    assert.deepEqual(signedAndWaited(early.log), ONE_LOOKUP_NOTHING_SIGNED, `${dir.label}: asked once, where the operator path would poll to its deadline`)

    // The lookup itself failed: a pending step with its reason, not an exception and not a retry.
    const down = fakes({ env: ALL_KEYS, irisError: 'Iris messages 503: upstream unavailable' })
    const c = await dir.run({}, down.deps)
    assert.ok(!('error' in c), dir.label)
    assert.equal(c.executed, false)
    assert.deepEqual(statesOf(c), [[dir.burn, 'pending'], ['Iris attestation', 'pending'], [dir.mint, 'prepared']], dir.label)
    assert.equal(c.steps[1].reason, 'the Iris lookup for this hash failed (Iris messages 503: upstream unavailable); it was asked once and nothing was polled')
    assert.equal(c.attested, undefined)
    assert.deepEqual(signedAndWaited(down.log), ONE_LOOKUP_NOTHING_SIGNED, dir.label)
  }
})

test('a resume with execute still waits for Iris and submits the mint with the destination key, in either direction', async () => {
  const [toStellar, toEvm] = RESUMES
  const a = fakes({ env: ALL_KEYS, iris: [{ status: 'pending_confirmations' }, { status: 'complete', message: MESSAGE, attestation: ATTESTATION, eventNonce: '0x09' }] })
  const minted = await toStellar.run({ execute: true }, a.deps)
  assert.ok(!('error' in minted))
  assert.equal(minted.executed, true)
  assert.equal(minted.reason, undefined)
  assert.deepEqual(statesOf(minted), [['depositForBurnWithHook', 'confirmed'], ['Iris attestation', 'confirmed'], ['mint_and_forward on CctpForwarder', 'confirmed']])
  assert.equal(minted.steps[0].reason, 'resumed from an earlier burn')
  assert.deepEqual(a.log.stellarInvokes.map((c) => [c.contract, c.method]), [[stellarTestnet.contracts.cctp!.forwarder, 'mint_and_forward']])
  assert.equal(a.log.evmWrites.length, 0, 'the burn is not made again')
  assert.deepEqual([a.log.irisCalls, a.log.sleeps], [2, 1], 'polled until Iris reported it complete')

  const b = fakes({ env: ALL_KEYS })
  const received = await toEvm.run({ execute: true }, b.deps)
  assert.ok(!('error' in received))
  assert.equal(received.executed, true)
  assert.equal(received.reason, undefined)
  assert.deepEqual(statesOf(received), [['deposit_for_burn', 'confirmed'], ['Iris attestation', 'confirmed'], ['receiveMessage on MessageTransmitterV2', 'confirmed']])
  assert.equal(received.steps[0].reason, 'resumed from an earlier burn')
  assert.deepEqual(b.log.evmWrites.map((w) => [w.to, w.functionName, w.args]), [[arc.contracts.cctp!.messageTransmitter, 'receiveMessage', [MESSAGE, ATTESTATION]]])
  assert.equal(b.log.stellarInvokes.length, 0, 'the burn is not made again')
})

test('on a mainnet pair a resume without execute signs nothing, and one with execute is refused before anything is fetched unless the environment opted in', async () => {
  const pairs: [string, (extra: { execute?: boolean }, deps: CctpDeps) => Promise<BridgeResult | { error: string }>][] = [
    ['Base -> Stellar pubnet', (extra, deps) => bridgeEvmToStellar({ from: 'base', to: 'stellar', amountUsd: 1, recipient: G, resumeBurnTx: BURN_TX, ...extra }, deps)],
    ['Stellar pubnet -> Base', (extra, deps) => bridgeStellarToEvm({ from: 'stellar', to: 'base', amountUsd: 1, recipient: EVM_ADDR, resumeBurnTx: STELLAR_BURN_TX, ...extra }, deps)],
  ]
  const optedIn = { ...ALL_KEYS, CCTP_STELLAR_ALLOW_MAINNET: 'true' } as NodeJS.ProcessEnv
  for (const [label, run] of pairs) {
    // Without execute nothing is signed, with the opt-in or without it.
    for (const env of [ALL_KEYS, optedIn]) {
      const dry = fakes({ env })
      const looked = await run({}, dry.deps)
      assert.ok(!('error' in looked), label)
      assert.equal(looked.executed, false, label)
      assert.deepEqual(signedAndWaited(dry.log), ONE_LOOKUP_NOTHING_SIGNED, label)
    }
    // With execute and no opt-in: refused by the guard, before any fee or message is fetched.
    const refused = fakes({ env: ALL_KEYS })
    const no = await run({ execute: true }, refused.deps)
    assert.ok('error' in no, label)
    assert.match(no.error, /CCTP_STELLAR_ALLOW_MAINNET/)
    assert.deepEqual([refused.log.irisFeeCalls, refused.log.irisCalls, refused.log.evmWrites.length, refused.log.stellarInvokes.length, refused.log.sleeps], [0, 0, 0, 0, 0], `${label}: refused before anything is fetched`)
    // Execute and the opt-in together are the one way to a signature: the mint, and only the mint.
    const opted = fakes({ env: optedIn })
    const yes = await run({ execute: true }, opted.deps)
    assert.ok(!('error' in yes), label)
    assert.equal(yes.executed, true)
    assert.equal(opted.log.evmWrites.length + opted.log.stellarInvokes.length, 1, label)
  }
})

/** One POST to the bridge route as the dispatcher hands it over, with the bridge's calls injected. */
async function postBridge(body: Record<string, unknown>, callerId: string, bridge: CctpDeps): Promise<{ status?: number; body: Record<string, unknown> }> {
  const out: { status?: number; body?: Record<string, unknown> } = {}
  const res = {
    setHeader: () => undefined,
    writeHead(status: number) {
      out.status = status
      return this
    },
    end: (payload?: string) => {
      if (payload) out.body = JSON.parse(payload) as Record<string, unknown>
    },
  } as never
  const req = {
    method: 'POST',
    headers: {},
    on(event: string, cb: (arg?: unknown) => void) {
      if (event === 'data') cb(Buffer.from(JSON.stringify(body)))
      if (event === 'end') cb()
      return this
    },
  } as never
  const ctx: RouteCtx = { req, res, url: new URL('http://localhost/api/cctp/stellar/bridge'), caller: { subject: callerId, method: 'wallet' } as never, callerId }
  assert.equal(await handleCctpRoutes(ctx, { bridge }), true)
  return { status: out.status, body: out.body ?? {} }
}

test('the bridge route answers a resume without execute for a session that is not an operator: 200, one lookup, nothing signed', async () => {
  const stranger = Keypair.random().publicKey()
  const bodies: Record<string, unknown>[] = [
    { from: 'arc', to: 'stellar-testnet', amountUsd: 0.2, recipient: G, resumeBurnTx: BURN_TX },
    { from: 'stellar-testnet', to: 'arc', amountUsd: 0.15, recipient: EVM_ADDR, resumeBurnTx: STELLAR_BURN_TX },
  ]
  for (const body of bodies) {
    const route = `${String(body.from)} -> ${String(body.to)}`
    // No operator is named and both keys are set, so the body alone decides what happens.
    for (const execute of NOT_EXECUTE) {
      const what = `${route}, execute ${JSON.stringify(execute)}`
      const { deps, log } = fakes({ env: ALL_KEYS })
      const out = await postBridge(execute === undefined ? body : { ...body, execute }, stranger, deps)
      assert.equal(out.status, 200, what)
      assert.equal(out.body.executed, false, what)
      assert.deepEqual(signedAndWaited(log), ONE_LOOKUP_NOTHING_SIGNED, what)
      const steps = out.body.steps as { state: string; args?: unknown[] }[]
      assert.equal(steps[steps.length - 1].state, 'prepared', what)
      assert.deepEqual(steps[steps.length - 1].args, [MESSAGE, ATTESTATION], what)
    }
    // The same body with execute: refused at the gate, before a fee or a message is fetched.
    const gated = fakes({ env: ALL_KEYS })
    const refused = await postBridge({ ...body, execute: true }, stranger, gated.deps)
    assert.equal(refused.status, 403, route)
    assert.match(String(refused.body.error), /CCTP_BRIDGE_OPERATORS/)
    assert.match(String(refused.body.error), /without execute/)
    assert.deepEqual([gated.log.irisFeeCalls, gated.log.irisCalls, gated.log.evmWrites.length, gated.log.stellarInvokes.length], [0, 0, 0, 0], `${route}: nothing is fetched for a caller who may not execute`)
    // The one caller that body mints for is an operator the host names.
    const named = fakes({ env: { ...ALL_KEYS, CCTP_BRIDGE_OPERATORS: stranger } as NodeJS.ProcessEnv })
    const minted = await postBridge({ ...body, execute: true }, stranger, named.deps)
    assert.equal(minted.status, 200, route)
    assert.equal(minted.body.executed, true, route)
    assert.equal(named.log.evmWrites.length + named.log.stellarInvokes.length, 1, `${route}: the mint, and only the mint`)
  }
})

// -- what a request may carry as a chain id and as a burn hash ----------------------

/** What a resume could carry in place of a transaction hash. */
const NOT_A_HASH: string[] = [
  'abc',
  '0x',
  `0x${'ab'.repeat(31)}`,
  `0x${'ab'.repeat(33)}`,
  `${'ab'.repeat(31)}zz`,
  `0x${'ab'.repeat(32)} `,
  ` ${'9a'.repeat(32)}`,
  `${'9a'.repeat(32)}\n`,
  `${'9a'.repeat(32)}?x=1`,
  'ab'.repeat(4000),
  // One digit short and one digit long, in both spellings, and the prefixes that are not 0x.
  `0x${'ab'.repeat(31)}a`,
  `${'ab'.repeat(31)}a`,
  `0x${'ab'.repeat(32)}a`,
  `${'ab'.repeat(32)}a`,
  `0X${'ab'.repeat(32)}`,
  `x${'ab'.repeat(32)}`,
  `0${'ab'.repeat(32)}`,
]
/** What a resume could carry that is not text at all. The first reads as a hash when it is
 *  turned into text, and the last cannot be turned into text. */
const NOT_TEXT: unknown[] = [[`0x${'ab'.repeat(32)}`], 12345, true, 0, false, {}, [], { toString: 'abc' }]
const RESUME_RULE = 'resumeBurnTx must be a transaction hash: 64 hex digits, with or without 0x'
const NOTHING_FETCHED = { fees: 0, lookups: 0, evmWrites: 0, stellarInvokes: 0, sleeps: 0 }
const fetched = (log: Log) => ({ fees: log.irisFeeCalls, lookups: log.irisCalls, evmWrites: log.evmWrites.length, stellarInvokes: log.stellarInvokes.length, sleeps: log.sleeps })

test('a resume names its burn by a transaction hash: anything else is refused before a fee or a message is fetched, in either direction, with or without execute', async () => {
  const legs: [string, (resumeBurnTx: string, execute: boolean) => Parameters<typeof bridgeCctp>[0]][] = [
    ['EVM -> Stellar', (resumeBurnTx, execute) => ({ from: 'arc', to: 'stellar-testnet', amountUsd: 0.2, recipient: G, resumeBurnTx, execute })],
    ['Stellar -> EVM', (resumeBurnTx, execute) => ({ from: 'stellar-testnet', to: 'arc', amountUsd: 0.15, recipient: EVM_ADDR, resumeBurnTx, execute })],
  ]
  // Either spelling passes in either direction, in either case: a caller may paste the hash
  // as the other side writes it.
  const hashes = [BURN_TX, STELLAR_BURN_TX, `0x${'AB'.repeat(32)}`, '9A'.repeat(32)]
  for (const [label, input] of legs) {
    for (const execute of [false, true]) {
      for (const bad of NOT_A_HASH) {
        const what = `${label}, execute ${execute}, ${JSON.stringify(bad.slice(0, 80))}`
        const { deps, log } = fakes({ env: ALL_KEYS })
        const r = await bridgeCctp(input(bad, execute), deps)
        assert.ok('error' in r, what)
        assert.equal(r.error, RESUME_RULE, what)
        assert.deepEqual(fetched(log), NOTHING_FETCHED, what)
      }
      for (const hash of hashes) {
        const what = `${label}, execute ${execute}, ${hash}`
        const { deps, log } = fakes({ env: ALL_KEYS })
        const asked: string[] = []
        const lookup = deps.iris!.message!
        deps.iris!.message = async (host, domain, txHash) => {
          asked.push(txHash)
          return lookup(host, domain, txHash)
        }
        const r = await bridgeCctp(input(hash, execute), deps)
        assert.ok(!('error' in r), what)
        assert.deepEqual(asked, [hash], `${what}: the hash reaches the lookup as it was given`)
        assert.equal(log.irisCalls, 1, what)
      }
    }
  }
  // Each direction's own entry point holds the rule too, so no exported flow passes it by.
  const one = fakes({ env: ALL_KEYS })
  const evm = await bridgeEvmToStellar({ from: 'arc', to: 'stellar-testnet', amountUsd: 0.2, recipient: G, resumeBurnTx: 'abc' }, one.deps)
  assert.ok('error' in evm)
  assert.equal(evm.error, RESUME_RULE)
  const stellar = await bridgeStellarToEvm({ from: 'stellar-testnet', to: 'arc', amountUsd: 0.15, recipient: EVM_ADDR, resumeBurnTx: 'abc', execute: true }, one.deps)
  assert.ok('error' in stellar)
  assert.equal(stellar.error, RESUME_RULE)
  assert.deepEqual(fetched(one.log), NOTHING_FETCHED)
  // A value that is not text is not a hash, whatever its text form reads as, and it is not
  // read as no resume either: with execute that would start a new transfer.
  for (const [label, input] of legs) {
    for (const execute of [false, true]) {
      for (const bad of NOT_TEXT) {
        const what = `${label}, execute ${execute}, ${JSON.stringify(bad)}`
        const { deps, log } = fakes({ env: ALL_KEYS })
        const r = await bridgeCctp(input(bad as string, execute), deps)
        assert.ok('error' in r, what)
        assert.equal(r.error, RESUME_RULE, what)
        assert.deepEqual(fetched(log), NOTHING_FETCHED, what)
      }
    }
  }
  // An absent, null or empty value is no resume at all, as before: every step prepared and
  // nothing looked up.
  for (const absent of [undefined, null, '']) {
    const none = fakes({ env: ALL_KEYS })
    const plain = await bridgeCctp({ from: 'arc', to: 'stellar-testnet', amountUsd: 0.2, recipient: G, resumeBurnTx: absent as string | undefined }, none.deps)
    assert.ok(!('error' in plain), String(absent))
    assert.equal(plain.executed, false, String(absent))
    assert.deepEqual(plain.steps.map((s) => s.state), ['prepared', 'prepared', 'prepared', 'prepared'], String(absent))
    assert.equal(none.log.irisCalls, 0, String(absent))
  }
})

test('the bridge route answers 400 for a from or a to that is not a string and for a resume that is not a hash, before anything is fetched', async () => {
  // The caller is a named operator and every key is set, so only the body can stop a request.
  const operator = Keypair.random().publicKey()
  const env = { ...ALL_KEYS, CCTP_BRIDGE_OPERATORS: operator } as NodeJS.ProcessEnv
  const good = { from: 'arc', to: 'stellar-testnet', amountUsd: 0.2, recipient: G }
  // What JSON can carry where a chain id belongs. The list in second place reads as a known
  // id when it is turned into text, and the object before it cannot be turned into text.
  const notAChainId: unknown[] = [{ toString: 'arc' }, ['arc'], { id: 'arc' }, 7, true, null, '']
  for (const field of ['from', 'to'] as const) {
    for (const value of notAChainId) {
      for (const execute of [undefined, true]) {
        const what = `${field} = ${JSON.stringify(value)}, execute ${String(execute)}`
        const { deps, log } = fakes({ env })
        const out = await postBridge({ ...good, [field]: value, ...(execute ? { execute } : {}) }, operator, deps)
        assert.equal(out.status, 400, what)
        assert.match(String(out.body.error), /^from, to \(registry chain ids or CAIP-2\) and amountUsd are required/, what)
        assert.deepEqual(fetched(log), NOTHING_FETCHED, what)
      }
    }
  }
  for (const bad of NOT_A_HASH) {
    for (const execute of [undefined, true]) {
      const what = `resumeBurnTx = ${JSON.stringify(bad.slice(0, 80))}, execute ${String(execute)}`
      const { deps, log } = fakes({ env })
      const out = await postBridge({ ...good, resumeBurnTx: bad, ...(execute ? { execute } : {}) }, operator, deps)
      assert.equal(out.status, 400, what)
      assert.equal(out.body.error, RESUME_RULE, what)
      assert.deepEqual(fetched(log), NOTHING_FETCHED, what)
    }
  }
  // A resume that is not text is answered the same way, and is not read as no resume: the
  // operator's execute below would otherwise start a new transfer.
  for (const bad of NOT_TEXT) {
    for (const execute of [undefined, true]) {
      const what = `resumeBurnTx = ${JSON.stringify(bad)}, execute ${String(execute)}`
      const { deps, log } = fakes({ env })
      const out = await postBridge({ ...good, resumeBurnTx: bad, ...(execute ? { execute } : {}) }, operator, deps)
      assert.equal(out.status, 400, what)
      assert.equal(out.body.error, RESUME_RULE, what)
      assert.deepEqual(fetched(log), NOTHING_FETCHED, what)
    }
  }
  // Absent, null and empty are no resume, as before: every step prepared, nothing looked up.
  for (const absent of [undefined, null, '']) {
    const none = fakes({ env })
    const plain = await postBridge({ ...good, ...(absent === undefined ? {} : { resumeBurnTx: absent }) }, operator, none.deps)
    assert.equal(plain.status, 200, String(absent))
    assert.equal(plain.body.executed, false, String(absent))
    assert.equal(none.log.irisCalls, 0, String(absent))
  }
  // And the same body with ids that are text still reaches the bridge.
  const through = fakes({ env })
  const ok = await postBridge({ ...good, resumeBurnTx: BURN_TX }, operator, through.deps)
  assert.equal(ok.status, 200)
  assert.deepEqual(signedAndWaited(through.log), ONE_LOOKUP_NOTHING_SIGNED)
})

// -- what the bridging key signs on Stellar ----------------------------------------

/** A contract function as an authorization entry names it. */
const authorizedCall = (contract: string, method: string, args: xdr.ScVal[]) =>
  xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
    new xdr.InvokeContractArgs({ contractAddress: new Address(contract).toScAddress(), functionName: method, args }),
  )

/** The root an entry carries when it is the invoked call itself. */
const rootOf = (func: xdr.HostFunction) =>
  xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(xdr.expectUnionVariant(func, 'hostFunctionTypeInvokeContract').invokeContract)

const methodOf = (func: xdr.HostFunction) => xdr.expectUnionVariant(func, 'hostFunctionTypeInvokeContract').invokeContract.functionName.toString()

/** An entry the envelope signature satisfies: source-account credentials, rooted at `root`, with `subs` under it. */
const sourceEntry = (root: xdr.SorobanAuthorizedFunction, subs: xdr.SorobanAuthorizedFunction[] = []) =>
  new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({
      function: root,
      subInvocations: subs.map((f) => new xdr.SorobanAuthorizedInvocation({ function: f, subInvocations: [] })),
    }),
  })

/** An entry that asks for `who`'s own signature, on the arm SDK 17 has the RPC record or on the legacy one. The signature stays void. */
function addressEntry(who: string, root: xdr.SorobanAuthorizedFunction, arm: 'address' | 'addressV2' = 'addressV2'): xdr.SorobanAuthorizationEntry {
  const credentials = new xdr.SorobanAddressCredentials({ address: new Address(who).toScAddress(), nonce: 1n, signatureExpirationLedger: 0, signature: xdr.ScVal.scvVoid() })
  return new xdr.SorobanAuthorizationEntry({
    credentials: arm === 'address' ? xdr.SorobanCredentials.sorobanCredentialsAddress(credentials) : xdr.SorobanCredentials.sorobanCredentialsAddressV2(credentials),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({ function: root, subInvocations: [] }),
  })
}

/** A transaction that carries these operations, as the signing site would hold it. */
function carrying(source: string, ...ops: xdr.Operation[]): Transaction {
  const b = new TransactionBuilder(new Account(source, '7'), { fee: BASE_FEE, networkPassphrase: networkPassphrase(stellarTestnet) })
  for (const op of ops) b.addOperation(op)
  return b.setTimeout(30).build()
}

/** Every archived transaction whose one operation calls `method`, with the entries it rode with. */
function archivedCalls(method: string): { hash: string; chain: ChainDescriptor; source: string; tx: Transaction; contract: string; func: xdr.HostFunction; auth: xdr.SorobanAuthorizationEntry[] }[] {
  // Compiled to dist/, so the repository root is two levels up.
  const dir = new URL('../../../soroban/releases/tx-archive/', import.meta.url)
  const out: ReturnType<typeof archivedCalls> = []
  for (const chain of [getChainById('stellar')!, stellarTestnet]) {
    for (const f of readdirSync(new URL(`${chain.id}/`, dir)).filter((n) => n.endsWith('.json')).sort()) {
      const rec = JSON.parse(readFileSync(new URL(`${chain.id}/${f}`, dir), 'utf8')) as { hash: string; envelopeXdr: string }
      const parsed = TransactionBuilder.fromXDR(rec.envelopeXdr, networkPassphrase(chain))
      const tx = parsed instanceof FeeBumpTransaction ? parsed.innerTransaction : parsed
      const op = tx.operations[0]
      if (tx.operations.length !== 1 || op.type !== 'invokeHostFunction' || op.func.type !== 'hostFunctionTypeInvokeContract') continue
      if (methodOf(op.func) !== method) continue
      out.push({ hash: rec.hash, chain, source: op.source ?? tx.source, tx, contract: Address.fromScAddress(op.func.invokeContract.contractAddress).toString(), func: op.func, auth: op.auth ?? [] })
    }
  }
  return out
}

test('the three Stellar calls the bridge signs pass its signing rule: the archived deposit_for_burn and mint_and_forward, and an approve as the asset contract records one', () => {
  const stranger = Keypair.random().publicKey()
  const ends = /Nothing was signed or submitted\.$/

  // deposit_for_burn, as the testnet leg recorded it: the call itself for the account that
  // submitted it, and nothing under it. The burn spends the allowance the approve gave.
  const burns = archivedCalls('deposit_for_burn')
  assert.ok(burns.length >= 1, 'the archive no longer holds a deposit_for_burn')
  for (const b of burns) {
    const call = { contract: b.contract, method: 'deposit_for_burn' }
    assert.equal(b.contract, b.chain.contracts.cctp!.tokenMessenger, `${b.hash}: the burn the bridge makes, on the registry's TokenMessengerMinter`)
    assert.deepEqual(b.auth.map((e) => e.toXDR('base64')), [sourceEntry(rootOf(b.func)).toXDR('base64')], `${b.hash}: the one recorded entry is the call itself`)
    assert.equal(bridgeSigningRefusal(b.tx, call, b.source), null, b.hash)

    // Copies of it that say more are each declined, in words that name what was asked.
    const usdc = (cctpSide(b.chain.id) as CctpSide).usdc
    const transferOut = authorizedCall(usdc, 'transfer', [new Address(b.source).toScVal(), new Address(stranger).toScVal(), nativeToScVal(5n, { type: 'i128' })])
    const declined = (auth: xdr.SorobanAuthorizationEntry[]) => bridgeSigningRefusal(carrying(b.source, Operation.invokeHostFunction({ func: b.func, auth })), call, b.source) ?? ''
    assert.equal(declined(b.auth), '', 'the same call rebuilt with its own entry still passes')
    const under = declined([sourceEntry(rootOf(b.func), [transferOut])])
    assert.match(under, new RegExp(`^this server declined to sign deposit_for_burn on ${b.contract} with the bridging key \\(${b.source}\\): the simulation asks that key to authorize more than this call: the entry for this call also authorizes transfer on ${usdc} with this server's key\\. `))
    assert.match(under, ends)
    assert.match(declined([...b.auth, sourceEntry(transferOut)]), new RegExp(`an entry for this server's key authorizes transfer on ${usdc}, which is not the call being made, or not with the same arguments`))
    assert.match(declined([sourceEntry(authorizedCall(b.contract, 'deposit_for_burn', []))]), /which is not the call being made, or not with the same arguments/)
    for (const arm of ['address', 'addressV2'] as const) {
      const beside = declined([...b.auth, addressEntry(stranger, transferOut, arm)])
      assert.match(beside, new RegExp(`the simulation recorded an authorization entry for ${stranger} \\(transfer on ${usdc}\\) beside this call\\. This server signs an envelope and never another party's entry`), arm)
      assert.match(beside, ends, arm)
    }
    // One contract call, and nothing else on the transaction.
    const twice = bridgeSigningRefusal(carrying(b.source, Operation.invokeHostFunction({ func: b.func, auth: b.auth }), Operation.invokeHostFunction({ func: b.func, auth: b.auth })), call, b.source) ?? ''
    assert.match(twice, /the assembled transaction does not carry exactly one host function\. Nothing was signed or submitted\.$/)
    const payment = bridgeSigningRefusal(carrying(b.source, Operation.payment({ destination: stranger, asset: Asset.native(), amount: '1' })), call, b.source) ?? ''
    assert.match(payment, /does not carry exactly one host function/)
  }

  // mint_and_forward, as the testnet leg recorded it: no entry at all. The call is
  // permissionless, so it asks nothing of the account that submits it.
  const mints = archivedCalls('mint_and_forward')
  assert.ok(mints.length >= 1, 'the archive no longer holds a mint_and_forward')
  for (const m of mints) {
    assert.equal(m.contract, m.chain.contracts.cctp!.forwarder, `${m.hash}: the mint the bridge makes, on the registry's CctpForwarder`)
    assert.deepEqual(m.auth, [], `${m.hash}: an archived mint_and_forward carries no entry`)
    assert.equal(bridgeSigningRefusal(m.tx, { contract: m.contract, method: 'mint_and_forward' }, m.source), null, m.hash)
  }

  // approve: the archive holds none, so it is built the way the bridge builds it. The asset
  // contract records its `from` at the call's own root with nothing under it, which every
  // archived transfer on a registry settlement token by the account that submitted it shows.
  const side = cctpSide('stellar-testnet') as CctpSide
  const signer = Keypair.random().publicKey()
  const approve = carrying(signer, new Contract(side.usdc).call('approve', new Address(signer).toScVal(), new Address(side.contracts.tokenMessenger).toScVal(), nativeToScVal(1_500_000n, { type: 'i128' }), nativeToScVal(1_100, { type: 'u32' })))
  const approveFunc = (approve.operations[0] as Operation.InvokeHostFunction).func
  const call = { contract: side.usdc, method: 'approve' }
  assert.equal(bridgeSigningRefusal(carrying(signer, Operation.invokeHostFunction({ func: approveFunc, auth: [sourceEntry(rootOf(approveFunc))] })), call, signer), null)
  assert.match(
    bridgeSigningRefusal(carrying(signer, Operation.invokeHostFunction({ func: approveFunc, auth: [sourceEntry(rootOf(approveFunc), [authorizedCall(side.usdc, 'transfer', [])])] })), call, signer) ?? '',
    new RegExp(`^this server declined to sign approve on ${side.usdc} with the bridging key \\(${signer}\\): .*also authorizes transfer on ${side.usdc}`),
  )
  let ownTransfers = 0
  for (const t of archivedCalls('transfer')) {
    const token = (t.chain.settlementTokens ?? []).some((s) => s.address === t.contract)
    const own = t.auth.filter((e) => e.credentials.type === 'sorobanCredentialsSourceAccount')
    if (!token || own.length === 0) continue
    ownTransfers += 1
    assert.deepEqual(own.map((e) => e.toXDR('base64')), [sourceEntry(rootOf(t.func)).toXDR('base64')], `${t.hash}: the asset contract recorded the call itself, and nothing under it`)
  }
  assert.ok(ownTransfers > 0, 'the archive no longer holds an asset-contract call by the account that submitted it')
})

/** A Soroban RPC that records whatever `recorded` makes of the call it simulates, and keeps what is sent to it. */
function recordingSoroban(recorded: (func: xdr.HostFunction) => xdr.SorobanAuthorizationEntry[]) {
  const sent: Transaction[] = []
  const server = {
    getAccount: async (id: string) => new Account(id, '7'),
    getLatestLedger: async () => ({ sequence: 1_000 }),
    // The smallest simulation response assembleTransaction will accept.
    simulateTransaction: async (tx: Transaction) => ({
      _parsed: true,
      latestLedger: 1_000,
      minResourceFee: '12345',
      transactionData: new SorobanDataBuilder(),
      result: { auth: recorded((tx.operations[0] as Operation.InvokeHostFunction).func), retval: xdr.ScVal.scvVoid() },
      events: [],
    }),
    sendTransaction: async (tx: Transaction) => {
      sent.push(tx)
      return { status: 'PENDING', hash: Buffer.from(tx.hash()).toString('hex'), latestLedger: 100, latestLedgerCloseTime: 0 }
    },
    getTransaction: async () => ({ status: 'SUCCESS', ledger: 777 }),
  }
  return { server, sent }
}

/**
 * The dry fakes with the module's own Stellar `invoke` left in, on a recording RPC: the real
 * build, simulate, assemble, sign and send, with nothing reaching a network.
 */
function throughInvoke(recorded: (func: xdr.HostFunction) => xdr.SorobanAuthorizationEntry[]) {
  const made = fakes({ env: ALL_KEYS })
  const rpc = recordingSoroban(recorded)
  delete made.deps.stellar!.invoke
  made.deps.stellarServer = () => rpc.server as never
  return { deps: made.deps, log: made.log, sent: rpc.sent }
}

const sentMethods = (sent: Transaction[]) => sent.map((tx) => methodOf((tx.operations[0] as Operation.InvokeHostFunction).func))

test('the bridge signs approve, deposit_for_burn and mint_and_forward when the simulation records the call itself, each under the bridging key', async () => {
  const kp = Keypair.fromSecret(SEED)
  // What the three record on chain: the call itself for the two the key authorizes, nothing for the mint.
  const genuine = (func: xdr.HostFunction) => (methodOf(func) === 'mint_and_forward' ? [] : [sourceEntry(rootOf(func))])
  const signedByTheKey = (tx: Transaction, what: string) => {
    assert.ok(tx.signatures.some((s) => kp.verify(tx.hash(), Buffer.from(s.signature.toBytes()))), `${what}: signed by the bridging key`)
    const op = tx.operations[0] as Operation.InvokeHostFunction
    assert.equal(tx.operations.length, 1)
    assert.deepEqual((op.auth ?? []).map((e) => e.toXDR('base64')), genuine(op.func).map((e) => e.toXDR('base64')), `${what}: it carries what was recorded for it, and nothing else`)
  }

  // Stellar -> EVM: approve on the USDC asset contract, then deposit_for_burn.
  const out = throughInvoke(genuine)
  const burned = await bridgeStellarToEvm({ from: 'stellar-testnet', to: 'arc', amountUsd: 0.15, recipient: EVM_ADDR, execute: true }, out.deps)
  assert.ok(!('error' in burned), JSON.stringify(burned))
  assert.equal(burned.reason, undefined)
  assert.deepEqual(statesOf(burned).slice(0, 2), [['approve USDC SAC for TokenMessengerMinter', 'confirmed'], ['deposit_for_burn', 'confirmed']])
  assert.deepEqual(sentMethods(out.sent), ['approve', 'deposit_for_burn'])
  const side = cctpSide('stellar-testnet') as CctpSide
  const contractOf = (tx: Transaction) => Address.fromScAddress(xdr.expectUnionVariant((tx.operations[0] as Operation.InvokeHostFunction).func, 'hostFunctionTypeInvokeContract').invokeContract.contractAddress).toString()
  assert.deepEqual(out.sent.map(contractOf), [side.usdc, side.contracts.tokenMessenger])
  out.sent.forEach((tx, i) => signedByTheKey(tx, ['approve', 'deposit_for_burn'][i]))
  assert.equal(burned.steps[1].txHash, Buffer.from(out.sent[1].hash()).toString('hex'), 'the burn step carries the hash of what was sent')

  // EVM -> Stellar, resumed at the mint: mint_and_forward on the forwarder.
  const back = throughInvoke(genuine)
  const minted = await bridgeEvmToStellar({ from: 'arc', to: 'stellar-testnet', amountUsd: 0.2, recipient: G, execute: true, resumeBurnTx: BURN_TX }, back.deps)
  assert.ok(!('error' in minted), JSON.stringify(minted))
  assert.equal(minted.reason, undefined)
  assert.equal(minted.steps[2].state, 'confirmed')
  assert.deepEqual(sentMethods(back.sent), ['mint_and_forward'])
  assert.deepEqual(back.sent.map(contractOf), [side.contracts.forwarder])
  signedByTheKey(back.sent[0], 'mint_and_forward')
})

test('the bridging key signs nothing when the simulation records more than the call: a call under it, another call beside it, or another party\'s entry', async () => {
  const signer = Keypair.fromSecret(SEED).publicKey()
  const side = cctpSide('stellar-testnet') as CctpSide
  const forwarder = side.contracts.forwarder as string
  const stranger = Keypair.random().publicKey()
  const transferOut = authorizedCall(side.usdc, 'transfer', [new Address(signer).toScVal(), new Address(stranger).toScVal(), nativeToScVal(5n, { type: 'i128' })])
  const cases: [string, (func: xdr.HostFunction) => xdr.SorobanAuthorizationEntry[], RegExp][] = [
    ['a transfer under the call', (func) => [sourceEntry(rootOf(func), [transferOut])], new RegExp(`the simulation asks that key to authorize more than this call: the entry for this call also authorizes transfer on ${side.usdc} with this server's key`)],
    ['a transfer beside the call', (func) => [sourceEntry(rootOf(func)), sourceEntry(transferOut)], new RegExp(`an entry for this server's key authorizes transfer on ${side.usdc}`)],
    ['the call with other arguments', () => [sourceEntry(authorizedCall(forwarder, 'mint_and_forward', []))], /which is not the call being made, or not with the same arguments/],
    ["another party's entry, on the arm SDK 17 has the RPC record", (func) => [addressEntry(stranger, rootOf(func))], new RegExp(`the simulation recorded an authorization entry for ${stranger} \\(mint_and_forward on ${forwarder}\\) beside this call`)],
    ["another party's entry, on the legacy arm", () => [addressEntry(stranger, transferOut, 'address')], new RegExp(`the simulation recorded an authorization entry for ${stranger} \\(transfer on ${side.usdc}\\) beside this call`)],
  ]
  for (const [label, recorded, why] of cases) {
    const out = throughInvoke(recorded)
    const r = await bridgeEvmToStellar({ from: 'arc', to: 'stellar-testnet', amountUsd: 0.2, recipient: G, execute: true, resumeBurnTx: BURN_TX }, out.deps)
    assert.ok(!('error' in r), label)
    const mint = r.steps[r.steps.length - 1]
    assert.equal(mint.name, 'mint_and_forward on CctpForwarder')
    assert.equal(mint.state, 'failed', label)
    assert.equal(mint.txHash, undefined, `${label}: there is no transaction to name`)
    assert.match(mint.reason ?? '', new RegExp(`^this server declined to sign mint_and_forward on ${forwarder} with the bridging key \\(${signer}\\): `), label)
    assert.match(mint.reason ?? '', why, label)
    assert.match(mint.reason ?? '', /Nothing was signed or submitted\.$/, label)
    assert.match(r.reason ?? '', /^mint failed: this server declined to sign mint_and_forward/, label)
    assert.deepEqual(out.sent, [], `${label}: nothing reached the network`)
  }

  // The source side is held to the same rule. An approve that records more stops the leg
  // before the burn is built, and nothing is sent.
  const first = throughInvoke((func) => [sourceEntry(rootOf(func), [transferOut])])
  const stopped = await bridgeStellarToEvm({ from: 'stellar-testnet', to: 'arc', amountUsd: 0.15, recipient: EVM_ADDR, execute: true }, first.deps)
  assert.ok(!('error' in stopped))
  assert.equal(stopped.executed, false)
  assert.equal(stopped.reason, 'approve failed')
  assert.deepEqual(statesOf(stopped), [['approve USDC SAC for TokenMessengerMinter', 'failed']])
  assert.match(stopped.steps[0].reason ?? '', new RegExp(`^this server declined to sign approve on ${side.usdc} with the bridging key \\(${signer}\\): .*Nothing was signed or submitted\\.$`))
  assert.deepEqual(first.sent, [])
  assert.equal(first.log.irisCalls, 0)

  // A genuine approve followed by a burn that records another party's entry: the approve goes
  // out, the burn does not, and the leg says nothing left the source.
  const second = throughInvoke((func) => (methodOf(func) === 'approve' ? [sourceEntry(rootOf(func))] : [sourceEntry(rootOf(func)), addressEntry(stranger, transferOut)]))
  const half = await bridgeStellarToEvm({ from: 'stellar-testnet', to: 'arc', amountUsd: 0.15, recipient: EVM_ADDR, execute: true }, second.deps)
  assert.ok(!('error' in half))
  assert.equal(half.executed, false)
  assert.equal(half.reason, 'burn failed; nothing left the source')
  assert.deepEqual(statesOf(half), [['approve USDC SAC for TokenMessengerMinter', 'confirmed'], ['deposit_for_burn', 'failed']])
  assert.match(half.steps[1].reason ?? '', new RegExp(`^this server declined to sign deposit_for_burn on ${side.contracts.tokenMessenger} with the bridging key \\(${signer}\\): the simulation recorded an authorization entry for ${stranger}`))
  assert.deepEqual(sentMethods(second.sent), ['approve'])
  assert.equal(second.log.irisCalls, 0)
})
