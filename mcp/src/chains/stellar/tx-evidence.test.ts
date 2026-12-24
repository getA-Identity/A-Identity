import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { Address, Keypair, Networks, StrKey, TransactionBuilder, hash, xdr } from '@stellar/stellar-sdk'
import type { Transaction } from '@stellar/stellar-sdk'

import { CHAINS } from '../registry.js'
import type { ChainDescriptor } from '../types.js'
import { networkPassphrase } from './client.js'
import { decodeTxEvidence, fetchTxEvidence, indexerApiBase, type HttpFetch } from './tx-evidence.js'
import {
  PASSKEY_SET_POLICY,
  PUBNET_SET_FROZEN,
  REFUSED_OVER_LIMIT,
  REFUSED_OVER_LIMIT_META,
  TESTNET_SET_FROZEN,
} from './fixtures/tx-evidence-fixtures.js'
import {
  ARCHIVE_FROZEN_BEFORE,
  AUTH_V2_FACTS,
  V2_OZ_ED25519,
  V2_OZ_PASSKEY,
  V2_PASSKEY,
  V2_TRANSFER,
  WITH_DELEGATES,
  WITH_DELEGATES_FAILED,
} from './fixtures/auth-v2-fixtures.js'
import type { RpcTxResultFixture } from './fixtures/auth-v2-fixtures.js'

/**
 * The evidence decoder against four real transactions, committed as fixtures so no assertion
 * here needs a network. What each one pins is a claim we publish beside its hash: that the
 * 2026-09-19 set_policy was authorized by a WebAuthn signer through the OpenZeppelin verifier
 * with flags UP and UV from origin a-identity.xyz, who paid each fee, and that the over-limit
 * payment was refused with the contract's DailyCapExceeded rather than failing some other way.
 */

const testnet = CHAINS.find((c) => c.id === 'stellar-testnet') as ChainDescriptor
const pubnet = CHAINS.find((c) => c.id === 'stellar') as ChainDescriptor
const TESTNET_PASS = networkPassphrase(testnet)
const PUBNET_PASS = networkPassphrase(pubnet)

// -- CAP-71 fixtures: real third-party testnet transactions on the v2 and delegated arms --
//
// These ride as subtests inside the existing top-level tests they extend, so the declared
// test count published in asp/proof.ts and the docs is unchanged.

/** The evidence for a recorded RPC answer, decoded under testnet. */
const evidenceOf = (r: RpcTxResultFixture) => decodeTxEvidence(r.envelopeXdr, r.resultXdr, r.resultMetaXdr, TESTNET_PASS, { chain: testnet })

/** The one authorization entry of a recorded transaction, read from inside the fee bump when there is one. */
const entryOf = (r: RpcTxResultFixture): xdr.SorobanAuthorizationEntry => {
  const env = xdr.TransactionEnvelope.fromXDR(r.envelopeXdr, 'base64')
  const tx = r.feeBump
    ? xdr.expectUnionVariant(xdr.expectUnionVariant(env, 'envelopeTypeTxFeeBump').feeBump.tx.innerTx, 'envelopeTypeTx').v1.tx
    : xdr.expectUnionVariant(env, 'envelopeTypeTx').v1.tx
  return xdr.expectUnionVariant(tx.operations[0].body, 'invokeHostFunction').invokeHostFunctionOp.auth[0]
}

/** sha256 of the WithAddress preimage (EnvelopeType 10) naming `address`, built here independently. */
const withAddressPayload = (
  c: { nonce: bigint; signatureExpirationLedger: number },
  address: xdr.ScAddress,
  invocation: xdr.SorobanAuthorizedInvocation,
): Buffer =>
  Buffer.from(
    hash(
      xdr.HashIdPreimage.envelopeTypeSorobanAuthorizationWithAddress(
        new xdr.HashIdPreimageSorobanAuthorizationWithAddress({
          networkId: hash(Buffer.from(Networks.TESTNET)),
          nonce: c.nonce,
          signatureExpirationLedger: c.signatureExpirationLedger,
          address,
          invocation,
        }),
      ).toXDR(),
    ),
  )

/** A map field by symbol name, for walking signatures this decoder does not itself read. */
const fieldOf = (m: xdr.ScVal, name: string): xdr.ScVal | undefined =>
  (m.type === 'scvMap' ? (m.map ?? []) : []).find((e) => e.key.type === 'scvSymbol' && e.key.sym.toString() === name)?.val

/** The { public_key, signature } pairs of a classic-account signature. */
const pairsOf = (sig: xdr.ScVal): { signer: string; signature: Buffer }[] =>
  (sig.type === 'scvVec' ? (sig.vec ?? []) : []).map((m) => ({
    signer: Address.account(Buffer.from(xdr.expectUnionVariant(fieldOf(m, 'public_key')!, 'scvBytes').bytes.toBytes())).toString(),
    signature: Buffer.from(xdr.expectUnionVariant(fieldOf(m, 'signature')!, 'scvBytes').bytes.toBytes()),
  }))

/**
 * sha256 of the XDR of OpenZeppelin's AuthDigestPreimage { account, context_rule_ids,
 * signature_payload }, built here from the struct the later build declares in its contract
 * spec: a contracttype struct is a map with its symbol keys in sorted order.
 */
const preimageDigestOf = (account: xdr.ScAddress, ruleIds: xdr.ScVal, payload: Buffer): Buffer =>
  Buffer.from(
    hash(
      xdr.ScVal.scvMap([
        new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('account'), val: xdr.ScVal.scvAddress(account) }),
        new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('context_rule_ids'), val: ruleIds }),
        new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol('signature_payload'), val: xdr.ScVal.scvBytes(payload) }),
      ]).toXDR(),
    ),
  )

/**
 * The digest an account handed its verifier, as the chain recorded it: the first argument of
 * the `verify` fn_call into `verifier` in the recorded diagnostic events. This is the ledger's
 * own trace of what was checked, so it pins the construction without relying on our reading.
 */
