# Example seller: one paid route in 10 minutes

A minimal Express app with one paid route, `GET /weather`, behind
`@a-identity/stellar-paywall`. The same code runs on Stellar testnet and on mainnet; the
environment decides.

Status: run end to end on **testnet** on 2026-12-24 (transaction in the
[package README](../../README.md#evidence)). It has not been run on mainnet, and it is not
deployed anywhere: this directory is the source, you run it.

## What you need

- Node 20 or newer
- A Stellar account that receives the money. Only its public address (`G...`) goes into
  this app. No secret key of the seller is needed.
- A USDC trustline on that account
- An OpenZeppelin Channels API key (free): https://channels.openzeppelin.com/testnet/gen
  for testnet, https://channels.openzeppelin.com/gen for mainnet

## Testnet, step by step

1. Build the package (until it is on npm, the example installs it from this repository):

   ```bash
   git clone https://github.com/getA-Identity/A-Identity.git
   cd A-Identity/stellar-paywall && npm install && npm run build
   cd examples/seller && npm install
   ```

2. Create the receiving account: open https://lab.stellar.org/account/create, choose
   testnet, generate a keypair, fund it with friendbot. Then add a trustline to USDC
   (issuer `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5` on testnet) with your
   wallet or with Stellar Lab.

3. Configure:

   ```bash
   cp .env.example .env
   ```

   Set `PAY_TO` to the public address and `FACILITATOR_API_KEY` to the key from
   https://channels.openzeppelin.com/testnet/gen. Leave `STELLAR_NETWORK=stellar:testnet`.

4. Start:

   ```bash
   npm start
   ```

5. See the price. An unpaid request is answered with 402:

   ```bash
   curl -i http://localhost:4021/weather
   ```

   The `PAYMENT-REQUIRED` header is base64 JSON naming your account, the network and the
   amount (`100000` base units is 0.01 USDC).

6. Pay it once with the test buyer. It needs a second, THROWAWAY testnet account that holds
   test USDC (friendbot, a USDC trustline, then https://faucet.circle.com). Put its secret
   in `BUYER_SECRET` in `.env`, then:

   ```bash
   npm run pay
   ```

   You get status 200, the weather report, and the receipt with the transaction hash and a
   stellar.expert link. The seller's terminal prints the same receipt as a `sale` line.

## Mainnet

Mainnet moves real USDC. Change three values and nothing else:

```bash
STELLAR_NETWORK=stellar:pubnet
PAY_TO=<your mainnet account with a USDC trustline>
FACILITATOR_API_KEY=<a key from https://channels.openzeppelin.com/gen>
```

Set `STELLAR_RPC_URL` to a mainnet Soroban RPC provider as well, so a settlement that was
broadcast and not confirmed in time can be read on retry. The test buyer (`npm run pay`)
refuses to run on mainnet; pay with a real x402 client.

## If something is missing

The app does not guess. With `PAY_TO` unset, a wrong network name or no API key,
`GET /weather` answers:

```json
{
  "error": "paywall_not_configured",
  "message": "This paywall is not configured, so the paid route refuses instead of serving for free. Nothing was charged.",
  "retryable": false,
  "problems": ["payTo is missing: set the Stellar account (G...) that receives the USDC"],
  "kit": "@a-identity/stellar-paywall@0.1.0"
}
```

`GET /` stays free either way. HTTP codes and retry rules are in the
[package README](../../README.md#what-the-buyer-sees).
