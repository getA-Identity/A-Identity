# The paywall kit's first paid call on Stellar mainnet, 2026-12-24

These are the raw files of one paid HTTP call that went through the released kit
`@a-identity/stellar-paywall` 0.1.0 on Stellar mainnet (`stellar:pubnet`) on 2026-12-24:
0.01 USDC for `GET /weather` on the kit's example seller. Both sides of the call are
accounts of our own team and the seller ran on a machine of ours, so this is a record that
the released package works on mainnet, not a record of an outside buyer or an outside seller.

The transaction:
[`cc367644fa507425565aa825d06f50a7599c35b6dd280502c53440cc976f1fa0`](https://stellar.expert/explorer/public/tx/cc367644fa507425565aa825d06f50a7599c35b6dd280502c53440cc976f1fa0).

All times in this file are UTC.

## Who was on each side

| Role | Account or place | Whose |
| --- | --- | --- |
| Buyer (pays 0.01 USDC) | `GDLAJM25YQRTIZOVZPVEM2GJ6L2I4OTZGY3HAWX3HGMPV7SM3QZONO4S` | Ours: the operator account of our Stellar vaults |
| Receiving account (`payTo`) | `GARC7OFBBQCZJ5N3LCI7HTTYJ2MMPDAFDNGIHSQMZ7EPJ5EAWQJ5R6I5` | Ours: the receiving account of our own Stellar rail |
| Source and fee account of the transaction | `GAFVDEN6BC52WWPRPINOVENMXW3FU4LCSVVVA5C67RLPG4GAK6BE4SXY` | Ours: the x402 fee payer of our backend |
| Seller | the kit's example seller, `http://localhost:4021` | Ours: it ran on the founder's machine, not on a public host |
| Facilitator | `a-identity`, the facilitator of our own backend | Ours |

The seller process held no key: the script starts it with the buyer's variable removed from
its environment (`env -u BUYER_SECRET`, line 25 of `run-d2-mainnet.sh`). The buyer was the
example's `pay.mjs`, which is built on the stock `@x402/core`, `@x402/fetch` and
`@x402/stellar` packages. The founder started the script in a terminal of that machine, with
the operator account's key in an environment variable of that shell. The key is in none of
these files.

## Order of events

| Time (UTC) | Event | Source |
| --- | --- | --- |
| 17:49:50 | Version 0.1.0 of the kit is published on the public npm registry. | The `time` field of https://registry.npmjs.org/@a-identity/stellar-paywall , read 2026-12-24 20:44 |
| 20:24:20 | The kit is installed from the registry into the seller directory; `kit-installed.txt` is written. | Modification time of `kit-installed.txt` on the machine that ran it |
| 20:24:21 | The seller is up: its free route `/` answers and `seller-root.json` is written. | Modification time of `seller-root.json` on that machine |
| 20:24:25 | The seller's handler for `GET /weather` builds the report (`servedAt` 20:24:25.819). In the example the handler runs after the payment is verified, and its answer is held back until the payment is settled. | `buyer.log`, field `body.servedAt`; the comment above the route in `server.mjs` |
| 20:24:31 | The transaction closes in ledger 66170488, successful. | Horizon, field `created_at`, read 2026-12-24 20:44 |
| 20:24:32 | Our backend writes the row to its settlement log (`ts` 20:24:32.357). | The live settlement log, read 2026-12-24 20:44 |
| 20:24:32 | The receipt carries `settledAt` 20:24:32.486; the buyer gets HTTP 200 with the report and the receipt and exits with code 0. | `buyer.log`, `seller.log` |

The two file modification times come from the clock of the machine that ran the script.
They were read from the files before they were copied here, and git does not keep them, so
a reader cannot check them. Every other time in the table is inside a file of this directory
or on a public endpoint.

## The files

| File | What it is | What to look for |
| --- | --- | --- |
| [run-d2-mainnet.sh](./run-d2-mainnet.sh) | The script the founder ran, unchanged. | Line 17 installs the kit by name and version from `https://registry.npmjs.org`. Line 25 starts the seller with `FACILITATOR=a-identity`, `PAY_TO` set to our receiving account and the buyer's variable removed. Line 37 runs the buyer with `MAX_PRICE_USD=0.01` and `EXPECT_PAY_TO`. The script reads the key from the variable `BUYER_SECRET` and never contains its value. |
| [kit-installed.txt](./kit-installed.txt) | Three lines the script printed after the install, read from the installed package and from the lockfile npm wrote. | The version, the registry URL the tarball came from, and its `sha512` integrity value. |
| [seller-root.json](./seller-root.json) | The answer of the seller's free route `/` before the paid call. | `"kit":"@a-identity/stellar-paywall@0.1.0"` and `"network":"stellar:pubnet"`: the kit version the running seller had loaded. |
| [seller.log](./seller.log) | Everything the seller printed. | One line at start, then one `{"sale":...}` line: the receipt the kit handed to the seller's `onReceipt`, with the transaction hash, payer, `payTo`, amount `100000` (0.01 USDC at 7 decimals) and `"facilitator":"a-identity"`. |
| [buyer.log](./buyer.log) | Everything the buyer printed. | The line `About to pay 0.01 USDC ...`, then `"status": 200`, the weather report, and the same receipt the seller logged. The last line is the buyer's exit code, added by the script. |
| [package.as-run.json](./package.as-run.json) | The `package.json` of the seller directory as it stood after the run. | The dependency `"@a-identity/stellar-paywall": "^0.1.0"`, resolved from the registry. See the comparison below. |

Not copied here: `node_modules`, the lockfile and npm's own install log (it holds the one
line `added 132 packages in 12s`).

