# Stellar journey reports

The dated public record of the reference journey on Stellar: one owner, one vault, one
paid call, one refusal, one freeze, one withdrawal. Each report says what was reviewed,
what ran, and what was found broken.

> Note of 2026-12-24, late evening: after the fourth release of that day a redesigned
> frontend replaced the pages of a-identity.xyz. The review of cycle 1 and the rows of the
> broken list describe the pages that were live until then; the captures listed in section 7
> of the cycle report show them. The evidence pages keep their addresses (/proof/stellar,
> /stellar/readiness, /status, the legal pages, the vault page). The redesigned pages have
> not been through a review cycle of their own.

> Note of 2026-12-25: a second mainnet run of the journey was made on 2026-12-25, from 01:57
> to 01:59 UTC, by the founder, on the vault of run 1, and the journey script closed it with
> the verdict PASS. It has the steps run 1 lacked as mainnet transactions: the agent's
> refusal after the freeze, the owner's unfreeze and the owner's withdrawal. Its limits: it
> does not repeat step 2, so no single run holds every step; the owner was the founder, not
> a person outside the team, and the payee is our own account; the wallet screens were not
> recorded; and success item 1 of the SOW is still not met by its own metric (the SOW's
> dates passed, no outside person has made a recorded run, the second cycle was not done).
> The table below says so row by row, and section 9 of the cycle report has the run.

## What is here

