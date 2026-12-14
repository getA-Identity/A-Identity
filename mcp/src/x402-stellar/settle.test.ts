/**
 * The settle path, tested against a REAL signed authorization entry.
 *
 * ENTRY below is the exact `SorobanAuthorizationEntry` the buyer signed for our own
 * testnet settlement 3da74634 (ledger 4147945): payer GBRKRUDY..., nonce
 * 6270564785915702252, expiring at ledger 4148373, authorizing
 * transfer(GBRKRUDY..., GBMRWLL7..., 2500000) on the testnet USDC SAC. Every field these
 * tests assert was produced by a real wallet against the real network, so a change that
 * makes the decoder or the signature check wrong cannot pass by agreeing with a fixture I
 * invented.
 *
 * The corrupted variants are built by mutating those bytes, which is the only honest way
 * to test a rejection: a hand-written "bad signature" tests the error message, not the
 * check.
 */
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { Account, Address, BASE_FEE, FeeBumpTransaction, Keypair, Networks, Operation, SorobanDataBuilder, TransactionBuilder, hash, nativeToScVal, rpc, xdr } from '@stellar/stellar-sdk'
import type { Transaction } from '@stellar/stellar-sdk'

import { getChainById } from '../chains/registry.js'
import { networkPassphrase } from '../chains/stellar/client.js'
import { ARCHIVE_FROZEN_BEFORE, AUTH_V2_FACTS, V2_FEE_BUMP, V2_TRANSFER, V2_TWO_SIGNERS, WITH_DELEGATES } from '../chains/stellar/fixtures/auth-v2-fixtures.js'
import type { RpcTxResultFixture } from '../chains/stellar/fixtures/auth-v2-fixtures.js'
import { loadStellarSettlementsResult, persistStellarSettlement, STELLAR_SETTLEMENTS_CAP, STELLAR_UNSEEN_CAP } from '../storage.js'
import type { StellarSettlementRecord } from '../storage.js'
import type { SettlementToken } from '../chains/types.js'
import { confirmStellarTransfer } from './confirm.js'
import type { TransferExpectation } from './confirm.js'
import {
  authEntriesFromEnvelope,
  decodeAuthEntry,
  parseStellarPayload,
  redeemStellarPayment,
  schemeOf,
  stellarTxKey,
  settleStellarPayment,
  stellarPaymentKey,
  feeSpentOnDay,
  FEE_BUDGET_UNKNOWN,
  verifyAuthSignature,
  verifyStellarPayment,
} from './settle.js'
import type { StellarLimits, StellarRequirements, StellarSettleDeps } from './settle.js'

const ENTRY =
  'AAAAAQAAAAAAAAAAYqjQeFYdIx+QRgBXNfa5RFF9XQYOiqRtwkGd7CTuJMlXBYVzLZQr7AA/TJUAAAAQAAAAAQAAAAEAAAARAAAAAQAAAAIAAAAPAAAACnB1YmxpY19rZXkAAAAAAA0AAAAgYqjQeFYdIx+QRgBXNfa5RFF9XQYOiqRtwkGd7CTuJMkAAAAPAAAACXNpZ25hdHVyZQAAAAAAAA0AAABAjn7CW0+QUgPtXwm1MafD+9JMISgUJ9J2efq4vnp+3LPGoq0CJ2dnTEw7NmDX/ftrPq4S3G9li7qF1FPX1lTCCwAAAAAAAAABUEXNXsBymnaP1a0CUFhS308Cjc6DDlrFIgm6SEg7LwEAAAAIdHJhbnNmZXIAAAADAAAAEgAAAAAAAAAAYqjQeFYdIx+QRgBXNfa5RFF9XQYOiqRtwkGd7CTuJMkAAAASAAAAAAAAAABZGy1/LOzYZLW15i28Rz04tIJDNYAx05S+BK1YvpESBgAAAAoAAAAAAAAAAAAAAAAAJiWgAAAAAA=='

const CHAIN = getChainById('stellar-testnet')!
const PUBNET = getChainById('stellar')!
const SAC = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA'
const BUYER = 'GBRKRUDYKYOSGH4QIYAFONPWXFCFC7K5AYHIVJDNYJAZ33BE5YSMTS6R'
const SELLER = 'GBMRWLL7FTWNQZFVWXTC3PCHHU4LJASDGWADDU4UXYCK2WF6SEJAN6TI'
const NONCE = '6270564785915702252'
const EXPIRES_AT = 4_148_373
const PAID = 2_500_000n
const TX = '3da74634e2b09b3e1c15c53a1a0e6d1c1e3f3b2a5d4c6e7f8a9b0c1d2e3f4a5b'

const TOKEN: SettlementToken = {
  symbol: 'USDC',
  address: SAC,
  decimals: 7,
  authorization: 'soroban-auth',
  verified: 'derived with `stellar contract id asset` and matched against the literal',
}

const REQ: StellarRequirements = {
  network: 'stellar:testnet',
  asset: SAC,
  payTo: SELLER,
  maxAmountRequired: PAID.toString(),
  resource: '/api/x402/stellar/tools/find_agent',
}

const LIMITS: StellarLimits = {
  minValue: 1n,
  maxValue: 100_000_000n,
  expiryHeadroomLedgers: 10,
  maxFeeStroops: 1_000_000n,
  dailyFeeStroops: 100_000_000n,
}

const payload = (x = ENTRY) => ({ authEntryXdr: x })

/** A ledger far enough behind the expiry that the headroom guard is satisfied. */
const ledgerServer = (sequence: number) => ({
  getLatestLedger: async () => ({ sequence }) as never,
  getAccount: async () => ({}) as never,
  simulateTransaction: async () => ({}) as never,
  sendTransaction: async () => ({}) as never,
})

/**
 * What testnet's RPC answered to getLatestLedger on 2026-11-28: ledger 5970631, protocol 30.
 * headerXdr is byte for byte as served. metadataXdr is that ledger's LedgerCloseMeta with its
 * transaction phases, transaction results, upgrades, SCP messages and evicted keys emptied, so
 * it is 728 characters instead of the 791,824 served; the ledger header inside it is the served
 * one.
 *
 * Protocol 30 added a fourth StellarValueType. SDK 17.1.0 and 16.3.0 cannot decode it, so on
 * them getLatestLedger threw on both networks, and every Stellar x402 verify that reached the
 * ledger read answered rpc_error. ledgerServer above hands back a plain object, which is why no
 * other test here could see that.
 */
const PROTOCOL_30_LATEST_LEDGER = {
  id: '7e4d354da8331a9262e728bae54d5a8ad3a35fe3e843a4c50003b18ec45a80b5',
  sequence: 5_970_631,
  protocolVersion: 30,
  closeTime: '1795876799',
  headerXdr:
    'AAAAHnJw5OyWrbmskpRAJkRZPNT3b7gCzLm5OJDn01Y/f+Sk5zv68RwBo4eShzZf+L8ryK6sXIdJabfwvN1zqkocGaIAAAAAawrnvwAAAAAAAAADAAABoiKZRZEAAAAAqCTNGLyddQZNKZpbW6ykO8OqLzJpOBU9jC+btctt8DMAAABAFt93qS5vEtpy/mYGHDVSIdoTHId/3sz1PEbEyGy6QlvcK5MBYP+15N0tN+wrhROWjiCAGCqo1mLp2CyOKb6RCbK9QczkYhKdvibvFEM/5VzSIBDUXv8V2ObnOzlNptvQcPrHXRkEVxxNRlYKzDxl+IWT05wCIZQuBvLYuzx1ez8AWxrHDeC2s6dkAAAAAC23+Z40IwAAAAAAAAAAAA/KtQAAAGQATEtAAAAAyJx65aPOtrte4400sxG6Htl+e3c+NNiBrU4Ts9GX0Y0voN8fMy1G49/yvFBj491mLX2oDNc5OmCcdV/vtRln1sgP3solEqk2we3DqEOmD9jMrAY6/AMpi8kT8MIhhuyKhUTAaAz0AcKXg+0YuEt37ZCofX9OhI4/zMdPViWaDD1oAAAAAA==',
  metadataXdr:
    'AAAAAgAAAAB+TTVNqDMakmLnKLrlTVqK06Nf4+hDpMUAA7GOxFqAtQAAAB5ycOTslq25rJKUQCZEWTzU92+4Asy5uTiQ59NWP3/kpOc7+vEcAaOHkoc2X/i/K8iurFyHSWm38Lzdc6pKHBmiAAAAAGsK578AAAAAAAAAAwAAAaIimUWRAAAAAKgkzRi8nXUGTSmaW1uspDvDqi8yaTgVPYwvm7XLbfAzAAAAQBbfd6kubxLacv5mBhw1UiHaExyHf97M9TxGxMhsukJb3CuTAWD/teTdLTfsK4UTlo4ggBgqqNZi6dgsjim+kQmyvUHM5GISnb4m7xRDP+Vc0iAQ1F7/Fdjm5zs5Tabb0HD6x10ZBFccTUZWCsw8ZfiFk9OcAiGULgby2Ls8dXs/AFsaxw3gtrOnZAAAAAAtt/meNCMAAAAAAAAAAAAPyrUAAABkAExLQAAAAMiceuWjzra7XuONNLMRuh7Zfnt3PjTYga1OE7PRl9GNL6DfHzMtRuPf8rxQY+PdZi19qAzXOTpgnHVf77UZZ9bID97KJRKpNsHtw6hDpg/YzKwGOvwDKYvJE/DCIYbsioVEwGgM9AHCl4PtGLhLd+2QqH1/ToSOP8zHT1Ylmgw9aAAAAAAAAAAAAAAAAXJw5OyWrbmskpRAJkRZPNT3b7gCzLm5OJDn01Y/f+SkAAAAAAAAAAAAAAAAAAAAAAAAAAElePiuAAAAAA==',
}

/** The real SDK client answering from that recording. Only the socket is replaced, so the SDK's
 *  own request path and its own XDR parser run exactly as they do against a live host. */
function recordedLedgerServer(): rpc.Server {
  const server = new rpc.Server('https://recorded.invalid/rpc')
  server.httpClient.post = (async () => ({
    data: { jsonrpc: '2.0', id: 1, result: PROTOCOL_30_LATEST_LEDGER },
    headers: {},
    config: {},
    status: 200,
    statusText: 'OK',
  })) as typeof server.httpClient.post
  return server
}

const baseDeps = (over: Partial<StellarSettleDeps> = {}): StellarSettleDeps => ({
  env: {},
  server: ledgerServer(EXPIRES_AT - 100),
  loadSpent: async () => [],
  persistSpent: async () => {},
  persist: async () => {},
  ...over,
})

// -- CAP-71: the ADDRESS_V2 and ADDRESS_WITH_DELEGATES arms ------------------------------
//
// SDK 17 records CAP-71 v2 credentials by default, and a stock @x402/stellar 2.32 buyer
// signs on the ADDRESS_V2 arm. The fixtures are real third-party testnet transactions
// (chains/stellar/fixtures/auth-v2-fixtures.ts), so the v2 payload is pinned to signatures a
// real wallet made, not to one this file computed and then agreed with. The synthetic entries
// below are signed only by keys derived from fixed seeds, which have never held anything;
// nothing here reaches a network.
//
// These assertions ride as subtests inside the existing top-level tests they extend, so the
// declared test count published in asp/proof.ts and the docs is unchanged.

const V2 = AUTH_V2_FACTS.V2_TRANSFER
const V2_REQ: StellarRequirements = { ...REQ, payTo: V2.payTo, maxAmountRequired: V2.amount }

/** The one authorization entry a fixture transaction carries, unwrapping a fee bump. */
function fixtureEntry(result: RpcTxResultFixture): xdr.SorobanAuthorizationEntry {
  const env = xdr.TransactionEnvelope.fromXDR(result.envelopeXdr, 'base64')
  const tx = env.type === 'envelopeTypeTxFeeBump' ? env.feeBump.tx.innerTx.v1.tx : xdr.expectUnionVariant(env, 'envelopeTypeTx').v1.tx
  const auth = xdr.expectUnionVariant(tx.operations[0].body, 'invokeHostFunction').invokeHostFunctionOp.auth
  assert.equal(auth.length, 1, `${result.txHash} carries exactly one authorization entry`)
  return auth[0]
}

/** The address credentials on any address arm; with delegates, the top-level ones. */
function credsOf(entry: xdr.SorobanAuthorizationEntry): xdr.SorobanAddressCredentials {
  const c = entry.credentials
  if (c.type === 'sorobanCredentialsAddress') return c.address
  if (c.type === 'sorobanCredentialsAddressV2') return c.addressV2
  if (c.type === 'sorobanCredentialsAddressWithDelegates') return c.addressWithDelegates.addressCredentials
  throw new Error(`no address credentials on ${c.type}`)
}

/** The same credentials and invocation on another arm. XDR values are immutable, so it is rebuilt. */
function onArm(
  entry: xdr.SorobanAuthorizationEntry,
  arm: 'address' | 'v2' | 'delegates',
  delegates: xdr.SorobanDelegateSignature[] = [],
): xdr.SorobanAuthorizationEntry {
  const ca = credsOf(entry)
  const credentials =
    arm === 'address'
      ? xdr.SorobanCredentials.sorobanCredentialsAddress(ca)
      : arm === 'v2'
        ? xdr.SorobanCredentials.sorobanCredentialsAddressV2(ca)
        : xdr.SorobanCredentials.sorobanCredentialsAddressWithDelegates(
            new xdr.SorobanAddressCredentialsWithDelegates({ addressCredentials: ca, delegates }),
          )
  return new xdr.SorobanAuthorizationEntry({ credentials, rootInvocation: entry.rootInvocation })
}

/**
 * A preimage built here, independently of settle.ts: 'legacy' is EnvelopeType 9, 'v2' is
 * EnvelopeType 10, which adds `address` between the expiry and the invocation.
 */
function preimageOf(
  kind: 'legacy' | 'v2',
  c: { nonce: bigint; signatureExpirationLedger: number; address: xdr.ScAddress },
  invocation: xdr.SorobanAuthorizedInvocation,
  passphrase: string = Networks.TESTNET,
): xdr.HashIdPreimage {
  const networkId = hash(Buffer.from(passphrase))
  return kind === 'legacy'
    ? xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
        new xdr.HashIdPreimageSorobanAuthorization({ networkId, nonce: c.nonce, signatureExpirationLedger: c.signatureExpirationLedger, invocation }),
      )
    : xdr.HashIdPreimage.envelopeTypeSorobanAuthorizationWithAddress(
        new xdr.HashIdPreimageSorobanAuthorizationWithAddress({
          networkId,
          nonce: c.nonce,
          signatureExpirationLedger: c.signatureExpirationLedger,
          address: c.address,
          invocation,
        }),
      )
}