const verifiedDigestOf = (r: RpcTxResultFixture, verifier: string): string | null => {
  for (const e of r.diagnosticEventsXdr ?? []) {
    const body = xdr.expectUnionVariant(xdr.DiagnosticEvent.fromXDR(e, 'base64').event.body, 'v0').v0
    const [what, callee, fn] = body.topics
    if (what?.type !== 'scvSymbol' || what.sym.toString() !== 'fn_call') continue
    if (callee?.type !== 'scvBytes' || StrKey.encodeContract(Buffer.from(callee.bytes.toBytes())) !== verifier) continue
    if (fn?.type !== 'scvSymbol' || fn.sym.toString() !== 'verify') continue
    const [digest] = xdr.expectUnionVariant(body.data, 'scvVec').vec ?? []
    return digest ? Buffer.from(xdr.expectUnionVariant(digest, 'scvBytes').bytes.toBytes()).toString('hex') : null
  }
  return null
}

/**
 * A recorded plain (not fee-bumped) ADDRESS_V2 envelope re-encoded with its one entry's
 * context_rule_ids replaced: the same signatures over bytes their signer never saw.
 */
const withRuleIds = (r: RpcTxResultFixture, ids: number[]): string => {
  const v1 = xdr.expectUnionVariant(xdr.TransactionEnvelope.fromXDR(r.envelopeXdr, 'base64'), 'envelopeTypeTx').v1
  const op = v1.tx.operations[0]
  const call = xdr.expectUnionVariant(op.body, 'invokeHostFunction').invokeHostFunctionOp
  const entry = call.auth[0]
  const ca = xdr.expectUnionVariant(entry.credentials, 'sorobanCredentialsAddressV2').addressV2
  const signature = xdr.ScVal.scvMap(
    (xdr.expectUnionVariant(ca.signature, 'scvMap').map ?? []).map((e) =>
      e.key.type === 'scvSymbol' && e.key.sym.toString() === 'context_rule_ids'
        ? new xdr.ScMapEntry({ key: e.key, val: xdr.ScVal.scvVec(ids.map((i) => xdr.ScVal.scvU32(i))) })
        : e,
    ),
  )
  const auth = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddressV2(
      new xdr.SorobanAddressCredentials({ address: ca.address, nonce: ca.nonce, signatureExpirationLedger: ca.signatureExpirationLedger, signature }),
    ),
    rootInvocation: entry.rootInvocation,
  })
  const body = xdr.OperationBody.invokeHostFunction(new xdr.InvokeHostFunctionOp({ hostFunction: call.hostFunction, auth: [auth] }))
  const tx = new xdr.Transaction({ ...v1.tx, operations: [new xdr.Operation({ sourceAccount: op.sourceAccount, body })] })
  return xdr.TransactionEnvelope.envelopeTypeTx(new xdr.TransactionV1Envelope({ tx, signatures: v1.signatures })).toXDR('base64')
}