| File | What it is | State on 2026-12-24, and what was added on 2026-12-25 |
| --- | --- | --- |
| [2026-12-24-cycle-1.md](./2026-12-24-cycle-1.md) | Cycle 1: the review of every route, remote MCP tool, payment rail and price against the journey, and the step table with the mainnet hashes. | Review done. Mainnet run 1 happened on 2026-12-24 and did not pass: 3 of 7 steps have complete mainnet transaction evidence (2, 4, 5), step 6 is half evidenced, step 7 was not run. A second mainnet run had not been made when this file was last updated (2026-12-24, 19:15 UTC). Added on 2026-12-24 after 20:24 UTC: read on Horizon at 20:44 UTC there was still no second run, and the last transaction of the owner account was still the freeze of run 1. A second start of the script at 20:24:58 UTC submitted nothing (see the row for it below). Added on 2026-12-25: a second mainnet run was made on 2026-12-25 and the script closed it with PASS (see the row for run 2 below). The cycle report keeps its findings of 2026-12-24 and has one new section for it, section 9, with dated corrections where an older sentence would now be read wrong. Counted over both runs, every step that makes a transaction (2, 4, 5, 6, 7) has a mainnet transaction; step 2 only in run 1; steps 4, 5 and 6a in both runs; step 6b and step 7 only in run 2. The report still does not meet success item 1 of the SOW. |
| [broken-list.md](./broken-list.md) | Everything found broken, confusing or unused, each with its fix, its removal, or `open`. | 35 rows found on 2026-12-24 (29 in the review, 5 in and around run 1, 1 in the check of the update): 16 fixed, 6 fixed in one half, 1 by design, 12 open. 8 more fixed or removed since the baseline, 10 older findings read again. Added on 2026-12-25, after mainnet run 2: 36 rows. One row was found that day and is open (B-36), and one moved from fixed in one half to fixed (B-01): 17 fixed, 5 fixed in one half, 1 by design, 13 open. Added later on 2026-12-25: B-13 got a second addition after the alert job's second scheduled run (02:44 UTC on 2026-12-25) opened the alerts for the owner calls of run 2; it stays fixed in one half, and no count changed. |
| [pivot-decision-record.md](./pivot-decision-record.md) | What changed, what was removed, and which evidence drove it. | Draft for the founders' sign-off. |
| [mainnet-runs/pubnet-2026-12-24-wallet-owner-run1.md](./mainnet-runs/pubnet-2026-12-24-wallet-owner-run1.md), with [the JSON beside it](./mainnet-runs/pubnet-2026-12-24-wallet-owner-run1.json) | Mainnet run 1, as the journey script wrote it: the owner signed in a browser wallet on the live site, the script signed the agent steps and read the owner's steps back from the ledger. Real USDC, at dust amounts. | Verdict FAIL at step 6b: the agent's payment after the freeze was rejected before any ledger took it, because of a fault in our script. Kept as the script wrote it, with one correction note added by hand under the verdict line. The note is about the one line of it that is wrong, see B-34 in the broken list. |
| [mainnet-runs/pubnet-2026-12-24-wallet-owner-202458.md](./mainnet-runs/pubnet-2026-12-24-wallet-owner-202458.md), with [the JSON beside it](./mainnet-runs/pubnet-2026-12-24-wallet-owner-202458.json) | Added on 2026-12-24 after 20:24 UTC. A second start of the journey script on mainnet, in wallet owner mode, at 20:24:58 UTC. It is not a run 2. | The script stopped by itself at 20:24:59 UTC, before submitting anything, because the vault was still frozen and a payment at the per-payment limit no longer fit the daily cap that UTC day. Nothing was submitted, there is no transaction, and its step table is empty. Kept as the script wrote it, verdict FAIL included, with one dated correction note added by hand at its head: its fixed heading says real USDC and XLM moved, and in this start none did. The JSON beside it is unchanged and carries the same heading in its `disclaimer` field. |
| [mainnet-runs/pubnet-2026-12-25-wallet-owner-run2.md](./mainnet-runs/pubnet-2026-12-25-wallet-owner-run2.md), with [the JSON beside it](./mainnet-runs/pubnet-2026-12-25-wallet-owner-run2.json) | Added on 2026-12-25. Mainnet run 2, as the journey script wrote it: made on 2026-12-25 from 01:57 to 01:59 UTC by the founder as the owner, on the vault of run 1, with the corrected script signing the agent steps and reading the owner's steps back from the ledger. Real USDC, at dust amounts. | Verdict PASS. What it shows on mainnet: the purchase from the vault (step 4), the refusal over the daily cap (step 5, FAILED with `DailyCapExceeded`), the freeze and the agent's refused payment after it (step 6, FAILED with `Frozen`), the unfreeze and the withdrawal of 0.048 USDC to the owner's own account (step 7). What it does not show: step 2 was not made again, so the rows 2a to 2d of its table are the four transactions of run 1, read back from the ledger, and the counts in the JSON beside it include them; one owner transaction of the run, the unfreeze before the script started ([8ceb4f75...](https://stellar.expert/explorer/public/tx/8ceb4f7537e1ce3ff379cca1fc372dd1a9126e8a719a9672de45dc2e17253b93)), is not in its table; the owner was the founder and the payee is our own account, so it is a team run; and the wallet screens were not recorded. Kept as the script wrote it, with one dated note added by hand at the head of the `.md`; the JSON is unchanged. It does not make the journey meet success item 1 of the SOW. |
| [rehearsals/testnet-2026-12-24.md](./rehearsals/testnet-2026-12-24.md) | The same steps with test money. | Does not count for the success metric. |
| [rehearsals/testnet-2026-12-24-hardened-script.md](./rehearsals/testnet-2026-12-24-hardened-script.md), with [the JSON beside it](./rehearsals/testnet-2026-12-24-hardened-script.json) | The journey script after run 1, run on testnet in the mode where the script signs the owner steps too, with throwaway keys. A second run of the same kind is in [rehearsals/testnet-2026-12-24-hardened-script-2.md](./rehearsals/testnet-2026-12-24-hardened-script-2.md), with [its JSON](./rehearsals/testnet-2026-12-24-hardened-script-2.json). | Verdict PASS, all seven steps, both times. They ran with the retry of B-31 in the broken list. They do not run the corrected line of step 6b (B-30), which sits only in the wallet owner mode, so they are not a test of that fix. Rehearsals: they count for nothing in the success metric. |
| [rehearsals/testnet-2026-12-24-wallet-owner-191145.md](./rehearsals/testnet-2026-12-24-wallet-owner-191145.md), with [the JSON beside it](./rehearsals/testnet-2026-12-24-wallet-owner-191145.json) | The rehearsal of 2026-12-24 at 19:11 UTC in wallet owner mode, the mode that runs the corrected line of step 6b: the fixed script was the agent, and a throwaway testnet key played the owner from outside the script (no browser wallet was used, although the file carries that mode's fixed wording). | Verdict PASS. Step 6b, the payment held from before the freeze, was refused on the ledger with `Frozen`: [cfa55384...](https://stellar.expert/explorer/testnet/tx/cfa55384ad2bdbb6bc17399f295f725a346253baf4c1c49b5045c1653d099277) (testnet). A rehearsal in test money: it counts for nothing toward the mainnet journey. |

The folder `rehearsals/` also holds the other testnet records of 2026-12-24; none of them
counts for the metric. The folder `mainnet-runs/` holds one pair of files per mainnet run,
named for its day and its run number. Since the evening of 2026-12-24 it also holds one
pair that is not a run: the files of the second start of 20:24:58 UTC, named for that time
(`202458`), which submitted nothing (added on 2026-12-24 after 20:24 UTC). Added on
2026-12-25: the pair of run 2 is named for its own day, 2026-12-25, and `run2`.

Added on 2026-12-24 after 20:24 UTC: what happened that evening after the cycle report was
last updated (19:15 UTC) is listed in section 8 of
[the cycle report](./2026-12-24-cycle-1.md). One of those things is not part of this
journey and has its own folder: the paywall kit's first paid call on Stellar mainnet
(20:24 UTC, between two accounts of ours, the seller on a machine of ours, 25 days after
the SOW date for that item, 29.11.2026) is recorded in
[reports/stellar-paywall/mainnet-paid-call-2026-12-24](../stellar-paywall/mainnet-paid-call-2026-12-24/).

Added on 2026-12-25: mainnet run 2 came after all of that. Its seven transactions, what
they show and what they do not are in section 9 of
[the cycle report](./2026-12-24-cycle-1.md). Its network fees are in
[the spend record](../../soroban/releases/sow3-spend-2026-12-24.md), and each transaction is
archived under [soroban/releases/tx-archive](../../soroban/releases/tx-archive/INDEX.md).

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