const digestOf = (...args: Parameters<typeof preimageOf>): Buffer => Buffer.from(hash(preimageOf(...args).toXDR()))

/** The { public_key, signature } pairs of a classic-account signature, in order. */
function accountSigPairs(sig: xdr.ScVal): { signer: string; signature: Buffer }[] {
  return (xdr.expectUnionVariant(sig, 'scvVec').vec ?? []).map((m) => {
    const fields = xdr.expectUnionVariant(m, 'scvMap').map ?? []
    const field = (name: string) => {
      const f = fields.find((e) => e.key.type === 'scvSymbol' && e.key.sym.toString() === name)
      if (!f) throw new Error(`no ${name} in the signature map`)
      return Buffer.from(xdr.expectUnionVariant(f.val, 'scvBytes').bytes.toBytes())
    }
    return { signer: Address.account(field('public_key')).toString(), signature: field('signature') }
  })
}

/** A classic-account signature vec: one { public_key, signature } map per key, over `digest`. */
const accountSig = (keys: Keypair[], digest: Buffer): xdr.ScVal =>
  xdr.ScVal.scvVec(
    keys.map((kp) =>
      xdr.ScVal.scvMap([
        new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('public_key'), val: xdr.ScVal.scvBytes(kp.rawPublicKey()) }),
        new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('signature'), val: xdr.ScVal.scvBytes(kp.sign(digest)) }),
      ]),
    ),
  )

/** transfer(from, SELLER, PAID) on the testnet USDC SAC: exactly what REQ prices. */
const transferToSeller = (from: string): xdr.SorobanAuthorizedInvocation =>
  new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: new Address(SAC).toScAddress(),
        functionName: 'transfer',
        args: [new Address(from).toScVal(), new Address(SELLER).toScVal(), nativeToScVal(PAID, { type: 'i128' })],
      }),
    ),
    subInvocations: [],
  })

/**
 * An entry a throwaway key signs for itself, paying REQ exactly. `signOver` picks the payload
 * the signature covers and `preimageAddress` the address written into a v2 one, so a test can
 * build a signature over the wrong payload on purpose.
 */
function throwawayEntry(
  kp: Keypair,
  opts: { arm: 'address' | 'v2'; nonce: bigint; signOver: 'legacy' | 'v2'; preimageAddress?: string },
): xdr.SorobanAuthorizationEntry {
  const invocation = transferToSeller(kp.publicKey())
  const own = new Address(kp.publicKey()).toScAddress()
  const named = opts.preimageAddress ? new Address(opts.preimageAddress).toScAddress() : own
  const digest = digestOf(opts.signOver, { nonce: opts.nonce, signatureExpirationLedger: EXPIRES_AT, address: named }, invocation)
  const ca = new xdr.SorobanAddressCredentials({ address: own, nonce: opts.nonce, signatureExpirationLedger: EXPIRES_AT, signature: accountSig([kp], digest) })
  return new xdr.SorobanAuthorizationEntry({
    credentials: opts.arm === 'v2' ? xdr.SorobanCredentials.sorobanCredentialsAddressV2(ca) : xdr.SorobanCredentials.sorobanCredentialsAddress(ca),
    rootInvocation: invocation,
  })
}

const authPayload = (entry: xdr.SorobanAuthorizationEntry) => ({ authEntryXdr: entry.toXDR('base64') })

/** Verify against the V2_TRANSFER quote, with a ledger 100 behind its expiry unless told otherwise. */
const verifyV2 = (payloadIn: unknown, over: Partial<StellarSettleDeps> = {}, req: StellarRequirements = V2_REQ) =>
  verifyStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: req, payload: payloadIn, limits: LIMITS,
    deps: baseDeps({ server: ledgerServer(V2.expirationLedger - 100), ...over }),
  })

/** The real SDK client answering one recorded getTransaction, and NOT_FOUND for any other hash. */
function recordedTxServer(result: Record<string, unknown> & { txHash: string }): rpc.Server {
  const server = new rpc.Server('https://recorded.invalid/rpc')
  server.httpClient.post = (async (_url: string, body: unknown) => {
    const asked = (body as { params?: { hash?: string } } | undefined)?.params?.hash
    const answer =
      asked === result.txHash
        ? result
        : { status: 'NOT_FOUND', latestLedger: 0, latestLedgerCloseTime: '0', oldestLedger: 0, oldestLedgerCloseTime: '0' }
    return { data: { jsonrpc: '2.0', id: 1, result: answer }, headers: {}, config: {}, status: 200, statusText: 'OK' }
  }) as typeof server.httpClient.post
  return server
}

type ArchivedTx = { hash: string; envelopeXdr: string; resultXdr: string; resultMetaXdr: string | null; ledger: number; feeChargedStroops: string; archivedAt: string }

/**
 * The records in soroban/releases/tx-archive archived before this rail read CAP-71 arms (all
 * of them were written 2026-10-01 to 2026-10-04, ARCHIVE_FROZEN_BEFORE). A record archived
 * later, a v2 sale of our own for one, is not part of this frozen set, so it cannot move the
 * counts pinned on it.
 */
function archivedBeforeV2(): { chainId: string; rec: ArchivedTx }[] {
  const dir = new URL('../../../soroban/releases/tx-archive/', import.meta.url)
  const out: { chainId: string; rec: ArchivedTx }[] = []
  for (const chainId of ['stellar', 'stellar-testnet']) {
    for (const f of readdirSync(new URL(`${chainId}/`, dir)).filter((n) => n.endsWith('.json')).sort()) {
      const rec = JSON.parse(readFileSync(new URL(`${chainId}/${f}`, dir), 'utf8')) as ArchivedTx
      if (rec.archivedAt < ARCHIVE_FROZEN_BEFORE) out.push({ chainId, rec })
    }
  }
  return out
}

// ── decoding real bytes ──────────────────────────────────────────────────────────────

test('a real signed entry decodes to exactly what the buyer authorized', async (t) => {
  const p = parseStellarPayload(payload())
  assert.equal(p.ok, true)
  if (!p.ok) return
  const d = decodeAuthEntry(p.entry)
  assert.equal(d.ok, true, d.ok ? '' : d.reason)
  if (!d.ok) return
  assert.equal(d.auth.payer, BUYER)
  assert.equal(d.auth.nonce, NONCE)
  assert.equal(d.auth.expirationLedger, EXPIRES_AT)
  assert.equal(d.auth.contract, SAC)
  assert.equal(d.auth.fn, 'transfer')
  assert.equal(d.auth.from, BUYER)
  assert.equal(d.auth.to, SELLER)
  assert.equal(d.auth.amount, PAID)

  await t.test('ADDRESS_V2: a real v2 entry decodes to the same fields, read from addressV2', () => {
    const v2 = decodeAuthEntry(fixtureEntry(V2_TRANSFER))
    assert.equal(v2.ok, true, v2.ok ? '' : v2.reason)
    if (!v2.ok) return
    const { entry: _entry, ...fields } = v2.auth
    assert.deepEqual(fields, {
      payer: V2.payer,
      nonce: V2.nonce,
      expirationLedger: V2.expirationLedger,
      contract: V2.sac,
      fn: 'transfer',
      from: V2.payer,
      to: V2.payTo,
      amount: BigInt(V2.amount),
    })
    assert.equal(v2.auth.entry.credentials.type, 'sorobanCredentialsAddressV2')
  })

  // Every authorization entry we cited before this rail read ADDRESS_V2 (soroban/releases/
  // tx-archive): none is on a CAP-71 arm, so each must answer exactly as it did before.
  await t.test('unchanged: every archived authorization keeps its legacy verdict, and both archived sales still verify and confirm', async () => {
    const verdicts: Record<string, number> = {}
    const sales: { chainId: string; hash: string; auth: Extract<ReturnType<typeof decodeAuthEntry>, { ok: true }>['auth']; fee: string; rec: ArchivedTx }[] = []
    const archived = archivedBeforeV2()
    assert.equal(archived.length, 92)
    for (const { chainId, rec } of archived) {
      const chain = getChainById(chainId)!
      const parsed = TransactionBuilder.fromXDR(rec.envelopeXdr, networkPassphrase(chain))
      const inner = parsed instanceof FeeBumpTransaction ? parsed.innerTransaction : parsed
      for (const op of inner.operations) {
        if (op.type !== 'invokeHostFunction') continue
        for (const entry of op.auth ?? []) {
          assert.ok(['sorobanCredentialsAddress', 'sorobanCredentialsSourceAccount'].includes(entry.credentials.type), `${rec.hash} is not on a CAP-71 arm`)
          const got = decodeAuthEntry(entry)
          const k = got.ok ? 'ok' : got.code
          verdicts[k] = (verdicts[k] ?? 0) + 1
          if (!got.ok && got.code === 'source_account_credentials') {
            assert.equal(
              got.reason,
              'this entry uses source-account credentials, which authorize whoever submits the transaction. On this ' +
                'rail we submit, so that would make us the payer. Sign an address credential for your own account instead.',
            )
          }
          if (got.ok) sales.push({ chainId, hash: rec.hash, auth: got.auth, fee: rec.feeChargedStroops, rec })
        }
      }
    }
    assert.deepEqual(verdicts, { source_account_credentials: 44, wrong_invocation: 26, ok: 2 })
    assert.deepEqual(sales.map((s) => `${s.chainId}:${s.hash.slice(0, 8)}`).sort(), ['stellar-testnet:6d877992', 'stellar:f213371c'])
    for (const s of sales) {
      const chain = getChainById(s.chainId)!
      const other = getChainById(s.chainId === 'stellar' ? 'stellar-testnet' : 'stellar')!
      assert.deepEqual(verifyAuthSignature(chain, s.auth), { ok: true }, `${s.hash} verifies on its own network`)
      const elsewhere = verifyAuthSignature(other, s.auth)
      assert.equal(elsewhere.ok, false, `${s.hash} does not verify on the other network`)
      if (!elsewhere.ok) {
        assert.equal(
          elsewhere.reason,
          `the signature does not verify for ${s.auth.payer} over ${other.caip2}. If you signed against a different network passphrase, that is what this looks like.`,
        )
      }
      // The archived answer through the SDK's own getTransaction parser.
      const env = xdr.TransactionEnvelope.fromXDR(s.rec.envelopeXdr, 'base64')
      const server = recordedTxServer({
        status: 'SUCCESS', txHash: s.hash, latestLedger: s.rec.ledger + 10, latestLedgerCloseTime: '0',
        oldestLedger: s.rec.ledger - 10, oldestLedgerCloseTime: '0', ledger: s.rec.ledger, createdAt: '0',
        applicationOrder: 1, feeBump: env.type === 'envelopeTypeTxFeeBump',
        envelopeXdr: s.rec.envelopeXdr, resultXdr: s.rec.resultXdr, resultMetaXdr: s.rec.resultMetaXdr,
      })
      const expect: TransferExpectation = { sac: s.auth.contract, to: s.auth.to, from: s.auth.payer, amountRaw: s.auth.amount, authNonce: s.auth.nonce }
      const c = await confirmStellarTransfer(chain, s.hash, expect, { server, timeoutMs: 1, pollMs: 1, sleep: async () => {} })
      assert.equal(c.confirmed, true, c.confirmed ? '' : `${s.hash}: ${c.reason}`)
      if (c.confirmed) {
        assert.equal(c.authNonce, s.auth.nonce)
        assert.equal(c.feeChargedStroops, s.fee)
      }
    }
    assert.deepEqual(sales.map((s) => s.fee).sort(), ['22973', '23479'])
  })
})

test('a payload without authEntryXdr is refused rather than half-read', () => {
  for (const bad of [null, 'a string', {}, { authEntryXdr: '' }, { authEntryXdr: 'not-xdr' }]) {
    const r = parseStellarPayload(bad)
    assert.equal(r.ok, false, `${JSON.stringify(bad)} must not parse`)
  }
})

/**
 * Source-account credentials authorize whoever SUBMITS the transaction. On this rail we
 * submit, so accepting one would make us the payer of a transfer we are being asked to
 * broadcast. It is not a malformed payload; it is a well-formed authorization for the
 * wrong party, which is why it has its own code.
 */
test('source-account credentials are refused with their own reason', async (t) => {
  const entry = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: xdr.SorobanAuthorizationEntry.fromXDR(ENTRY, 'base64').rootInvocation,
  })
  const d = decodeAuthEntry(entry)
  assert.equal(d.ok, false)
  if (!d.ok) {
    assert.equal(d.code, 'source_account_credentials')
    assert.match(d.reason, /we submit, so that would make us the payer/)
  }

  // Delegated credentials get their own code, never this one. They used to share it, with a
  // reason about source accounts that described nothing the buyer had sent.
  await t.test('delegated: a real ADDRESS_WITH_DELEGATES entry is refused by name on both carriers', async () => {
    for (const carried of [{ transaction: WITH_DELEGATES.envelopeXdr }, authPayload(fixtureEntry(WITH_DELEGATES))]) {
      const r = await verifyV2(carried)
      assert.equal(r.isValid, false)
      if (r.isValid) continue
      assert.equal(r.code, 'delegated_credentials')
      assert.notEqual(r.code, 'source_account_credentials')
      assert.match(r.invalidReason, /delegated signers \(CAP-71 ADDRESS_WITH_DELEGATES\)/)
      assert.match(r.invalidReason, /plain address credential \(ADDRESS or ADDRESS_V2\)/)
      assert.match(r.invalidReason, /settled scheme/)
    }
  })

  // The refusal is about the arm, not about a bad signature: an entry whose every signature
  // verifies is refused the same way, and so is one with no delegates at all.
  await t.test('delegated: refused when every signature verifies, with no delegates, and for real v2 credentials relabeled', async () => {
    const payer = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 21))
    const delegate = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 22))
    const invocation = transferToSeller(payer.publicKey())
    const top = { nonce: 77n, signatureExpirationLedger: EXPIRES_AT, address: new Address(payer.publicKey()).toScAddress() }
    // One payload for the whole tree, bound to the TOP-LEVEL address (CAP-71-01).
    const p = digestOf('v2', top, invocation)
    const allValid = new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanCredentials.sorobanCredentialsAddressWithDelegates(
        new xdr.SorobanAddressCredentialsWithDelegates({
          addressCredentials: new xdr.SorobanAddressCredentials({ ...top, signature: accountSig([payer], p) }),
          delegates: [
            new xdr.SorobanDelegateSignature({
              address: new Address(delegate.publicKey()).toScAddress(),
              signature: accountSig([delegate], p),
              nestedDelegates: [],
            }),
          ],
        }),
      ),
      rootInvocation: invocation,
    })
    // The control: both signatures really do verify over that payload.
    const wd = xdr.expectUnionVariant(allValid.credentials, 'sorobanCredentialsAddressWithDelegates').addressWithDelegates
    for (const { signer, signature } of [...accountSigPairs(wd.addressCredentials.signature), ...accountSigPairs(wd.delegates[0].signature)]) {
      assert.equal(Keypair.fromPublicKey(signer).verify(p, signature), true)
    }
    const empty = onArm(throwawayEntry(payer, { arm: 'v2', nonce: 78n, signOver: 'v2' }), 'delegates', [])
    const relabeled = onArm(fixtureEntry(V2_TRANSFER), 'delegates', [])
    for (const [name, e, req] of [['all valid', allValid, REQ], ['no delegates', empty, REQ], ['relabeled v2', relabeled, V2_REQ]] as const) {
      const r = await verifyV2(authPayload(e), { server: ledgerServer(EXPIRES_AT - 100) }, req)
      assert.equal(r.isValid, false, name)
      if (!r.isValid) assert.equal(r.code, 'delegated_credentials', name)
    }
  })
})

