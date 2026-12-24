// A test buyer built on the stock x402 client, to see one payment go through.
//
// TESTNET ONLY. It refuses to run against mainnet, and it wants a THROWAWAY key:
// create an account at https://lab.stellar.org/account/create (testnet, fund with
// friendbot), add a USDC trustline and get test USDC from https://faucet.circle.com.
import { x402Client } from '@x402/core/client'
import { wrapFetchWithPayment } from '@x402/fetch'
import { createEd25519Signer } from '@x402/stellar'
import { ExactStellarScheme } from '@x402/stellar/exact/client'

const url = process.argv[2] || `http://localhost:${process.env.PORT || 4021}/weather`
const secret = process.env.BUYER_SECRET
if (!secret) {
  console.error('BUYER_SECRET is not set. Nothing was paid. Use a throwaway testnet key.')
  process.exit(1)
}
if ((process.env.STELLAR_NETWORK || 'stellar:testnet') !== 'stellar:testnet') {
  console.error('This test buyer only pays on stellar:testnet. Nothing was paid.')
  process.exit(1)
}

const signer = createEd25519Signer(secret, 'stellar:testnet')
const client = new x402Client().register('stellar:testnet', new ExactStellarScheme(signer))
const pay = wrapFetchWithPayment(fetch, client)

const res = await pay(url)
const receiptHeader = res.headers.get('x-paywall-receipt')
console.log(
  JSON.stringify(
    {
      status: res.status,
      retryAfter: res.headers.get('retry-after'),
      body: await res.json().catch(() => null),
      receipt: receiptHeader ? JSON.parse(Buffer.from(receiptHeader, 'base64').toString('utf8')) : null,
    },
    null,
    2,
  ),
)
process.exit(res.ok ? 0 : 1)
