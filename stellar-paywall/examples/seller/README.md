# Example seller: one paid route in 10 minutes

A minimal Express app with one paid route, `GET /weather`, behind
`@a-identity/stellar-paywall`. The same code runs on Stellar testnet and on mainnet; the
environment decides.

Status: run end to end on **testnet** on 2026-12-24, with OpenZeppelin Channels and with
the A-Identity facilitator (transactions in the
[package README](../../README.md#evidence)). Added on 2026-12-24 after 20:24 UTC: it was
run on **mainnet** once that day, at 20:24 UTC, for one paid call with the A-Identity
facilitator, between two accounts of A-Identity's own and on a machine of ours (the
transaction and its limits are in the same section of the package README). Until then this
line said it had not been run on mainnet. It is not deployed anywhere: this directory is
the source, you run it.

## What you need

- Node 20 or newer
- A Stellar account that receives the money. Only its public address (`G...`) goes into
  this app. No secret key of the seller is needed.
- A USDC trustline on that account
- An OpenZeppelin Channels API key (free): https://channels.openzeppelin.com/testnet/gen
  for testnet, https://channels.openzeppelin.com/gen for mainnet

## Testnet, step by step

1. Build the package (the example installs it from this repository, so it runs the source
   you are reading):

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
broadcast and not confirmed in time can be read on retry.

### With the A-Identity facilitator

`FACILITATOR=a-identity` needs no API key. Its `/settle` is limited to receiving accounts
on its allowlist, so `PAY_TO` must be an account A-Identity settles for. For any other
account every payment ends as `503 facilitator_refused` and nothing is charged.

```bash
STELLAR_NETWORK=stellar:pubnet
PAY_TO=<a mainnet account the A-Identity facilitator settles for>
FACILITATOR=a-identity
STELLAR_RPC_URL=<a mainnet Soroban RPC provider URL>
```

### Paying it once on mainnet

The test buyer (`pay.mjs`) pays on mainnet only behind explicit guards, because the key in
`BUYER_SECRET` then signs for real USDC. Give the key to that one command from your own
shell; do not write a real key into `.env`.

```bash
STELLAR_NETWORK=stellar:pubnet \
STELLAR_RPC_URL=<a mainnet Soroban RPC provider URL> \
EXPECT_PAY_TO=<the account you mean to pay> \
MAX_PRICE_USD=0.01 \
BUYER_SECRET=<from your own shell> \
node pay.mjs http://localhost:4021/weather --i-understand-real-money
```

- Without `--i-understand-real-money` it stops with "Nothing was paid."
- It first sends one request without a payment and reads the price. It stops unless the
  402 offers exactly one payment in USDC on `stellar:pubnet` to `EXPECT_PAY_TO`, at or
  under `MAX_PRICE_USD` (default 0.05; a value above 1 is refused).
- `STELLAR_RPC_URL` is required: the stock x402 client has no default Soroban RPC on
  mainnet.
- It prints what it is about to pay, then holds the stock client to that one offer.
- If the seller answers that the payment is broadcast and not confirmed yet, it repeats
  the same request with the same payment. Do not start it a second time for the same
  purchase: a new run signs a new payment.
- The paying account needs a USDC trustline and the USDC. The network fee is paid by the
  facilitator.

The same checks can be tried with test money first: on testnet, set `EXPECT_PAY_TO` (and,
if you like, `MAX_PRICE_USD`) and run `npm run pay`. That path was run on 2026-12-24.
Added on 2026-12-24 after 20:24 UTC: the mainnet path was run once that day, at 20:24 UTC,
with the command above and the A-Identity facilitator. A-Identity's operator account paid
0.01 USDC to A-Identity's own receiving account, so both sides were ours
([cc367644...](https://stellar.expert/explorer/public/tx/cc367644fa507425565aa825d06f50a7599c35b6dd280502c53440cc976f1fa0)),
and the call came 25 days after the date (29.11.2026) that the project's Statement of Work
gave for it.
For that run the kit was installed from the public npm registry at version 0.1.0, not from
this repository. We have not run the mainnet path with OpenZeppelin Channels.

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