test('the passkey set_policy decodes to one WebAuthn signer through a registry verifier, flags 0x05 and our origin', async (t) => {
  const ev = decodeTxEvidence(PASSKEY_SET_POLICY.envelope_xdr, PASSKEY_SET_POLICY.result_xdr, null, TESTNET_PASS, { chain: testnet })
  assert.equal(ev.hash, PASSKEY_SET_POLICY.hash)
  assert.equal(ev.status, 'success')
  assert.equal(ev.resultCode.tx, 'txSuccess')
  assert.deepEqual(ev.resultCode.operations, ['invokeHostFunctionSuccess'])
  assert.equal(ev.feeAccount, PASSKEY_SET_POLICY.fee_account)
  assert.equal(ev.sourceAccount, PASSKEY_SET_POLICY.source_account)
  assert.equal(ev.feeChargedStroops, PASSKEY_SET_POLICY.fee_charged)
  assert.equal(ev.feeBump, false)

  // The operation: execute on the smart account, forwarding set_policy to the passkey vault.
  const [op] = ev.operations
  assert.equal(op?.function, 'execute')
  assert.equal(op?.args?.[0], testnet.contracts.passkeyVault)
  assert.equal(op?.args?.[1], 'set_policy')

  assert.equal(ev.auth.length, 1)
  const [a] = ev.auth
  assert.equal(a?.credential, 'address')
  assert.equal(a?.address, op?.contract, 'the smart account authorizes its own execute')
  assert.equal(a?.rootInvocation.function, 'execute')
  assert.deepEqual(a?.contextRuleIds, [0])
  assert.equal(a?.signers.length, 1)
  const [s] = a?.signers ?? []
  assert.equal(s?.kind, 'webauthn-secp256r1')
  // The rehearsal signed through smart-account-kit's testnet verifier. The registry kept it
  // as a FORMER verifier while testnet ran our own v0.7.2 build (2026-10-01 to 2026-12-24)
  // and records it as the current one again since testnet moved to the kit's v0.8.0 set.
  // Either way it has to be a verifier the registry records, and the id is pinned here so a
  // change of the registry cannot quietly change which verifier this evidence names.
  const sa = testnet.contracts.smartAccount
  assert.equal(s?.verifier, 'CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F')
  assert.ok([sa?.webauthnVerifier, ...(sa?.formerWebauthnVerifiers ?? [])].includes(String(s?.verifier)))
  assert.equal(s?.publicKeyHex?.length, 130, 'a 65-byte uncompressed P-256 point')
  assert.ok(s?.publicKeyHex?.startsWith('04'))
  assert.equal(s?.credentialIdHex?.length, 64)

  const w = s?.webauthn
  assert.ok(w)
  assert.equal(w.authenticatorData.flagsByte, '0x05')
  assert.deepEqual(w.authenticatorData.flags, { UP: true, UV: true, BE: false, BS: false, AT: false, ED: false })
  assert.equal(w.authenticatorData.signCount, 1)
  assert.equal(w.authenticatorData.rpIdMatchesOrigin, true)
  assert.equal(w.clientDataJSON.type, 'webauthn.get')
  assert.equal(w.clientDataJSON.origin, 'https://a-identity.xyz')
  assert.equal(w.signatureLength, 64)
  // The challenge is the entry's own auth digest, recomputed here, and the P-256 signature
  // verifies under the stored key: the passkey signed exactly this call.
  assert.equal(w.challengeBinding, 'auth-digest')
  assert.equal(w.signatureVerifies, true)
  assert.equal(w.clientDataJSON.challenge, Buffer.from(a?.authDigestHex ?? '', 'hex').toString('base64url'))

  // A passkey wallet that is not ours, signing on the ADDRESS_V2 arm. Its signature is a
  // format this decoder does not name, so the challenge is read out of the entry here: the
  // authenticator was shown base64url of the v2 payload, and the chain accepted it.
  await t.test('ADDRESS_V2: a passkey wallet\'s on-chain challenge is the v2 payload this decoder recomputes', () => {
    const facts = AUTH_V2_FACTS.V2_PASSKEY
    const ev = evidenceOf(V2_PASSKEY)
    assert.equal(ev.status, 'success')
    const [v2] = ev.auth
    assert.equal(v2?.credential, 'address_v2')
    assert.equal(v2?.address, facts.smartAccount)
    assert.equal(v2?.authDigestHex, facts.v2PayloadHex)
    // signature: vec [ map { <signer key>: vec [ symbol, map { authenticator_data, client_data_json, signature } ] } ]
    const sig = xdr.expectUnionVariant(entryOf(V2_PASSKEY).credentials, 'sorobanCredentialsAddressV2').addressV2.signature
    const outer = xdr.expectUnionVariant(xdr.expectUnionVariant(sig, 'scvVec').vec![0], 'scvMap').map![0]
    const assertion = xdr.expectUnionVariant(outer.val, 'scvVec').vec![1]
    const clientData = JSON.parse(Buffer.from(xdr.expectUnionVariant(fieldOf(assertion, 'client_data_json')!, 'scvBytes').bytes.toBytes()).toString('utf8'))
    assert.equal(clientData.type, 'webauthn.get')
    assert.equal(clientData.challenge, facts.challenge)
    assert.equal(Buffer.from(v2?.authDigestHex ?? '', 'hex').toString('base64url'), clientData.challenge)
    assert.notEqual(Buffer.from(facts.legacyPayloadHex, 'hex').toString('base64url'), clientData.challenge)
  })

  // An OpenZeppelin account on the later build signs the AuthDigestPreimage digest, which also
  // names the account. Knowing only v0.7's digest, this decoder published 'no-match' and a
  // digest nobody signed for a passkey the chain had accepted.
  await t.test('ADDRESS_V2: a passkey of the later OpenZeppelin build binds to the AuthDigestPreimage digest, the one the chain checked', () => {
    const facts = AUTH_V2_FACTS.V2_OZ_PASSKEY
    const ev = evidenceOf(V2_OZ_PASSKEY)
    assert.equal(ev.hash, facts.hash)
    assert.equal(ev.status, 'success')
    assert.equal(ev.auth.length, 1)
    const [a] = ev.auth
    assert.equal(a?.credential, 'address_v2')
    assert.equal(a?.address, facts.account)
    assert.deepEqual(a?.contextRuleIds, [...facts.contextRuleIds])
    assert.equal(a?.signers.length, 1)
    const [s] = a?.signers ?? []
    assert.equal(s?.kind, 'webauthn-secp256r1')
    assert.equal(s?.verifier, facts.verifier)
    assert.equal(s?.webauthn?.challengeBinding, 'auth-digest-preimage')
    assert.equal(s?.webauthn?.signatureVerifies, true)
    assert.equal(s?.webauthn?.clientDataJSON.challenge, facts.challenge)
    assert.equal(a?.authDigestHex, facts.preimageDigestHex)

    // The same numbers recomputed here from the entry, and read off the chain's own trace.
    const entry = entryOf(V2_OZ_PASSKEY)
    const ca = xdr.expectUnionVariant(entry.credentials, 'sorobanCredentialsAddressV2').addressV2
    const p = withAddressPayload(ca, ca.address, entry.rootInvocation)
    assert.equal(p.toString('hex'), facts.v2PayloadHex)
    const ruleIds = fieldOf(ca.signature, 'context_rule_ids')!
    assert.equal(preimageDigestOf(ca.address, ruleIds, p).toString('hex'), facts.preimageDigestHex)
    assert.equal(Buffer.from(facts.preimageDigestHex, 'hex').toString('base64url'), facts.challenge)
    assert.equal(verifiedDigestOf(V2_OZ_PASSKEY, facts.verifier), facts.preimageDigestHex, 'the digest the account handed its verifier')
    // v0.7's construction over the same payload, and the legacy payload under the later one, are other numbers.
    assert.equal(Buffer.from(hash(Buffer.concat([p, ruleIds.toXDR()]))).toString('hex'), facts.ozV07DigestHex)
    assert.notEqual(Buffer.from(facts.ozV07DigestHex, 'hex').toString('base64url'), facts.challenge)
    assert.notEqual(preimageDigestOf(ca.address, ruleIds, Buffer.from(facts.legacyPayloadHex, 'hex')).toString('base64url'), facts.challenge)
  })
})