/** The address credentials of an entry this file knows to carry them. */
function addressCredentials(entry: xdr.SorobanAuthorizationEntry): xdr.SorobanAddressCredentials {
  return xdr.expectUnionVariant(entry.credentials, 'sorobanCredentialsAddress').address
}

/**
 * The same entry with another signature in its address credentials. XDR values are immutable
 * since SDK 17, so a tampered entry is rebuilt rather than edited in place.
 */
function withSignature(entry: xdr.SorobanAuthorizationEntry, signature: xdr.ScVal): xdr.SorobanAuthorizationEntry {
  const ca = addressCredentials(entry)
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({ address: ca.address, nonce: ca.nonce, signatureExpirationLedger: ca.signatureExpirationLedger, signature }),
    ),
    rootInvocation: entry.rootInvocation,
  })
}

// ── the signature, checked against the real one ──────────────────────────────────────

test('the real signature verifies over the network it was signed for', async (t) => {
  const entry = xdr.SorobanAuthorizationEntry.fromXDR(ENTRY, 'base64')
  const d = decodeAuthEntry(entry)
  assert.equal(d.ok, true)
  if (!d.ok) return
  assert.deepEqual(verifyAuthSignature(CHAIN, d.auth), { ok: true })

  // The preimage is pinned to a signature a real wallet made, not to this file's reading of
  // CAP-71: the payer's key verifies over exactly one of the candidate payloads.
  await t.test('ADDRESS_V2: the payload is sha256 of the WithAddress preimage, pinned to a real signature', () => {
    const v2Entry = fixtureEntry(V2_TRANSFER)
    const ca = credsOf(v2Entry)
    const v2Pre = preimageOf('v2', ca, v2Entry.rootInvocation)
    const legacyPre = preimageOf('legacy', ca, v2Entry.rootInvocation)
    const v2Digest = digestOf('v2', ca, v2Entry.rootInvocation)
    const legacyDigest = digestOf('legacy', ca, v2Entry.rootInvocation)
    const pubnetDigest = digestOf('v2', ca, v2Entry.rootInvocation, Networks.PUBLIC)
    assert.equal(v2Digest.toString('hex'), V2.v2PayloadHex)
    assert.equal(legacyDigest.toString('hex'), V2.legacyPayloadHex)
    // The union discriminant leads the XDR: EnvelopeType 10 for v2, 9 for the legacy payload.
    assert.equal(Buffer.from(v2Pre.toXDR()).subarray(0, 4).toString('hex'), '0000000a')
    assert.equal(Buffer.from(legacyPre.toXDR()).subarray(0, 4).toString('hex'), '00000009')
    const [only, ...rest] = accountSigPairs(ca.signature)
    assert.equal(rest.length, 0)
    assert.equal(only.signer, V2.payer)
    const key = Keypair.fromPublicKey(V2.payer)
    assert.equal(key.verify(v2Digest, only.signature), true, 'the v2 payload is what the wallet signed')
    assert.equal(key.verify(legacyDigest, only.signature), false, 'the legacy payload is not')
    assert.equal(key.verify(pubnetDigest, only.signature), false, 'nor the v2 payload under the pubnet passphrase')
  })

  await t.test('ADDRESS_V2: the real v2 signature verifies on testnet and not on pubnet, with the v2 reason', () => {
    const v2 = decodeAuthEntry(fixtureEntry(V2_TRANSFER))
    assert.equal(v2.ok, true)
    if (!v2.ok) return
    assert.deepEqual(verifyAuthSignature(CHAIN, v2.auth), { ok: true })
    const r = verifyAuthSignature(PUBNET, v2.auth)
    assert.equal(r.ok, false)
    if (!r.ok) {
      assert.equal(
        r.reason,
        `the signature does not verify for ${V2.payer} over stellar:pubnet with the ADDRESS_V2 payload ` +
          '(ENVELOPE_TYPE_SOROBAN_AUTHORIZATION_WITH_ADDRESS, which includes your address). If you signed against a ' +
          'different network passphrase, or signed the legacy payload for an ADDRESS_V2 entry, that is what this looks like.',
      )
      assert.match(r.reason, /ADDRESS_V2 payload/)
      assert.match(r.reason, /different network passphrase/)
    }
  })

  await t.test('only the two address arms are checked; any other arm is refused, never thrown on', () => {
    const real = decodeAuthEntry(entry)
    assert.equal(real.ok, true)
    if (!real.ok) return
    const asSource = { ...real.auth, entry: new xdr.SorobanAuthorizationEntry({ credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(), rootInvocation: entry.rootInvocation }) }
    const asDelegated = { ...real.auth, entry: onArm(entry, 'delegates') }
    assert.deepEqual(verifyAuthSignature(CHAIN, asSource), {
      ok: false,
      reason: 'only ADDRESS and ADDRESS_V2 signatures are checked here; this entry is sorobanCredentialsSourceAccount',
    })
    assert.deepEqual(verifyAuthSignature(CHAIN, asDelegated), {
      ok: false,
      reason: 'only ADDRESS and ADDRESS_V2 signatures are checked here; this entry is sorobanCredentialsAddressWithDelegates',
    })
  })
})

/**
 * The load-bearing property of a rail that sells on two networks: the network id is inside
 * the preimage, so the SAME bytes that are valid on testnet must be worthless on pubnet.
 * If this ever passes, a buyer can pay us in play money and get a real answer.
 */
test('a testnet signature does not verify against pubnet', () => {
  const entry = xdr.SorobanAuthorizationEntry.fromXDR(ENTRY, 'base64')
  const d = decodeAuthEntry(entry)
  assert.equal(d.ok, true)
  if (!d.ok) return
  const r = verifyAuthSignature(PUBNET, d.auth)
  assert.equal(r.ok, false)
  if (!r.ok) assert.match(r.reason, /different network passphrase/)
})

test('one flipped byte in the signature is caught', async (t) => {
  const real = xdr.SorobanAuthorizationEntry.fromXDR(ENTRY, 'base64')
  // A real entry wraps the {public_key, signature} map in a VEC, because Soroban allows an
  // account to satisfy one authorization with several signatures. Reading it as a bare map
  // throws, which is how this test found out rather than assuming.
  const sigVec = xdr.expectUnionVariant(addressCredentials(real).signature, 'scvVec').vec!
  const sigMap = [...xdr.expectUnionVariant(sigVec[0], 'scvMap').map!]
  const sigBytes = Buffer.from(xdr.expectUnionVariant(sigMap[1].val, 'scvBytes').bytes.toBytes())
  sigBytes[0] ^= 0x01
  sigMap[1] = new xdr.ScMapEntry({ key: sigMap[1].key, val: xdr.ScVal.scvBytes(sigBytes) })
  const entry = withSignature(real, xdr.ScVal.scvVec([xdr.ScVal.scvMap(sigMap)]))

  const d = decodeAuthEntry(entry)
  assert.equal(d.ok, true)
  if (!d.ok) return
  const r = verifyAuthSignature(CHAIN, d.auth)
  assert.equal(r.ok, false)
  if (!r.ok) assert.match(r.reason, /does not verify/)

  await t.test('ADDRESS_V2: neither arm accepts the other arm\'s payload', () => {
    // The real v2 credentials relabeled onto the legacy arm: a real signature, over the
    // wrong payload for that arm. Refused with the legacy reason, byte for byte.
    const v2AsLegacy = decodeAuthEntry(onArm(fixtureEntry(V2_TRANSFER), 'address'))
    assert.equal(v2AsLegacy.ok, true)
    if (v2AsLegacy.ok) {
      assert.deepEqual(verifyAuthSignature(CHAIN, v2AsLegacy.auth), {
        ok: false,
        reason: `the signature does not verify for ${V2.payer} over stellar:testnet. If you signed against a different network passphrase, that is what this looks like.`,
      })
    }
    // Our own legacy settlement 3da74634 relabeled onto ADDRESS_V2: refused with the v2 reason.
    const legacyAsV2 = decodeAuthEntry(onArm(xdr.SorobanAuthorizationEntry.fromXDR(ENTRY, 'base64'), 'v2'))
    assert.equal(legacyAsV2.ok, true)
    if (legacyAsV2.ok) {
      const r = verifyAuthSignature(CHAIN, legacyAsV2.auth)
      assert.equal(r.ok, false)
      if (!r.ok) assert.match(r.reason, new RegExp(`^the signature does not verify for ${BUYER} over stellar:testnet with the ADDRESS_V2 payload`))
    }
    // A fresh ADDRESS_V2 entry whose key signed the legacy payload instead.
    const kp = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 23))
    const legacySigned = decodeAuthEntry(throwawayEntry(kp, { arm: 'v2', nonce: 1n, signOver: 'legacy' }))
    assert.equal(legacySigned.ok, true)
    if (legacySigned.ok) {
      const r = verifyAuthSignature(CHAIN, legacySigned.auth)
      assert.equal(r.ok, false)
      if (!r.ok) assert.match(r.reason, /signed the legacy payload for an ADDRESS_V2 entry/)
    }
  })

  await t.test('ADDRESS_V2: a v2 payload naming another address is a bad signature; naming your own passes', async () => {
    const kp = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 24))
    // Signed over a WithAddress preimage that names the payee, while credentialed to itself.
    const wrong = await verifyStellarPayment({
      chain: CHAIN, token: TOKEN, requirements: REQ, limits: LIMITS, deps: baseDeps(),
      payload: authPayload(throwawayEntry(kp, { arm: 'v2', nonce: 2n, signOver: 'v2', preimageAddress: SELLER })),
    })
    assert.equal(wrong.isValid, false)
    if (!wrong.isValid) {
      assert.equal(wrong.code, 'bad_signature')
      assert.match(wrong.invalidReason, /with the ADDRESS_V2 payload/)
    }
    // The control: the same key over its own address is a payment.
    const right = await verifyStellarPayment({
      chain: CHAIN, token: TOKEN, requirements: REQ, limits: LIMITS, deps: baseDeps(),
      payload: authPayload(throwawayEntry(kp, { arm: 'v2', nonce: 2n, signOver: 'v2' })),
    })
    assert.equal(right.isValid, true, right.isValid ? '' : right.invalidReason)
    if (right.isValid) assert.equal(right.auth.payer, kp.publicKey())
  })
})

/**
 * A valid signature by the WRONG key. This is the attack the shape check alone would miss:
 * the entry is credentialed to the buyer, the bytes are a real ed25519 signature, and only
 * comparing the embedded public key to the credentialed address catches it.
 */
test('a real signature from a different key does not pass as the payer', async (t) => {
  const real = xdr.SorobanAuthorizationEntry.fromXDR(ENTRY, 'base64')
  const attacker = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 7))
  const ca = addressCredentials(real)
  const digest = hash(
    xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
      new xdr.HashIdPreimageSorobanAuthorization({
        networkId: hash(Buffer.from(Networks.TESTNET)),
        nonce: ca.nonce,
        signatureExpirationLedger: ca.signatureExpirationLedger,
        invocation: real.rootInvocation,
      }),
    ).toXDR(),
  )
  const entry = withSignature(
    real,
    xdr.ScVal.scvVec([
      xdr.ScVal.scvMap([
        new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('public_key'), val: xdr.ScVal.scvBytes(attacker.rawPublicKey()) }),
        new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('signature'), val: xdr.ScVal.scvBytes(attacker.sign(digest)) }),
      ]),
    ]),
  )

  const d = decodeAuthEntry(entry)
  assert.equal(d.ok, true)
  if (!d.ok) return
  const r = verifyAuthSignature(CHAIN, d.auth)
  assert.equal(r.ok, false, 'a valid signature by the wrong key must not be accepted')
  if (!r.ok) assert.match(r.reason, /credentialed to .* but signed by/)

  await t.test('ADDRESS_V2: a valid signature over the right v2 payload by the wrong key is not the payer', () => {
    const v2Entry = fixtureEntry(V2_TRANSFER)
    const ca = credsOf(v2Entry)
    const attacker = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 25))
    const forged = new xdr.SorobanAuthorizationEntry({
      credentials: xdr.SorobanCredentials.sorobanCredentialsAddressV2(
        new xdr.SorobanAddressCredentials({
          address: ca.address,
          nonce: ca.nonce,
          signatureExpirationLedger: ca.signatureExpirationLedger,
          signature: accountSig([attacker], digestOf('v2', ca, v2Entry.rootInvocation)),
        }),
      ),
      rootInvocation: v2Entry.rootInvocation,
    })
    const d = decodeAuthEntry(forged)
    assert.equal(d.ok, true)
    if (!d.ok) return
    const v = verifyAuthSignature(CHAIN, d.auth)
    assert.equal(v.ok, false)
    if (!v.ok) assert.match(v.reason, /credentialed to .* but signed by/)
  })

  // Multisig is refused on both arms alike: every signature must be the payer's own key. The
  // real entry carries an extra signer first and the master key second, both valid on chain.
  await t.test('ADDRESS_V2: a real two-signer v2 entry is refused, with the same reason the legacy arm gives', () => {
    const two = fixtureEntry(V2_TWO_SIGNERS)
    const facts = AUTH_V2_FACTS.V2_TWO_SIGNERS
    assert.deepEqual(accountSigPairs(credsOf(two).signature).map((s) => s.signer), [facts.extraSigner, facts.payer])
    const reasons = [two, onArm(two, 'address')].map((e) => {
      const d = decodeAuthEntry(e)
      assert.equal(d.ok, true)
      if (!d.ok) return ''
      const v = verifyAuthSignature(CHAIN, d.auth)
      assert.equal(v.ok, false)
      return v.ok ? '' : v.reason
    })
    assert.equal(reasons[0], `the entry is credentialed to ${facts.payer} but signed by ${facts.extraSigner}`)
    assert.equal(reasons[1], reasons[0])
  })
})

