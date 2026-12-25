import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { arcUsdcAsset, type ArcKind } from './nanopay.js'
import { ARC_CHAIN } from '../chains/index.js'

/**
 * Which asset the demo rail (nanopay.ts) names in a requirement.
 *
 * It used to be "the first asset Gateway lists". That was USDC while USDC was the only one.
 * Read live on 2026-12-10, Gateway lists three on Arc testnet (USDC, cirBTC, EURC), each with
 * the authorization versions it accepts, and only USDC accepts version 1, the domain this rail
 * signs. The order of that list is Gateway's to change. Since 4.0.0 the SDK's BatchEvmScheme
 * throws when asked to sign version 1 for another asset, where 3.x signed it, so a reordered
 * list would have turned every server-signed nanopayment into a thrown error. The rail now
 * finds its own USDC in the list by address, and the last test holds the SDK to the behaviour
 * that made this matter.
 *
 * Every address but the chain's own USDC is made up here, on purpose: the registry is the only
 * place a real token address is spelled.
 */

const USDC = ARC_CHAIN.contracts.usdc as string
const OTHER_A = `0x${'a1'.repeat(20)}`
const OTHER_B = `0x${'b2'.repeat(20)}`
const WALLET = `0x${'c3'.repeat(20)}`

type Asset = NonNullable<ArcKind['extra']['assets']>[number]
const asset = (symbol: string, address: string): Asset => ({ symbol, address, decimals: 6 })
const kind = (assets?: Asset[]): Pick<ArcKind, 'extra'> => ({
  extra: { name: 'GatewayWalletBatched', version: '1', verifyingContract: WALLET, ...(assets ? { assets } : {}) },
})

test('the demo rail names the chain USDC wherever Gateway lists it', () => {
  assert.equal(arcUsdcAsset(kind([asset('USDC', USDC), asset('cirBTC', OTHER_A), asset('EURC', OTHER_B)])), USDC)
  assert.equal(arcUsdcAsset(kind([asset('cirBTC', OTHER_A), asset('EURC', OTHER_B), asset('USDC', USDC)])), USDC)
  // Matched by address, not by the symbol a list puts beside it.
  assert.equal(arcUsdcAsset(kind([asset('USDC', OTHER_A), asset('something else', USDC)])), USDC)
  // Case is not part of an address, and what comes back is Gateway's spelling of it.
  const spelled = OTHER_A.toUpperCase().replace('0X', '0x')
  assert.equal(arcUsdcAsset(kind([asset('EURC', OTHER_B), asset('USDC', spelled)]), OTHER_A), spelled)
})

test('a Gateway list without the chain USDC names nothing', () => {
  assert.equal(arcUsdcAsset(kind([asset('cirBTC', OTHER_A), asset('EURC', OTHER_B)])), null)
})

test('no asset list falls back to the registry USDC', () => {
  assert.equal(arcUsdcAsset(kind()), USDC)
  assert.equal(arcUsdcAsset(kind([])), USDC)
})

test('the SDK signs version 1 for the chain USDC and refuses it for another asset', async () => {
  const { BatchEvmScheme } = await import('@circle-fin/x402-batching/client')
  const account = privateKeyToAccount(generatePrivateKey())
  let signed = 0
  const scheme = new BatchEvmScheme({
    address: account.address,
    signTypedData: (p) => {
      signed++
      return account.signTypedData(p as Parameters<typeof account.signTypedData>[0])
    },
  })
  const listed = kind([asset('cirBTC', OTHER_A), asset('USDC', USDC)])
  const requirement = (address: string) => ({
    scheme: 'exact',
    network: ARC_CHAIN.caip2,
    asset: address,
    amount: '1000',
    payTo: WALLET,
    maxTimeoutSeconds: 3600,
    extra: listed.extra,
  })

  const chosen = arcUsdcAsset(listed)
  assert.equal(chosen, USDC)
  const created = (await scheme.createPaymentPayload(2, requirement(chosen as string) as never)) as {
    payload: { authorization: { from: string; value: string } }
  }
  assert.equal(created.payload.authorization.from, account.address)
  assert.equal(created.payload.authorization.value, '1000')
  assert.equal(signed, 1)

  // What "the first asset" would have asked for with this list. Nothing is signed.
  await assert.rejects(() => scheme.createPaymentPayload(2, requirement(OTHER_A) as never), /cannot sign version 1/)
  assert.equal(signed, 1)
})