test('a WebAuthn signer always carries the caveat that the chain cannot tell a device from a software key', async (t) => {
  const ev = decodeTxEvidence(PASSKEY_SET_POLICY.envelope_xdr, PASSKEY_SET_POLICY.result_xdr, null, TESTNET_PASS, { chain: testnet })
  assert.ok(ev.caveats.some((c) => /software P-256 key/.test(c) && /flags and the origin/.test(c)))
  assert.match(ev.summary, /WebAuthn \(secp256r1\) passkey/)
  assert.match(ev.summary, /flags UP, UV/)
  assert.match(ev.summary, /origin https:\/\/a-identity\.xyz/)
  assert.match(ev.summary, new RegExp(`paid by ${PASSKEY_SET_POLICY.fee_account.slice(0, 6)}`))

  await t.test('delegated: every delegate signs the one payload bound to the top-level address, and that proves nothing alone', () => {
    for (const [result, facts] of [[WITH_DELEGATES, AUTH_V2_FACTS.WITH_DELEGATES], [WITH_DELEGATES_FAILED, AUTH_V2_FACTS.WITH_DELEGATES_FAILED]] as const) {
      const entry = entryOf(result)
      const wd = xdr.expectUnionVariant(entry.credentials, 'sorobanCredentialsAddressWithDelegates').addressWithDelegates
      const top = wd.addressCredentials
      const p = withAddressPayload(top, top.address, entry.rootInvocation)
      assert.equal(p.toString('hex'), facts.v2PayloadHex)
      assert.deepEqual(wd.delegates.map((d) => Address.fromScAddress(d.address).toString()), [...facts.delegates])
      for (const d of wd.delegates) {
        const [pair, ...more] = pairsOf(d.signature)
        assert.equal(more.length, 0)
        assert.equal(pair.signer, Address.fromScAddress(d.address).toString())
        const key = Keypair.fromPublicKey(pair.signer)
        assert.equal(key.verify(p, pair.signature), true, 'over the payload naming the top-level address')
        assert.equal(key.verify(withAddressPayload(top, d.address, entry.rootInvocation), pair.signature), false, 'not over one naming the delegate')
      }
    }
    // Valid delegate signatures, and the chain still refused the transfer.
    assert.equal(WITH_DELEGATES_FAILED.status, 'FAILED')
    assert.equal(evidenceOf(WITH_DELEGATES_FAILED).status, 'failed')
  })

  await t.test('delegated: an ADDRESS_WITH_DELEGATES entry is published with its delegates, its payload and a caveat', () => {
    const facts = AUTH_V2_FACTS.WITH_DELEGATES
    const ev = evidenceOf(WITH_DELEGATES)
    const [a] = ev.auth
    assert.equal(a?.credential, 'address_with_delegates')
    assert.equal(a?.address, facts.account)
    assert.notEqual(a?.address, ev.sourceAccount, 'the fee-paying source is not credited with this authorization')
    assert.equal(a?.nonce, facts.nonce)
    assert.equal(a?.signatureExpirationLedger, facts.expirationLedger)
    assert.deepEqual(a?.signers, [], 'the top-level signature is Void')
    assert.equal(a?.authDigestHex, facts.v2PayloadHex)
    assert.deepEqual(a?.delegates?.map((d) => ({ address: d.address, signed: d.signed, signer: d.signers.map((x) => x.address), nested: d.nestedDelegates })), [
      { address: facts.delegates[0], signed: true, signer: [facts.delegates[0]], nested: [] },
      { address: facts.delegates[1], signed: true, signer: [facts.delegates[1]], nested: [] },
    ])
    assert.ok(ev.caveats.some((c) => /delegate_account_auth/.test(c) && /a listed delegate is not shown to have authorized anything/.test(c)))
    assert.match(ev.summary, /on CAP-71 delegated credentials, naming 2 delegated signers/)
    assert.match(ev.summary, /the account's own logic decides on chain whether they suffice/)
    assert.doesNotMatch(ev.summary, /as the transaction source/)
  })
})

test('the challenge binding depends on the network: the same entry under the pubnet passphrase does not match', async (t) => {
  const ev = decodeTxEvidence(PASSKEY_SET_POLICY.envelope_xdr, PASSKEY_SET_POLICY.result_xdr, null, PUBNET_PASS, { chain: testnet })
  assert.equal(ev.auth[0]?.signers[0]?.webauthn?.challengeBinding, 'no-match')

  await t.test('ADDRESS_V2: an Ed25519 signer of the later OpenZeppelin build is shown to verify over the AuthDigestPreimage digest, and the note says so', () => {
    const facts = AUTH_V2_FACTS.V2_OZ_ED25519
    const ev = evidenceOf(V2_OZ_ED25519)
    assert.equal(ev.hash, facts.hash)
    assert.equal(ev.status, 'success')
    assert.equal(ev.feeBump, true)
    assert.equal(ev.auth.length, 1)
    const [a] = ev.auth
    assert.equal(a?.credential, 'address_v2')
    assert.equal(a?.address, facts.account)
    assert.deepEqual(a?.contextRuleIds, [...facts.contextRuleIds])
    assert.deepEqual(a?.signers.map((x) => [x.kind, x.verifier, x.address]), [['ed25519', facts.verifier, facts.signer]])
    assert.equal(
      a?.signers[0]?.note,
      'The Ed25519 signature verifies over the AuthDigestPreimage digest, the later OpenZeppelin construction that also names the account, and not over the v0.7 auth digest.',
    )
    assert.equal(a?.authDigestHex, facts.preimageDigestHex)

    // Checked here with the SDK's own Ed25519 verify, against digests built here.
    const entry = entryOf(V2_OZ_ED25519)
    const ca = xdr.expectUnionVariant(entry.credentials, 'sorobanCredentialsAddressV2').addressV2
    const p = withAddressPayload(ca, ca.address, entry.rootInvocation)
    assert.equal(p.toString('hex'), facts.v2PayloadHex)
    const ruleIds = fieldOf(ca.signature, 'context_rule_ids')!
    const digest = preimageDigestOf(ca.address, ruleIds, p)
    assert.equal(digest.toString('hex'), facts.preimageDigestHex)
    assert.equal(verifiedDigestOf(V2_OZ_ED25519, facts.verifier), facts.preimageDigestHex, 'the digest the account handed its verifier')
    const [signed, ...more] = xdr.expectUnionVariant(fieldOf(ca.signature, 'signers')!, 'scvMap').map ?? []
    assert.equal(more.length, 0)
    const signature = Buffer.from(xdr.expectUnionVariant(signed!.val, 'scvBytes').bytes.toBytes())
    const key = Keypair.fromPublicKey(facts.signer)
    assert.equal(key.verify(digest, signature), true)
    assert.equal(Buffer.from(hash(Buffer.concat([p, ruleIds.toXDR()]))).toString('hex'), facts.ozV07DigestHex)
    assert.equal(key.verify(Buffer.from(facts.ozV07DigestHex, 'hex'), signature), false, 'not over v0.7\'s digest')
    assert.equal(key.verify(preimageDigestOf(ca.address, ruleIds, Buffer.from(facts.legacyPayloadHex, 'hex')), signature), false, 'not over the legacy payload')
    // Bound to the account (OpenZeppelin issue #876): the same preimage naming another account
    // of the same build does not verify, so the signature cannot be replayed there.
    const other = new Address(AUTH_V2_FACTS.V2_OZ_PASSKEY.account).toScAddress()
    assert.equal(key.verify(preimageDigestOf(other, ruleIds, p), signature), false, 'not over a preimage naming another account')
  })

  await t.test('fail closed: the AuthDigestPreimage binding is never claimed under another network, or once the rule ids it named are changed', () => {
    for (const [fx, facts] of [[V2_OZ_PASSKEY, AUTH_V2_FACTS.V2_OZ_PASSKEY], [V2_OZ_ED25519, AUTH_V2_FACTS.V2_OZ_ED25519]] as const) {
      const [a] = decodeTxEvidence(fx.envelopeXdr, fx.resultXdr, fx.resultMetaXdr, PUBNET_PASS, { chain: testnet }).auth
      const [s] = a?.signers ?? []
      if (s?.kind === 'webauthn-secp256r1') assert.equal(s.webauthn?.challengeBinding, 'no-match')
      else assert.equal(s?.note, 'The Ed25519 signature does NOT verify over the recomputed auth digest.')
      assert.notEqual(a?.authDigestHex, facts.preimageDigestHex)
    }
    // Testnet, the same signatures, and context rule ids the passkey did not sign: the P-256
    // signature still verifies over what it signed, and that alone is not a binding.
    const tampered = decodeTxEvidence(withRuleIds(V2_OZ_PASSKEY, [0, 1]), V2_OZ_PASSKEY.resultXdr, V2_OZ_PASSKEY.resultMetaXdr, TESTNET_PASS, { chain: testnet })
    const [a] = tampered.auth
    assert.deepEqual(a?.contextRuleIds, [0, 1])
    assert.equal(a?.signers[0]?.webauthn?.challengeBinding, 'no-match')
    assert.equal(a?.signers[0]?.webauthn?.signatureVerifies, true)
    assert.notEqual(a?.authDigestHex, AUTH_V2_FACTS.V2_OZ_PASSKEY.preimageDigestHex)
    // The rebuild itself changes nothing else: with the recorded rule ids it decodes as recorded.
    assert.deepEqual(
      decodeTxEvidence(withRuleIds(V2_OZ_PASSKEY, [...AUTH_V2_FACTS.V2_OZ_PASSKEY.contextRuleIds]), V2_OZ_PASSKEY.resultXdr, V2_OZ_PASSKEY.resultMetaXdr, TESTNET_PASS, { chain: testnet }),
      evidenceOf(V2_OZ_PASSKEY),
    )
  })
})

test('a verifier the registry does not record for that chain is reported as unknown, never guessed', () => {
  const ev = decodeTxEvidence(PASSKEY_SET_POLICY.envelope_xdr, PASSKEY_SET_POLICY.result_xdr, null, TESTNET_PASS, { chain: pubnet })
  const s = ev.auth[0]?.signers[0]
  assert.equal(s?.kind, 'unknown')
  assert.equal(s?.webauthn, null)
  assert.ok(s?.note)
})

test('the refused over-limit payment decodes to txFailed, a trapped host function and DailyCapExceeded from the meta', () => {
  const ev = decodeTxEvidence(REFUSED_OVER_LIMIT.envelope_xdr, REFUSED_OVER_LIMIT.result_xdr, REFUSED_OVER_LIMIT_META, TESTNET_PASS, { chain: testnet })
  assert.equal(ev.hash, REFUSED_OVER_LIMIT.hash)
  assert.equal(ev.status, 'failed')
  assert.equal(ev.resultCode.tx, 'txFailed')
  assert.deepEqual(ev.resultCode.operations, ['invokeHostFunctionTrapped'])
  assert.equal(ev.resultCode.contractError?.code, 5)
  assert.equal(ev.resultCode.contractError?.name, 'DailyCapExceeded')
  assert.equal(ev.resultCode.contractError?.contract, testnet.contracts.spendVault)
  assert.equal(ev.operations[0]?.function, 'pay')
  assert.equal(ev.feeAccount, REFUSED_OVER_LIMIT.fee_account)
  assert.equal(ev.feeChargedStroops, REFUSED_OVER_LIMIT.fee_charged)
  assert.match(ev.summary, /error 5 \(DailyCapExceeded\)/)
  assert.match(ev.summary, /fee was still charged/)
})

test('without meta the refusal is still a failure, and the decoder says the error code is unrecoverable instead of inventing one', () => {
  const ev = decodeTxEvidence(REFUSED_OVER_LIMIT.envelope_xdr, REFUSED_OVER_LIMIT.result_xdr, null, TESTNET_PASS, { chain: testnet })
  assert.equal(ev.status, 'failed')
  assert.equal(ev.resultCode.contractError, null)
  assert.ok(ev.caveats.some((c) => /No result meta/.test(c)))
})

/** A contract-scoped `error` diagnostic event, base64, the shape a failed call emits per frame. */
function errorEventXdr(contract: string, code: number): string {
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
  }).toXDR('base64')
}