// ── verify, end to end ───────────────────────────────────────────────────────────────

test('a payment matching the quote verifies', async (t) => {
  const r = await verifyStellarPayment({ chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS, deps: baseDeps() })
  assert.equal(r.isValid, true, r.isValid ? '' : r.invalidReason)
  if (r.isValid) {
    assert.equal(r.auth.payer, BUYER)
    assert.equal(r.key, stellarPaymentKey('stellar:testnet', SAC, BUYER, NONCE))
  }

  await t.test('ADDRESS_V2: a real v2 payment verifies on both carriers, and through a fee bump', async () => {
    const key = stellarPaymentKey('stellar:testnet', SAC, V2.payer, V2.nonce)
    for (const carried of [{ transaction: V2_TRANSFER.envelopeXdr }, authPayload(fixtureEntry(V2_TRANSFER))]) {
      const v = await verifyV2(carried)
      assert.equal(v.isValid, true, v.isValid ? '' : v.invalidReason)
      if (v.isValid) {
        assert.equal(v.auth.payer, V2.payer)
        assert.equal(v.key, key, 'the replay key has no arm in it, exactly as for a legacy entry')
      }
    }
    // The relayer-submitted one: the envelope is a fee bump, and the entry is read through it.
    const bumped = AUTH_V2_FACTS.V2_FEE_BUMP
    const v = await verifyV2(
      { transaction: V2_FEE_BUMP.envelopeXdr },
      { server: ledgerServer(bumped.expirationLedger - 100) },
      { ...REQ, payTo: bumped.payTo, maxAmountRequired: bumped.amount },
    )
    assert.equal(v.isValid, true, v.isValid ? '' : v.invalidReason)
    if (v.isValid) assert.equal(v.key, stellarPaymentKey('stellar:testnet', SAC, bumped.payer, bumped.nonce))
  })
})

test('requirements naming another network are refused before anything is decoded', async () => {
  const r = await verifyStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: { ...REQ, network: 'stellar:pubnet' },
    payload: payload(), limits: LIMITS, deps: baseDeps(),
  })
  assert.equal(r.isValid, false)
  if (!r.isValid) assert.equal(r.code, 'unsupported_network')
})

test('paying the right amount to the wrong account is not a payment to us', async () => {
  const r = await verifyStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: { ...REQ, payTo: BUYER },
    payload: payload(), limits: LIMITS, deps: baseDeps(),
  })
  assert.equal(r.isValid, false)
  if (!r.isValid) assert.equal(r.code, 'wrong_recipient')
})

test('exact means exact, in both directions', async () => {
  for (const [asked, label] of [['2400000', 'underpay'], ['2600000', 'overpay']] as const) {
    const r = await verifyStellarPayment({
      chain: CHAIN, token: TOKEN, requirements: { ...REQ, maxAmountRequired: asked },
      payload: payload(), limits: LIMITS, deps: baseDeps(),
    })
    assert.equal(r.isValid, false, `${label} must be refused`)
    if (!r.isValid) assert.equal(r.code, 'wrong_amount')
  }
})

test('an authorization for a different contract is not our asset', async () => {
  const other: SettlementToken = { ...TOKEN, address: 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC' }
  const r = await verifyStellarPayment({ chain: CHAIN, token: other, requirements: { ...REQ, asset: other.address }, payload: payload(), limits: LIMITS, deps: baseDeps() })
  assert.equal(r.isValid, false)
  if (!r.isValid) assert.equal(r.code, 'unsupported_asset')
})

test('a signature whose expiry the ledger has passed is expired, not merely tight', async (t) => {
  const r = await verifyStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: baseDeps({ server: ledgerServer(EXPIRES_AT + 1) }),
  })
  assert.equal(r.isValid, false)
  if (!r.isValid) {
    assert.equal(r.code, 'expired')
    assert.match(r.invalidReason, /the network is at/)
  }

  // The same decision when the ledger comes from the SDK's own parse of what testnet serves
  // today. On an SDK that cannot decode a protocol 30 header this answers rpc_error instead.
  const live = await verifyStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: baseDeps({ server: recordedLedgerServer() }),
  })
  assert.equal(live.isValid, false)
  if (!live.isValid) {
    assert.equal(live.code, 'expired', live.invalidReason)
    assert.equal(
      live.invalidReason,
      `the signature expired at ledger ${EXPIRES_AT}; the network is at ${PROTOCOL_30_LATEST_LEDGER.sequence}`,
    )
  }

  // The expiry is read from addressV2 and judged exactly as a legacy one: valid against the
  // ledger the real SDK parses today, expired at its own expiry ledger, too tight inside the
  // headroom.
  await t.test('ADDRESS_V2: a v2 expiry is judged by the same ledger rules', async () => {
    const carried = authPayload(fixtureEntry(V2_TRANSFER))
    const now = await verifyV2(carried, { server: recordedLedgerServer() })
    assert.equal(now.isValid, true, now.isValid ? '' : now.invalidReason)
    const atExpiry = await verifyV2(carried, { server: ledgerServer(V2.expirationLedger) })
    assert.equal(atExpiry.isValid, false)
    if (!atExpiry.isValid) {
      assert.equal(atExpiry.code, 'expired')
      assert.equal(atExpiry.invalidReason, `the signature expired at ledger ${V2.expirationLedger}; the network is at ${V2.expirationLedger}`)
    }
    const tight = await verifyV2(carried, { server: ledgerServer(V2.expirationLedger - 5) })
    assert.equal(tight.isValid, false)
    if (!tight.isValid) assert.equal(tight.code, 'expiring_too_soon')
  })
})

/**
 * The headroom guard, in LEDGERS. Nine left against a floor of ten: still valid, and still
 * refused, because a signature that expires while we are submitting costs us the fee and
 * shows the buyer a failure indistinguishable from a bad signature.
 */
test('a signature with too few ledgers left is refused before we spend a fee on it', async () => {
  const r = await verifyStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: baseDeps({ server: ledgerServer(EXPIRES_AT - 9) }),
  })
  assert.equal(r.isValid, false)
  if (!r.isValid) {
    assert.equal(r.code, 'expiring_too_soon')
    assert.match(r.invalidReason, /Nothing was broadcast/)
  }
})

test('an authorization already in the spent set cannot be redeemed twice', async (t) => {
  const key = stellarPaymentKey('stellar:testnet', SAC, BUYER, NONCE)
  const r = await verifyStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: baseDeps({ loadSpent: async () => [key] }),
  })
  assert.equal(r.isValid, false)
  if (!r.isValid) assert.equal(r.code, 'already_redeemed')

  // The host keys a consumed nonce by address and nonce, with no arm, so ours does too: a
  // nonce spent on one arm is spent on the other.
  await t.test('ADDRESS_V2: one nonce is one redemption, whichever arm carries it', async () => {
    const spentV2 = await verifyV2(authPayload(fixtureEntry(V2_TRANSFER)), {
      loadSpent: async () => [stellarPaymentKey('stellar:testnet', SAC, V2.payer, V2.nonce)],
    })
    assert.equal(spentV2.isValid, false)
    if (!spentV2.isValid) assert.equal(spentV2.code, 'already_redeemed')

    const kp = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 26))
    const legacy = throwawayEntry(kp, { arm: 'address', nonce: 4242n, signOver: 'legacy' })
    const v2 = throwawayEntry(kp, { arm: 'v2', nonce: 4242n, signOver: 'v2' })
    const verify = (e: xdr.SorobanAuthorizationEntry, spent: string[]) =>
      verifyStellarPayment({ chain: CHAIN, token: TOKEN, requirements: REQ, payload: authPayload(e), limits: LIMITS, deps: baseDeps({ loadSpent: async () => spent }) })
    const first = await verify(legacy, [])
    const firstV2 = await verify(v2, [])
    assert.equal(first.isValid, true, first.isValid ? '' : first.invalidReason)
    assert.equal(firstV2.isValid, true, firstV2.isValid ? '' : firstV2.invalidReason)
    if (!first.isValid || !firstV2.isValid) return
    assert.equal(firstV2.key, first.key)
    assert.equal(first.key, stellarPaymentKey('stellar:testnet', SAC, kp.publicKey(), '4242'))
    for (const [spentBy, again] of [[first.key, v2], [firstV2.key, legacy]] as const) {
      const second = await verify(again, [spentBy])
      assert.equal(second.isValid, false)
      if (!second.isValid) assert.equal(second.code, 'already_redeemed')
    }
  })
})

/**
 * Fail CLOSED. An unreadable replay guard means we cannot know whether this was redeemed,
 * and the only safe answer to that is no. The dangerous alternative reads as resilience.
 */
test('an unreadable replay guard refuses rather than passing', async () => {
  const r = await verifyStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: baseDeps({ loadSpent: async () => { throw new Error('db down') } }),
  })
  assert.equal(r.isValid, false)
  if (!r.isValid) {
    assert.equal(r.code, 'rpc_error')
    assert.match(r.invalidReason, /refusing rather than risking a replay/)
  }
})

test('the replay key is namespaced so it cannot collide with the EVM rails', () => {
  const key = stellarPaymentKey('stellar:testnet', SAC, BUYER, NONCE)
  assert.equal(key, `stellar:testnet/sep41:${SAC}/soroban-auth/${BUYER}/${NONCE}`.toLowerCase())
  assert.doesNotMatch(key, /erc20|3009|^0x/)
})

/**
 * The bug this test exists for, which a unit suite could not have found: persistSpentPayment
 * lowercases what it stores, having been written for EVM hashes where that is free. A
 * StrKey is case-significant, so a key written through that normaliser came back different
 * from the one we compare against, and our own replay guard never fired on Stellar at all.
 * It surfaced only by replaying a real payment against the live rail.
 *
 * The property, stated so it cannot regress: a key must survive the store's normalisation
 * unchanged. Anything else means writing one string and reading for another.
 */
test('the replay key survives the durable store normalisation unchanged', () => {
  const key = stellarPaymentKey('stellar:testnet', SAC, BUYER, NONCE)
  assert.equal(key, key.toLowerCase(), 'persistSpentPayment lowercases; a key that changes there is never found again')
  // And still unique: base32 A-Z2-7 maps one-to-one onto lowercase, so nothing collides.
  const other = stellarPaymentKey('stellar:testnet', SAC, SELLER, NONCE)
  assert.notEqual(key, other)
})

// ── settle, and what "settled" is allowed to mean ────────────────────────────────────

const settleDeps = (over: Partial<StellarSettleDeps> = {}): StellarSettleDeps =>
  baseDeps({
    broadcaster: 'oz',
    ozSubmit: async () => ({ ok: true, txHash: TX }),
    env: { X402_STELLAR_TESTNET_OZ_KEY: 'test-key' },
    meta: { tool: 'find_agent', baseUsd: 0.25 },
    ...over,
  })

const confirmed = (over: Record<string, unknown> = {}) =>
  (async () => ({
    confirmed: true, txHash: TX, ledger: 4_147_945, from: BUYER,
    amountRaw: PAID.toString(), asset: SAC, authNonce: NONCE, ...over,
  })) as never

test('a settlement is a sale only when our own read confirms it', async () => {
  const rows: unknown[] = []
  const r = await settleStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: settleDeps({ confirm: confirmed(), persist: async (rec) => { rows.push(rec) } }),
  })
  assert.equal(r.success, true, r.success ? '' : r.errorReason)
  if (r.success) {
    assert.equal(r.transaction, TX)
    assert.equal(r.ledger, 4_147_945)
    assert.equal(r.broadcaster, 'oz')
    assert.match(r.explorerUrl, /stellar\.expert.*\/tx\//)
  }
  assert.equal(rows.length, 1)
  const rec = rows[0] as Record<string, unknown>
  assert.equal(rec.outcome, 'settled')
  // The field that makes the sentence mean something when a third party moved the money.
  assert.equal(rec.confirmedBy, 'soroban-rpc')
  assert.equal(rec.broadcaster, 'oz')
})

/**
 * The deliberate negative test the plan calls the whole honesty posture in one case: a
 * broadcaster claims success with a hash that never landed. Nothing may be sold, and the
 * row must say ambiguous rather than reverted, because "we could not see it" is not
 * "the ledger rejected it".
 */
test('a facilitator reporting a hash that never landed sells nothing', async () => {
  const rows: Record<string, unknown>[] = []
  const r = await settleStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: settleDeps({
      confirm: (async () => ({ confirmed: false, txHash: TX, code: 'not_found', reason: 'not visible after 30s' })) as never,
      persist: async (rec) => { rows.push(rec as unknown as Record<string, unknown>) },
    }),
  })
  assert.equal(r.success, false)
  if (!r.success) {
    assert.equal(r.code, 'unconfirmed')
    assert.equal(r.ambiguous, true)
    assert.equal(r.transaction, TX)
  }
  assert.equal(rows[0].outcome, 'ambiguous')
})

test('a transaction that landed and failed is reverted, which is a decision', async () => {
  const rows: Record<string, unknown>[] = []
  const r = await settleStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: settleDeps({
      confirm: (async () => ({ confirmed: false, txHash: TX, code: 'tx_failed', reason: 'landed and failed', ledger: 4_147_945 })) as never,
      persist: async (rec) => { rows.push(rec as unknown as Record<string, unknown>) },
    }),
  })
  assert.equal(r.success, false)
  if (!r.success) {
    assert.equal(r.code, 'settlement_failed')
    assert.equal(r.ambiguous, undefined, 'a landed failure is not ambiguous')
  }
  assert.equal(rows[0].outcome, 'reverted')
})

/**
 * The blindness codes must not be collapsible into the verdict code. This is the same
 * distinction confirm.ts draws between no_event_data and no_matching_transfer, enforced one
 * layer up so a future edit cannot quietly merge them.
 */
test('every unconfirmed reason stays unconfirmed, and only tx_failed reverts', async () => {
  for (const code of ['not_found', 'beyond_retention', 'no_matching_transfer', 'no_event_data', 'wrong_authorization', 'unreachable']) {
    const rows: Record<string, unknown>[] = []
    const r = await settleStellarPayment({
      chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
      deps: settleDeps({
        confirm: (async () => ({ confirmed: false, txHash: TX, code, reason: code })) as never,
        persist: async (rec) => { rows.push(rec as unknown as Record<string, unknown>) },
      }),
    })
    assert.equal(r.success, false)
    if (!r.success) assert.equal(r.code, 'unconfirmed', `${code} must not read as a decision`)
    assert.equal(rows[0].outcome, 'ambiguous', `${code} must not be recorded as reverted`)
  }
})

