# Stellar reference journey, TESTNET REHEARSAL, 2026-12-24

**TESTNET REHEARSAL. TEST MONEY ONLY. THIS RUN COUNTS FOR NOTHING IN THE SOW 3 SUCCESS METRIC, WHICH IS MAINNET ONLY.**

Written by `mcp/scripts/stellar-journey.mjs` from what the network answered. Verdict of this run: **PASS**.

- Network: Stellar Testnet (`stellar:testnet`)
- Started 2026-12-24T16:02:51.037Z, finished 2026-12-24T16:03:56.026Z
- Vault code: `554219a7c98aba903476fe2244bac0046435ac26841ef20028c506799b28b9bf` (v0.1.3), live until ledger 6541840
- Vault: [`CBHUVOBOBSUFRITTAYT2V3BQHABWM3KJO3BKPGIQS35JA3GHMYB44HSR`](https://stellar.expert/explorer/testnet/contract/CBHUVOBOBSUFRITTAYT2V3BQHABWM3KJO3BKPGIQS35JA3GHMYB44HSR)
- Owner: [`GB6SNI4BGRP3FYO4CIB5U2OM6LNDPISTWWJN4ZJHAPKHMR64VIT6RF6V`](https://stellar.expert/explorer/testnet/account/GB6SNI4BGRP3FYO4CIB5U2OM6LNDPISTWWJN4ZJHAPKHMR64VIT6RF6V)
- Agent (operator): [`GC52563REPXZ5PLJ7C7KL6D7JHZPFCFTURGEED7A6NW2CDFSFI5UMYDU`](https://stellar.expert/explorer/testnet/account/GC52563REPXZ5PLJ7C7KL6D7JHZPFCFTURGEED7A6NW2CDFSFI5UMYDU)
- Payee (the rail's receiving account): [`GBMRWLL7FTWNQZFVWXTC3PCHHU4LJASDGWADDU4UXYCK2WF6SEJAN6TI`](https://stellar.expert/explorer/testnet/account/GBMRWLL7FTWNQZFVWXTC3PCHHU4LJASDGWADDU4UXYCK2WF6SEJAN6TI)
- Keys: throwaway testnet keys generated for this run and funded by Friendbot; the seeds were never printed or stored
- Policy: deposit 0.05, daily cap 0.01, per payment 0.01 USDC
- Backend: https://a-identity-backend.onrender.com (commit 1339c9c)

## The journey

SUCCESS is a transaction the ledger applied. REFUSED_ON_LEDGER is a transaction the ledger included and FAILED with the contract's own typed error, which is the expected result of that step. READ is a live read with no transaction. SIMULATED is a refusal that exists only in simulation: context, never evidence.

| Step | Who | What | Result | Typed error | Transaction | Ledger | Fee (stroops) | Closed at (UTC) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | owner | the owner key: a fresh throwaway key (in the browser this is the wallet) | READ |  | no transaction |  |  |  |
| 2a | owner | the owner creates its own vault from wasm 554219a7 (v0.1.3); the owner account sources and pays the deploy | SUCCESS |  | [95ef91cd08c3...](https://stellar.expert/explorer/testnet/tx/95ef91cd08c3ff86c5da9b5622afca1f5d252b0a1e57b4d59065413890bc5926) | 6420906 | 155325591 | 2026-12-24T16:03:09.000Z |
| 2b | owner | the owner sets the limits (daily cap 0.01, per payment 0.01 USDC) and turns the allowlist on | SUCCESS |  | [92cd0710a0ac...](https://stellar.expert/explorer/testnet/tx/92cd0710a0ac1819e2feee5ab6a265e5d69b9405fba6a2cc119a86bbda6037c2) | 6420907 | 4049 | 2026-12-24T16:03:14.000Z |
| 2c | owner | the owner puts the one payee on the allowlist | SUCCESS |  | [17e176e12676...](https://stellar.expert/explorer/testnet/tx/17e176e126768207723475b0610d81f6666f4fe1a355c5a0157d2c3b99cb03ba) | 6420908 | 288593 | 2026-12-24T16:03:19.000Z |
| 2d | owner | the owner deposits 0.05 USDC into the vault | SUCCESS |  | [d0b9d868dfa2...](https://stellar.expert/explorer/testnet/tx/d0b9d868dfa25375a13eed068944c7a7fe7475c2320273b62c021cf6bdf8a9ba) | 6420909 | 102040 | 2026-12-24T16:03:24.000Z |
| 3 | agent | the agent checks the payee before paying: the vault's on-ledger allowlist, and the Stellar payee check | READ |  | no transaction |  |  |  |
| 4a | agent | the agent pays 0.001 USDC for one verify_agent check FROM THE VAULT, inside the limit | SUCCESS |  | [e976bc60571d...](https://stellar.expert/explorer/testnet/tx/e976bc60571d0c1f71bd771bb87772d71f4811270c1db7f4600045ee3d48a0e2) | 6420910 | 11942 | 2026-12-24T16:03:29.000Z |
| 4b | agent | the agent redeems that payment on the x402 rail and is served the verify_agent check | SUCCESS |  | [e976bc60571d...](https://stellar.expert/explorer/testnet/tx/e976bc60571d0c1f71bd771bb87772d71f4811270c1db7f4600045ee3d48a0e2) | 6420910 |  | 2026-12-24T16:03:29.000Z |
| 5 | agent | a payment outside the limit: 0.01 more USDC would take the day to 0.011, over the 0.01 daily cap. Submitted, and refused by the ledger | REFUSED_ON_LEDGER | DailyCapExceeded (#5) | [d0193c3ec98f...](https://stellar.expert/explorer/testnet/tx/d0193c3ec98fbeca7ea7d687a246017bc27b883f2088e6e36f6674a2fe991e68) | 6420911 | 7929 | 2026-12-24T16:03:34.000Z |
| 5-sim | agent | the same payment tried the plain way: refused in simulation, so no transaction exists | SIMULATED | DailyCapExceeded (#5) | no transaction |  |  |  |
| 6a | owner | the owner freezes the vault | SUCCESS |  | [0c9e4b0d6ccb...](https://stellar.expert/explorer/testnet/tx/0c9e4b0d6ccb596d1072fb0e840fac171dae20b4f973e1aafb97ff66c0b5e384) | 6420912 | 3615 | 2026-12-24T16:03:39.000Z |
| 6b | agent | the agent's next payment (0.001 USDC, inside every limit, built before the freeze) is submitted and refused by the ledger | REFUSED_ON_LEDGER | Frozen (#1) | [1c01f522764c...](https://stellar.expert/explorer/testnet/tx/1c01f522764c146c3488b1b0aec4599daf91f402d5008c23a4183b8d92fc077b) | 6420913 | 7933 | 2026-12-24T16:03:44.000Z |
| 6-sim | agent | a fresh payment while frozen: refused in simulation, so no transaction exists | SIMULATED | Frozen (#1) | no transaction |  |  |  |
| 7a | owner | the owner unfreezes the vault | SUCCESS |  | [0909fa124198...](https://stellar.expert/explorer/testnet/tx/0909fa124198d99361b69f967966e0ed731266ad47148d2e3fe2038e2d1c5cb1) | 6420914 | 3615 | 2026-12-24T16:03:49.000Z |
| 7b | owner | the owner withdraws the rest, 0.049 USDC, to its own account | SUCCESS |  | [bd19f618d7ca...](https://stellar.expert/explorer/testnet/tx/bd19f618d7caba96e0075cc3664d308a8b696f7c1361fe17582b9b1849361004) | 6420915 | 7129 | 2026-12-24T16:03:54.000Z |
| 7-read | anyone | the vault read back after the journey | READ |  | no transaction |  |  |  |

### How to read each link

- Step 2a, https://stellar.expert/explorer/testnet/tx/95ef91cd08c3ff86c5da9b5622afca1f5d252b0a1e57b4d59065413890bc5926 : SUCCESS: the vault is created by the owner account itself.
- Step 2b, https://stellar.expert/explorer/testnet/tx/92cd0710a0ac1819e2feee5ab6a265e5d69b9405fba6a2cc119a86bbda6037c2 : SUCCESS: limits set, allowlist on.
- Step 2c, https://stellar.expert/explorer/testnet/tx/17e176e126768207723475b0610d81f6666f4fe1a355c5a0157d2c3b99cb03ba : SUCCESS: the payee is allowed.
- Step 2d, https://stellar.expert/explorer/testnet/tx/d0b9d868dfa25375a13eed068944c7a7fe7475c2320273b62c021cf6bdf8a9ba : SUCCESS: the deposit.
- Step 4a, https://stellar.expert/explorer/testnet/tx/e976bc60571d0c1f71bd771bb87772d71f4811270c1db7f4600045ee3d48a0e2 : SUCCESS: 0.001 USDC leaves the vault for the payee, through the policy.
- Step 5, https://stellar.expert/explorer/testnet/tx/d0193c3ec98fbeca7ea7d687a246017bc27b883f2088e6e36f6674a2fe991e68 : FAILED is the evidence here, not a bug: the ledger included the payment and the vault refused it with DailyCapExceeded. No USDC moved.
- Step 6a, https://stellar.expert/explorer/testnet/tx/0c9e4b0d6ccb596d1072fb0e840fac171dae20b4f973e1aafb97ff66c0b5e384 : SUCCESS: the freeze.
- Step 6b, https://stellar.expert/explorer/testnet/tx/1c01f522764c146c3488b1b0aec4599daf91f402d5008c23a4183b8d92fc077b : FAILED is the evidence here, not a bug: the vault is frozen, so the ledger refused the agent's payment with Frozen. No USDC moved.
- Step 7a, https://stellar.expert/explorer/testnet/tx/0909fa124198d99361b69f967966e0ed731266ad47148d2e3fe2038e2d1c5cb1 : SUCCESS: the unfreeze.
- Step 7b, https://stellar.expert/explorer/testnet/tx/bd19f618d7caba96e0075cc3664d308a8b696f7c1361fe17582b9b1849361004 : SUCCESS: 0.049 USDC returns to the owner.

## Setup (not part of the journey)

| Step | Who | What | Result | Typed error | Transaction | Ledger | Fee (stroops) | Closed at (UTC) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| s1-owner | friendbot | Friendbot creates and funds the throwaway owner account | SUCCESS |  | [c61ce47a7c0e...](https://stellar.expert/explorer/testnet/tx/c61ce47a7c0ece3949a50095c4f4a76ac66e6b7ac81a66bdaa036b900b63ea46) |  |  |  |
| s1-agent | friendbot | Friendbot creates and funds the throwaway agent account | SUCCESS |  | [d5b5e05c89a7...](https://stellar.expert/explorer/testnet/tx/d5b5e05c89a7d8abeeee7745c2b37623c1b7ed7c9f4460b029b98e1165f72084) |  |  |  |
| s2 | owner | test money: the owner opens a USDC trustline and buys 0.05 test USDC on the testnet order book | SUCCESS |  | [a657c844e4a7...](https://stellar.expert/explorer/testnet/tx/a657c844e4a7bdc2bc843cf5641e80cb139066f3a7c3c63b1eca063e226ba7ea) | 6420905 | 200 | 2026-12-24T16:03:04.000Z |

## Found during this run

- Note recorded by whoever ran this: Release rehearsal of the attested soroban-v0.1.3 build (sha256 554219a7c98aba903476fe2244bac0046435ac26841ef20028c506799b28b9bf), the same bytes intended for pubnet. Uploaded to testnet in tx b8640c449c85e9234c2f7efbcd846d25de0569521b71e3b156248a21c98f1bd4.
- Step 3: the Stellar payee check did not answer a verdict (NOT_DEPLOYED, https://a-identity-backend.onrender.com/api/stellar/payee-check?account=GBMRWLL7FTWNQZFVWXTC3PCHHU4LJASDGWADDU4UXYCK2WF6SEJAN6TI&network=stellar%3Atestnet). The backend answered 404: the Stellar payee check is not deployed on this host yet. Only the on-ledger allowlist was checked. The journey went on with the on-ledger allowlist alone.

The machine-readable record of this run is the JSON file beside this one.
