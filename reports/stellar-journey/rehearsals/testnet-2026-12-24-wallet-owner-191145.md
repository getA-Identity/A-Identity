# Stellar reference journey, TESTNET REHEARSAL, owner in a browser wallet, 2026-12-24

**TESTNET REHEARSAL. TEST MONEY ONLY. THIS RUN COUNTS FOR NOTHING IN THE SOW 3 SUCCESS METRIC, WHICH IS MAINNET ONLY. WALLET OWNER MODE: the owner steps (create the vault, limits, allowlist, deposit, freeze, unfreeze, withdraw) were signed by the owner in a browser wallet and are read back from the ledger; this script signed the agent steps only.**

Written by `mcp/scripts/stellar-journey.mjs` from what the network answered. Verdict of this run: **PASS**.

> Correction, added by hand on 2026-12-24. No browser wallet was used in this rehearsal. The
> words "owner in a browser wallet" in the title, in the line above and in the "Keys" line
> below are the stock wording of the wallet owner mode of the script. Here a throwaway testnet
> key of ours signed the owner steps, from a helper outside the script, and the script signed
> the agent steps only, as it did in the mainnet run. What this rehearsal shows is the
> corrected step 6b of that mode, not a person in a wallet. Nothing else in this file was
> changed.

- Network: Stellar Testnet (`stellar:testnet`)
- Started 2026-12-24T19:11:45.596Z, finished 2026-12-24T19:12:33.182Z
- Vault code: `554219a7c98aba903476fe2244bac0046435ac26841ef20028c506799b28b9bf` (v0.1.3), live until ledger 9012906
- Vault: [`CDH2IOLNSOFFDA25RTCFMEADBJKFEZIXAGTHBZMBXZDENJ7S5HGOX2XD`](https://stellar.expert/explorer/testnet/contract/CDH2IOLNSOFFDA25RTCFMEADBJKFEZIXAGTHBZMBXZDENJ7S5HGOX2XD)
- Owner: [`GAE5B37IQABTQC762NRP373B7P4UXTDKZZVJP2XSEJ63KVP7I7UNDLIL`](https://stellar.expert/explorer/testnet/account/GAE5B37IQABTQC762NRP373B7P4UXTDKZZVJP2XSEJ63KVP7I7UNDLIL)
- Agent (operator): [`GCJ6CSIDJSOCEM7HVREZG3WU62WTOQVVD4PL7UZ43CDW7EESH7NKOETC`](https://stellar.expert/explorer/testnet/account/GCJ6CSIDJSOCEM7HVREZG3WU62WTOQVVD4PL7UZ43CDW7EESH7NKOETC)
- Payee (the rail's receiving account): [`GBMRWLL7FTWNQZFVWXTC3PCHHU4LJASDGWADDU4UXYCK2WF6SEJAN6TI`](https://stellar.expert/explorer/testnet/account/GBMRWLL7FTWNQZFVWXTC3PCHHU4LJASDGWADDU4UXYCK2WF6SEJAN6TI)
- Keys: only the agent key was read from the environment (STELLAR_JOURNEY_TESTNET_AGENT_SECRET); the owner signs in a browser wallet and this script never holds an owner key
- Policy, read from the vault on the ledger: daily cap 0.01, per payment 0.01 USDC, allowlist on; at the start the vault held 0.05 and had spent 0 USDC that UTC day
- Backend: https://a-identity-backend.onrender.com (commit 7591830)

## The journey

SUCCESS is a transaction the ledger applied. REFUSED_ON_LEDGER is a transaction the ledger included and FAILED with the contract's own typed error, which is the expected result of that step. READ is a live read with no transaction. SIMULATED is a refusal that exists only in simulation: context, never evidence.

Wallet owner mode: the rows whose actor is the owner (2a to 2d, 6a, 7a, 7b) were signed by the owner in a browser wallet, not by this script. The script found them on the ledger afterwards, in the owner account's transactions on Horizon, and decoded each from its envelope. NOT_FOUND means the script could not find that transaction, and NOT_RUN means a step the script did not reach; neither carries a hash.

| Step | Who | What | Result | Typed error | Transaction | Ledger | Fee (stroops) | Closed at (UTC) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | owner | the owner account, read from the vault on the ledger; the owner signs in a browser wallet and this script holds no owner key | READ |  | no transaction |  |  |  |
| 2a | owner | the owner created its own vault in a browser wallet, from wasm 554219a7 (v0.1.3); the owner account sourced the deploy | SUCCESS |  | [102f8a10ea9a...](https://stellar.expert/explorer/testnet/tx/102f8a10ea9adbd8c500f33a9005f0e94b8274b9d533611c35efa6408030fa1d) | 6423166 | 1230930 | 2026-12-24T19:11:29Z |
| 2b | owner | the owner set the limits (daily cap 0.01, per payment 0.01 USDC) with the allowlist on | SUCCESS |  | [db19d3a41ebb...](https://stellar.expert/explorer/testnet/tx/db19d3a41ebb1d5b821090b01e2314ffd2623d1498903ac6cf01cc0dcbbf0802) | 6423167 | 4049 | 2026-12-24T19:11:34Z |
| 2c | owner | the owner put the one payee on the allowlist | SUCCESS |  | [fd444e5d3fdc...](https://stellar.expert/explorer/testnet/tx/fd444e5d3fdc93612bbb2adad945e936acb5dad10589d381b6d100fe8827d8b0) | 6423168 | 288593 | 2026-12-24T19:11:39Z |
| 2d | owner | the owner deposited 0.05 USDC into the vault | SUCCESS |  | [57b04baf6ad7...](https://stellar.expert/explorer/testnet/tx/57b04baf6ad7f6172456e7b1538aed627a25a68f0c22c0899dc657a4b60228bb) | 6423169 | 102040 | 2026-12-24T19:11:44Z |
| 3 | agent | the agent checks the payee before paying: the vault's on-ledger allowlist, and the Stellar payee check | READ |  | no transaction |  |  |  |
| 4a | agent | the agent pays 0.001 USDC for one verify_agent check FROM THE VAULT, inside the limit | SUCCESS |  | [f6c7d0f74744...](https://stellar.expert/explorer/testnet/tx/f6c7d0f74744ccc6b220ea48e10255eaf2305e1b4ba3b267bd5dee5b100e14b0) | 6423171 | 11943 | 2026-12-24T19:11:54.000Z |
| 4b | agent | the agent redeems that payment on the x402 rail and is served the verify_agent check | SUCCESS |  | [f6c7d0f74744...](https://stellar.expert/explorer/testnet/tx/f6c7d0f74744ccc6b220ea48e10255eaf2305e1b4ba3b267bd5dee5b100e14b0) | 6423171 |  | 2026-12-24T19:11:54.000Z |
| 5 | agent | a payment outside the limit: 0.01 more USDC would take the day to 0.011, over the 0.01 daily cap. Submitted, and refused by the ledger | REFUSED_ON_LEDGER | DailyCapExceeded (#5) | [7e18275dcb8f...](https://stellar.expert/explorer/testnet/tx/7e18275dcb8fef0492530e643efc517d236962270823832cfc2d7ff3e61516d2) | 6423172 | 7930 | 2026-12-24T19:11:59.000Z |
| 5-sim | agent | the same payment tried the plain way: refused in simulation, so no transaction exists | SIMULATED | DailyCapExceeded (#5) | no transaction |  |  |  |
| 6a | owner | the owner froze the vault in the wallet | SUCCESS |  | [291a73ad334a...](https://stellar.expert/explorer/testnet/tx/291a73ad334a57727133904d7ebcffb0454929784346be398be06924c5ffc9a7) | 6423174 | 3615 | 2026-12-24T19:12:09Z |
| 6b | agent | the agent's next payment (0.001 USDC, inside every limit, built before the freeze) is submitted and refused by the ledger | REFUSED_ON_LEDGER | Frozen (#1) | [cfa55384ad2b...](https://stellar.expert/explorer/testnet/tx/cfa55384ad2bdbb6bc17399f295f725a346253baf4c1c49b5045c1653d099277) | 6423175 | 7934 | 2026-12-24T19:12:14.000Z |
| 6-sim | agent | a fresh payment while frozen: refused in simulation, so no transaction exists | SIMULATED | Frozen (#1) | no transaction |  |  |  |
| 7a | owner | the owner unfroze the vault in the wallet | SUCCESS |  | [ad5c7ad5de66...](https://stellar.expert/explorer/testnet/tx/ad5c7ad5de66c6c23f7eb45e4a8f7a1ae0dd4dbd49deaedabd82fd14945588ee) | 6423177 | 3615 | 2026-12-24T19:12:24Z |
| 7b | owner | the owner withdrew 0.049 USDC to its own account | SUCCESS |  | [eb1aaac181e8...](https://stellar.expert/explorer/testnet/tx/eb1aaac181e8fa48149f2798d9c752723d3320c1df2fcbad538fae63af8e5977) | 6423178 | 7130 | 2026-12-24T19:12:29Z |
| 7-read | anyone | the vault read back after the journey | READ |  | no transaction |  |  |  |

### How to read each link

- Step 2a, https://stellar.expert/explorer/testnet/tx/102f8a10ea9adbd8c500f33a9005f0e94b8274b9d533611c35efa6408030fa1d : SUCCESS: the vault was created by the owner account itself, signed in the wallet.
- Step 2b, https://stellar.expert/explorer/testnet/tx/db19d3a41ebb1d5b821090b01e2314ffd2623d1498903ac6cf01cc0dcbbf0802 : SUCCESS: limits set in the wallet.
- Step 2c, https://stellar.expert/explorer/testnet/tx/fd444e5d3fdc93612bbb2adad945e936acb5dad10589d381b6d100fe8827d8b0 : SUCCESS: the payee was allowed in the wallet.
- Step 2d, https://stellar.expert/explorer/testnet/tx/57b04baf6ad7f6172456e7b1538aed627a25a68f0c22c0899dc657a4b60228bb : SUCCESS: the deposit, signed in the wallet.
- Step 4a, https://stellar.expert/explorer/testnet/tx/f6c7d0f74744ccc6b220ea48e10255eaf2305e1b4ba3b267bd5dee5b100e14b0 : SUCCESS: 0.001 USDC leaves the vault for the payee, through the policy.
- Step 5, https://stellar.expert/explorer/testnet/tx/7e18275dcb8fef0492530e643efc517d236962270823832cfc2d7ff3e61516d2 : FAILED is the evidence here, not a bug: the ledger included the payment and the vault refused it with DailyCapExceeded. No USDC moved.
- Step 6a, https://stellar.expert/explorer/testnet/tx/291a73ad334a57727133904d7ebcffb0454929784346be398be06924c5ffc9a7 : SUCCESS: the freeze, signed in the wallet.
- Step 6b, https://stellar.expert/explorer/testnet/tx/cfa55384ad2bdbb6bc17399f295f725a346253baf4c1c49b5045c1653d099277 : FAILED is the evidence here, not a bug: the vault is frozen, so the ledger refused the agent's payment with Frozen. No USDC moved.
- Step 7a, https://stellar.expert/explorer/testnet/tx/ad5c7ad5de66c6c23f7eb45e4a8f7a1ae0dd4dbd49deaedabd82fd14945588ee : SUCCESS: the unfreeze, signed in the wallet.
- Step 7b, https://stellar.expert/explorer/testnet/tx/eb1aaac181e8fa48149f2798d9c752723d3320c1df2fcbad538fae63af8e5977 : SUCCESS: 0.049 USDC left the vault, signed in the wallet.

## Found during this run

- Nothing broke.

The machine-readable record of this run is the JSON file beside this one.