### What was scanned before publishing

Each file was scanned on 2026-12-24 for the shape of a Stellar secret key, GitHub tokens,
`Bearer` headers, `sk-` keys, e-mail addresses, home directory paths and URLs with a key or
token in the query. There was no hit apart from the package name
`stellar-paywall@0.1.0`, which the e-mail pattern matches. Nothing was redacted and the
files are byte for byte what the run left.

Two things in `run-d2-mainnet.sh` are local to the machine that ran it and are kept because
the file is published unchanged: the temporary directory the seller ran in (lines 4 and 8),
and, in the comment on line 4, the local name under which that machine's Stellar CLI stores
the operator key. A name is not the key.

## The example files that ran, compared with the repository

The seller directory was compared with
[stellar-paywall/examples/seller](../../../stellar-paywall/examples/seller) as it is on
`main`, byte for byte, on 2026-12-24.

| File | Result | sha256 |
| --- | --- | --- |
| `server.mjs` | identical | `2bf8e8f8e8667c0264497598423e9497b0f51d1ea7ddafdb0111d0814758356a` |
| `pay.mjs` | identical | `0a0657e8a4a584580dc778a5e3154887c5eee419f74d0886caad869b0550ae10` |
| `package.json` | differs | as run: `5727553b5329eebe42a98c223ee9945a23ad82d64d0f73de9d8449402b51da55`; in the repository: `315461784ecf44e8bb71a26972d3b08b60835d956d8c699daf5ce568623d655e` |

The differences in `package.json`, all of them:

- `name` is `stellar-paywall-mainnet-seller` in the run and `stellar-paywall-example-seller`
  in the repository.
- The kit dependency is `"^0.1.0"` in the run, so npm took it from the registry. In the
  repository it is `"file:../.."`, the source tree beside the example. This is the
  difference that matters: the run did not use the source tree.
- The run's file has no `description`, `license`, `engines` or `scripts`. The script starts
  `node server.mjs` and `node pay.mjs` directly.
- The four other dependencies (`@x402/core`, `@x402/fetch`, `@x402/stellar`, `express`) have
  the same version ranges in both.

The version that ran is published as [package.as-run.json](./package.as-run.json). It is the
file after `npm install` had written the dependency list into it.

## How to check each claim without trusting us

