# Stellar journey reports

The dated public record of the reference journey on Stellar: one owner, one vault, one
paid call, one refusal, one freeze, one withdrawal. Each report says what was reviewed,
what ran, and what was found broken.

## What is here

| File | What it is | State on 2026-12-24 |
| --- | --- | --- |
| [2026-12-24-cycle-1.md](./2026-12-24-cycle-1.md) | Cycle 1: the review of every route, remote MCP tool, payment rail and price against the journey, and the step table with the mainnet hashes. | Review done. Mainnet run 1 happened on 2026-12-24 and did not pass: 3 of 7 steps have complete mainnet transaction evidence (2, 4, 5), step 6 is half evidenced, step 7 was not run. A second run is in progress at the time of writing. |
| [broken-list.md](./broken-list.md) | Everything found broken, confusing or unused, each with its fix, its removal, or `open`. | 35 rows found on 2026-12-24 (29 in the review, 5 in and around run 1, 1 in the check of the update): 16 fixed, 6 fixed in one half, 1 by design, 12 open. 8 more fixed or removed since the baseline, 10 older findings read again. |
| [pivot-decision-record.md](./pivot-decision-record.md) | What changed, what was removed, and which evidence drove it. | Draft for the founders' sign-off. |
| [mainnet-runs/pubnet-2026-12-24-wallet-owner-run1.md](./mainnet-runs/pubnet-2026-12-24-wallet-owner-run1.md), with [the JSON beside it](./mainnet-runs/pubnet-2026-12-24-wallet-owner-run1.json) | Mainnet run 1, as the journey script wrote it: the owner signed in a browser wallet on the live site, the script signed the agent steps and read the owner's steps back from the ledger. Real USDC, at dust amounts. | Verdict FAIL at step 6b: the agent's payment after the freeze was rejected before any ledger took it, because of a fault in our script. Kept unedited. One line of it is wrong, see B-34 in the broken list. |
| [rehearsals/testnet-2026-12-24.md](./rehearsals/testnet-2026-12-24.md) | The same steps with test money. | Does not count for the success metric. |
| [rehearsals/testnet-2026-12-24-hardened-script.md](./rehearsals/testnet-2026-12-24-hardened-script.md), with [the JSON beside it](./rehearsals/testnet-2026-12-24-hardened-script.json) | The journey script after the two fixes that run 1 led to (B-30 and B-31 in the broken list), run on testnet. | Verdict PASS, all seven steps. A rehearsal: it shows the fix works and counts for nothing in the success metric. |

The folder `rehearsals/` also holds the other testnet records of 2026-12-24; none of them
counts for the metric. The folder `mainnet-runs/` holds one pair of files per mainnet run,
named for its day and its run number.

## The reference journey

1. An owner connects a Stellar wallet, or creates a device passkey.
2. The owner creates their own vault, pays for the deploy, and sets its limits and allowlist.
3. The agent checks the payee before paying.
4. The agent buys an x402 check with USDC paid from the vault, inside the limit.
5. A payment outside the limit is refused by the ledger, with a hash and a typed error.
6. The owner freezes the vault from the browser, and the agent stops.
7. The owner withdraws. Every step is visible on https://a-identity.xyz/proof/stellar.

## Rules these reports follow

- **Mainnet only counts.** A step is "pass" only with a Stellar mainnet transaction hash that
  opens on stellar.expert. A testnet transaction, a simulation, or a "pass" without a hash
  counts as nothing. A step that was not run says NOT RUN, and a step whose transaction
  never reached a ledger says so and carries no link. A step that is a read by nature (the
  wallet connection, the payee check) has no hash, and its row says that too.
- **A refusal is a failed transaction on purpose.** The red badge on stellar.expert, with
  the vault's typed error, is the evidence. Each such link carries a one-line caption.
- **Nothing found is left out.** An item without a fix stays in the broken list as `open`.
- **Honest dates.** The SOW planned cycle 1 for 15.11.2026 and cycle 2 for 06.12.2026. The
  cycle 1 review ran on 2026-12-24, and the file is named for the day it ran.
- **`in progress` is not `fixed`.** A row is flipped only after the fix is on `main` and its
  result was checked.
- **A failed run stays.** The report of a run that did not pass is kept as the script wrote
  it, next to the later ones.

## How to check a report

Every check is a count or a comparison of two strings. Open the step table, open each
hash on stellar.expert, and compare: the network is "public", the badge is the one the row
names, and the contract is the vault the row names. Live state of our vaults:
`GET https://a-identity-backend.onrender.com/api/stellar/vaults`. Receipts of the Stellar
rail: `GET https://a-identity-backend.onrender.com/api/x402/stellar/proof`.

## Link forms

- A file on `main`: `https://github.com/getA-Identity/A-Identity/blob/main/<path>`
- A mainnet transaction: `https://stellar.expert/explorer/public/tx/<hash>`
- A testnet transaction: `https://stellar.expert/explorer/testnet/tx/<hash>`