/** The refused pay envelope, decoded against these diagnostic events instead of its own meta. */
function refusedWith(events: string[]) {
  return decodeTxEvidence(REFUSED_OVER_LIMIT.envelope_xdr, REFUSED_OVER_LIMIT.result_xdr, null, TESTNET_PASS, {
    chain: testnet,
    diagnosticEventsXdr: events,
  })
}

test('a code a callee raised and the vault re-emitted is attributed to the callee, the first raiser, and is not named', () => {
  const vault = testnet.contracts.spendVault as string
  // A stand-in token contract: a random id, so nothing here claims a real address.
  const token = StrKey.encodeContract(randomBytes(32))
  // Emission order, oldest first: the token raises, then the vault re-emits as it unwinds.
  const nested = refusedWith([errorEventXdr(token, 13), errorEventXdr(vault, 13)])
  assert.equal(nested.resultCode.contractError?.code, 13)
  assert.equal(nested.resultCode.contractError?.contract, token)
  assert.equal(nested.resultCode.contractError?.name, null)
  // #9 is a code pay CAN raise, so blaming the vault would name it InsufficientBalance.
  const inTable = refusedWith([errorEventXdr(token, 9), errorEventXdr(vault, 9)])
  assert.equal(inTable.resultCode.contractError?.contract, token)
  assert.equal(inTable.resultCode.contractError?.name, null)
  assert.match(inTable.resultCode.contractError?.nameBasis ?? '', /^Not named/)
})

