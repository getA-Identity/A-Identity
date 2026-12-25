# @a-identity/stellar-paywall

A fail-closed USDC paywall for Express on Stellar. One middleware puts a price on a route:
an unpaid request gets HTTP 402 with the price, a paid request is verified, settled on
Stellar and served, and the response carries a receipt with the transaction hash.

It is thin glue over the official x402 packages, `@x402/express` and `@x402/stellar`. The
payment protocol is theirs. This package adds what a seller needs around it:

- a choice of facilitator: OpenZeppelin Channels, the A-Identity facilitator, or your own URL
- fail closed: a paywall that is not configured, or cannot reach its facilitator, refuses. It never serves the paid content for free
- one documented behaviour for a settlement that was broadcast and is not confirmed yet
- an optional trust hook: a verdict on the payer before serving
- a receipt that names this package and its version

**Status of version 0.1.0**, written on 2026-12-24, the day it was published. This file also
ships inside the npm package, and the copy inside the published 0.1.0 was written before
publication and stays as it was: the copy in the repository is the current one.

- npm: version 0.1.0 was published on 2026-12-24 (17:49:50 UTC):
  https://www.npmjs.com/package/@a-identity/stellar-paywall/v/0.1.0. The registry record,
  https://registry.npmjs.org/@a-identity/stellar-paywall/0.1.0, names the tarball and gives
  its sha1, `36aa132b30165ebec4c7150140dcfc216b8b065d`. The sha256 of that tarball is
  `3282db577c4e75dbdf797c738eddf3039782decab56f80db9819a3d5884b873f`. It was published by
  hand with a one-time password, so it carries no npm provenance statement.
- Source: the `stellar-paywall` directory of https://github.com/getA-Identity/A-Identity. The
  release of this version is tagged `stellar-paywall-v0.1.0`, and the registry tarball is
  attached to it, with the same sha256 shown beside it:
  https://github.com/getA-Identity/A-Identity/releases/tag/stellar-paywall-v0.1.0
