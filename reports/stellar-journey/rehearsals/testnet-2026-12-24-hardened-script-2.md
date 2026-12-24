# Stellar reference journey, TESTNET REHEARSAL, 2026-12-24

**TESTNET REHEARSAL. TEST MONEY ONLY. THIS RUN COUNTS FOR NOTHING IN THE SOW 3 SUCCESS METRIC, WHICH IS MAINNET ONLY.**

Written by `mcp/scripts/stellar-journey.mjs` from what the network answered. Verdict of this run: **PASS**.

- Network: Stellar Testnet (`stellar:testnet`)
- Started 2026-12-24T18:38:22.033Z, finished 2026-12-24T18:39:26.342Z
- Vault code: `554219a7c98aba903476fe2244bac0046435ac26841ef20028c506799b28b9bf` (v0.1.3), live until ledger 9012906
- Vault: [`CBEFUUCYFK4F5EBM5KUT6ERFFH72JT7TSO72I5XFTGV6BNAAB2ZJRRHO`](https://stellar.expert/explorer/testnet/contract/CBEFUUCYFK4F5EBM5KUT6ERFFH72JT7TSO72I5XFTGV6BNAAB2ZJRRHO)
- Owner: [`GBHP2XP76WYHL4PYIXUT7Z6AIGV6M3JB7EUSJNB6V4HMUETNT32HAPTH`](https://stellar.expert/explorer/testnet/account/GBHP2XP76WYHL4PYIXUT7Z6AIGV6M3JB7EUSJNB6V4HMUETNT32HAPTH)
- Agent (operator): [`GBP7DPKWVJTI7UG7PWX7XTDUIEF32EVL7LMRVWEV37FVUNBH6SK752AD`](https://stellar.expert/explorer/testnet/account/GBP7DPKWVJTI7UG7PWX7XTDUIEF32EVL7LMRVWEV37FVUNBH6SK752AD)
- Payee (the rail's receiving account): [`GBMRWLL7FTWNQZFVWXTC3PCHHU4LJASDGWADDU4UXYCK2WF6SEJAN6TI`](https://stellar.expert/explorer/testnet/account/GBMRWLL7FTWNQZFVWXTC3PCHHU4LJASDGWADDU4UXYCK2WF6SEJAN6TI)
- Keys: throwaway testnet keys generated for this run and funded by Friendbot; the seeds were never printed or stored
- Policy: deposit 0.05, daily cap 0.01, per payment 0.01 USDC
- Backend: https://a-identity-backend.onrender.com (commit 3c414ef)

## The journey

SUCCESS is a transaction the ledger applied. REFUSED_ON_LEDGER is a transaction the ledger included and FAILED with the contract's own typed error, which is the expected result of that step. READ is a live read with no transaction. SIMULATED is a refusal that exists only in simulation: context, never evidence.

| Step | Who | What | Result | Typed error | Transaction | Ledger | Fee (stroops) | Closed at (UTC) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | owner | the owner key: a fresh throwaway key (in the browser this is the wallet) | READ |  | no transaction |  |  |  |
| 2a | owner | the owner creates its own vault from wasm 554219a7 (v0.1.3); the owner account sources and pays the deploy | SUCCESS |  | [2a803c4c4103...](https://stellar.expert/explorer/testnet/tx/2a803c4c410364f8dc87f60c3013ecd2044ca947782065c1b455ceb508866447) | 6422772 | 1230930 | 2026-12-24T18:38:39.000Z |
| 2b | owner | the owner sets the limits (daily cap 0.01, per payment 0.01 USDC) and turns the allowlist on | SUCCESS |  | [e01245e7f3e5...](https://stellar.expert/explorer/testnet/tx/e01245e7f3e54ccb52ed1c8e31ecde68b9671a1ff34dad4494e46ab8deaa2746) | 6422773 | 4049 | 2026-12-24T18:38:44.000Z |
| 2c | owner | the owner puts the one payee on the allowlist | SUCCESS |  | [4f5d67637ff6...](https://stellar.expert/explorer/testnet/tx/4f5d67637ff65ad752eccc3b19eda6bac1e9862e2b496b31bf21a962c729b74e) | 6422774 | 288593 | 2026-12-24T18:38:49.000Z |
| 2d | owner | the owner deposits 0.05 USDC into the vault | SUCCESS |  | [29ac31fa979c...](https://stellar.expert/explorer/testnet/tx/29ac31fa979cba7a1186b3fc9311297cc2d4ffd23023e1e8edf510d773969ffd) | 6422775 | 102040 | 2026-12-24T18:38:54.000Z |
| 3 | agent | the agent checks the payee before paying: the vault's on-ledger allowlist, and the Stellar payee check | READ |  | no transaction |  |  |  |
| 4a | agent | the agent pays 0.001 USDC for one verify_agent check FROM THE VAULT, inside the limit | SUCCESS |  | [bfb411eccfb9...](https://stellar.expert/explorer/testnet/tx/bfb411eccfb9ab4463839dea664653ff2fc5f0a3ba30b693a7fe246178711dfb) | 6422776 | 11942 | 2026-12-24T18:38:59.000Z |
| 4b | agent | the agent redeems that payment on the x402 rail and is served the verify_agent check | SUCCESS |  | [bfb411eccfb9...](https://stellar.expert/explorer/testnet/tx/bfb411eccfb9ab4463839dea664653ff2fc5f0a3ba30b693a7fe246178711dfb) | 6422776 |  | 2026-12-24T18:38:59.000Z |
| 5 | agent | a payment outside the limit: 0.01 more USDC would take the day to 0.011, over the 0.01 daily cap. Submitted, and refused by the ledger | REFUSED_ON_LEDGER | DailyCapExceeded (#5) | [b52ac97d19fc...](https://stellar.expert/explorer/testnet/tx/b52ac97d19fc412fdaca446f1e7c2ea95014931dfc41843ba7ecf98161c37662) | 6422777 | 7929 | 2026-12-24T18:39:04.000Z |
| 5-sim | agent | the same payment tried the plain way: refused in simulation, so no transaction exists | SIMULATED | DailyCapExceeded (#5) | no transaction |  |  |  |
| 6a | owner | the owner freezes the vault | SUCCESS |  | [4113f6189bd2...](https://stellar.expert/explorer/testnet/tx/4113f6189bd23f2d875c2e636b69ca8d76aed3fee0114d2b3d8ee43f6c306928) | 6422778 | 3615 | 2026-12-24T18:39:09.000Z |
| 6b | agent | the agent's next payment (0.001 USDC, inside every limit, built before the freeze) is submitted and refused by the ledger | REFUSED_ON_LEDGER | Frozen (#1) | [d103c78669d9...](https://stellar.expert/explorer/testnet/tx/d103c78669d94af4ccc67fca079e9fb4cbfd0d76d7e4badf918e23c9e9e8a0f0) | 6422779 | 7933 | 2026-12-24T18:39:14.000Z |
| 6-sim | agent | a fresh payment while frozen: refused in simulation, so no transaction exists | SIMULATED | Frozen (#1) | no transaction |  |  |  |
| 7a | owner | the owner unfreezes the vault | SUCCESS |  | [c29eb778fa1a...](https://stellar.expert/explorer/testnet/tx/c29eb778fa1ab70880f1a74f80efd1d750f639413767439ddcef7cd3ecc04048) | 6422780 | 3615 | 2026-12-24T18:39:19.000Z |
| 7b | owner | the owner withdraws the rest, 0.049 USDC, to its own account | SUCCESS |  | [c959d6738a5b...](https://stellar.expert/explorer/testnet/tx/c959d6738a5b1abad1c80cdb41eb4599c042f2146daf7acae1e1d1c3e5da5fb1) | 6422781 | 7129 | 2026-12-24T18:39:24.000Z |
| 7-read | anyone | the vault read back after the journey | READ |  | no transaction |  |  |  |

### How to read each link

- Step 2a, https://stellar.expert/explorer/testnet/tx/2a803c4c410364f8dc87f60c3013ecd2044ca947782065c1b455ceb508866447 : SUCCESS: the vault is created by the owner account itself.
- Step 2b, https://stellar.expert/explorer/testnet/tx/e01245e7f3e54ccb52ed1c8e31ecde68b9671a1ff34dad4494e46ab8deaa2746 : SUCCESS: limits set, allowlist on.
- Step 2c, https://stellar.expert/explorer/testnet/tx/4f5d67637ff65ad752eccc3b19eda6bac1e9862e2b496b31bf21a962c729b74e : SUCCESS: the payee is allowed.
- Step 2d, https://stellar.expert/explorer/testnet/tx/29ac31fa979cba7a1186b3fc9311297cc2d4ffd23023e1e8edf510d773969ffd : SUCCESS: the deposit.
- Step 4a, https://stellar.expert/explorer/testnet/tx/bfb411eccfb9ab4463839dea664653ff2fc5f0a3ba30b693a7fe246178711dfb : SUCCESS: 0.001 USDC leaves the vault for the payee, through the policy.
- Step 5, https://stellar.expert/explorer/testnet/tx/b52ac97d19fc412fdaca446f1e7c2ea95014931dfc41843ba7ecf98161c37662 : FAILED is the evidence here, not a bug: the ledger included the payment and the vault refused it with DailyCapExceeded. No USDC moved.
- Step 6a, https://stellar.expert/explorer/testnet/tx/4113f6189bd23f2d875c2e636b69ca8d76aed3fee0114d2b3d8ee43f6c306928 : SUCCESS: the freeze.
- Step 6b, https://stellar.expert/explorer/testnet/tx/d103c78669d94af4ccc67fca079e9fb4cbfd0d76d7e4badf918e23c9e9e8a0f0 : FAILED is the evidence here, not a bug: the vault is frozen, so the ledger refused the agent's payment with Frozen. No USDC moved.
- Step 7a, https://stellar.expert/explorer/testnet/tx/c29eb778fa1ab70880f1a74f80efd1d750f639413767439ddcef7cd3ecc04048 : SUCCESS: the unfreeze.
- Step 7b, https://stellar.expert/explorer/testnet/tx/c959d6738a5b1abad1c80cdb41eb4599c042f2146daf7acae1e1d1c3e5da5fb1 : SUCCESS: 0.049 USDC returns to the owner.

## Setup (not part of the journey)

| Step | Who | What | Result | Typed error | Transaction | Ledger | Fee (stroops) | Closed at (UTC) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| s1-owner | friendbot | Friendbot creates and funds the throwaway owner account | SUCCESS |  | [c20c67c78d2a...](https://stellar.expert/explorer/testnet/tx/c20c67c78d2af04ba8c3b4b5419fce9cdc4702e9284ec026a4a557761a8e74e0) |  |  |  |
| s1-agent | friendbot | Friendbot creates and funds the throwaway agent account | SUCCESS |  | [2a35c4a37103...](https://stellar.expert/explorer/testnet/tx/2a35c4a37103743f8a2d273aa49eadf125a22cd80518ebc7a1948ea1a2463ae3) |  |  |  |
| s2 | owner | test money: the owner opens a USDC trustline and buys 0.05 test USDC on the testnet order book | SUCCESS |  | [eeb1eec4b7ab...](https://stellar.expert/explorer/testnet/tx/eeb1eec4b7ab452a883b15cf7b40a3d76df0e3a54560afa5ff234570b85e78fd) | 6422771 | 200 | 2026-12-24T18:38:34.000Z |

## Found during this run

- Nothing broke.

The machine-readable record of this run is the JSON file beside this one.