1. **The payment happened and who paid whom.** Open the transaction on
   [stellar.expert](https://stellar.expert/explorer/public/tx/cc367644fa507425565aa825d06f50a7599c35b6dd280502c53440cc976f1fa0)
   or on
   [Horizon](https://horizon.stellar.org/transactions/cc367644fa507425565aa825d06f50a7599c35b6dd280502c53440cc976f1fa0).
   Read on Horizon on 2026-12-24 at 20:44: successful, ledger 66170488, closed 20:24:31,
   one operation (a contract call), source account and fee account `GAFVDEN6...`, fee charged
   12104 stroops (0.0012104 XLM) of a maximum of 17570. Its
   [operations](https://horizon.stellar.org/transactions/cc367644fa507425565aa825d06f50a7599c35b6dd280502c53440cc976f1fa0/operations)
   show one transfer of 0.0100000 USDC (issuer
   `GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN`) from `GDLAJM25...` to
   `GARC7OFB...`. A copy with the raw envelope and result is kept in
   [soroban/releases/tx-archive/stellar](../../../soroban/releases/tx-archive/stellar/cc367644fa507425565aa825d06f50a7599c35b6dd280502c53440cc976f1fa0.json).
2. **The logs name that transaction.** The hash in `buyer.log` and `seller.log` is the hash
   above; payer, `payTo` and amount match the ledger.
3. **Our backend settled it and our fee payer broadcast it.** The settlement log
   https://a-identity-backend.onrender.com/api/x402/stellar/proof has a row in `recent` with
   this hash. Read on 2026-12-24 at 20:44 it said `"kit":"@a-identity/stellar-paywall@0.1.0"`,
   `"kind":"own-sale"`, `"tool":"facilitator"`, `"broadcaster":"self"`,
   `"resource":"http://localhost:4021/weather"`, `"internal":true`. The totals of that log at
   that time: 17 settlements, 4 on `stellar:pubnet` and 13 on `stellar:testnet`, 17 internal,
   0 external. The source account on the ledger is the same fee payer, which agrees with
   `"broadcaster":"self"`: OpenZeppelin Channels did not broadcast it.
4. **The receipt is public.** https://a-identity-backend.onrender.com/api/x402/stellar/receipts
   has the same row, with `"seller":"ours"` and `"payerLabel":"internal"` (read 2026-12-24
   at 20:44). The block "Seller receipts" on https://a-identity.xyz/proof/stellar is a read
   of that endpoint. The endpoint was read for this file; the rendered page was not opened
   in a browser for it.
5. **The package that ran is the published one.** The registry record
   https://registry.npmjs.org/@a-identity/stellar-paywall/0.1.0 was fetched on 2026-12-24 at
   20:44. Its `dist.integrity` is
   `sha512-FvTRovcFy4hZgRKH4rulfJrTtwGNDlqD0QZ8rlS6MXl3jjn1FLdFoc06Ujkzo6ZFEeLBINP1AcrfQk4wpCXBgA==`
   and its `dist.tarball` is
   `https://registry.npmjs.org/@a-identity/stellar-paywall/-/stellar-paywall-0.1.0.tgz`.
   Both equal the values in `kit-installed.txt`, character for character. To repeat it:
   `npm view @a-identity/stellar-paywall@0.1.0 dist.integrity`. This shows that the tarball
   npm resolved in the seller directory is the published one. It rests on our own
   `kit-installed.txt`; nothing on the ledger records which code a seller ran.

## What this does not show

- **No outside party.** Buyer, receiving account, fee payer, facilitator and seller are all
  ours. The live log counts the payment as internal.
- **No public seller.** The seller ran on the founder's machine, not on a public host, and
  was called at `http://localhost:4021`. No public address was set up for it. The example's
  `app.listen(port)` names no host, so the process listened on every network interface of
  that machine while it ran; whether another device on the same local network could have
  reached it was not checked.
- **It is late.** The call was made on 2026-12-24, 25 days after the date the statement of
  work gives for this item (2026-11-29). The package itself was published the same day, at
  17:49.
- **One facilitator of two.** The kit names two facilitator choices,
  `openzeppelin-channels` and `a-identity`. We have used only `a-identity` with the kit on
  mainnet. It settles only for receiving accounts on its own allowlist (the
  [kit README](../../../stellar-paywall/README.md) says so), so a seller outside our team
  cannot use it without asking us first. We have made no mainnet call through the kit with
  `openzeppelin-channels` as its facilitator. A seller that picks it talks to OpenZeppelin
  and not to our backend, so our settlement log would not show such a call. What that log
  does count is how our own backend broadcast each payment it settled: read on 2026-12-24
  at 20:44, `byBroadcaster` said `"oz":0`, no payment handed to OpenZeppelin Channels.
- **Item 2b of the statement of work is not delivered.** No API run by a team outside ours
  has taken a paid call through the kit, on any network.
- **No integration log.** No integration session with an outside team was held, so the
  integration log the statement of work names in place of such a call does not exist either.
- **The kit label is self-reported.** `"kit":"@a-identity/stellar-paywall@0.1.0"` in the
  settlement log is what the sender of the settle request said about itself. Our backend
  does not verify it. The evidence that the published package ran is `kit-installed.txt`
  and the registry record, see point 5 above.
- **One call.** This is a single request for one price on one route. It says nothing about
  load, about a failed payment, or about a refund.