test('a vault code is named only when the called entrypoint can raise it: #10 against pay stays a number', () => {
  const vault = testnet.contracts.spendVault as string
  const ev = refusedWith([errorEventXdr(vault, 10)])
  assert.equal(ev.resultCode.contractError?.code, 10)
  assert.equal(ev.resultCode.contractError?.contract, vault)
  assert.equal(ev.resultCode.contractError?.name, null)
  const own = refusedWith([errorEventXdr(vault, 5)])
  assert.equal(own.resultCode.contractError?.name, 'DailyCapExceeded')
})

test('the owner freezes on testnet and pubnet carry source-account credentials: the transaction source is the authorizer and the fee payer', async (t) => {
  for (const [fx, pass, chain] of [
    [TESTNET_SET_FROZEN, TESTNET_PASS, testnet],
    [PUBNET_SET_FROZEN, PUBNET_PASS, pubnet],
  ] as const) {
    const ev = decodeTxEvidence(fx.envelope_xdr, fx.result_xdr, null, pass, { chain })
    assert.equal(ev.hash, fx.hash)
    assert.equal(ev.status, 'success')
    assert.equal(ev.operations[0]?.contract, chain.contracts.spendVault)
    assert.equal(ev.operations[0]?.function, 'set_frozen')
    assert.deepEqual(ev.operations[0]?.args, [true])
    assert.equal(ev.auth.length, 1)
    assert.equal(ev.auth[0]?.credential, 'source_account')
    assert.equal(ev.auth[0]?.address, fx.source_account)
    assert.deepEqual(ev.auth[0]?.signers, [])
    assert.equal(ev.feeAccount, fx.fee_account)
    assert.equal(ev.feeAccount, ev.sourceAccount)
    assert.match(ev.summary, /as the transaction source/)
  }

  // The bug this guards: every non-legacy arm used to be labeled source_account, which named
  // the fee-paying source as the authorizer of a v2 buyer's payment.
  await t.test('ADDRESS_V2: a v2 entry is published as address_v2 with its own payer, never as the transaction source', () => {
    const facts = AUTH_V2_FACTS.V2_TRANSFER
    const ev = evidenceOf(V2_TRANSFER)
    assert.equal(ev.auth.length, 1)
    const [a] = ev.auth
    assert.deepEqual(
      { credential: a?.credential, address: a?.address, nonce: a?.nonce, signatureExpirationLedger: a?.signatureExpirationLedger, authDigestHex: a?.authDigestHex },
      { credential: 'address_v2', address: facts.payer, nonce: facts.nonce, signatureExpirationLedger: facts.expirationLedger, authDigestHex: facts.v2PayloadHex },
    )
    assert.deepEqual(a?.signers.map((x) => [x.kind, x.address]), [['account-ed25519', facts.payer]])
    assert.notEqual(a?.address, ev.sourceAccount)
    assert.equal(ev.feeChargedStroops, facts.feeChargedStroops)
    assert.equal('delegates' in (a ?? {}), false, 'a v2 answer carries no key a legacy one lacks')
    assert.doesNotMatch(ev.summary, /as the transaction source/)
    assert.match(ev.summary, /on an address-bound \(CAP-71 v2\) credential/)
    assert.deepEqual(ev.caveats, [])
  })

  // Every transaction we have ever cited decodes as its archive record says it did, so the v2
  // work changed nothing for a legacy or source-account entry. fetchTxEvidence adds caveats at
  // fetch time (an indexer's meta, for one), so a stored record may carry more caveats than a
  // fresh decode, never fewer. The 92 records archived before this decoder read CAP-71 arms
  // (2026-10-01 to 2026-10-04, ARCHIVE_FROZEN_BEFORE) are pinned by count; a record archived
  // later is held to the same rule.
  await t.test('every archived transaction still decodes to its stored evidence', () => {
    const dir = new URL('../../../../soroban/releases/tx-archive/', import.meta.url)
    let before = 0
    for (const [chainId, pass, chain] of [['stellar', PUBNET_PASS, pubnet], ['stellar-testnet', TESTNET_PASS, testnet]] as const) {
      for (const f of readdirSync(new URL(`${chainId}/`, dir)).filter((n) => n.endsWith('.json')).sort()) {
        const rec = JSON.parse(readFileSync(new URL(`${chainId}/${f}`, dir), 'utf8')) as {
          hash: string
          envelopeXdr: string
          resultXdr: string
          resultMetaXdr: string | null
          archivedAt: string
          decoded: { caveats: string[] } & Record<string, unknown>
        }
        const now = decodeTxEvidence(rec.envelopeXdr, rec.resultXdr, rec.resultMetaXdr, pass, { chain })
        const { caveats: fresh, ...rest } = now
        const { caveats: stored, ...storedRest } = rec.decoded
        assert.deepEqual(JSON.parse(JSON.stringify(rest)), storedRest, `${chainId}/${rec.hash}`)
        for (const c of fresh) assert.ok(stored.includes(c), `${chainId}/${rec.hash} gained a caveat: ${c}`)
        if (rec.archivedAt < ARCHIVE_FROZEN_BEFORE) {
          before++
          for (const a of now.auth) assert.ok(a.credential === 'address' || a.credential === 'source_account', `${chainId}/${rec.hash} is not on a CAP-71 arm`)
        }
      }
    }
    assert.equal(before, 92)
  })
})