test('a chain with no fee payer and no OZ key refuses cleanly instead of crashing', async () => {
  const r = await settleStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: baseDeps({ env: {}, confirm: confirmed() }),
  })
  assert.equal(r.success, false)
  if (!r.success) {
    assert.equal(r.code, 'no_broadcaster')
    assert.match(r.errorReason, /Nothing was\s+submitted and nothing was charged/)
  }
})

test('X402_STELLAR_FACILITATOR=oz without a key does not silently fall back to us', async () => {
  const r = await settleStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: baseDeps({
      // A real fee-payer key is present on purpose: the assertion is that OZ mode does NOT fall
      // back to it. Generated per run so nothing seed-shaped sits in the source.
      env: { X402_STELLAR_FACILITATOR: 'oz', X402_STELLAR_TESTNET_FEE_PAYER: Keypair.random().secret() },
      confirm: confirmed(),
    }),
  })
  assert.equal(r.success, false)
  if (!r.success) assert.equal(r.code, 'no_broadcaster')
})

test('an OZ refusal is reported as a broadcast failure and records nothing', async () => {
  const rows: unknown[] = []
  const r = await settleStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: settleDeps({
      ozSubmit: async () => ({ ok: false, reason: 'channel out of funds' }),
      persist: async (rec) => { rows.push(rec) },
    }),
  })
  assert.equal(r.success, false)
  if (!r.success) {
    assert.equal(r.code, 'broadcast_failed')
    assert.match(r.errorReason, /channel out of funds/)
  }
  assert.equal(rows.length, 0, 'nothing was broadcast, so there is nothing to record')
})

/**
 * An OZ REFUSAL and an OZ THROW are different things and must not share an answer.
 *
 * A refusal is decided: they looked at it and said no, so nothing was submitted. A throw is
 * not: the request may never have left, or it may have arrived and the response not come
 * back, and nothing on this side can tell those apart. broadcastOurselves has said exactly
 * that in a comment since it was written and returns `ambiguous`. The OZ path returned a
 * plain broadcast_failed, so the caller answered 502 and told a buyer their payment had
 * failed when OZ may well have submitted it.
 */
test('an OZ throw is undecided, not a failure', async () => {
  const rows: { outcome?: string }[] = []
  const r = await settleStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: settleDeps({
      ozSubmit: async () => { throw new Error('socket hang up') },
      persist: async (rec) => { rows.push(rec as { outcome?: string }) },
    }),
  })
  assert.equal(r.success, false)
  if (!r.success) {
    assert.equal(r.ambiguous, true, 'a throw cannot be reported as a decided failure')
    assert.equal(r.code, 'unconfirmed')
    assert.match(r.errorReason, /cannot tell whether it submitted/)
    assert.equal(r.transaction, undefined, 'OZ assembles the envelope, so there is no hash to hand back')
  }
  // No hash means no row anyone could act on, which is the same rule the native path uses.
  assert.equal(rows.length, 0)
})

test('an OZ refusal is still decided, so the two do not collapse into one answer', async () => {
  const r = await settleStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: settleDeps({ ozSubmit: async () => ({ ok: false, reason: 'channel out of funds' }) }),
  })
  assert.equal(r.success, false)
  if (!r.success) {
    assert.equal(r.code, 'broadcast_failed')
    assert.notEqual(r.ambiguous, true, 'OZ answered, so this is a verdict and not an unknown')
  }
})

test('a verify failure never reaches a broadcaster', async () => {
  let called = false
  const r = await settleStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: { ...REQ, payTo: BUYER }, payload: payload(), limits: LIMITS,
    deps: settleDeps({ ozSubmit: async () => { called = true; return { ok: true, txHash: TX } } }),
  })
  assert.equal(r.success, false)
  assert.equal(called, false, 'a payment to the wrong account must not be broadcast')
})

test('the replay key is written only after the money is confirmed', async () => {
  const written: string[] = []
  await settleStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: settleDeps({
      confirm: (async () => ({ confirmed: false, txHash: TX, code: 'not_found', reason: 'x' })) as never,
      persistSpent: async (k: string) => { written.push(k) },
    }),
  })
  // Not deepEqual against [], which narrows `written` to never[] for the rest of the test.
  assert.equal(written.length, 0, 'an unconfirmed settlement must stay redeemable')

  await settleStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: settleDeps({ confirm: confirmed(), persistSpent: async (k: string) => { written.push(k) } }),
  })
  // TWO keys, and the second is the fix for a real hole found by an adversarial review and
  // then reproduced live: the authorization namespace and the hash namespace were disjoint,
  // so a transaction we broadcast and were paid for could be re-presented on the `settled`
  // scheme and sell the tool again. Burning both is what makes one payment one sale.
  assert.deepEqual(written.sort(), [
    stellarPaymentKey('stellar:testnet', SAC, BUYER, NONCE),
    stellarTxKey('stellar:testnet', TX),
  ].sort())
})

/**
 * The hole itself, as a test. Settle through soroban-auth, then try the same hash on the
 * settled scheme against the spent set the first path actually wrote.
 */
test('a payment we already settled cannot be re-sold through the settled scheme', async () => {
  const spent: string[] = []
  const VAULT_ISH = 'CAIL6ECRAB5FUURQ54R7OTZPXRRCDO2S353YT6N6UZUWIBDG2ZOEB4UI'
  await settleStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: settleDeps({ confirm: confirmed(), persistSpent: async (k: string) => { spent.push(k) } }),
  })
  const again = await redeemStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, txHash: TX, from: VAULT_ISH,
    deps: baseDeps({ loadSpent: async () => spent, confirm: confirmed() }),
  })
  assert.equal(again.success, false, 'one payment, one sale')
  if (!again.success) assert.equal(again.code, 'already_redeemed')
})

/**
 * The restriction that closes the hole at its source rather than after the fact. A plain
 * account can sign an authorization entry, so it never needs the weaker binding; letting one
 * in is what made a gasless purchase re-presentable at all.
 */
test('the settled scheme refuses an account payer and points at the better path', async () => {
  const r = await redeemStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, txHash: TX, from: BUYER,
    deps: redeemDeps(),
  })
  assert.equal(r.success, false)
  if (!r.success) {
    assert.equal(r.code, 'malformed_payload')
    assert.match(r.errorReason, /not a Soroban contract id/)
    assert.match(r.errorReason, /send authEntryXdr instead/)
  }
})

test('a failed replay-guard write is loud but does not undo a completed sale', async () => {
  const r = await settleStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: settleDeps({
      confirm: confirmed(),
      persistSpent: async () => { throw new Error('db down') },
    }),
  })
  assert.equal(r.success, true, 'the money moved; a bookkeeping failure must not report otherwise')
})

// ── the `settled` scheme: a payment the buyer already made ───────────────────────────

test('the scheme is decided by what the payload carries, not by what it claims', () => {
  assert.deepEqual(schemeOf({ authEntryXdr: ENTRY }), { ok: true, scheme: 'soroban-auth' })
  assert.deepEqual(schemeOf({ txHash: TX }), { ok: true, scheme: 'settled' })
  // Both is refused rather than resolved in someone's favour: there is no reading of that
  // payload where guessing is better than asking.
  const both = schemeOf({ authEntryXdr: ENTRY, txHash: TX })
  assert.equal(both.ok, false)
  if (!both.ok) assert.match(both.reason, /send one/)
  assert.equal(schemeOf({}).ok, false)
  assert.equal(schemeOf(null).ok, false)
})

// ── the canonical @x402/stellar carrier: payload.transaction ─────────────────────────
//
// A stock @x402/stellar client puts the whole signed envelope on the wire as
// `{ transaction }` rather than sending the bare entry. These tests build such an
// envelope around the SAME real ENTRY the rest of this file uses, so a client that
// never heard of this rail and a client written against it end up at one decoder.

/** Wrap entries in a v1 envelope the way a stock client would. */
function envelopeAround(entries: xdr.SorobanAuthorizationEntry[], opts: { extraOp?: boolean; wrongOp?: boolean } = {}): string {
  const source = new Account(Keypair.random().publicKey(), '1')
  const fn = xdr.expectUnionVariant(xdr.SorobanAuthorizationEntry.fromXDR(ENTRY, 'base64').rootInvocation.function, 'sorobanAuthorizedFunctionTypeContractFn').contractFn
  const host = xdr.HostFunction.hostFunctionTypeInvokeContract(
    new xdr.InvokeContractArgs({ contractAddress: fn.contractAddress, functionName: fn.functionName, args: fn.args }),
  )
  const b = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
  if (opts.wrongOp) b.addOperation(Operation.bumpSequence({ bumpTo: '2' }))
  else b.addOperation(Operation.invokeHostFunction({ func: host, auth: entries }))
  if (opts.extraOp) b.addOperation(Operation.bumpSequence({ bumpTo: '3' }))
  return b.setTimeout(30).build().toEnvelope().toXDR('base64')
}

test('an envelope and a bare entry are the same authorization to this rail', () => {
  const entry = xdr.SorobanAuthorizationEntry.fromXDR(ENTRY, 'base64')
  const viaEnvelope = parseStellarPayload({ transaction: envelopeAround([entry]) })
  const viaEntry = parseStellarPayload({ authEntryXdr: ENTRY })
  assert.equal(viaEnvelope.ok, true)
  assert.equal(viaEntry.ok, true)
  if (!viaEnvelope.ok || !viaEntry.ok) return
  // Byte equality rather than field-by-field: the envelope is a carrier and nothing about
  // the entry may change on the way through it.
  assert.equal(viaEnvelope.entry.toXDR('base64'), ENTRY)
  assert.equal(viaEnvelope.entry.toXDR('base64'), viaEntry.entry.toXDR('base64'))
})

test('the envelope carrier reaches the same decoded payer, amount and payee', () => {
  const entry = xdr.SorobanAuthorizationEntry.fromXDR(ENTRY, 'base64')
  const parsed = parseStellarPayload({ transaction: envelopeAround([entry]) })
  assert.equal(parsed.ok, true)
  if (!parsed.ok) return
  const d = decodeAuthEntry(parsed.entry)
  assert.equal(d.ok, true)
  if (!d.ok) return
  assert.equal(d.auth.amount, PAID)
})

test('schemeOf reads payload.transaction as the same scheme as a bare entry', () => {
  const entry = xdr.SorobanAuthorizationEntry.fromXDR(ENTRY, 'base64')
  assert.deepEqual(schemeOf({ transaction: envelopeAround([entry]) }), { ok: true, scheme: 'soroban-auth' })
})

test('sending both carriers is refused rather than one of them being picked', () => {
  const entry = xdr.SorobanAuthorizationEntry.fromXDR(ENTRY, 'base64')
  const both = { transaction: envelopeAround([entry]), authEntryXdr: ENTRY }
  const sch = schemeOf(both)
  assert.equal(sch.ok, false)
  if (!sch.ok) assert.match(sch.reason, /send one/)
  const parsed = parseStellarPayload(both)
  assert.equal(parsed.ok, false)
})

test('an envelope that does not carry exactly one authorized transfer is refused', async (t) => {
  const entry = xdr.SorobanAuthorizationEntry.fromXDR(ENTRY, 'base64')
  // Zero entries: nothing was authorized, so there is nothing to settle against.
  const none = parseStellarPayload({ transaction: envelopeAround([]) })
  assert.equal(none.ok, false)
  if (!none.ok) assert.match(none.reason, /0 authorization entries/)
  // Two entries: settling one of them would be us choosing, and the payer did not choose.
  const two = parseStellarPayload({ transaction: envelopeAround([entry, entry]) })
  assert.equal(two.ok, false)
  if (!two.ok) assert.match(two.reason, /2 authorization entries/)

  await t.test('ADDRESS_V2: the envelope rules are arm-blind, with the same codes and texts', async () => {
    const v2Entry = fixtureEntry(V2_TRANSFER)
    const twoEntries = await verifyV2({ transaction: envelopeAround([v2Entry, v2Entry]) })
    assert.equal(twoEntries.isValid, false)
    if (!twoEntries.isValid) {
      assert.equal(twoEntries.code, 'malformed_payload')
      assert.equal(twoEntries.invalidReason, "payload.transaction's invokeHostFunction carries 2 authorization entries and a purchase is one; sign exactly one transfer")
    }
    const twoOps = await verifyV2({ transaction: envelopeAround([v2Entry], { extraOp: true }) })
    assert.equal(twoOps.isValid, false)
    if (!twoOps.isValid) {
      assert.equal(twoOps.code, 'malformed_payload')
      assert.equal(twoOps.invalidReason, 'payload.transaction carries 2 operations and a purchase is one invokeHostFunction; send a transaction with exactly one')
    }
  })
})

test('an envelope whose shape is not one invokeHostFunction is refused', () => {
  const entry = xdr.SorobanAuthorizationEntry.fromXDR(ENTRY, 'base64')
  const extra = authEntriesFromEnvelope(envelopeAround([entry], { extraOp: true }))
  assert.equal(extra.ok, false)
  if (!extra.ok) assert.match(extra.reason, /2 operations/)
  const wrong = authEntriesFromEnvelope(envelopeAround([entry], { wrongOp: true }))
  assert.equal(wrong.ok, false)
  if (!wrong.ok) assert.match(wrong.reason, /not an invokeHostFunction/)
  const garbage = authEntriesFromEnvelope('not-base64-xdr')
  assert.equal(garbage.ok, false)
  if (!garbage.ok) assert.match(garbage.reason, /did not decode as a TransactionEnvelope/)
})

const VAULT = 'CAIL6ECRAB5FUURQ54R7OTZPXRRCDO2S353YT6N6UZUWIBDG2ZOEB4UI'

const redeemDeps = (over: Partial<StellarSettleDeps> = {}): StellarSettleDeps =>
  baseDeps({
    confirm: (async () => ({
      confirmed: true, txHash: TX, ledger: 4_149_294, from: VAULT,
      amountRaw: PAID.toString(), asset: SAC, authNonce: '', binding: 'tx-hash',
    })) as never,
    meta: { tool: 'risk_check', baseUsd: 0.005 },
    ...over,
  })