- Verified for this version: its unit tests, and end to end payments on Stellar **testnet**
  through this package, recorded under [Evidence](#evidence).
- Stellar **mainnet**: the package accepts `stellar:pubnet`.
  Added on 2026-12-24 after 20:24 UTC: one paid call through the released 0.1.0 has settled
  on mainnet, between two accounts of A-Identity's own, with the seller on a machine of
  ours. It is recorded under [Evidence](#evidence), with its limits. Until then this line
  said that the first mainnet paid call through the released kit was not recorded yet. The
  copy of this file inside the published 0.1.0 stays as it was published and says: "When
  this version was prepared, no mainnet payment had been taken through it."
  Mainnet evidence is listed at https://a-identity.xyz/proof/stellar and in the repository.

## Install

```bash
npm install @a-identity/stellar-paywall express
```

For contributors, or for a commit that is not released, build it from a checkout of the
repository instead:

```bash
git clone https://github.com/getA-Identity/A-Identity.git
cd A-Identity/stellar-paywall && npm install && npm run build
# then, in your own project:
npm install /path/to/A-Identity/stellar-paywall express
```

Node 20 or newer. ESM only. Express 4.22.3 or newer, or Express 5.3.0 or newer.

## Use

```js
import express from 'express'
import { stellarPaywall } from '@a-identity/stellar-paywall'

const app = express()

app.use(
  stellarPaywall({
    network: 'stellar:testnet',
    payTo: process.env.PAY_TO, // your public account, G...
    facilitator: 'openzeppelin-channels',
    facilitatorApiKey: process.env.FACILITATOR_API_KEY,
    routes: { 'GET /weather': { priceUsd: '0.01' } },
    onReceipt: (receipt) => console.log(receipt.transaction, receipt.explorerUrl),
  }),
)

app.get('/weather', (req, res) => res.json({ sky: 'clear' }))
app.listen(4021)
```

Mount it at the application root, before the routes it protects. A runnable version with a
test buyer is in [examples/seller](./examples/seller).

## Configuration

| Field | Required | Meaning |
| --- | --- | --- |
| `network` | yes | `stellar:pubnet` (mainnet, real USDC) or `stellar:testnet`. Anything else refuses. |
| `payTo` | yes | The Stellar account (`G...`) that receives the USDC. Checked for a valid checksum. It must hold a USDC trustline. |
| `routes` | yes | `{ "METHOD /path": { priceUsd, description?, mimeType? } }`. `priceUsd` is a positive US dollar amount with at most 7 decimals. A route that is not listed is not protected. |
| `facilitator` | yes | `"openzeppelin-channels"`, `"a-identity"`, an `http(s)` URL of another x402 facilitator, `{ url, apiKey }`, or a facilitator client object. A URL with a user name or password in it is refused: pass the key as `facilitatorApiKey` or `{ url, apiKey }`. |
| `facilitatorApiKey` | for OpenZeppelin Channels | Sent as `Authorization: Bearer <key>`. |
| `settleTimeoutMs` | no | Bounded wait for one verification or settlement. Default 30000, maximum 120000. |
| `retryAfterSeconds` | no | The value of `Retry-After` on a retryable refusal. Default 5. |
| `pendingTtlMs` | no | How long an unconfirmed settlement stays retryable before it is closed as unresolved. Default 180000. |
| `rpcUrl` | no | Soroban RPC used only to read an unconfirmed settlement. Testnet has a default. On mainnet set your provider's URL, or unconfirmed settlements can only be resolved by the facilitator's late answer. |
| `confirmSettlement` | no | `(transaction, network) => "confirmed" or "failed" or "pending"`. Replaces the RPC read. |
| `trust` | no | `{ check, blockOn?, timeoutMs? }`. See [Trust hook](#trust-hook). |
| `onReceipt` | no | Called once per settled request, before the response is released. |
| `logger` | no | Where the package reports problems. Default `console.error`. |

`validateConfig(config)` returns the same list of problems the middleware would refuse with,
so a deployment can check its configuration at boot and stop there.

### Facilitators

| Choice | Endpoint | Auth | Notes |
| --- | --- | --- | --- |
| `openzeppelin-channels` | `https://channels.openzeppelin.com/x402` (mainnet), `https://channels.openzeppelin.com/x402/testnet` (testnet) | API key, generated at `https://channels.openzeppelin.com/gen` (mainnet) or `https://channels.openzeppelin.com/testnet/gen` (testnet) | Sponsors the network fee. Read on 2026-12-24: without a key both endpoints answer 401; with a testnet key, `/supported` lists `exact` on `stellar:testnet` with `areFeesSponsored: true`. The mainnet endpoint was not exercised with a key. |
| `a-identity` | `https://a-identity-backend.onrender.com/api/x402/stellar/facilitator` | none | Sponsors the network fee. `/verify` and `/supported` are open. `/settle` is allowlisted by receiving account: ask A-Identity to add your `payTo` first, or every payment ends as `503 facilitator_refused` and nothing is charged. |
| a URL | yours | optional `apiKey`, sent as a bearer token | Any facilitator that speaks x402 v2 for `exact` on Stellar. |

OpenZeppelin Channels and a custom URL are read through the stock `HTTPFacilitatorClient`.
The A-Identity endpoint predates the x402 v2 wire shape, so it is read through a small
adapter in this package (`AIdentityFacilitatorClient`) that sends both shapes in one body.

Every verify and settle call to the A-Identity facilitator carries the header
`x-a-identity-kit: @a-identity/stellar-paywall@<version>`. The facilitator may keep it as a
label on its record of the settlement, so a public receipt can say which released version a
payment went through. It is self-reported and decides nothing about a payment. No other
facilitator is sent this header.

## What the buyer sees

| HTTP | `error` | When | Charged? | Retry? |
| --- | --- | --- | --- | --- |
| 200 | (none) | Verified, settled, served. Headers `PAYMENT-RESPONSE`, `X-Paywall-Receipt`, `X-Paywall-Kit`. | yes, once | no |
| 402 | (x402 challenge) | No payment, an invalid payment, or a settlement the facilitator failed before any transaction was broadcast. Header `PAYMENT-REQUIRED` carries the price. | no | sign a payment and send it |
| 403 | `payer_refused` | The seller's trust hook answered DENY (or WARN with `blockOn: "WARN"`). | no | no |
| 409 | `payment_already_used` | The same payment header was already served, or is being sent to another route. | not again | sign a new payment for a new request |
| 409 | `settlement_unresolved` | A broadcast payment could not be read before `pendingTtlMs` ran out. | unknown | no. Check the transaction first, then contact the seller |
| 503 | `settlement_pending` | Broadcast, not confirmed yet. `Retry-After` is set. | not yet known | yes: the same request with the same payment header |
| 503 | `settlement_in_progress` | The same payment is being settled by another request right now. `Retry-After` is set. | not yet known | yes, the same header |
| 503 | `facilitator_unreachable` | The facilitator did not answer, or does not support this network. `Retry-After` is set. | no | yes |
| 503 | `facilitator_refused` | The facilitator answered and did not take the payment (bad key, account not allowlisted, budget). `Retry-After` only when it said busy (429, 503). | no | only when `Retry-After` is set |
| 503 | `trust_hook_failed` | The trust hook threw, timed out or answered without a verdict. `Retry-After` is set. | no | yes |
| 503 | `paywall_not_configured` | The configuration is invalid. The body lists every problem. No `Retry-After`. | no | no, the seller has to fix it |
| 503 | `paywall_mounted_under_prefix` | The middleware was mounted under a path prefix. | no | no, the seller has to fix it |
| handler's own 4xx or 5xx | (yours) | Your route handler failed after verification. The payment is not settled. | no | as your API says |

Every refusal body is JSON: `{ error, message, retryable, retryAfterSeconds?, transaction?, explorerUrl?, kit }`.

## Fail closed

| Situation | Result |
| --- | --- |
| `payTo` missing, empty, not a valid account, or a secret key | 503 `paywall_not_configured` |
| `network` missing or not one of the two | 503 `paywall_not_configured` |
| `facilitator` missing or not usable, or OpenZeppelin Channels without a key | 503 `paywall_not_configured` |
| a price that is zero, negative, not a number, or finer than 7 decimals | 503 `paywall_not_configured` |
| `routes` missing, empty or not written as `"METHOD /path"` | 503 `paywall_not_configured` on every request behind the middleware |
| mounted under a path prefix (`app.use('/api', ...)`) | 503 `paywall_mounted_under_prefix` |
| facilitator unreachable or timing out, at startup or at request time | 503 `facilitator_unreachable` |
| facilitator does not list `exact` on the configured network | 503 `facilitator_unreachable` |
| verification errors | 503 `facilitator_unreachable` |
| verification says the payment is invalid | 402 |
| settlement fails or is refused, and no transaction was broadcast | 402 or 503 `facilitator_refused`, the handler's answer is discarded |
| settlement fails and the answer names a transaction hash | 503 `settlement_pending`: the payment was broadcast, so the ledger decides |
| settlement not confirmed inside the bounded wait | 503 `settlement_pending` |
| trust hook on, and it throws, stalls, answers nonsense, or the payer is unknown | 503 `trust_hook_failed` |
| anything unexpected inside the package | 500 `paywall_error` |

When the route list is readable, an invalid configuration refuses only the listed routes and
the seller's free routes keep working. When it is not readable, everything behind the
middleware refuses. In no row is the paid content served. The unit tests cover every row
except the last one.

## A settlement that is broadcast and not confirmed

One behaviour, on every facilitator:

1. The package waits at most `settleTimeoutMs` for the facilitator. The handler's answer is
   held back the whole time.
2. If the settlement is confirmed inside that wait, the answer is released with its receipt.
3. If it is not (the facilitator timed out, the connection broke after the request left, a
   gateway error, the facilitator said "broadcast, not confirmed", or it answered a failure
   that names a transaction hash, which is how the stock Stellar facilitator reports a
   payment it broadcast and did not see confirmed), the buyer gets
   `503 settlement_pending` with `Retry-After`. Nothing is served.
4. The buyer retries **the same request with the same payment header**. It must not sign a
   new payment. The package recognises the header and never sends it to settle a second
   time. It reads the outcome instead: the facilitator's late answer, or the transaction
   status from Soroban RPC when the facilitator gave a hash.
5. Confirmed: the request is served, once, with its receipt. Refused by the ledger: the
   header goes back to the normal flow and the buyer gets a 402. Still unknown after
   `pendingTtlMs`: `409 settlement_unresolved`, closed for good, never served and never
   settled again.

Why a buyer is not charged twice for one request: the package sends one payment header to
settle at most once, and on Stellar the signed authorization carries a nonce the ledger
accepts once.

Limits, stated plainly:

- The record of payments is in memory, per process, for 24 hours (10000 entries). After a
  restart, or on another instance, a retried header is treated as new: the facilitator and
  the ledger nonce still prevent a second charge, and the buyer gets a 402 instead of the
  content. Run one instance, or use sticky routing, if pending retries matter to you.
- Your handler runs before settlement (that is how the stock middleware works) and may run
  again when a pending payment is confirmed on retry. Keep paid handlers free of side
  effects that cannot be repeated.
- An unconfirmed settlement without a transaction hash and without a late answer from the
  facilitator cannot be resolved by this package. It ends as `409 settlement_unresolved`.
- On mainnet there is no default Soroban RPC. Without `rpcUrl` or `confirmSettlement`, a
  payment that was broadcast and not confirmed by the facilitator cannot be read again,
  and it also ends as `409 settlement_unresolved`. Set one of them before taking real USDC.

## Trust hook

Off by default. When set, the hook runs after the facilitator verified the payment and
before the handler, with `{ payer, network, payTo, amount, asset }`:

```js
import { stellarPaywall, payeeCheckHook } from '@a-identity/stellar-paywall'

stellarPaywall({
  // ...
  trust: {
    check: async ({ payer }) => (await myBlocklist.has(payer)) ? { verdict: 'DENY', reasons: ['blocked'] } : { verdict: 'ALLOW' },
    blockOn: 'DENY', // or 'WARN' to refuse WARN as well
    timeoutMs: 5000,
  },
})
```

`ALLOW` and `WARN` are served, and the verdict is written on the receipt. `DENY` answers
`403 payer_refused` with the reasons, before settlement, so the payer is not charged. A hook
that throws, times out or answers without a verdict answers `503 trust_hook_failed`.

`payeeCheckHook({ baseUrl? })` is a ready-made hook that asks A-Identity's Stellar account
check: `GET <baseUrl>/api/stellar/payee-check?account=<payer>&network=<network>`, expecting
`{ verdict, reasons }`. The endpoint is served by the A-Identity backend from the release
that carries this kit. Against a backend that does not serve it, every paid request refuses
with `503 trust_hook_failed`. That is the fail-closed rule doing its job; turn the helper
on only after the endpoint answers for your `baseUrl`.

## Receipt

On a settled request the response carries:

- `PAYMENT-RESPONSE`: the stock x402 settlement header
- `X-Paywall-Kit`: `@a-identity/stellar-paywall@0.1.0`
- `X-Paywall-Receipt`: base64 of this JSON (`decodeReceipt` reads it)

```json
{
  "kit": { "name": "@a-identity/stellar-paywall", "version": "0.1.0" },
  "network": "stellar:testnet",
  "transaction": "0a0f3216...",
  "explorerUrl": "https://stellar.expert/explorer/testnet/tx/0a0f3216...",
  "payer": "G...",
  "payTo": "G...",
  "amount": "100000",
  "asset": "C...",
  "priceUsd": "0.01",
  "resource": "GET /weather",
  "facilitator": "openzeppelin-channels",
  "settledAt": "2026-12-24T15:34:27.446Z"
}
```

`amount` is in token base units (USDC on Stellar has 7 decimals). The same object is passed
to `onReceipt`. If `onReceipt` throws, the error is logged and the buyer is still served:
they paid.

## Security notes

- **No secret key is needed to receive.** Read in the stock packages (2.35.0): the server
  side of `@x402/stellar` takes no signer and only builds the payment requirements; the
  facilitator assembles, signs the envelope, pays the fee and submits. This package asks
  for the public account only, and refuses a `payTo` that looks like a secret key without
  echoing it. The end to end run below used a seller with no key in its environment.
- The receiving account needs a USDC trustline. Adding it is a one-time transaction signed
  with the seller's own wallet, outside this package.
- The facilitator API key is a credential. Keep it in the environment, not in the code.
- You trust the facilitator you choose to report settlements truthfully. The receipt gives
  you the transaction hash so that you can check it on the ledger yourself.
- The trust hook sees the payer's public address and the payment amount, nothing else.
- Refusal bodies name configuration problems (for example "payTo is missing"). They never
  contain a key or a configured value.
- Only the listed routes are protected. Route keys are matched by the stock middleware
  against `req.path`; a unit test holds that `/weather/`, `/WEATHER`, `//weather` and an
  encoded variant do not return the paid content without payment.
- The vault contract and the facilitators are separate systems. This package holds no
  funds and signs nothing.

## Built on

Recorded from npm on 2026-12-24:

| Package | Version | Declared as |
| --- | --- | --- |
| `@x402/express` | 2.35.0 | dependency `~2.35.0` |
| `@x402/stellar` | 2.35.0 | dependency `~2.35.0` |
| `@x402/core` | 2.35.0 | dependency `~2.35.0` |
| `@stellar/stellar-sdk` | 17.5.0 installed | dependency `^17.4.0`, the range `@x402/stellar` uses |
| `express` | 5.3.0 installed | peer dependency `^4.22.3 || ^5.3.0`, the range `@x402/express` uses |

The x402 packages pin each other with `~`, so this package does the same: a new minor of
theirs is a new release of this one, after its tests ran against it.

## Evidence

Stellar **testnet**, 2026-12-24, the example seller in this directory, paid by the stock
`@x402/fetch` client with a throwaway friendbot account, settled by OpenZeppelin Channels:

- settlement: https://stellar.expert/explorer/testnet/tx/0a0f321678cb5b6123d349589429b4904d4e4a03e7b10e0e50751baa0035b501
  (0.01 test USDC from `GCJVCXWY2OR4KIOCA4CQ26VAXM2AN2R7UAOEKHLVV5WEAQX4XEHEOBA6` to
  `GDJUY6UANB5J7DOCAFTGSIZGTKC7WPSXQGDYBIVHK2YRYX5BDTNOZVBW`; Horizon reports it successful in ledger 6420561)
- the same seller with `facilitator: "a-identity"`: the live facilitator verified the stock
  client's payment, refused to settle for an account that is not on its allowlist, and the
  buyer got `503 facilitator_refused` with no charge.
- the same seller installed from a packed 0.1.0 tarball (`npm pack` of this source), with
  `facilitator: "a-identity"` and the facilitator's own testnet receiving account as
  `payTo`: settled, and the receipt names this package and version 0.1.0.
  https://stellar.expert/explorer/testnet/tx/8cd12473fb2f48330d51e735e75bc14846af50cb7b15e6d0f4f4652619b162bc
  (0.01 test USDC from the throwaway buyer `GDRGM3VWVILXDI2HBOXXUTGPOBJEBTYQW4FE5UDWRPL34JEXQI75XBBQ` to
  `GBMRWLL7FTWNQZFVWXTC3PCHHU4LJASDGWADDU4UXYCK2WF6SEJAN6TI`; Horizon reports it successful in ledger 6421434).
  Buyer and receiving account are both A-Identity's own: this shows the path works, not demand.

Testnet is reset from time to time, after which the links above stop opening. None of the
three testnet runs above is a mainnet payment.

Stellar **mainnet**, added on 2026-12-24 after 20:24 UTC (until then this section said
that nothing in it was a mainnet payment). One paid call through the released 0.1.0,
between two accounts of A-Identity's own:

- settlement: https://stellar.expert/explorer/public/tx/cc367644fa507425565aa825d06f50a7599c35b6dd280502c53440cc976f1fa0
  (0.01 USDC from `GDLAJM25YQRTIZOVZPVEM2GJ6L2I4OTZGY3HAWX3HGMPV7SM3QZONO4S`, A-Identity's
  operator account, to `GARC7OFBBQCZJ5N3LCI7HTTYJ2MMPDAFDNGIHSQMZ7EPJ5EAWQJ5R6I5`, the
  receiving account of A-Identity's own Stellar rail; Horizon reports it successful in
  ledger 66170488, closed at 2026-12-24T20:24:31Z)
- the seller: the example seller in this directory, with this package installed from the
  public npm registry at version 0.1.0, `facilitator: "a-identity"` and no key in its
  environment, serving `GET /weather` for 0.01 USD on the founder's machine. It answered
  HTTP 200, and the receipt names this package, version 0.1.0 and `stellar:pubnet`.
- the buyer: the example's `pay.mjs`, on the stock `@x402/core`, `@x402/fetch` and
  `@x402/stellar` packages.
- settled by A-Identity's own facilitator and broadcast by its own fee payer account,
  which paid the network fee (12104 stroops, 0.0012104 XLM). OpenZeppelin Channels was not
  used.
- the logs of the seller and the buyer, and the script that was run, are in the repository:
  https://github.com/getA-Identity/A-Identity/tree/main/reports/stellar-paywall/mainnet-paid-call-2026-12-24

What that call does not show. Buyer and receiving account are both A-Identity's own: it
shows that the path works on mainnet, not demand. The seller ran on a machine of ours, not
on a public host. Only one of the two facilitator choices was used on mainnet, and the
A-Identity facilitator settles only for receiving accounts on its allowlist. No API run by
a team outside A-Identity has taken a paid call through this package, and no integration
session with such a team was held. The call came 25 days after the date (29.11.2026) that
the project's Statement of Work gave for it.

## Tests

```bash
npm test
```

34 tests with `node:test`, no network: the stock middleware runs for real inside an Express
app on a loopback port, and the facilitator is a stub.

## License

MIT, the same as the repository.