test('a fee bump names its outer source as the fee payer and keeps the inner source as the source', () => {
  const inner = TransactionBuilder.fromXDR(PASSKEY_SET_POLICY.envelope_xdr, TESTNET_PASS) as Transaction
  const sponsor = Keypair.random()
  const bump = TransactionBuilder.buildFeeBumpTransaction(sponsor, '1000000', inner, TESTNET_PASS)
  bump.sign(sponsor)
  const original = xdr.TransactionResult.fromXDR(PASSKEY_SET_POLICY.result_xdr, 'base64')
  const result = new xdr.TransactionResult({
    feeCharged: xdr.Int64.fromString('400000'),
    result: xdr.TransactionResultResult.txFeeBumpInnerSuccess(
      new xdr.InnerTransactionResultPair({
        transactionHash: inner.hash(),
        result: new xdr.InnerTransactionResult({
          feeCharged: original.feeCharged,
          result: xdr.InnerTransactionResultResult.txSuccess(xdr.expectUnionVariant(original.result, 'txSuccess').results),
          ext: xdr.InnerTransactionResultExt.v0(),
        }),
      }),
    ),
    ext: xdr.TransactionResultExt.v0(),
  })
  const ev = decodeTxEvidence(bump.toEnvelope().toXDR('base64'), result.toXDR('base64'), null, TESTNET_PASS, { chain: testnet })
  assert.equal(ev.feeBump, true)
  assert.equal(ev.feeAccount, sponsor.publicKey())
  assert.equal(ev.sourceAccount, PASSKEY_SET_POLICY.source_account)
  assert.equal(ev.innerHash, PASSKEY_SET_POLICY.hash)
  assert.notEqual(ev.hash, PASSKEY_SET_POLICY.hash)
  assert.equal(ev.status, 'success')
  assert.equal(ev.resultCode.tx, 'txFeeBumpInnerSuccess')
  assert.equal(ev.resultCode.inner, 'txSuccess')
  assert.equal(ev.feeChargedStroops, '400000')
  assert.match(ev.summary, /through a fee bump/)
})

// ── fetching, with an injected fetcher ────────────────────────────────────────────

type Call = { url: string; method: string }
type Reply = { status: number; body?: unknown } | Error

/** A fetcher that answers by URL prefix, in order, and records every call. */
function fakeFetch(routes: [prefix: string, reply: Reply][]): { fetch: HttpFetch; calls: Call[] } {
  const calls: Call[] = []
  const fetch: HttpFetch = async (url, init) => {
    calls.push({ url, method: init?.method ?? 'GET' })
    const hit = routes.find(([p]) => url.startsWith(p))
    if (!hit) throw new Error(`unexpected fetch ${url}`)
    const r = hit[1]
    if (r instanceof Error) throw r
    return { status: r.status, json: async () => r.body }
  }
  return { fetch, calls }
}

const rpcNotFound: Reply = { status: 200, body: { jsonrpc: '2.0', id: 1, result: { status: 'NOT_FOUND', latestLedger: 1 } } }
const horizonOf = (fx: typeof REFUSED_OVER_LIMIT): Reply => ({ status: 200, body: { ...fx } })
const NO_ENV = {} as NodeJS.ProcessEnv
const FAST = { env: NO_ENV, retryDelayMs: 0 }

function rpcRoutes(chain: ChainDescriptor, reply: Reply): [string, Reply][] {
  return chain.rpcUrls.map((u) => [u, reply])
}

test('RPC past its window falls back to Horizon, and indexer meta is accepted only beside an identical envelope and result', async () => {
  const indexer = indexerApiBase(testnet) as string
  assert.ok(indexer)
  const { fetch, calls } = fakeFetch([
    ...rpcRoutes(testnet, rpcNotFound),
    [testnet.horizonUrls?.[0] as string, horizonOf(REFUSED_OVER_LIMIT)],
    [indexer, { status: 200, body: { body: REFUSED_OVER_LIMIT.envelope_xdr, result: REFUSED_OVER_LIMIT.result_xdr, meta: REFUSED_OVER_LIMIT_META } }],
  ])
  const r = await fetchTxEvidence(testnet, REFUSED_OVER_LIMIT.hash, { fetch, ...FAST })
  assert.ok(r.ok)
  assert.equal(r.record.fetchedFrom, 'horizon')
  assert.equal(r.record.ledger, REFUSED_OVER_LIMIT.ledger)
  assert.equal(r.record.status, 'FAILED')
  assert.equal(r.record.metaFrom, 'stellar-expert')
  assert.equal(r.evidence.resultCode.contractError?.name, 'DailyCapExceeded')
  assert.ok(r.evidence.caveats.some((c) => /third-party indexer/.test(c)))
  // Every RPC host the registry declares was asked first, then Horizon, then the indexer.
  assert.deepEqual(
    calls.map((c) => c.url.slice(0, 30)),
    [...testnet.rpcUrls, `${testnet.horizonUrls?.[0]}/transactions/`, `${indexer}/tx/`].map((u) => u.slice(0, 30)),
  )
})