test('a payment made through the vault is redeemed and recorded as the buyer having paid', async () => {
  const rows: Record<string, unknown>[] = []
  const r = await redeemStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, txHash: TX, from: VAULT,
    deps: redeemDeps({ persist: async (rec) => { rows.push(rec as unknown as Record<string, unknown>) } }),
  })
  assert.equal(r.success, true, r.success ? '' : r.errorReason)
  if (r.success) {
    assert.equal(r.payer, VAULT)
    // Zero, and it must be: we broadcast nothing here. Recording 'self' with a fee would
    // credit us with a cost the agent actually paid, in the field that exists to say who did.
    assert.equal(r.feeStroops, '0')
    assert.equal(r.broadcaster, 'buyer')
  }
  assert.equal(rows[0].outcome, 'settled')
  assert.equal(rows[0].broadcaster, 'buyer')
  assert.equal(rows[0].payer, VAULT)
  assert.equal(rows[0].confirmedBy, 'soroban-rpc', 'whoever paid, we still read it ourselves')
})

test('the same hash cannot be redeemed twice', async () => {
  const key = stellarTxKey('stellar:testnet', TX)
  const r = await redeemStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, txHash: TX, from: VAULT,
    deps: redeemDeps({ loadSpent: async () => [key] }),
  })
  assert.equal(r.success, false)
  if (!r.success) assert.equal(r.code, 'already_redeemed')
})

test('the redemption key survives the store normalisation, like its sibling', () => {
  const key = stellarTxKey('stellar:testnet', TX)
  assert.equal(key, key.toLowerCase())
  assert.notEqual(key, stellarPaymentKey('stellar:testnet', SAC, BUYER, NONCE))
})

test('a hash that is not a Stellar hash is refused before any network call', async () => {
  let looked = false
  for (const bad of [`0x${TX}`, TX.toUpperCase(), 'nope', '']) {
    const r = await redeemStellarPayment({
      chain: CHAIN, token: TOKEN, requirements: REQ, txHash: bad, from: VAULT,
      deps: redeemDeps({ confirm: (async () => { looked = true; return {} }) as never }),
    })
    assert.equal(r.success, false, `${bad} must not be accepted`)
  }
  assert.equal(looked, false, 'a malformed hash must not cost an RPC call')
})

/**
 * The weaker binding is bounded, not absent. A hash whose transfer does not match this
 * purchase buys nothing, and the code says the claim failed rather than that WE could not
 * see it: nothing was broadcast by us here, so there is no blindness of ours to report.
 */
test('a hash that does not carry this payment buys nothing', async () => {
  // A VERDICT about the hash: we looked and it is not what was claimed.
  for (const code of ['no_matching_transfer', 'wrong_authorization']) {
    const r = await redeemStellarPayment({
      chain: CHAIN, token: TOKEN, requirements: REQ, txHash: TX, from: VAULT,
      deps: redeemDeps({ confirm: (async () => ({ confirmed: false, txHash: TX, code, reason: code })) as never }),
    })
    assert.equal(r.success, false)
    if (!r.success) assert.equal(r.code, 'payment_not_found')
  }
})

/**
 * And the codes that are NOT a verdict. The first version folded these into
 * payment_not_found, which rail.ts treats as retryable and answers with a fresh 402: an
 * agent whose vault had already paid would be told the payment does not exist and, following
 * the spec, would pay again. Our RPC being unreachable, charged to the buyer.
 */
test('a hash we merely cannot see is unconfirmed, and the buyer is told to come back', async () => {
  for (const code of ['unreachable', 'no_event_data', 'not_found', 'beyond_retention']) {
    const rows: Record<string, unknown>[] = []
    const r = await redeemStellarPayment({
      chain: CHAIN, token: TOKEN, requirements: REQ, txHash: TX, from: VAULT,
      deps: redeemDeps({
        confirm: (async () => ({ confirmed: false, txHash: TX, code, reason: `${code}.` })) as never,
        persist: async (rec) => { rows.push(rec as unknown as Record<string, unknown>) },
      }),
    })
    assert.equal(r.success, false)
    if (!r.success) {
      assert.equal(r.code, 'unconfirmed', `${code} must not read as a refusal`)
      assert.equal(r.ambiguous, true)
      assert.match(r.errorReason, /not disputed/)
    }
    // And it is written down, so an operator can find the orphaned payment later.
    assert.equal(rows[0]?.outcome, 'ambiguous', `${code} must leave a record`)
    assert.equal(rows[0]?.broadcaster, 'buyer')
  }
})

test('a transaction the buyer sent that reverted is named as such', async () => {
  const r = await redeemStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, txHash: TX, from: VAULT,
    deps: redeemDeps({ confirm: (async () => ({ confirmed: false, txHash: TX, code: 'tx_failed', reason: 'landed and failed' })) as never }),
  })
  assert.equal(r.success, false)
  if (!r.success) assert.equal(r.code, 'settlement_failed')
})

/**
 * The `from` the buyer declares is checked against the ledger, not trusted, so a hash that
 * carries no transfer from that address buys nothing.
 *
 * It is NOT an entitlement check, and the first version of this comment said it was. `from`
 * is buyer-declared and every field of a landed transaction is public, so whoever presents
 * the hash first is served. What bounds this path is one-hash-one-redemption plus the
 * contract-payer restriction, not the identity of the caller. See WEAKER_BINDING.
 */
test('the declared payer is passed to the confirmation, not taken on trust', async () => {
  let sawFrom = ''
  await redeemStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, txHash: TX, from: VAULT,
    deps: redeemDeps({
      confirm: (async (_c: unknown, _h: unknown, expect: { from: string; authNonce: string | null }) => {
        sawFrom = expect.from
        assert.equal(expect.authNonce, null, 'the hash-bound path passes null explicitly, never a made-up nonce')
        return { confirmed: false, txHash: TX, code: 'not_found', reason: 'x' }
      }) as never,
    }),
  })
  assert.equal(sawFrom, VAULT)
})

/**
 * F-05. The daily fee budget was documented as fail-closed and was not.
 *
 * `feeSpentOnDay` wraps its work in a try/catch and returns MAX_SAFE_INTEGER on a throw,
 * with a comment saying an unreadable log means we stop broadcasting rather than assume
 * zero. But `loadStellarSettlements` catches its own read error and returns `[]`, so the
 * throw never happens: an unreachable database read as "nothing spent today" and the
 * budget gate passed.
 *
 * On testnet that spends test XLM. On pubnet it spends the operator's real XLM, without a
 * ceiling, for as long as the database stays unreachable. Render's free tier makes that a
 * routine condition rather than a hypothetical.
 *
 * These tests inject the loader, so they exercise the real `feeSpentOnDay` rather than a
 * reimplementation of it.
 */
test('F-05: an unreadable settlement log spends the fee budget, it does not zero it', async () => {
  const at = new Date('2026-08-24T12:00:00Z')
  const unreadable = async () => ({ ok: false as const, reason: 'ECONNREFUSED 10.0.0.1:5432' })
  const spent = await feeSpentOnDay('stellar:pubnet', at, unreadable)
  assert.equal(
    spent,
    FEE_BUDGET_UNKNOWN,
    'a log we cannot read must report the budget as spent. Returning 0 here is what let an ' +
      'unreachable database turn the daily fee ceiling off entirely.',
  )
})

test('F-05: an empty log is genuinely zero, and is not confused with an unreadable one', async () => {
  const at = new Date('2026-08-24T12:00:00Z')
  const empty = async () => ({ ok: true as const, rows: [] })
  assert.equal(await feeSpentOnDay('stellar:pubnet', at, empty), 0n)
})

test('F-05: fees are summed for this network and this day only', async () => {
  const at = new Date('2026-08-24T12:00:00Z')
  const rows = [
    { network: 'stellar:pubnet', ts: '2026-08-24T01:00:00Z', feeStroops: '100' },
    { network: 'stellar:pubnet', ts: '2026-08-24T23:00:00Z', feeStroops: '250' },
    // another network: a pubnet fee and a testnet fee are not comparable quantities
    { network: 'stellar:testnet', ts: '2026-08-24T02:00:00Z', feeStroops: '9999' },
    // yesterday
    { network: 'stellar:pubnet', ts: '2026-08-23T23:59:59Z', feeStroops: '8888' },
    // a malformed row must not break the guard it feeds
    { network: 'stellar:pubnet', ts: '2026-08-24T03:00:00Z', feeStroops: 'not-a-number' },
  ] as unknown as StellarSettlementRecord[]
  const spent = await feeSpentOnDay('stellar:pubnet', at, async () => ({ ok: true as const, rows }))
  assert.equal(spent, 350n)
})

/**
 * The producer half of F-05, and the reason it exists is a mistake worth recording.
 *
 * The three tests above inject the loader, so they prove `feeSpentOnDay` handles an
 * `ok: false` correctly. They do NOT prove anything emits one. A negative control caught
 * that: reverting `loadStellarSettlementsResult` to swallow its read error and return
 * `{ ok: true, rows: [] }` left all three of them green, which is exactly the shape of the
 * original bug. A test that mocks the thing that was broken cannot detect that it broke.
 *
 * These call the real function with a failing pool, so the classification under test is
 * the one that runs in production.
 */
test('F-05 (producer): a database that will not answer is reported unreadable, not empty', async () => {
  const boom = async () => {
    throw Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:5432'), { code: 'ECONNREFUSED' })
  }
  const r = await loadStellarSettlementsResult(boom)
  assert.equal(r.ok, false, 'an unreachable database must not read as an empty settlement log')
  if (!r.ok) assert.match(r.reason, /ECONNREFUSED/)
})

test('F-05 (producer): an unreadable log makes the real fee guard report the budget spent', async () => {
  // The two halves wired together, with no stub between them: this is the end-to-end
  // statement the daily fee ceiling actually depends on.
  const boom = async () => {
    throw new Error('connect ETIMEDOUT')
  }
  const spent = await feeSpentOnDay('stellar:pubnet', new Date('2026-08-24T12:00:00Z'), () =>
    loadStellarSettlementsResult(boom),
  )
  assert.equal(spent, FEE_BUDGET_UNKNOWN)
})

test('F-05 (producer): no configured database is empty, not unreadable', async () => {
  // A first run with no DATABASE_URL and no settlements file is genuinely zero spend.
  // Conflating that with a read failure would fail closed forever on a fresh deploy.
  const r = await loadStellarSettlementsResult(async () => null)
  assert.equal(r.ok, true, 'an unconfigured database with no file is a first run, not a failure')
})

// -- the two lists of the settlement log ------------------------------------------------
//
// The settled scheme writes a row for a hash it could not see, with the hash and the payer as
// the request named them. The log is trimmed, and the daily fee budget above is a sum over it,
// so those rows are counted on their own: none of them can push out a settlement or a fee.

const UNSEEN = "data->>'outcome' = 'ambiguous' AND data->>'broadcaster' = 'buyer'"
const TRIM_REST = `DELETE FROM stellar_settlements WHERE (${UNSEEN}) IS NOT TRUE AND id NOT IN (SELECT id FROM stellar_settlements WHERE (${UNSEEN}) IS NOT TRUE ORDER BY id DESC LIMIT $1)`
const TRIM_UNSEEN = `DELETE FROM stellar_settlements WHERE ${UNSEEN} AND id NOT IN (SELECT id FROM stellar_settlements WHERE ${UNSEEN} ORDER BY id DESC LIMIT $1)`

/** One row of the log. `tx` carries the number, so a kept row can be told from the next one. */
const hashOf = (i: number): string => i.toString(16).padStart(64, '0')
const stellarRow = (i: number, over: Partial<StellarSettlementRecord>): StellarSettlementRecord => ({
  ts: new Date(Date.UTC(2026, 10, 1) + i * 1000).toISOString(),
  outcome: 'settled',
  tool: 'verify_agent',
  resource: '/api/x402/stellar/tools/verify_agent',
  network: CHAIN.caip2,
  asset: SAC,
  assetSymbol: 'USDC',
  assetDecimals: 7,
  value: '2500000',
  amountUsd: 0.25,
  baseUsd: 0.25,
  payer: BUYER,
  payTo: SELLER,
  tx: hashOf(i),
  broadcaster: 'self',
  confirmedBy: 'soroban-rpc',
  ...over,
})
const unseenRow = (i: number): StellarSettlementRecord => stellarRow(i, { outcome: 'ambiguous', broadcaster: 'buyer', payer: VAULT })
const isUnseen = (r: StellarSettlementRecord) => r.outcome === 'ambiguous' && r.broadcaster === 'buyer'

/**
 * A Postgres-shaped pool for the stellar_settlements statements of storage.ts. It applies what
 * each statement states, a trim with no WHERE included, and throws on one it does not know, so
 * rewording a statement in storage.ts fails here instead of passing against a stand-in that no
 * longer means the same. Rows go through JSON both ways, as jsonb does.
 */
function stellarPool(seed: StellarSettlementRecord[] = []) {
  type Held = { id: number; data: StellarSettlementRecord }
  let nextId = 1
  let held: Held[] = seed.map((data) => ({ id: nextId++, data: JSON.parse(JSON.stringify(data)) as StellarSettlementRecord }))
  const sql: { text: string; params: unknown[] }[] = []
  const lists: Record<string, (r: Held) => boolean> = { [UNSEEN]: (r) => isUnseen(r.data), [`(${UNSEEN}) IS NOT TRUE`]: (r) => !isUnseen(r.data) }
  const query = async (text: string, params: unknown[] = []): Promise<{ rows: unknown[] }> => {
    sql.push({ text, params })
    if (text === 'CREATE TABLE IF NOT EXISTS stellar_settlements (id bigserial PRIMARY KEY, data jsonb NOT NULL)') return { rows: [] }
    if (text === 'INSERT INTO stellar_settlements (data) VALUES ($1)') {
      assert.equal(typeof params[0], 'string', 'the row is handed over as text')
      held.push({ id: nextId++, data: JSON.parse(params[0] as string) as StellarSettlementRecord })
      return { rows: [] }
    }
    const trim = /^DELETE FROM stellar_settlements WHERE (?:(.+) AND )?id NOT IN \(SELECT id FROM stellar_settlements (?:WHERE (.+) )?ORDER BY id DESC LIMIT \$1\)$/.exec(text)
    if (trim && trim[1] === trim[2] && (trim[1] === undefined || trim[1] in lists)) {
      const inList = trim[1] === undefined ? () => true : lists[trim[1]]
      const newest = new Set(held.filter(inList).slice(-(params[0] as number)).map((r) => r.id))
      held = held.filter((r) => !inList(r) || newest.has(r.id))
      return { rows: [] }
    }
    throw new Error(`the stand-in does not know this statement: ${text}`)
  }
  return { query, sql, rows: () => held.map((r) => r.data) }
}

