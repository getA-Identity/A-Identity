/**
 * Wallet proofs across the three ecosystems, offline: real keys, real signatures, and
 * every refusal a proof can earn. Nothing here touches a network.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Keypair } from '@stellar/stellar-sdk'
import algosdk from 'algosdk'
import { privateKeyToAccount, generatePrivateKey } from 'viem/accounts'
import {
  walletEcosystemOf, normalizeWalletAddress, signInMessage, shortAddress, decodeSignature64, ed25519Verify, verifyWalletProof, SEP53_PREFIX,
} from './wallet-proof.js'
import { createHash } from 'node:crypto'

const EVM = '0x6A5F1b8e56A19D456b799C2fA00E513244F58Ce6'
const STELLAR = 'GBMF7MDHLF6E5GWNCUJZKDBID5LCU5U5K7J26MRUJCM2FK7J7VZXTZZ3'
const ALGO = algosdk.generateAccount()

test('walletEcosystemOf: an address is recognised by its shape, or refused', () => {
  assert.equal(walletEcosystemOf(EVM), 'evm')
  assert.equal(walletEcosystemOf(STELLAR), 'stellar')
  assert.equal(walletEcosystemOf(ALGO.addr.toString()), 'algorand')
  assert.equal(walletEcosystemOf('#6271'), null)
  // A Stellar SECRET seed (S...) is not an address. Built at runtime from the public key
  // so no seed-shaped literal sits in the source, where the secret scan would (rightly) flag it.
  assert.equal(walletEcosystemOf('S' + STELLAR.slice(1)), null)
  assert.equal(walletEcosystemOf(''), null)
})

test('a proof field sent as anything but a string is not an address and not a proof, and nothing throws', async () => {
  // The sign-in routes pass fields of a JSON body straight through, so any JSON value can arrive.
  for (const value of [1, true, null, undefined, {}, [], [EVM], { toString: 1 }, { trim: 1 }]) {
    assert.equal(walletEcosystemOf(value), null, JSON.stringify(value) ?? 'undefined')
  }
  const account = privateKeyToAccount(generatePrivateKey())
  const message = signInMessage(account.address.toLowerCase(), 'nonce-typed')
  const signature = await account.signMessage({ message })
  const odd = [1, {}, [signature], { toString: 1 }] as never[]
  for (const value of odd) {
    for (const ecosystem of ['evm', 'stellar', 'algorand'] as const) {
      assert.equal(await verifyWalletProof({ ecosystem, address: value, message, signature }), false, `${ecosystem} address ${JSON.stringify(value)}`)
      assert.equal(await verifyWalletProof({ ecosystem, address: account.address, message: value, signature }), false, `${ecosystem} message`)
      assert.equal(await verifyWalletProof({ ecosystem, address: account.address, message, signature: value }), false, `${ecosystem} signature`)
    }
  }
  assert.equal(await verifyWalletProof({ ecosystem: 'evm', address: account.address, message, signature }), true, 'the strings themselves still verify')
})

test('normalizeWalletAddress: EVM lowercases, base32 ecosystems keep their case', () => {
  assert.equal(normalizeWalletAddress(EVM, 'evm'), EVM.toLowerCase())
  assert.equal(normalizeWalletAddress(STELLAR, 'stellar'), STELLAR)
  assert.equal(normalizeWalletAddress(` ${ALGO.addr.toString()} `, 'algorand'), ALGO.addr.toString())
})

test('signInMessage: one sentence, address and nonce in the body, link purpose says link', () => {
  const m = signInMessage(STELLAR, 'abc123')
  assert.match(m, /^A-Identity: sign in with your wallet\./)
  assert.ok(m.includes(`Address: ${STELLAR}`) && m.includes('Nonce: abc123'))
  assert.match(signInMessage(STELLAR, 'n', 'link'), /link this wallet to your account/)
  assert.equal(shortAddress(STELLAR), 'GBMF7M...TZZ3')
})

test('decodeSignature64: base64 and hex both decode to 64 bytes; anything else is null', () => {
  const raw = Buffer.alloc(64, 7)
  assert.deepEqual(decodeSignature64(raw.toString('base64')), Uint8Array.from(raw))
  assert.deepEqual(decodeSignature64(raw.toString('hex')), Uint8Array.from(raw))
  assert.deepEqual(decodeSignature64('0x' + raw.toString('hex')), Uint8Array.from(raw))
  assert.equal(decodeSignature64('not a signature'), null)
  assert.equal(decodeSignature64(Buffer.alloc(32).toString('base64')), null)
})

test('stellar: a SEP-43 signature over the raw message verifies, in base64 and in hex', async () => {
  const kp = Keypair.random()
  const message = signInMessage(kp.publicKey(), 'nonce-1')
  const sig = Buffer.from(kp.sign(Buffer.from(message, 'utf8')))
  assert.equal(await verifyWalletProof({ ecosystem: 'stellar', address: kp.publicKey(), message, signature: sig.toString('base64') }), true)
  assert.equal(await verifyWalletProof({ ecosystem: 'stellar', address: kp.publicKey(), message, signature: sig.toString('hex') }), true)
})

test('stellar: a SEP-53 signature (what Freighter produces) verifies: sha256 of prefix + message', async () => {
  const kp = Keypair.random()
  const message = signInMessage(kp.publicKey(), 'nonce-53')
  const hash = createHash('sha256').update(Buffer.concat([Buffer.from(SEP53_PREFIX, 'utf8'), Buffer.from(message, 'utf8')])).digest()
  const sig = Buffer.from(kp.sign(hash)).toString('base64')
  assert.equal(await verifyWalletProof({ ecosystem: 'stellar', address: kp.publicKey(), message, signature: sig }), true)
  // The prefix is part of what was signed: the same signature over an unprefixed hash is not accepted for another message.
  assert.equal(await verifyWalletProof({ ecosystem: 'stellar', address: kp.publicKey(), message: message + 'x', signature: sig }), false)
})

test('stellar: the wrong key, a changed message or garbage is refused', async () => {
  const kp = Keypair.random()
  const other = Keypair.random()
  const message = signInMessage(kp.publicKey(), 'nonce-2')
  const sig = Buffer.from(kp.sign(Buffer.from(message, 'utf8'))).toString('base64')
  assert.equal(await verifyWalletProof({ ecosystem: 'stellar', address: other.publicKey(), message, signature: sig }), false)
  assert.equal(await verifyWalletProof({ ecosystem: 'stellar', address: kp.publicKey(), message: message + ' ', signature: sig }), false)
  assert.equal(await verifyWalletProof({ ecosystem: 'stellar', address: kp.publicKey(), message, signature: 'zzz' }), false)
  assert.equal(await verifyWalletProof({ ecosystem: 'stellar', address: 'GNOTANADDRESS', message, signature: sig }), false)
})

test('ed25519Verify: refuses wrong-length keys and signatures without throwing', () => {
  assert.equal(ed25519Verify(new Uint8Array(31), new Uint8Array(1), new Uint8Array(64)), false)
  assert.equal(ed25519Verify(new Uint8Array(32), new Uint8Array(1), new Uint8Array(63)), false)
})

const PARAMS: algosdk.SuggestedParams = {
  fee: 1000, minFee: 1000, flatFee: true, firstValid: 1, lastValid: 1000,
  genesisID: 'mainnet-v1.0', genesisHash: Uint8Array.from(Buffer.alloc(32, 1)),
}
function selfPayment(account: algosdk.Account, message: string, over: Partial<{ amount: number; receiver: string; rekeyTo: string; note: string }> = {}) {
  const txn = algosdk.makePaymentTxnWithSuggestedParamsFromObject({
    sender: account.addr,
    receiver: over.receiver ?? account.addr.toString(),
    amount: over.amount ?? 0,
    note: new TextEncoder().encode(over.note ?? message),
    rekeyTo: over.rekeyTo,
    suggestedParams: PARAMS,
  })
  return Buffer.from(txn.signTxn(account.sk)).toString('base64')
}

test('algorand: a signed zero-value self-payment whose note is the message verifies', async () => {
  const message = signInMessage(ALGO.addr.toString(), 'nonce-3')
  assert.equal(await verifyWalletProof({ ecosystem: 'algorand', address: ALGO.addr.toString(), message, signature: selfPayment(ALGO, message) }), true)
})

test('algorand: anything that could move value or change control is refused', async () => {
  const message = signInMessage(ALGO.addr.toString(), 'nonce-4')
  const other = algosdk.generateAccount()
  const addr = ALGO.addr.toString()
  assert.equal(await verifyWalletProof({ ecosystem: 'algorand', address: addr, message, signature: selfPayment(ALGO, message, { amount: 1 }) }), false, 'amount')
  assert.equal(await verifyWalletProof({ ecosystem: 'algorand', address: addr, message, signature: selfPayment(ALGO, message, { receiver: other.addr.toString() }) }), false, 'receiver')
  assert.equal(await verifyWalletProof({ ecosystem: 'algorand', address: addr, message, signature: selfPayment(ALGO, message, { rekeyTo: other.addr.toString() }) }), false, 'rekey')
  assert.equal(await verifyWalletProof({ ecosystem: 'algorand', address: addr, message, signature: selfPayment(ALGO, message, { note: 'something else' }) }), false, 'note')
  assert.equal(await verifyWalletProof({ ecosystem: 'algorand', address: other.addr.toString(), message, signature: selfPayment(ALGO, message) }), false, 'other address')
  assert.equal(await verifyWalletProof({ ecosystem: 'algorand', address: addr, message, signature: 'not-msgpack' }), false, 'garbage')
})

test('evm: a personal_sign signature verifies against its address and no other', async () => {
  const account = privateKeyToAccount(generatePrivateKey())
  const message = signInMessage(account.address.toLowerCase(), 'nonce-5')
  const signature = await account.signMessage({ message })
  assert.equal(await verifyWalletProof({ ecosystem: 'evm', address: account.address, message, signature }), true)
  assert.equal(await verifyWalletProof({ ecosystem: 'evm', address: EVM, message, signature }), false)
  assert.equal(await verifyWalletProof({ ecosystem: 'evm', address: account.address, message: message + '!', signature }), false)
})
