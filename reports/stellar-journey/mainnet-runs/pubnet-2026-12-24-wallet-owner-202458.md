# Stellar reference journey, MAINNET RUN, owner in a browser wallet, 2026-12-24

**MAINNET (PUBNET) RUN. REAL USDC AND XLM MOVED, AT DUST AMOUNTS. WALLET OWNER MODE: the owner steps (create the vault, limits, allowlist, deposit, freeze, unfreeze, withdraw) were signed by the owner in a browser wallet and are read back from the ledger; this script signed the agent steps only.**

Written by `mcp/scripts/stellar-journey.mjs` from what the network answered. Verdict of this run: **FAIL**.

> Correction, added by hand on 2026-12-24. The bold heading above is the fixed heading the
> script writes for every mainnet report in wallet owner mode, and it is not true of this
> start. The script stopped about one second after it started, before submitting anything:
> no USDC and no XLM moved, no owner step was read back from the ledger, and the step table
> below is empty. This is a second start of the script, not a second run of the journey.
> Nothing else in this file was changed.

- Network: Stellar (`stellar:pubnet`)
- Started 2026-12-24T20:24:58.596Z, finished 2026-12-24T20:24:59.682Z
- Vault code: `554219a7c98aba903476fe2244bac0046435ac26841ef20028c506799b28b9bf` (v0.1.3), live until ledger 68241789
- Vault: [`CCDUKAAC7UEBVW7YH6IUBFKBPAVKRHQAUADHKSJQNNDSJ655LLKKTIIQ`](https://stellar.expert/explorer/public/contract/CCDUKAAC7UEBVW7YH6IUBFKBPAVKRHQAUADHKSJQNNDSJ655LLKKTIIQ)
- Owner: [`GCX3NHMIXQPY2NEWS2HQB2I6CIEWDIEM65LZJ4OOYHRPLKAKGXWVGLAW`](https://stellar.expert/explorer/public/account/GCX3NHMIXQPY2NEWS2HQB2I6CIEWDIEM65LZJ4OOYHRPLKAKGXWVGLAW)
- Agent (operator): [`GDLAJM25YQRTIZOVZPVEM2GJ6L2I4OTZGY3HAWX3HGMPV7SM3QZONO4S`](https://stellar.expert/explorer/public/account/GDLAJM25YQRTIZOVZPVEM2GJ6L2I4OTZGY3HAWX3HGMPV7SM3QZONO4S)
- Payee (the rail's receiving account): [`GARC7OFBBQCZJ5N3LCI7HTTYJ2MMPDAFDNGIHSQMZ7EPJ5EAWQJ5R6I5`](https://stellar.expert/explorer/public/account/GARC7OFBBQCZJ5N3LCI7HTTYJ2MMPDAFDNGIHSQMZ7EPJ5EAWQJ5R6I5)
- Keys: only the agent key was read from the environment (STELLAR_JOURNEY_PUBNET_AGENT_SECRET); the owner signs in a browser wallet and this script never holds an owner key
- Policy, read from the vault on the ledger: daily cap 0.01, per payment 0.01 USDC, allowlist on; at the start the vault held 0.049 and had spent 0.001 USDC that UTC day
- Backend: https://a-identity-backend.onrender.com (commit 896de67)

## The journey

SUCCESS is a transaction the ledger applied. REFUSED_ON_LEDGER is a transaction the ledger included and FAILED with the contract's own typed error, which is the expected result of that step. READ is a live read with no transaction. SIMULATED is a refusal that exists only in simulation: context, never evidence.

Wallet owner mode: the rows whose actor is the owner (2a to 2d, 6a, 7a, 7b) were signed by the owner in a browser wallet, not by this script. The script found them on the ledger afterwards, in the owner account's transactions on Horizon, and decoded each from its envelope. NOT_FOUND means the script could not find that transaction, and NOT_RUN means a step the script did not reach; neither carries a hash.

| Step | Who | What | Result | Typed error | Transaction | Ledger | Fee (stroops) | Closed at (UTC) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |

## Found during this run

- The run stopped: The vault is frozen: unfreeze it in the wallet, then run again. A payment at the per-payment limit (0.01 USDC) no longer fits the daily cap of 0.01 after the 0.001 spent this UTC day, so the refused payment of step 5 could not be built: in the wallet, set the per-payment limit to 0.009 or raise the daily cap. Nothing was submitted.

The machine-readable record of this run is the JSON file beside this one.
