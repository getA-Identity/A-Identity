# Stellar reference journey, MAINNET RUN, owner in a browser wallet, 2026-12-25

**MAINNET (PUBNET) RUN. REAL USDC AND XLM MOVED, AT DUST AMOUNTS. WALLET OWNER MODE: the owner steps (create the vault, limits, allowlist, deposit, freeze, unfreeze, withdraw) were signed by the owner in a browser wallet and are read back from the ledger; this script signed the agent steps only.**

> Note, added by hand on 2026-12-25. This is run 2 of the journey on mainnet, made on
> 2026-12-25 on the vault of run 1; no new vault was created. The rows 2a to 2d below are the
> four transactions of run 1 of 2026-12-24 (create, limits, allowlist entry, deposit). The
> script reads them back from the ledger on every run, and they were not made again in run 2.
> So where the bold heading above names those four owner steps, it names transactions of
> run 1, and the counts in the JSON record beside this file include them: of its 8 successes
> and its 7 transactions signed in the owner's wallet, four each are these run 1 rows. One
> owner transaction of run 2 is not in the table, because it was made before the script
> started: the unfreeze of the vault, which run 1 had left frozen,
> [8ceb4f7537e1ce3ff379cca1fc372dd1a9126e8a719a9672de45dc2e17253b93](https://stellar.expert/explorer/public/tx/8ceb4f7537e1ce3ff379cca1fc372dd1a9126e8a719a9672de45dc2e17253b93),
> successful in ledger 66174484 at 01:57:34 UTC on 2026-12-25, nine seconds before the script
> started. Nothing else in this file was changed.

Written by `mcp/scripts/stellar-journey.mjs` from what the network answered. Verdict of this run: **PASS**.

- Network: Stellar (`stellar:pubnet`)
- Started 2026-12-25T01:57:43.117Z, finished 2026-12-25T01:59:04.309Z
- Vault code: `554219a7c98aba903476fe2244bac0046435ac26841ef20028c506799b28b9bf` (v0.1.3), live until ledger 68241789
- Vault: [`CCDUKAAC7UEBVW7YH6IUBFKBPAVKRHQAUADHKSJQNNDSJ655LLKKTIIQ`](https://stellar.expert/explorer/public/contract/CCDUKAAC7UEBVW7YH6IUBFKBPAVKRHQAUADHKSJQNNDSJ655LLKKTIIQ)
- Owner: [`GCX3NHMIXQPY2NEWS2HQB2I6CIEWDIEM65LZJ4OOYHRPLKAKGXWVGLAW`](https://stellar.expert/explorer/public/account/GCX3NHMIXQPY2NEWS2HQB2I6CIEWDIEM65LZJ4OOYHRPLKAKGXWVGLAW)
- Agent (operator): [`GDLAJM25YQRTIZOVZPVEM2GJ6L2I4OTZGY3HAWX3HGMPV7SM3QZONO4S`](https://stellar.expert/explorer/public/account/GDLAJM25YQRTIZOVZPVEM2GJ6L2I4OTZGY3HAWX3HGMPV7SM3QZONO4S)
- Payee (the rail's receiving account): [`GARC7OFBBQCZJ5N3LCI7HTTYJ2MMPDAFDNGIHSQMZ7EPJ5EAWQJ5R6I5`](https://stellar.expert/explorer/public/account/GARC7OFBBQCZJ5N3LCI7HTTYJ2MMPDAFDNGIHSQMZ7EPJ5EAWQJ5R6I5)
- Keys: only the agent key was read from the environment (STELLAR_JOURNEY_PUBNET_AGENT_SECRET); the owner signs in a browser wallet and this script never holds an owner key
- Policy, read from the vault on the ledger: daily cap 0.01, per payment 0.01 USDC, allowlist on; at the start the vault held 0.049 and had spent 0 USDC that UTC day
- Backend: https://a-identity-backend.onrender.com (commit 896de67)

## The journey

SUCCESS is a transaction the ledger applied. REFUSED_ON_LEDGER is a transaction the ledger included and FAILED with the contract's own typed error, which is the expected result of that step. READ is a live read with no transaction. SIMULATED is a refusal that exists only in simulation: context, never evidence.

Wallet owner mode: the rows whose actor is the owner (2a to 2d, 6a, 7a, 7b) were signed by the owner in a browser wallet, not by this script. The script found them on the ledger afterwards, in the owner account's transactions on Horizon, and decoded each from its envelope. NOT_FOUND means the script could not find that transaction, and NOT_RUN means a step the script did not reach; neither carries a hash.

| Step | Who | What | Result | Typed error | Transaction | Ledger | Fee (stroops) | Closed at (UTC) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | owner | the owner account, read from the vault on the ledger; the owner signs in a browser wallet and this script holds no owner key | READ |  | no transaction |  |  |  |
| 2a | owner | the owner created its own vault in a browser wallet, from wasm 554219a7 (v0.1.3); the owner account sourced the deploy | SUCCESS |  | [fd93f7e375e3...](https://stellar.expert/explorer/public/tx/fd93f7e375e3b06135df872f45bfb9d1ac45432b3f82a5c715af6624a6035778) | 66168634 | 985929 | 2026-12-24T17:49:59Z |
| 2b | owner | the owner set the limits (daily cap 0.01, per payment 0.01 USDC) with the allowlist on | SUCCESS |  | [eeaace5ace7c...](https://stellar.expert/explorer/public/tx/eeaace5ace7c6659004b45042833ab23c71bd0bad839e44eb26f1ee9af376d41) | 66168645 | 4049 | 2026-12-24T17:50:54Z |
| 2c | owner | the owner put the one payee on the allowlist | SUCCESS |  | [2f0475d810e8...](https://stellar.expert/explorer/public/tx/2f0475d810e8d922c4b1edce4a5073d49596148521316efa64a53b62a01075bb) | 66168642 | 231926 | 2026-12-24T17:50:39Z |
| 2d | owner | the owner deposited 0.05 USDC into the vault | SUCCESS |  | [3687a3c0d52f...](https://stellar.expert/explorer/public/tx/3687a3c0d52f098c231d6fa8993e789200ea3ae57b0d2757201ae167c714e0da) | 66168652 | 382080 | 2026-12-24T17:51:29Z |
| 3 | agent | the agent checks the payee before paying: the vault's on-ledger allowlist, and the Stellar payee check | READ |  | no transaction |  |  |  |
| 4a | agent | the agent pays 0.001 USDC for one verify_agent check FROM THE VAULT, inside the limit | SUCCESS |  | [16e6afe83da5...](https://stellar.expert/explorer/public/tx/16e6afe83da5cb8f74841b706fbc193f9d67cb7fa6c6d72c7cf95446953fb6f0) | 66174487 | 11942 | 2026-12-25T01:57:49.000Z |
| 4b | agent | the agent redeems that payment on the x402 rail and is served the verify_agent check | SUCCESS |  | [16e6afe83da5...](https://stellar.expert/explorer/public/tx/16e6afe83da5cb8f74841b706fbc193f9d67cb7fa6c6d72c7cf95446953fb6f0) | 66174487 |  | 2026-12-25T01:57:49.000Z |
| 5 | agent | a payment outside the limit: 0.01 more USDC would take the day to 0.011, over the 0.01 daily cap. Submitted, and refused by the ledger | REFUSED_ON_LEDGER | DailyCapExceeded (#5) | [2ddd668e7f38...](https://stellar.expert/explorer/public/tx/2ddd668e7f38534ce867c5ca09520bef1793b93e1fe3a09e62d7474487058205) | 66174489 | 7929 | 2026-12-25T01:57:59.000Z |
| 5-sim | agent | the same payment tried the plain way: refused in simulation, so no transaction exists | SIMULATED | DailyCapExceeded (#5) | no transaction |  |  |  |
| 6a | owner | the owner froze the vault in the wallet | SUCCESS |  | [298ff8d0bc31...](https://stellar.expert/explorer/public/tx/298ff8d0bc31b0ceffead82b6053ed31f931035258eea44369b3680d2eb84c5f) | 66174491 | 3615 | 2026-12-25T01:58:09Z |
| 6b | agent | the agent's next payment (0.001 USDC, inside every limit, built before the freeze) is submitted and refused by the ledger | REFUSED_ON_LEDGER | Frozen (#1) | [ecaed0734555...](https://stellar.expert/explorer/public/tx/ecaed073455529319b7f9bb911b10f578237a755031e4d3ef3f31bb7e7a17967) | 66174492 | 7933 | 2026-12-25T01:58:14.000Z |
| 6-sim | agent | a fresh payment while frozen: refused in simulation, so no transaction exists | SIMULATED | Frozen (#1) | no transaction |  |  |  |
| 7a | owner | the owner unfroze the vault in the wallet | SUCCESS |  | [9814a5fe3f2e...](https://stellar.expert/explorer/public/tx/9814a5fe3f2e5b7023eef7abf1b9dc0cd6be922783340b4421e3b60b92afa271) | 66174495 | 3615 | 2026-12-25T01:58:29Z |
| 7b | owner | the owner withdrew 0.048 USDC to its own account | SUCCESS |  | [6a033d19f604...](https://stellar.expert/explorer/public/tx/6a033d19f604ea4c8c827533780625eddb5003d390aad2018aae4288619f2de0) | 66174501 | 7129 | 2026-12-25T01:58:59Z |
| 7-read | anyone | the vault read back after the journey | READ |  | no transaction |  |  |  |

### How to read each link

- Step 2a, https://stellar.expert/explorer/public/tx/fd93f7e375e3b06135df872f45bfb9d1ac45432b3f82a5c715af6624a6035778 : SUCCESS: the vault was created by the owner account itself, signed in the wallet.
- Step 2b, https://stellar.expert/explorer/public/tx/eeaace5ace7c6659004b45042833ab23c71bd0bad839e44eb26f1ee9af376d41 : SUCCESS: limits set in the wallet.
- Step 2c, https://stellar.expert/explorer/public/tx/2f0475d810e8d922c4b1edce4a5073d49596148521316efa64a53b62a01075bb : SUCCESS: the payee was allowed in the wallet.
- Step 2d, https://stellar.expert/explorer/public/tx/3687a3c0d52f098c231d6fa8993e789200ea3ae57b0d2757201ae167c714e0da : SUCCESS: the deposit, signed in the wallet.
- Step 4a, https://stellar.expert/explorer/public/tx/16e6afe83da5cb8f74841b706fbc193f9d67cb7fa6c6d72c7cf95446953fb6f0 : SUCCESS: 0.001 USDC leaves the vault for the payee, through the policy.
- Step 5, https://stellar.expert/explorer/public/tx/2ddd668e7f38534ce867c5ca09520bef1793b93e1fe3a09e62d7474487058205 : FAILED is the evidence here, not a bug: the ledger included the payment and the vault refused it with DailyCapExceeded. No USDC moved.
- Step 6a, https://stellar.expert/explorer/public/tx/298ff8d0bc31b0ceffead82b6053ed31f931035258eea44369b3680d2eb84c5f : SUCCESS: the freeze, signed in the wallet.
- Step 6b, https://stellar.expert/explorer/public/tx/ecaed073455529319b7f9bb911b10f578237a755031e4d3ef3f31bb7e7a17967 : FAILED is the evidence here, not a bug: the vault is frozen, so the ledger refused the agent's payment with Frozen. No USDC moved.
- Step 7a, https://stellar.expert/explorer/public/tx/9814a5fe3f2e5b7023eef7abf1b9dc0cd6be922783340b4421e3b60b92afa271 : SUCCESS: the unfreeze, signed in the wallet.
- Step 7b, https://stellar.expert/explorer/public/tx/6a033d19f604ea4c8c827533780625eddb5003d390aad2018aae4288619f2de0 : SUCCESS: 0.048 USDC left the vault, signed in the wallet.

## Found during this run

- Nothing broke.

The machine-readable record of this run is the JSON file beside this one.
