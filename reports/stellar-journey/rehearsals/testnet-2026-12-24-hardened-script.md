# Stellar reference journey, TESTNET REHEARSAL, 2026-12-24

**TESTNET REHEARSAL. TEST MONEY ONLY. THIS RUN COUNTS FOR NOTHING IN THE SOW 3 SUCCESS METRIC, WHICH IS MAINNET ONLY.**

Written by `mcp/scripts/stellar-journey.mjs` from what the network answered. Verdict of this run: **PASS**.

- Network: Stellar Testnet (`stellar:testnet`)
- Started 2026-12-24T18:05:46.186Z, finished 2026-12-24T18:06:50.824Z
- Vault code: `554219a7c98aba903476fe2244bac0046435ac26841ef20028c506799b28b9bf` (v0.1.3), live until ledger 9012906
- Vault: [`CDU7BAMZEHOAGHDAPRXKPPURWVPC4HARSZS4JEYUN4TRHF2FDSPMJ2GG`](https://stellar.expert/explorer/testnet/contract/CDU7BAMZEHOAGHDAPRXKPPURWVPC4HARSZS4JEYUN4TRHF2FDSPMJ2GG)
- Owner: [`GCC7Q7QKV7O3NYAXT4T6US4VJF7CEIXLKLACZZRFNLQXMSQ2H67HCORU`](https://stellar.expert/explorer/testnet/account/GCC7Q7QKV7O3NYAXT4T6US4VJF7CEIXLKLACZZRFNLQXMSQ2H67HCORU)
- Agent (operator): [`GATNDDGU26NOBEGU6ORLHVFCB7HZXLAXC6TWZOMRFNJPO7URVYQNCK4A`](https://stellar.expert/explorer/testnet/account/GATNDDGU26NOBEGU6ORLHVFCB7HZXLAXC6TWZOMRFNJPO7URVYQNCK4A)
- Payee (the rail's receiving account): [`GBMRWLL7FTWNQZFVWXTC3PCHHU4LJASDGWADDU4UXYCK2WF6SEJAN6TI`](https://stellar.expert/explorer/testnet/account/GBMRWLL7FTWNQZFVWXTC3PCHHU4LJASDGWADDU4UXYCK2WF6SEJAN6TI)
- Keys: throwaway testnet keys generated for this run and funded by Friendbot; the seeds were never printed or stored
- Policy: deposit 0.05, daily cap 0.01, per payment 0.01 USDC
- Backend: https://a-identity-backend.onrender.com (commit 3c414ef)

## The journey

SUCCESS is a transaction the ledger applied. REFUSED_ON_LEDGER is a transaction the ledger included and FAILED with the contract's own typed error, which is the expected result of that step. READ is a live read with no transaction. SIMULATED is a refusal that exists only in simulation: context, never evidence.

| Step | Who | What | Result | Typed error | Transaction | Ledger | Fee (stroops) | Closed at (UTC) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | owner | the owner key: a fresh throwaway key (in the browser this is the wallet) | READ |  | no transaction |  |  |  |
| 2a | owner | the owner creates its own vault from wasm 554219a7 (v0.1.3); the owner account sources and pays the deploy | SUCCESS |  | [23f09d1a8bfd...](https://stellar.expert/explorer/testnet/tx/23f09d1a8bfd9d85bace8ac58968bc978a2e8f2061bcde24681b666b8d52b4f9) | 6422381 | 1230930 | 2026-12-24T18:06:04.000Z |
| 2b | owner | the owner sets the limits (daily cap 0.01, per payment 0.01 USDC) and turns the allowlist on | SUCCESS |  | [940ab79c940f...](https://stellar.expert/explorer/testnet/tx/940ab79c940f681d194948b595ecddde5039477fa6a12b85f6d05f4eecdedb5f) | 6422382 | 4049 | 2026-12-24T18:06:09.000Z |
| 2c | owner | the owner puts the one payee on the allowlist | SUCCESS |  | [27ce1307ecb5...](https://stellar.expert/explorer/testnet/tx/27ce1307ecb52954c18ed100bf81044edc43548557b68f1bdca17c4c28418cd6) | 6422383 | 288593 | 2026-12-24T18:06:14.000Z |
| 2d | owner | the owner deposits 0.05 USDC into the vault | SUCCESS |  | [593451411a08...](https://stellar.expert/explorer/testnet/tx/593451411a0878856608b489a079c7f52253e153d34e92b1bb1809091ae5cd97) | 6422384 | 102040 | 2026-12-24T18:06:19.000Z |
| 3 | agent | the agent checks the payee before paying: the vault's on-ledger allowlist, and the Stellar payee check | READ |  | no transaction |  |  |  |
| 4a | agent | the agent pays 0.001 USDC for one verify_agent check FROM THE VAULT, inside the limit | SUCCESS |  | [9b76e1e4bea8...](https://stellar.expert/explorer/testnet/tx/9b76e1e4bea8686e8050b5ee4899b198cd036ed3ea65aca3275992e803e10e39) | 6422385 | 11943 | 2026-12-24T18:06:24.000Z |
| 4b | agent | the agent redeems that payment on the x402 rail and is served the verify_agent check | SUCCESS |  | [9b76e1e4bea8...](https://stellar.expert/explorer/testnet/tx/9b76e1e4bea8686e8050b5ee4899b198cd036ed3ea65aca3275992e803e10e39) | 6422385 |  | 2026-12-24T18:06:24.000Z |
| 5 | agent | a payment outside the limit: 0.01 more USDC would take the day to 0.011, over the 0.01 daily cap. Submitted, and refused by the ledger | REFUSED_ON_LEDGER | DailyCapExceeded (#5) | [4b6bdd74ed0d...](https://stellar.expert/explorer/testnet/tx/4b6bdd74ed0dd8699d96e8e86647e7acfa53a66b1220f683ffec8904320a4275) | 6422386 | 7930 | 2026-12-24T18:06:29.000Z |
| 5-sim | agent | the same payment tried the plain way: refused in simulation, so no transaction exists | SIMULATED | DailyCapExceeded (#5) | no transaction |  |  |  |
| 6a | owner | the owner freezes the vault | SUCCESS |  | [689f5dee7711...](https://stellar.expert/explorer/testnet/tx/689f5dee7711638f9aab624f561c6a26f71d27794837ee8b5d297fc7578a85fe) | 6422387 | 3615 | 2026-12-24T18:06:34.000Z |
| 6b | agent | the agent's next payment (0.001 USDC, inside every limit, built before the freeze) is submitted and refused by the ledger | REFUSED_ON_LEDGER | Frozen (#1) | [81dba3ae2fea...](https://stellar.expert/explorer/testnet/tx/81dba3ae2fea9fe0554cf73930bf02f0ca47d65625ec1c715c509ecea141bf5e) | 6422388 | 7934 | 2026-12-24T18:06:39.000Z |
| 6-sim | agent | a fresh payment while frozen: refused in simulation, so no transaction exists | SIMULATED | Frozen (#1) | no transaction |  |  |  |
| 7a | owner | the owner unfreezes the vault | SUCCESS |  | [3b77a30de135...](https://stellar.expert/explorer/testnet/tx/3b77a30de1357140cd4a0bc4fbc3af9682ba16c929ae8d3e231d2af074d770e6) | 6422389 | 3615 | 2026-12-24T18:06:44.000Z |
| 7b | owner | the owner withdraws the rest, 0.049 USDC, to its own account | SUCCESS |  | [24d69537246f...](https://stellar.expert/explorer/testnet/tx/24d69537246f9f69c7326775c3611989710b2af34f2c457dcb91cdb9f46b5eb1) | 6422390 | 7130 | 2026-12-24T18:06:49.000Z |
| 7-read | anyone | the vault read back after the journey | READ |  | no transaction |  |  |  |

### How to read each link

- Step 2a, https://stellar.expert/explorer/testnet/tx/23f09d1a8bfd9d85bace8ac58968bc978a2e8f2061bcde24681b666b8d52b4f9 : SUCCESS: the vault is created by the owner account itself.
- Step 2b, https://stellar.expert/explorer/testnet/tx/940ab79c940f681d194948b595ecddde5039477fa6a12b85f6d05f4eecdedb5f : SUCCESS: limits set, allowlist on.
- Step 2c, https://stellar.expert/explorer/testnet/tx/27ce1307ecb52954c18ed100bf81044edc43548557b68f1bdca17c4c28418cd6 : SUCCESS: the payee is allowed.
- Step 2d, https://stellar.expert/explorer/testnet/tx/593451411a0878856608b489a079c7f52253e153d34e92b1bb1809091ae5cd97 : SUCCESS: the deposit.
- Step 4a, https://stellar.expert/explorer/testnet/tx/9b76e1e4bea8686e8050b5ee4899b198cd036ed3ea65aca3275992e803e10e39 : SUCCESS: 0.001 USDC leaves the vault for the payee, through the policy.
- Step 5, https://stellar.expert/explorer/testnet/tx/4b6bdd74ed0dd8699d96e8e86647e7acfa53a66b1220f683ffec8904320a4275 : FAILED is the evidence here, not a bug: the ledger included the payment and the vault refused it with DailyCapExceeded. No USDC moved.
- Step 6a, https://stellar.expert/explorer/testnet/tx/689f5dee7711638f9aab624f561c6a26f71d27794837ee8b5d297fc7578a85fe : SUCCESS: the freeze.
- Step 6b, https://stellar.expert/explorer/testnet/tx/81dba3ae2fea9fe0554cf73930bf02f0ca47d65625ec1c715c509ecea141bf5e : FAILED is the evidence here, not a bug: the vault is frozen, so the ledger refused the agent's payment with Frozen. No USDC moved.
- Step 7a, https://stellar.expert/explorer/testnet/tx/3b77a30de1357140cd4a0bc4fbc3af9682ba16c929ae8d3e231d2af074d770e6 : SUCCESS: the unfreeze.
- Step 7b, https://stellar.expert/explorer/testnet/tx/24d69537246f9f69c7326775c3611989710b2af34f2c457dcb91cdb9f46b5eb1 : SUCCESS: 0.049 USDC returns to the owner.

## Setup (not part of the journey)

| Step | Who | What | Result | Typed error | Transaction | Ledger | Fee (stroops) | Closed at (UTC) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| s1-owner | friendbot | Friendbot creates and funds the throwaway owner account | SUCCESS |  | [ea46fe2e7f91...](https://stellar.expert/explorer/testnet/tx/ea46fe2e7f9186eaea45dd76f25d793e5a671e2aac0510f200feee6e622dee67) |  |  |  |
| s1-agent | friendbot | Friendbot creates and funds the throwaway agent account | SUCCESS |  | [00f9ec5f9def...](https://stellar.expert/explorer/testnet/tx/00f9ec5f9def7bb8afcf35a60f455f374148d17d7ddeecdaa2ff016d665c4f7c) |  |  |  |
| s2 | owner | test money: the owner opens a USDC trustline and buys 0.05 test USDC on the testnet order book | SUCCESS |  | [fabef74947bc...](https://stellar.expert/explorer/testnet/tx/fabef74947bc4459f0d09858654f54202fd14660cfcab670d86d3416c0b9cbb6) | 6422380 | 200 | 2026-12-24T18:05:59.000Z |

## Found during this run

- Nothing broke.

The machine-readable record of this run is the JSON file beside this one.