/** The two stores persistStellarSettlement writes, each started from the rows a log already holds. */
const stellarStores: Record<string, (seed: StellarSettlementRecord[]) => { add: (r: StellarSettlementRecord) => Promise<void>; rows: () => StellarSettlementRecord[] }> = {
  'its file': (seed) => {
    const file = join(mkdtempSync(join(tmpdir(), 'stellar-trim-')), 'stellar-settlements.json')
    if (seed.length) writeFileSync(file, JSON.stringify(seed))
    return { add: (r) => persistStellarSettlement(r, async () => null, file), rows: () => JSON.parse(readFileSync(file, 'utf8')) as StellarSettlementRecord[] }
  },
  Postgres: (seed) => {
    const pool = stellarPool(seed)
    return { add: (r) => persistStellarSettlement(r, async () => pool), rows: pool.rows }
  },
}

for (const [name, open] of Object.entries(stellarStores)) {
  test(`a hash the settled scheme could not see never takes the place of another row, nor of a fee: the log in ${name}`, async () => {
    assert.equal(STELLAR_SETTLEMENTS_CAP, 2000)
    assert.equal(STELLAR_UNSEEN_CAP, 500)
    // A full log as the build before this one could leave it: five rows of the other kinds and one
    // that names no broadcaster, which counts with them, then rows for hashes nobody saw, up to
    // that build's one cap.
    const unnamed = JSON.parse(JSON.stringify(stellarRow(5, { outcome: 'ambiguous', broadcaster: undefined, feeStroops: '300' }))) as StellarSettlementRecord
    assert.equal('broadcaster' in unnamed, false)
    const others = [
      stellarRow(0, { feeStroops: '34035' }),
      stellarRow(1, { outcome: 'ambiguous', feeStroops: '20000' }),
      stellarRow(2, { outcome: 'reverted', feeStroops: '100' }),
      stellarRow(3, { broadcaster: 'buyer', payer: VAULT }),
      stellarRow(4, { outcome: 'ambiguous', broadcaster: 'oz' }),
      unnamed,
    ]
    const log = open([...others, ...Array.from({ length: STELLAR_SETTLEMENTS_CAP - 6 }, (_, n) => unseenRow(6 + n))])

    // Three more arrive the way a request makes them: a hash the ledger read does not find.
    for (const n of [0, 1, 2]) {
      const r = await redeemStellarPayment({
        chain: CHAIN, token: TOKEN, requirements: REQ, txHash: hashOf(STELLAR_SETTLEMENTS_CAP + n), from: VAULT,
        deps: redeemDeps({
          confirm: (async () => ({ confirmed: false, txHash: TX, code: 'not_found', reason: 'not found' })) as never,
          persist: log.add,
        }),
      })
      assert.equal(r.success, false)
    }

    const rows = log.rows()
    assert.deepEqual(rows.filter((r) => !isUnseen(r)), others, 'every other row is still there, in the order it was written')
    const unseen = rows.filter(isUnseen)
    const newestFrom = STELLAR_SETTLEMENTS_CAP + 3 - STELLAR_UNSEEN_CAP
    assert.deepEqual(unseen.map((r) => r.tx), Array.from({ length: STELLAR_UNSEEN_CAP }, (_, n) => hashOf(newestFrom + n)), 'the newest of them, oldest first')
    assert.equal(rows.length, others.length + STELLAR_UNSEEN_CAP)
    // What the daily budget reads off that log: every fee bid that day, none lost to the trim.
    const spent = await feeSpentOnDay(CHAIN.caip2, new Date(Date.UTC(2026, 10, 1, 12)), async () => ({ ok: true as const, rows }))
    assert.equal(spent, 34035n + 20000n + 100n + 300n)
  })

  test(`the other rows are trimmed at their cap as before, among themselves: the log in ${name}`, async () => {
    const kinds: Partial<StellarSettlementRecord>[] = [{}, { outcome: 'reverted' }, { outcome: 'ambiguous' }, { broadcaster: 'buyer' }, { outcome: 'ambiguous', broadcaster: 'oz' }]
    const full = Array.from({ length: STELLAR_SETTLEMENTS_CAP }, (_, i) => stellarRow(i, kinds[i % kinds.length]))
    const added = stellarRow(STELLAR_SETTLEMENTS_CAP, {})

    // One below the cap: the row is added and none is deleted.
    const below = open(full.slice(1))
    await below.add(added)
    assert.deepEqual(below.rows(), [...full.slice(1), added])

    // At the cap, with rows of the other list among them: the oldest of this list goes for the
    // one added, and no row of the other list is counted with them or deleted for them.
    const unseen = [5, 6, 7].map((n) => unseenRow(STELLAR_SETTLEMENTS_CAP + n))
    const at = open([unseen[0], ...full.slice(0, 1000), unseen[1], ...full.slice(1000), unseen[2]])
    await at.add(added)
    assert.deepEqual(at.rows(), [unseen[0], ...full.slice(1, 1000), unseen[1], ...full.slice(1000), unseen[2], added])
  })
}

test('in Postgres the Stellar log is trimmed with one statement per list, after the row went in as JSON text', async () => {
  const pool = stellarPool()
  const rec = unseenRow(1)
  await persistStellarSettlement(rec, async () => pool)
  assert.deepEqual(pool.sql, [
    { text: 'CREATE TABLE IF NOT EXISTS stellar_settlements (id bigserial PRIMARY KEY, data jsonb NOT NULL)', params: [] },
    { text: 'INSERT INTO stellar_settlements (data) VALUES ($1)', params: [JSON.stringify(rec)] },
    { text: TRIM_REST, params: [STELLAR_SETTLEMENTS_CAP] },
    { text: TRIM_UNSEEN, params: [STELLAR_UNSEEN_CAP] },
  ])
})

// ── F-04: the self path, the one that spends OUR XLM ─────────────────────────────────
//
// Everything above this line either injects `broadcaster: 'oz'` or exercises the `settled`
// scheme, where the buyer already paid and we spend nothing. The `self` path was covered by
// none of it, and `rail.ts` makes `self` the DEFAULT whenever a fee payer exists, so the
// untested path was the shipped one. A regression in the stroop arithmetic, or a reordering
// that broadcast before the budget check, would have passed the whole suite.
//
// These tests drive `broadcastOurselves` through the same seams the rest of the file uses:
// a fake RPC object for `deps.server`, a fake fee log for `deps.feeSpentTodayStroops`, and a
// fee payer supplied through `deps.env`. `sendTransaction` is the seam that decides whether
// this test file can tell "refused" from "broadcast and then refused": every guard test
// below asserts it was never called, because that is the finding.
//
// Negative controls, run against a compiled copy so nothing in the repo was touched. Each
// mutation was reverted afterwards, and each failed exactly the tests it should:
//   - remove the ceiling guard, and the two fee_ceiling tests fail
//   - remove the daily budget guard, and the fee_budget_exhausted and F-05 tests fail
//   - force feeStroops to 0, and the happy path plus all three guard tests fail
//   - move the submit BEFORE both guards, and all four guard tests fail
// The last one is the regression this section exists for: a reordering that broadcasts
// first and checks afterwards. Before these tests, all four mutations passed the suite.

/**
 * A throwaway fee payer, derived rather than pasted so no secret literal lives in the repo.
 * It has never held anything and never will; nothing here reaches a network.
 */
const FEE_PAYER = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 9))
const FEE_PAYER_ENV = { X402_STELLAR_TESTNET_FEE_PAYER: FEE_PAYER.secret() }

/**
 * A simulation response in the shape the RPC actually returns, so `rpc.assembleTransaction`
 * runs for real rather than against a hand-shaped object it would never see.
 *
 * The fee the settle path reads is the ASSEMBLED transaction's fee, which is the inclusion
 * fee the builder starts from (100 stroops) plus the resource fee simulation quotes. Both
 * halves are real arithmetic done by the SDK, which is the point: a test that asserted
 * `feeStroops === resourceFee` would agree with a bug that dropped the inclusion fee.
 */
// 200, not the 100-stroop protocol minimum: the broadcaster bids the fee market's own
// rate with a 200 floor, because pubnet's inclusion auction cleared at 200 across every
// percentile while a minimum bid sat invisible until it expired (2026-08-27, the first
// two mainnet settlement attempts). The mock server exposes no getFeeStats, so the
// floor is what a test broadcast bids.
const INCLUSION_FEE = 200n
const simSuccess = (resourceFeeStroops: number) => ({
  latestLedger: EXPIRES_AT - 100,
  minResourceFee: String(resourceFeeStroops),
  transactionData: new SorobanDataBuilder().setResourceFee(resourceFeeStroops).build().toXDR('base64'),
  results: [{ xdr: xdr.ScVal.scvVoid().toXDR('base64'), auth: [] }],
  events: [],
})

/** What a self broadcast touches, with every touch recorded so ORDER can be asserted. */
type SelfRpc = {
  server: StellarSettleDeps['server']
  calls: string[]
  sent: number
}

const selfRpc = (over: {
  simulate?: () => Promise<unknown>
  send?: () => Promise<unknown>
} = {}): SelfRpc => {
  const calls: string[] = []
  const state = {
    calls,
    sent: 0,
    server: {
      getLatestLedger: async () => {
        calls.push('getLatestLedger')
        return { sequence: EXPIRES_AT - 100 } as never
      },
      getAccount: async () => {
        calls.push('getAccount')
        // A real Account, so the builder increments a real sequence number.
        return new Account(FEE_PAYER.publicKey(), '1') as never
      },
      simulateTransaction: async () => {
        calls.push('simulateTransaction')
        return (await (over.simulate ?? (async () => simSuccess(33_053)))()) as never
      },
      sendTransaction: async () => {
        calls.push('sendTransaction')
        state.sent += 1
        return (await (over.send ?? (async () => ({ status: 'PENDING', hash: TX })))()) as never
      },
    },
  }
  return state as SelfRpc
}

const selfDeps = (rpcSeam: SelfRpc, over: Partial<StellarSettleDeps> = {}): StellarSettleDeps =>
  baseDeps({
    broadcaster: 'self',
    env: FEE_PAYER_ENV,
    server: rpcSeam.server,
    feeSpentTodayStroops: async () => 0n,
    meta: { tool: 'find_agent', baseUsd: 0.25 },
    ...over,
  })

test('a self broadcast records that we broadcast it and what the fee actually cost us', async (t) => {
  const seam = selfRpc()
  const rows: Record<string, unknown>[] = []
  const r = await settleStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: selfDeps(seam, { confirm: confirmed(), persist: async (rec) => { rows.push(rec as unknown as Record<string, unknown>) } }),
  })
  assert.equal(r.success, true, r.success ? '' : r.errorReason)
  if (r.success) {
    assert.equal(r.broadcaster, 'self')
    assert.equal(r.transaction, TX)
    assert.equal(r.feeStroops, (INCLUSION_FEE + 33_053n).toString())
  }
  assert.equal(seam.sent, 1, 'the happy path is the one case that is supposed to submit')
  assert.equal(rows.length, 1)
  assert.equal(rows[0].outcome, 'settled')
  assert.equal(rows[0].broadcaster, 'self')
  // Non-zero and exact. A row that says 'self' with feeStroops '0' is the shape of the bug
  // the module docstring records from testnet, where a settlement we paid 33,153 stroops for
  // was written down as having cost us nothing.
  assert.equal(rows[0].feeStroops, (INCLUSION_FEE + 33_053n).toString())
  assert.notEqual(rows[0].feeStroops, '0')

  // A v2 sale end to end through the self path: what goes on the wire is the buyer's own
  // entry, byte for byte and still on the v2 arm, and the confirmation it waits on is bound
  // to that entry's nonce. Settling v2 without binding its nonce is the half-change that
  // would take a buyer's money and answer them 202.
  await t.test('ADDRESS_V2: the entry is broadcast exactly as signed, and the sale binds to its nonce', async () => {
    const v2Seam = selfRpc()
    const base = v2Seam.server!
    const sentTxs: Transaction[] = []
    const expectations: TransferExpectation[] = []
    const written: string[] = []
    const r2 = await settleStellarPayment({
      chain: CHAIN, token: TOKEN, requirements: V2_REQ, payload: { transaction: V2_TRANSFER.envelopeXdr }, limits: LIMITS,
      deps: selfDeps(v2Seam, {
        server: {
          getLatestLedger: () => base.getLatestLedger(),
          getAccount: (a: string) => base.getAccount(a),
          simulateTransaction: (tx: Transaction) => base.simulateTransaction(tx),
          sendTransaction: (tx: Transaction) => {
            sentTxs.push(tx)
            return base.sendTransaction(tx)
          },
        } as StellarSettleDeps['server'],
        confirm: (async (_chain: unknown, txHash: string, expect: TransferExpectation) => {
          expectations.push(expect)
          return { confirmed: true, txHash, ledger: V2.ledger, from: V2.payer, amountRaw: V2.amount, asset: SAC, authNonce: expect.authNonce ?? '' }
        }) as never,
        persistSpent: async (k: string) => { written.push(k) },
      }),
    })
    assert.equal(r2.success, true, r2.success ? '' : r2.errorReason)
    assert.equal(sentTxs.length, 1)
    const op = sentTxs[0].operations[0]
    assert.equal(op.type, 'invokeHostFunction')
    if (op.type !== 'invokeHostFunction') return
    assert.equal(op.auth?.length, 1)
    assert.equal(op.auth?.[0]?.toXDR('base64'), fixtureEntry(V2_TRANSFER).toXDR('base64'))
    assert.equal(op.auth?.[0]?.credentials.type, 'sorobanCredentialsAddressV2')
    assert.equal(expectations.length, 1)
    assert.equal(expectations[0].authNonce, V2.nonce)
    assert.equal(expectations[0].from, V2.payer)
    assert.deepEqual(written.sort(), [stellarPaymentKey('stellar:testnet', SAC, V2.payer, V2.nonce), stellarTxKey('stellar:testnet', TX)].sort())
  })
})

test('a simulated fee above the rail ceiling is refused and nothing is submitted', async () => {
  const seam = selfRpc({ simulate: async () => simSuccess(2_000_000) })
  const rows: unknown[] = []
  const r = await settleStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: selfDeps(seam, { confirm: confirmed(), persist: async (rec) => { rows.push(rec) } }),
  })
  assert.equal(r.success, false)
  if (!r.success) {
    assert.equal(r.code, 'fee_ceiling')
    assert.match(r.errorReason, /above this rail's ceiling of 1000000/)
    assert.match(r.errorReason, /Nothing was broadcast/)
    assert.equal(r.ambiguous, undefined, 'a refusal before submission is not ambiguous')
  }
  // The finding, stated as an assertion: the guard runs BEFORE the submit, not after it.
  assert.equal(seam.sent, 0, 'a fee above the ceiling must be refused without spending it')
  assert.equal(seam.calls.includes('sendTransaction'), false)
  assert.equal(rows.length, 0, 'nothing was broadcast, so there is nothing to record')
})