test('indexer meta that arrives beside a different envelope is refused, so the error stays unnamed', async () => {
  const indexer = indexerApiBase(testnet) as string
  const { fetch } = fakeFetch([
    ...rpcRoutes(testnet, rpcNotFound),
    [testnet.horizonUrls?.[0] as string, horizonOf(REFUSED_OVER_LIMIT)],
    [indexer, { status: 200, body: { body: TESTNET_SET_FROZEN.envelope_xdr, result: REFUSED_OVER_LIMIT.result_xdr, meta: REFUSED_OVER_LIMIT_META } }],
  ])
  const r = await fetchTxEvidence(testnet, REFUSED_OVER_LIMIT.hash, { fetch, ...FAST })
  assert.ok(r.ok)
  assert.equal(r.record.resultMetaXdr, null)
  assert.equal(r.record.metaFrom, null)
  assert.ok(r.record.metaNote)
  assert.equal(r.evidence.resultCode.contractError, null)
  assert.ok(r.record.tried.some((t) => t.source === 'indexer' && t.outcome === 'mismatch'))
})

test('an RPC that still has the transaction answers alone, with its createdAt turned into ISO and its meta kept', async () => {
  const { fetch, calls } = fakeFetch(
    rpcRoutes(testnet, {
      status: 200,
      body: {
        jsonrpc: '2.0',
        id: 1,
        result: {
          status: 'FAILED',
          ledger: REFUSED_OVER_LIMIT.ledger,
          createdAt: String(Date.parse(REFUSED_OVER_LIMIT.created_at) / 1000),
          envelopeXdr: REFUSED_OVER_LIMIT.envelope_xdr,
          resultXdr: REFUSED_OVER_LIMIT.result_xdr,
          resultMetaXdr: REFUSED_OVER_LIMIT_META,
        },
      },
    }),
  )
  const r = await fetchTxEvidence(testnet, REFUSED_OVER_LIMIT.hash, { fetch, ...FAST })
  assert.ok(r.ok)
  assert.equal(calls.length, 1)
  assert.equal(calls[0]?.method, 'POST')
  assert.equal(r.record.fetchedFrom, 'rpc')
  assert.equal(r.record.metaFrom, 'rpc')
  assert.equal(r.record.createdAt, new Date(REFUSED_OVER_LIMIT.created_at).toISOString())
  assert.equal(r.evidence.resultCode.contractError?.code, 5)
})

test('not found everywhere is not_found; nobody answering is read_failed; the two are never confused', async () => {
  const gone = fakeFetch([...rpcRoutes(testnet, rpcNotFound), [testnet.horizonUrls?.[0] as string, { status: 404 }]])
  const a = await fetchTxEvidence(testnet, 'ab'.repeat(32), { fetch: gone.fetch, ...FAST })
  assert.equal(a.ok, false)
  assert.equal(!a.ok && a.code, 'not_found')

  const down = fakeFetch([...rpcRoutes(testnet, new Error('fetch failed')), [testnet.horizonUrls?.[0] as string, { status: 503 }]])
  const b = await fetchTxEvidence(testnet, 'ab'.repeat(32), { fetch: down.fetch, ...FAST })
  assert.equal(b.ok, false)
  assert.equal(!b.ok && b.code, 'read_failed')
  assert.ok(!b.ok && b.tried.every((t) => t.outcome === 'unreachable'))
})

test('RPC saying not found while Horizon cannot be read is read_failed, because RPC only remembers a week', async () => {
  const { fetch } = fakeFetch([...rpcRoutes(testnet, rpcNotFound), [testnet.horizonUrls?.[0] as string, { status: 429 }]])
  const r = await fetchTxEvidence(testnet, REFUSED_OVER_LIMIT.hash, { fetch, ...FAST })
  assert.equal(!r.ok && r.code, 'read_failed')
  assert.match(!r.ok ? r.reason : '', /about a week/)
})

test('one Horizon 404 is asked again before it counts, since a public Horizon is a pool of nodes', async () => {
  let horizonCalls = 0
  const base = fakeFetch(rpcRoutes(testnet, rpcNotFound))
  const fetch: HttpFetch = async (url, init) => {
    if (url.startsWith(testnet.horizonUrls?.[0] as string)) {
      horizonCalls += 1
      const body = { ...REFUSED_OVER_LIMIT }
      return horizonCalls === 1 ? { status: 404, json: async () => ({}) } : { status: 200, json: async () => body }
    }
    return base.fetch(url, init)
  }
  const r = await fetchTxEvidence(testnet, REFUSED_OVER_LIMIT.hash, { fetch, ...FAST, indexerMeta: false })
  assert.ok(r.ok)
  assert.equal(horizonCalls, 2)
})

test('a host that serves a different transaction than the hash asked for is a mismatch, never evidence', async () => {
  const { fetch } = fakeFetch([...rpcRoutes(testnet, rpcNotFound), [testnet.horizonUrls?.[0] as string, horizonOf(TESTNET_SET_FROZEN)]])
  const r = await fetchTxEvidence(testnet, REFUSED_OVER_LIMIT.hash, { fetch, ...FAST, indexerMeta: false })
  assert.equal(r.ok, false)
  assert.ok(!r.ok && r.tried.some((t) => t.source === 'horizon' && t.outcome === 'mismatch'))
})

test('a malformed hash or a non-Stellar chain is refused before any fetch', async () => {
  const { fetch, calls } = fakeFetch([])
  const a = await fetchTxEvidence(testnet, 'not-a-hash', { fetch, ...FAST })
  assert.equal(!a.ok && a.code, 'bad_request')
  const evm = CHAINS.find((c) => c.ecosystem === 'evm') as ChainDescriptor
  const b = await fetchTxEvidence(evm, REFUSED_OVER_LIMIT.hash, { fetch, ...FAST })
  assert.equal(!b.ok && b.code, 'bad_request')
  assert.equal(calls.length, 0)
})

test('the indexer base is derived from the registry explorer, and only for Stellar', () => {
  const base = indexerApiBase(testnet) as string
  const explorer = new URL(testnet.explorer as string)
  assert.equal(new URL(base).host, `api.${explorer.host}`)
  assert.equal(new URL(base).pathname, explorer.pathname)
  assert.equal(indexerApiBase(CHAINS.find((c) => c.ecosystem === 'evm') as ChainDescriptor), null)
})
