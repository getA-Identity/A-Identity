# Stellar reference journey, TESTNET REHEARSAL, owner in a browser wallet, 2026-12-24

**TESTNET REHEARSAL. TEST MONEY ONLY. THIS RUN COUNTS FOR NOTHING IN THE SOW 3 SUCCESS METRIC, WHICH IS MAINNET ONLY. WALLET OWNER MODE: the owner steps (create the vault, limits, allowlist, deposit, freeze, unfreeze, withdraw) were signed by the owner in a browser wallet and are read back from the ledger; this script signed the agent steps only.**

Written by `mcp/scripts/stellar-journey.mjs` from what the network answered. Verdict of this run: **PASS**.

- Network: Stellar Testnet (`stellar:testnet`)
- Started 2026-12-24T15:54:15.067Z, finished 2026-12-24T15:54:58.943Z
- Vault code: `6bb24241f440ad75a42f65a4bda1b71fa9d6609d0f62e5b065637d3637a023c8` (v0.1.2), live until ledger 8774854
- Vault: [`CBFTSHF4NEG4ANH7DDBG53Z7YJD4L5TF3Z7ITSOYSQOHIP5KMLHNYIKD`](https://stellar.expert/explorer/testnet/contract/CBFTSHF4NEG4ANH7DDBG53Z7YJD4L5TF3Z7ITSOYSQOHIP5KMLHNYIKD)
- Owner: [`GD32LIK36TROHAQIM7YCZ3XCHRWJJZZXRBDFZNELIS3VN3LMHTDQUZZY`](https://stellar.expert/explorer/testnet/account/GD32LIK36TROHAQIM7YCZ3XCHRWJJZZXRBDFZNELIS3VN3LMHTDQUZZY)
- Agent (operator): [`GAKXES5WKFBKHMLV365NFRRR4IGBT5JDORVLJLHNCGRV5PJLUIONE5TN`](https://stellar.expert/explorer/testnet/account/GAKXES5WKFBKHMLV365NFRRR4IGBT5JDORVLJLHNCGRV5PJLUIONE5TN)
- Payee (the rail's receiving account): [`GBMRWLL7FTWNQZFVWXTC3PCHHU4LJASDGWADDU4UXYCK2WF6SEJAN6TI`](https://stellar.expert/explorer/testnet/account/GBMRWLL7FTWNQZFVWXTC3PCHHU4LJASDGWADDU4UXYCK2WF6SEJAN6TI)
- Keys: only the agent key was read from the environment (STELLAR_JOURNEY_TESTNET_AGENT_SECRET); the owner signs in a browser wallet and this script never holds an owner key
- Policy, read from the vault on the ledger: daily cap 0.01, per payment 0.01 USDC, allowlist on; at the start the vault held 0.05 and had spent 0 USDC that UTC day
- Backend: https://a-identity-backend.onrender.com (commit 1339c9c)

## The journey

SUCCESS is a transaction the ledger applied. REFUSED_ON_LEDGER is a transaction the ledger included and FAILED with the contract's own typed error, which is the expected result of that step. READ is a live read with no transaction. SIMULATED is a refusal that exists only in simulation: context, never evidence.

Wallet owner mode: the rows whose actor is the owner (2a to 2d, 6a, 7a, 7b) were signed by the owner in a browser wallet, not by this script. The script found them on the ledger afterwards, in the owner account's transactions on Horizon, and decoded each from its envelope. NOT_FOUND means the script could not find that transaction, and NOT_RUN means a step the script did not reach; neither carries a hash.

| Step | Who | What | Result | Typed error | Transaction | Ledger | Fee (stroops) | Closed at (UTC) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | owner | the owner account, read from the vault on the ledger; the owner signs in a browser wallet and this script holds no owner key | READ |  | no transaction |  |  |  |
| 2a | owner | the owner created its own vault in a browser wallet, from wasm 6bb24241 (v0.1.2); the owner account sourced the deploy | SUCCESS |  | [03a0e63015c9...](https://stellar.expert/explorer/testnet/tx/03a0e63015c949587bd60d7c32dc53445019e28d8dc9ddc77bce8b47094f9f4d) | 6420796 | 1230930 | 2026-12-24T15:53:59Z |
| 2b | owner | the owner set the limits (daily cap 0.01, per payment 0.01 USDC) with the allowlist on | SUCCESS |  | [e4ed196ad01f...](https://stellar.expert/explorer/testnet/tx/e4ed196ad01f7fdc0bb59cbc48ec01734a302400e85f5746815878c09beaae2d) | 6420797 | 4049 | 2026-12-24T15:54:04Z |
| 2c | owner | the owner put the one payee on the allowlist | SUCCESS |  | [ebe5d0628130...](https://stellar.expert/explorer/testnet/tx/ebe5d0628130a64468fd3d887ed45689a0ab15aa0b3150356d7f9e838e4b8d00) | 6420798 | 288593 | 2026-12-24T15:54:09Z |
| 2d | owner | the owner deposited 0.05 USDC into the vault | SUCCESS |  | [b7a3c4a9c78f...](https://stellar.expert/explorer/testnet/tx/b7a3c4a9c78f96be4d55508a7558453d4aaa77d64116d737e2bf9d1949ff0df9) | 6420799 | 102040 | 2026-12-24T15:54:14Z |
| 3 | agent | the agent checks the payee before paying: the vault's on-ledger allowlist, and the Stellar payee check | READ |  | no transaction |  |  |  |
| 4a | agent | the agent pays 0.001 USDC for one verify_agent check FROM THE VAULT, inside the limit | SUCCESS |  | [9a3b3a96e5f0...](https://stellar.expert/explorer/testnet/tx/9a3b3a96e5f0aa4e3cb36040294da9d8b9c450e89e03043e9d87098f5c73f2f4) | 6420800 | 11942 | 2026-12-24T15:54:19.000Z |
| 4b | agent | the agent redeems that payment on the x402 rail and is served the verify_agent check | SUCCESS |  | [9a3b3a96e5f0...](https://stellar.expert/explorer/testnet/tx/9a3b3a96e5f0aa4e3cb36040294da9d8b9c450e89e03043e9d87098f5c73f2f4) | 6420800 |  | 2026-12-24T15:54:19.000Z |
| 5 | agent | a payment outside the limit: 0.01 more USDC would take the day to 0.011, over the 0.01 daily cap. Submitted, and refused by the ledger | REFUSED_ON_LEDGER | DailyCapExceeded (#5) | [34a05f33690c...](https://stellar.expert/explorer/testnet/tx/34a05f33690c53a1f8ebec35def69d650734b5a29cc60ebfaeebcfb187b10d88) | 6420801 | 7929 | 2026-12-24T15:54:24.000Z |
| 5-sim | agent | the same payment tried the plain way: refused in simulation, so no transaction exists | SIMULATED | DailyCapExceeded (#5) | no transaction |  |  |  |
| 6a | owner | the owner froze the vault in the wallet | SUCCESS |  | [24878ba518e1...](https://stellar.expert/explorer/testnet/tx/24878ba518e1b1bf07986e91873d3d99f05a957e195ee94f49b4ebfe978370d9) | 6420803 | 3615 | 2026-12-24T15:54:34Z |
| 6b | agent | the agent's next payment (0.001 USDC, inside every limit, built before the freeze) is submitted and refused by the ledger | REFUSED_ON_LEDGER | Frozen (#1) | [352a03c057a3...](https://stellar.expert/explorer/testnet/tx/352a03c057a392602412369eae26bcc48959e3d262dba892c57a4b4b7c4e5b71) | 6420804 | 7933 | 2026-12-24T15:54:39.000Z |
| 6-sim | agent | a fresh payment while frozen: refused in simulation, so no transaction exists | SIMULATED | Frozen (#1) | no transaction |  |  |  |
| 7a | owner | the owner unfroze the vault in the wallet | SUCCESS |  | [63bfa66e081a...](https://stellar.expert/explorer/testnet/tx/63bfa66e081a538d362ef950a2ffaad6473964c59c4c724442f7f3254fc430ee) | 6420806 | 3615 | 2026-12-24T15:54:49Z |
| 7b | owner | the owner withdrew 0.049 USDC to its own account | SUCCESS |  | [4c54c21eadb6...](https://stellar.expert/explorer/testnet/tx/4c54c21eadb66fa9adcbd7e1a2b6736d842bfb55565f75df68d5da9aba674880) | 6420807 | 7129 | 2026-12-24T15:54:54Z |
| 7-read | anyone | the vault read back after the journey | READ |  | no transaction |  |  |  |

### How to read each link

- Step 2a, https://stellar.expert/explorer/testnet/tx/03a0e63015c949587bd60d7c32dc53445019e28d8dc9ddc77bce8b47094f9f4d : SUCCESS: the vault was created by the owner account itself, signed in the wallet.
- Step 2b, https://stellar.expert/explorer/testnet/tx/e4ed196ad01f7fdc0bb59cbc48ec01734a302400e85f5746815878c09beaae2d : SUCCESS: limits set in the wallet.
- Step 2c, https://stellar.expert/explorer/testnet/tx/ebe5d0628130a64468fd3d887ed45689a0ab15aa0b3150356d7f9e838e4b8d00 : SUCCESS: the payee was allowed in the wallet.
- Step 2d, https://stellar.expert/explorer/testnet/tx/b7a3c4a9c78f96be4d55508a7558453d4aaa77d64116d737e2bf9d1949ff0df9 : SUCCESS: the deposit, signed in the wallet.
- Step 4a, https://stellar.expert/explorer/testnet/tx/9a3b3a96e5f0aa4e3cb36040294da9d8b9c450e89e03043e9d87098f5c73f2f4 : SUCCESS: 0.001 USDC leaves the vault for the payee, through the policy.
- Step 5, https://stellar.expert/explorer/testnet/tx/34a05f33690c53a1f8ebec35def69d650734b5a29cc60ebfaeebcfb187b10d88 : FAILED is the evidence here, not a bug: the ledger included the payment and the vault refused it with DailyCapExceeded. No USDC moved.
- Step 6a, https://stellar.expert/explorer/testnet/tx/24878ba518e1b1bf07986e91873d3d99f05a957e195ee94f49b4ebfe978370d9 : SUCCESS: the freeze, signed in the wallet.
- Step 6b, https://stellar.expert/explorer/testnet/tx/352a03c057a392602412369eae26bcc48959e3d262dba892c57a4b4b7c4e5b71 : FAILED is the evidence here, not a bug: the vault is frozen, so the ledger refused the agent's payment with Frozen. No USDC moved.
- Step 7a, https://stellar.expert/explorer/testnet/tx/63bfa66e081a538d362ef950a2ffaad6473964c59c4c724442f7f3254fc430ee : SUCCESS: the unfreeze, signed in the wallet.
- Step 7b, https://stellar.expert/explorer/testnet/tx/4c54c21eadb66fa9adcbd7e1a2b6736d842bfb55565f75df68d5da9aba674880 : SUCCESS: 0.049 USDC left the vault, signed in the wallet.

## Found during this run

- Step 3: the Stellar payee check did not answer a verdict (NOT_DEPLOYED, https://a-identity-backend.onrender.com/api/stellar/payee-check?account=GBMRWLL7FTWNQZFVWXTC3PCHHU4LJASDGWADDU4UXYCK2WF6SEJAN6TI&network=stellar%3Atestnet). The backend answered 404: the Stellar payee check is not deployed on this host yet. Only the on-ledger allowlist was checked. The journey went on with the on-ledger allowlist alone.

The machine-readable record of this run is the JSON file beside this one.