test('a fee ceiling refusal does not even read the daily fee log', async () => {
  // Ordering, stated the other way round: the ceiling is cheaper than the log read, so it
  // comes first. Asserting it keeps a future edit from reordering the two and making every
  // over-ceiling settlement pay for a database round trip.
  const seam = selfRpc({ simulate: async () => simSuccess(2_000_000) })
  let readTheLog = false
  const r = await settleStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: selfDeps(seam, {
      confirm: confirmed(),
      feeSpentTodayStroops: async () => { readTheLog = true; return 0n },
    }),
  })
  assert.equal(r.success, false)
  if (!r.success) assert.equal(r.code, 'fee_ceiling')
  assert.equal(readTheLog, false)
  assert.equal(seam.sent, 0)
})

test('a day whose fee budget is already spent refuses before anything is submitted', async () => {
  const seam = selfRpc()
  const rows: unknown[] = []
  const r = await settleStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: selfDeps(seam, {
      // One stroop short of the budget, so the fee this settlement quotes tips it over.
      feeSpentTodayStroops: async () => LIMITS.dailyFeeStroops - 1n,
      confirm: confirmed(),
      persist: async (rec) => { rows.push(rec) },
    }),
  })
  assert.equal(r.success, false)
  if (!r.success) {
    assert.equal(r.code, 'fee_budget_exhausted')
    assert.match(r.errorReason, /today's settlement fee budget is spent/)
    assert.match(r.errorReason, /Nothing was broadcast and nothing was charged/)
  }
  assert.equal(seam.sent, 0, 'the daily budget is a guard only if it fires before the submit')
  assert.equal(seam.calls.includes('sendTransaction'), false)
  assert.equal(rows.length, 0)
})

test('the guards run in the order simulate, ceiling, budget, and only then submit', async () => {
  // The whole sequence in one assertion, so a reordering is visible rather than inferred.
  // A settlement that fits both ceilings walks the full path exactly once.
  const seam = selfRpc()
  const order: string[] = []
  const r = await settleStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: selfDeps(seam, {
      feeSpentTodayStroops: async () => { order.push('feeLog'); return 0n },
      confirm: confirmed(),
    }),
  })
  assert.equal(r.success, true, r.success ? '' : r.errorReason)
  const simulated = seam.calls.indexOf('simulateTransaction')
  const submitted = seam.calls.indexOf('sendTransaction')
  assert.ok(simulated >= 0 && submitted > simulated, 'the fee is read from simulation, before submission')
  assert.deepEqual(order, ['feeLog'], 'the daily budget is read exactly once, and it is read')
  // The fee log is consulted between the simulation and the submission, never after it.
  assert.equal(seam.calls.slice(submitted).includes('simulateTransaction'), false)
})

test('a simulation that fails costs nothing and says so', async () => {
  // A replay and an insufficient balance both land here, which is why simulation runs before
  // the ceiling checks rather than after them: it is the cheapest refusal we have.
  const seam = selfRpc({ simulate: async () => ({ id: '1', latestLedger: 1, error: 'HostError: Error(Auth, ExistingValue)', events: [] }) })
  const rows: unknown[] = []
  const r = await settleStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: selfDeps(seam, { confirm: confirmed(), persist: async (rec) => { rows.push(rec) } }),
  })
  assert.equal(r.success, false)
  if (!r.success) {
    assert.equal(r.code, 'simulation_failed')
    assert.match(r.errorReason, /the settlement would fail: HostError: Error\(Auth, ExistingValue\)/)
  }
  assert.equal(seam.sent, 0)
  assert.equal(rows.length, 0)
})

test('a simulation call that throws is a simulation failure, not a broadcast failure', async () => {
  const seam = selfRpc({ simulate: async () => { throw new Error('RPC 502') } })
  const r = await settleStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: selfDeps(seam, { confirm: confirmed() }),
  })
  assert.equal(r.success, false)
  if (!r.success) {
    assert.equal(r.code, 'simulation_failed')
    assert.match(r.errorReason, /could not simulate the settlement: RPC 502/)
  }
  assert.equal(seam.sent, 0, 'a settlement we could not simulate must not be broadcast blind')
})

/**
 * F-05, proven on the path that spends the money.
 *
 * The F-05 tests above call `feeSpentOnDay` directly. This one drives the SAME function
 * through the settle path with an unreadable log behind it, which is the statement the
 * operator's XLM actually depends on: when we cannot say what we have spent today, we stop
 * broadcasting instead of assuming zero.
 */
test('F-05 on the self path: an unreadable fee log stops the broadcast rather than assuming zero', async () => {
  const seam = selfRpc()
  const unreadable = async () => ({ ok: false as const, reason: 'ECONNREFUSED 10.0.0.1:5432' })
  const r = await settleStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: selfDeps(seam, {
      // The real guard, reading a log that will not answer. Not a stub returning the
      // sentinel: a stub would agree with a version of feeSpentOnDay that had the bug.
      feeSpentTodayStroops: () => feeSpentOnDay(CHAIN.caip2, new Date('2026-08-24T12:00:00Z'), unreadable),
      confirm: confirmed(),
    }),
  })
  assert.equal(r.success, false)
  if (!r.success) assert.equal(r.code, 'fee_budget_exhausted')
  assert.equal(
    seam.sent,
    0,
    'an unreadable fee log must fail closed. Broadcasting here is how an unreachable database ' +
      'turns the daily ceiling off and spends the operator XLM without a limit.',
  )
})

test('the sentinel a broken fee log returns is larger than any budget a rail could set', () => {
  // Why the test above refuses rather than passing: FEE_BUDGET_UNKNOWN is compared against
  // the configured budget, so it only fails closed while it stays above it.
  assert.ok(FEE_BUDGET_UNKNOWN > LIMITS.dailyFeeStroops)
  assert.ok(FEE_BUDGET_UNKNOWN > 1_000_000_000n, 'a rail-sized daily budget must not exceed the sentinel')
})

test('a network that rejects the submission is a decided failure and records nothing', async () => {
  const seam = selfRpc({ send: async () => ({ status: 'ERROR', errorResult: 'tx_insufficient_fee', hash: TX }) })
  const rows: unknown[] = []
  const r = await settleStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: selfDeps(seam, { confirm: confirmed(), persist: async (rec) => { rows.push(rec) } }),
  })
  assert.equal(r.success, false)
  if (!r.success) {
    assert.equal(r.code, 'broadcast_failed')
    assert.match(r.errorReason, /the network rejected the settlement/)
    assert.equal(r.ambiguous, undefined, 'the network looked at it and said no, which is a decision')
  }
  assert.equal(rows.length, 0)
})

/**
 * The branch that decides whether a buyer whose money may have moved is told it failed.
 *
 * A throw out of `sendTransaction` cannot distinguish "the request never left" from "it
 * arrived and the reply did not come back". Reporting broadcast_failed would answer 502 to
 * someone whose transaction may be in the ledger, so the path hands back the locally
 * computed hash and calls it unconfirmed instead.
 */
test('a submission that throws is unconfirmed and carries the hash to follow up', async () => {
  const seam = selfRpc({ send: async () => { throw new Error('socket hang up') } })
  const rows: unknown[] = []
  const r = await settleStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: selfDeps(seam, { confirm: confirmed(), persist: async (rec) => { rows.push(rec) } }),
  })
  assert.equal(r.success, false)
  if (!r.success) {
    assert.equal(r.code, 'unconfirmed', 'a throw we cannot classify must never read as a failed payment')
    assert.equal(r.ambiguous, true)
    assert.match(r.transaction ?? '', /^[0-9a-f]{64}$/, 'the hash is computed locally, without the network')
    assert.match(r.errorReason, /we cannot tell whether it landed: socket hang up/)
    assert.match(r.errorReason, /nothing has been marked spent/)
  }
  // The row is the point. A transaction that may be in the ledger, whose fee we may have
  // paid, has to be findable afterwards, and its fee has to reach the log `feeSpentOnDay`
  // sums or the daily budget never sees what an unstable RPC cost us.
  assert.equal(rows.length, 1, 'an ambiguous broadcast must leave a record an operator can find')
  const rec = rows[0] as { outcome: string; tx: string; feeStroops?: string }
  assert.equal(rec.outcome, 'ambiguous', 'not settled and not reverted: we do not know')
  assert.equal(rec.tx, (r as { transaction?: string }).transaction)
  assert.ok(BigInt(rec.feeStroops ?? '0') > 0n, 'the fee we may have paid is recorded, not dropped')
})

test('self is chosen with no facilitator set, and refuses cleanly when it has no fee payer', async () => {
  // `self` is the default whenever a fee payer exists, which is the reason this whole
  // section had to exist. With the variable unset and a real fee payer present, the rail
  // picks self without being told to.
  const chosen = selfRpc()
  const picked = await settleStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: baseDeps({
      env: FEE_PAYER_ENV, server: chosen.server, feeSpentTodayStroops: async () => 0n,
      meta: { tool: 'find_agent', baseUsd: 0.25 }, confirm: confirmed(),
    }),
  })
  assert.equal(picked.success, true, picked.success ? '' : picked.errorReason)
  if (picked.success) assert.equal(picked.broadcaster, 'self')

  // And the mirror: told to broadcast ourselves with nothing to pay the fee, we name the
  // variable to set rather than crashing or falling back to someone else's rail.
  const seam = selfRpc()
  const r = await settleStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: baseDeps({ broadcaster: 'self', env: {}, server: seam.server, confirm: confirmed() }),
  })
  assert.equal(r.success, false)
  if (!r.success) {
    assert.equal(r.code, 'no_broadcaster')
    assert.match(r.errorReason, /X402_STELLAR_TESTNET_FEE_PAYER/)
  }
  assert.equal(seam.sent, 0)
})

// ── the bid versus the charge ────────────────────────────────────────────────────────
//
// `feeStroops` on a row was always the assembled envelope's fee, which is the MAXIMUM we
// bid, and the proof endpoint called it "What WE paid". Stellar runs a fee auction and
// charges the clearing fee, so the two are different numbers: our first pubnet sale bid
// 34035 stroops and the ledger charged 23479. These tests pin which number goes where, and
// the last one pins the one place the bid is deliberately still used.

test('a settled row records BOTH the bid and what the ledger charged', async () => {
  const seam = selfRpc()
  const rows: Record<string, unknown>[] = []
  const r = await settleStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: selfDeps(seam, {
      confirm: confirmed({ feeChargedStroops: '23479' }),
      persist: async (rec) => { rows.push(rec as unknown as Record<string, unknown>) },
    }),
  })
  assert.equal(r.success, true, r.success ? '' : r.errorReason)
  if (r.success) {
    assert.equal(r.feeStroops, (INCLUSION_FEE + 33_053n).toString(), 'the bid keeps its field and its meaning')
    assert.equal(r.feeChargedStroops, '23479')
    assert.notEqual(r.feeStroops, r.feeChargedStroops, 'if these were the same number there would be nothing to fix')
  }
  assert.equal(rows[0].feeStroops, (INCLUSION_FEE + 33_053n).toString())
  assert.equal(rows[0].feeChargedStroops, '23479')
})

test('a charge we could not read is absent, never zero', async () => {
  // Old rows carry no charge at all, and so does any confirmation whose result XDR we
  // could not parse. Defaulting to '0' would put a false ledger fact in the durable log
  // and drag the charged total down every time the RPC answered oddly.
  const seam = selfRpc()
  const rows: Record<string, unknown>[] = []
  const r = await settleStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: selfDeps(seam, { confirm: confirmed(), persist: async (rec) => { rows.push(rec as unknown as Record<string, unknown>) } }),
  })
  assert.equal(r.success, true)
  if (r.success) assert.equal(r.feeChargedStroops, undefined)
  assert.equal('feeChargedStroops' in rows[0], false, 'absent, not present-and-zero')
})

test('a transaction that landed and FAILED still records the fee it cost us', async () => {
  const seam = selfRpc()
  const rows: Record<string, unknown>[] = []
  const r = await settleStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: selfDeps(seam, {
      confirm: (async () => ({
        confirmed: false, txHash: TX, code: 'tx_failed', ledger: 4_147_945,
        reason: 'the transaction landed and failed, so no value moved. It still cost 22973 stroops',
        feeChargedStroops: '22973',
      })) as never,
      persist: async (rec) => { rows.push(rec as unknown as Record<string, unknown>) },
    }),
  })
  assert.equal(r.success, false)
  if (!r.success) assert.equal(r.code, 'settlement_failed')
  assert.equal(rows.length, 1)
  assert.equal(rows[0].outcome, 'reverted')
  // Money out and no sale. This is the row that would otherwise make the rail look cheaper
  // than it is, because a failure costs its fee exactly like a success does.
  assert.equal(rows[0].feeChargedStroops, '22973')
})

test('an ambiguous row carries the bid and no charge, because nothing was read', async () => {
  const seam = selfRpc()
  const rows: Record<string, unknown>[] = []
  await settleStellarPayment({
    chain: CHAIN, token: TOKEN, requirements: REQ, payload: payload(), limits: LIMITS,
    deps: selfDeps(seam, {
      confirm: (async () => ({ confirmed: false, txHash: TX, code: 'not_found', reason: 'not visible yet' })) as never,
      persist: async (rec) => { rows.push(rec as unknown as Record<string, unknown>) },
    }),
  })
  assert.equal(rows[0].outcome, 'ambiguous')
  assert.equal(rows[0].feeStroops, (INCLUSION_FEE + 33_053n).toString(), 'the fee we may have paid still reaches the budget')
  assert.equal(rows[0].feeChargedStroops, undefined, 'we never saw the ledger, so we have no charge to claim')
})

test('the daily budget sums the BID and not the charge', async () => {
  // Deliberate and conservative. A bid is the most a settlement can cost; the ledger charges
  // less and refunds the rest. Reserving against the bid stops broadcasting slightly early,
  // and reserving against the charge would let a day's real exposure run past the ceiling
  // whenever the fee market moved between the bid and the close. A guard that spends money
  // errs toward stopping.
  const at = new Date('2026-08-24T12:00:00Z')
  const rows = [
    { network: 'stellar:pubnet', ts: '2026-08-24T01:00:00Z', feeStroops: '34035', feeChargedStroops: '23479' },
    { network: 'stellar:pubnet', ts: '2026-08-24T02:00:00Z', feeStroops: '33153', feeChargedStroops: '22973' },
  ] as unknown as StellarSettlementRecord[]
  const spent = await feeSpentOnDay('stellar:pubnet', at, async () => ({ ok: true as const, rows }))
  assert.equal(spent, 34_035n + 33_153n, 'the reserve is the bid total')
  assert.notEqual(spent, 23_479n + 22_973n, 'and it is deliberately NOT the charged total')
})
