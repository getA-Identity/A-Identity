# Broken list: the product against the Stellar reference journey

Review date: 2026-12-24. Code reviewed: `main` at `1339c9c5`. Live reads: https://a-identity.xyz
and https://a-identity-backend.onrender.com (`GET /health` answered commit `1339c9c`), plus
Horizon, all read-only. No transaction was sent for this review.

This list holds everything the review found broken, confusing or unused for the reference
journey, and nothing found is left out. A row without a fix stays in as `open`.

How to read a row:

- **Severity for the journey.** `blocks`: a journey step cannot be done on Stellar mainnet.
  `degrades`: the step can be done, but with a weaker result or weaker evidence. `confusing`:
  a visitor or a reviewer is likely to read it wrong. `unused`: it exists and no journey step
  uses it. `other network`: found during the review, concerns another network only, logged
  here and not billed to this sprint.
- **Status.** `fixed` and `removed`: the link opens on `main` and shows it. `in progress`: the
  work is on a branch on 2026-12-24 and the link is where it lands; the link does not open on
  `main` at `1339c9c5`. The row is flipped to `fixed` only after the merge and a check of the
  result. `open`: no fix yet.

Links to files use `main`. The journey steps are numbered as in
[the cycle report](./2026-12-24-cycle-1.md).

## 1. Items that block or degrade a journey step

| Id | Where | What is wrong, in plain words | Severity | Fix or removal | Status |
| --- | --- | --- | --- | --- | --- |
| B-01 | `/app/vault/stellar` | On mainnet the vault page is view-only. Its controls are never shown for a mainnet vault, whoever is connected. An owner's wallet cannot create a vault, freeze it or withdraw from it on mainnet. | blocks steps 1, 2, 6, 7 (wallet path) | [src/routes/app/StellarVault.tsx](https://github.com/getA-Identity/A-Identity/blob/main/src/routes/app/StellarVault.tsx) | in progress |
| B-02 | `/stellar`, `GET /api/stellar/passkey/status?network=stellar:pubnet` | The mainnet passkey path sends nothing. Read live on 2026-12-24: `readiness.relay` false, `readiness.operator` false, and every step that needs them answers "prepared". On testnet the same endpoint reports every step ready. | blocks steps 1, 2, 6 (passkey path) | [docs/chains/stellar-operations.mdx](https://github.com/getA-Identity/A-Identity/blob/main/docs/chains/stellar-operations.mdx); the two keys are set in the hosting dashboard by a founder | in progress |
| B-03 | Stellar mainnet, vault code | A new vault has no current code to run on mainnet. Mainnet holds only contract v0.1.0 (wasm `155eb31c...`). The current build (wasm `6bb24241...`, receipt `soroban/releases/stellar-testnet-v0.1.2-2026-12-11.json`) is on testnet only, and no build is traced to a tagged public workflow run. | blocks step 2 | [.github/workflows/soroban-release.yml](https://github.com/getA-Identity/A-Identity/blob/main/.github/workflows/soroban-release.yml) for the traced build. The mainnet upload itself needs an owner's signature and is not part of the 2026-12-24 work. | in progress (workflow); open (mainnet upload) |
| B-04 | `GET /api/stellar/payee-check`, `/check` | There is no payee check for a Stellar account. The endpoint answered 404 on the live backend on 2026-12-24, and `/check` reads EVM targets only. In cycle 1 the journey checks the payee through the vault's on-ledger allowlist (`GET /api/stellar/vault/is-allowed`), which works. | degrades step 3 (blocks it for cycle 2) | [stellar-paywall/](https://github.com/getA-Identity/A-Identity/tree/main/stellar-paywall) and [docs/chains/stellar-paywall.mdx](https://github.com/getA-Identity/A-Identity/blob/main/docs/chains/stellar-paywall.mdx) | in progress |
| B-05 | `GET /api/x402/stellar/tools/risk_check` (unpaid, 402) | The payment challenge lists testnet first and mainnet second, and its `extra` block carries no fee-sponsorship field. The SOW names both as reasons a stock `@x402/stellar` client most likely cannot pay us. Not run end to end in this review; our own buyer script (`mcp/scripts/x402-stellar-buyer.mjs`) is the only client known to pay. | degrades step 4 | [mcp/src/x402-stellar/rail.ts](https://github.com/getA-Identity/A-Identity/blob/main/mcp/src/x402-stellar/rail.ts) | open |
| B-06 | repository | No scripted run of the journey exists on `main`: `mcp/scripts/stellar-journey.mjs` is missing. | degrades every step (no repeatable run) | [mcp/scripts/stellar-journey.mjs](https://github.com/getA-Identity/A-Identity/blob/main/mcp/scripts/stellar-journey.mjs) | in progress |
| B-07 | Stellar mainnet, step 5 | The refusal of an over-limit payment exists on mainnet only as a simulation (30.10.2026, `AboveAutoApprove`). A simulation has no hash, so it does not count. On testnet the refusal has a hash since SOW 1. | blocks step 5 until it is submitted on mainnet | [mcp/scripts/stellar-journey.mjs](https://github.com/getA-Identity/A-Identity/blob/main/mcp/scripts/stellar-journey.mjs) submits it; the mainnet run needs an owner's signature | open |
| B-08 | `/proof/stellar`, `GET /api/x402/stellar/proof` | Two testnet purchases made on 2026-12-24 (15:25 and 15:26 UTC, both paid from contract addresses, `broadcaster: buyer`) are counted as external: `externalSettlements: 2`. They arrived inside the window of our own rehearsal of that day. If they are our rehearsal vaults, the external count is wrong, because the internal payer list holds accounts and not the vaults those accounts own. Ownership of the two payers was not established in this review. | degrades step 7 (what `/proof/stellar` says about who paid) | [mcp/src/x402-stellar/](https://github.com/getA-Identity/A-Identity/tree/main/mcp/src/x402-stellar) | open |
| B-09 | `/proof/stellar`, `GET /api/proof/stellar` | The three mainnet rent extensions of December 2026 are not in the ledger behind `/proof/stellar` (none of the three hashes is in the answer). The three mainnet sales are split over two sources: the ledger names one (`f213371c...`), the receipts log names the other two, and the log's mainnet count reads 2 where our own text says 3. | confusing (step 7: "every step visible on /proof/stellar") | [mcp/src/chains/provenance.ts](https://github.com/getA-Identity/A-Identity/blob/main/mcp/src/chains/provenance.ts) | open |

## 2. Items around the journey (launch readiness and the seller side)

| Id | Where | What is wrong, in plain words | Severity | Fix or removal | Status |
| --- | --- | --- | --- | --- | --- |
| B-10 | repository, npm | A seller cannot install our paywall. The x402 code sells only our own checks; there is no package. | blocks the seller side (SOW D2), not a journey step | [stellar-paywall/](https://github.com/getA-Identity/A-Identity/tree/main/stellar-paywall) (`@a-identity/stellar-paywall` 0.1.0, tag `stellar-paywall-v0.1.0`); publishing to npm needs a founder's one-time code | in progress |
| B-11 | `/stellar/readiness` | There is no Mainnet Readiness Checklist page. The address shows the site's "not found" page. | confusing (no single place lists what is ready) | `/stellar/readiness` on the site | in progress |
| B-12 | `/terms`, `/tr/terms`, `/tr/privacy` | There is no terms page. `/terms` redirects to the terms half of `/privacy`, a short page that does not carry the risk disclosure (unaudited contract, the owner is permanent, Circle can freeze USDC). There is no Turkish version. | confusing, and needed before a customer's money | `/terms`, `/tr/privacy`, `/tr/terms` on the site; [docs/chains/stellar-regulatory-position.mdx](https://github.com/getA-Identity/A-Identity/blob/main/docs/chains/stellar-regulatory-position.mdx) | in progress |
| B-13 | `.github/workflows/` | Nothing alerts on a freeze, a withdrawal, a policy change or a low fee-payer balance. The only Stellar job is the weekly `stellar-ops.yml` (rent countdown, key roles, allowlist drift). | degrades step 6 (a freeze nobody is told about) | [.github/workflows/stellar-alerts.yml](https://github.com/getA-Identity/A-Identity/blob/main/.github/workflows/stellar-alerts.yml) | in progress |
| B-14 | `/status` | There is no public status view. The address shows the "not found" page. | confusing | `/status` on the site | in progress |
| B-15 | `render.yaml` | The file still says `plan: free` for the backend. The paid plan (since 2026-12-15) exists only in the hosting dashboard, so the public repository cannot show that the service no longer sleeps. Live read: `startedAt` 2026-12-23T18:09:48Z, up for about 21 hours at the read. | confusing | [render.yaml](https://github.com/getA-Identity/A-Identity/blob/main/render.yaml) | open |
| B-16 | Stellar mainnet accounts | `home_domain` is not set on the owner account (`GARC7OFB...`), the operator (`GDLAJM25...`) or the fee payer (`GAFVDEN6...`). Read from Horizon on 2026-12-24. A payee check that reads `home_domain` would warn about our own receiving account. | degrades step 3 for our own payee | Three `SetOptions` transactions; the owner account needs 2 of 3 signatures | open |
| B-17 | keys | The three signers of the mainnet owner account are in one keystore (SECURITY.md, "Stellar operational posture"; audit decision D-1, residual). There is no custody record and no runbook for an incident or a key rotation. | degrades step 6 and 7 on mainnet (who can sign) | [docs/chains/stellar-custody.mdx](https://github.com/getA-Identity/A-Identity/blob/main/docs/chains/stellar-custody.mdx), [docs/chains/stellar-runbooks.mdx](https://github.com/getA-Identity/A-Identity/blob/main/docs/chains/stellar-runbooks.mdx) | in progress (the documents); open (moving a signer off the machine) |
| B-18 | `GET /api/stellar/passkey/status?network=stellar:pubnet` | The mainnet passkey path names account code `1b5f4534...`. The SOW names OpenZeppelin's v0.8.0 account code (`c514d35e...`) as the target. The two were not compared in this review. | degrades step 1 (passkey path) | [docs/chains/stellar-operations.mdx](https://github.com/getA-Identity/A-Identity/blob/main/docs/chains/stellar-operations.mdx) | open |
| B-19 | `soroban/audit/` | There is no package an outside auditor can start from. `audit/` holds the internal review; `soroban/audit/` holds two scripts. | none for the journey; needed for the one open readiness item | [soroban/audit/package/](https://github.com/getA-Identity/A-Identity/tree/main/soroban/audit/package) | in progress |
| B-20 | `trust-guard` | The buyer package has no Stellar payment path. | degrades step 4 for a buyer who uses the package | `@a-identity/trust-guard/stellar`, version 0.6.0, in [trust-guard/](https://github.com/getA-Identity/A-Identity/tree/main/trust-guard) | in progress |

## 3. Confusing or unused for the journey

| Id | Where | What is wrong, in plain words | Severity | Fix or removal | Status |
| --- | --- | --- | --- | --- | --- |
| B-21 | top menu, footer (`src/lib/brand.ts`) | No menu or footer entry leads to the Stellar journey. `/stellar`, `/app/vault/stellar` and `/proof/stellar` are reached only through `/proof`, the roadmap and the proof section of the home page. | confusing | [src/lib/brand.ts](https://github.com/getA-Identity/A-Identity/blob/main/src/lib/brand.ts) | open |
| B-22 | `/check` | The front door to the checks runs on Arbitrum One and takes EVM targets. A visitor on the Stellar journey who opens "Check" cannot check a Stellar account there. | confusing | Follows B-04 | open |
| B-23 | prices | The price of one check is stated in more than one way. Read live on 2026-12-24 for `risk_check`: 0.005 USDC on the Stellar rail and through Circle Gateway; 0.025 and 0.035 on our EIP-3009 rail (the base price plus a settlement fee); 5 USDC on Algorand (its own list, a thousand times the base list, set on 2026-09-26). On the site, USDC prices are typed as text in 20 source files under `src/`, and in 6 pages under `docs/`. No file generates the prices the site shows. | confusing | One generated price source (SOW D2) | open |
| B-24 | remote MCP server (`mcp/src/server.ts`) | 23 tools (21 on 30.10.2026; `verify_then_pay` and `verify_then_pay_receipt` were added, none removed). None reads a Stellar vault or checks a Stellar payee. An agent that uses only the remote MCP server cannot do steps 3 to 5; those run over HTTP. | unused for the journey | [mcp/src/server.ts](https://github.com/getA-Identity/A-Identity/blob/main/mcp/src/server.ts) | open |
| B-25 | `src/App.tsx` | The site declares 55 route paths, against 43 on 30.10.2026. 12 of the 55 are redirects (1 on 30.10.2026); 43 render a page (42 then). The narrowing of December happened in the menus and in removed code, not in the count of addresses. After the fixes of this cycle the count is 59: 11 redirects and 48 pages, because five pages this SOW asks for arrived (`/stellar/readiness`, `/status`, `/terms`, `/tr/privacy`, `/tr/terms`). | confusing (the count went up while the product was cut) | [src/App.tsx](https://github.com/getA-Identity/A-Identity/blob/main/src/App.tsx) | open |
| B-26 | `/app` and its nine pages behind the sign-in | Dashboard, checks, agent id, wallet, settlements, permissions, marketplace, agent profile, earnings and profile. None is a step of the Stellar journey, which needs no account. | unused for the journey | Fold or hide where another program names the page; a founders' decision | open |
| B-27 | `/app/vault/near` | The page is still routed. NEAR left the product on 2026-12-23 ([3d1be9bf](https://github.com/getA-Identity/A-Identity/commit/3d1be9bf)); the page is static text that points at the tag `hackathon-submission`. | unused; other network | [src/routes/app/NearVault.tsx](https://github.com/getA-Identity/A-Identity/blob/main/src/routes/app/NearVault.tsx) | open |
| B-28 | `/arc`, `/celo-proof`, `/celo-payment`, `/app/vault/arc`, `/check/robinhood`, `/check/arbitrum`, `/check/celo`, `/check/algorand` | Pages of other networks. Each works for its own network; none is a step of the Stellar journey. | other network | Not billed to this sprint | open |
| B-29 | `audit/` | Two published counts of open findings disagree: the register in `REMEDIATION_LOG.md` counts 25 open of 62 on 2026-08-25 and records six ids leaving the open set since then, and `AUDIT_REPORT.md` states 27 open as of 2026-10-01. | confusing | [audit/REMEDIATION_LOG.md](https://github.com/getA-Identity/A-Identity/blob/main/audit/REMEDIATION_LOG.md), [audit/AUDIT_REPORT.md](https://github.com/getA-Identity/A-Identity/blob/main/audit/AUDIT_REPORT.md) | open |

## 4. Found broken on 30.10.2026 and since fixed or removed

| Id | Where | What was wrong | Fix or removal | Status |
| --- | --- | --- | --- | --- |
| F-01 | Stellar mainnet vault | The vault's ledger rent would have lapsed around 25.12.2026. | Vault instance: [07b771c8...](https://stellar.expert/explorer/public/tx/07b771c8dfec476db581dc811402fdcbc3138029f79511993427829fece4a512) (2026-12-17, a successful rent extension, live to ledger 69144633). Contract code: [5c9368e1...](https://stellar.expert/explorer/public/tx/5c9368e1bf5cb9e590a21eb02b94d06cdf8061ee9f515f9629296d0a49c11bf7) (2026-12-20, a successful rent extension). `GET /api/stellar/vaults` read on 2026-12-24: live until ledger 69144633, about 172 days. The vault's USDC balance entry: [da60a153...](https://stellar.expert/explorer/public/tx/da60a153db9beaf4a8dd0a9124f8c8291a45c73008e7ce19135432445864fc30) (2026-12-23, a successful rent extension in ledger 66141318, read from Horizon on 2026-12-24). | fixed (three hashes) |
| F-02 | backend | The Stellar reads broke when the network moved to protocol 30. | [8cc03c8e](https://github.com/getA-Identity/A-Identity/commit/8cc03c8e) and [c796c817](https://github.com/getA-Identity/A-Identity/commit/c796c817) (2026-11-28) | fixed |
| F-03 | backend, Stellar signing | Signing checks were loose, request input was not bounded and the server had no graceful shutdown. | [b0b25856](https://github.com/getA-Identity/A-Identity/commit/b0b25856) (2026-12-14) | fixed |
| F-04 | `/mascot`, `/motion`, seven landing sections, 26 images | Unlinked design pages and sections nothing rendered. | [8097adbf](https://github.com/getA-Identity/A-Identity/commit/8097adbf) (2026-12-11) | removed |
| F-05 | home page | The first screen spoke only to developers. | [8d64c26a](https://github.com/getA-Identity/A-Identity/commit/8d64c26a) (2026-12-15) | fixed |
| F-06 | `/pricing`, `/company`, `/terms`, `/privacy` | Four addresses people type by hand were dead ends. | [c73a95d7](https://github.com/getA-Identity/A-Identity/commit/c73a95d7) (2026-12-20). `/terms` is still a redirect, see B-12. | fixed |
| F-07 | NEAR, X Layer, Avalanche; the OKX payment layer; the house worker; the airdrop module; the trading, card, venue, treasury and swap panels; the folders `near/`, `sdk/`, `agents/`, `tools/` | Parts no customer used. | [3d1be9bf](https://github.com/getA-Identity/A-Identity/commit/3d1be9bf) (2026-12-23; old page addresses redirect) | removed |
| F-08 | marketplace | Our own worker agent was still on sale after its program was removed, so a new hire would have locked an escrow nobody works on. | [0b192672](https://github.com/getA-Identity/A-Identity/commit/0b192672) (2026-12-23) | fixed |

## 5. Older findings, read again against the journey

Sources: [SECURITY.md](https://github.com/getA-Identity/A-Identity/blob/main/SECURITY.md),
[audit/](https://github.com/getA-Identity/A-Identity/tree/main/audit) (the internal review of
the Soroban contract, 2026-08-24 and 25: 0 critical, 2 high, 7 medium, 26 low, 29
informational) and [soroban/audit/](https://github.com/getA-Identity/A-Identity/tree/main/soroban/audit).

Two sources could not be read from the public repository. `CRITICAL-GAPS.md` left the
repository on 2026-07-11 and is not on `main`. The whole-repository review of 20.10.2026
that the SOW names (2 high, 23 medium) is not published either, so its findings are not
re-read here; that stays open as O-10.

Result: no older public finding stops a journey step by itself. Two change how the run
must be done, and two change what must be published before a customer's money is in a
vault.

| Id | Finding | Severity then, status then | Against the journey | Now |
| --- | --- | --- | --- | --- |
| O-01 | A7-01: a new deploy does not carry the old vault's allowlist | medium, open (mitigated by a runbook step) | Step 2 creates a new vault and step 3 relies on its allowlist in cycle 1. The run must set the allowlist and read it back before any money goes in. Blocks step 3 if skipped. | open; the scripted run must do the read-back (B-06) |
| O-02 | A4-01: the token's error codes collide with the vault's | medium, open (needs a new contract version) | Step 5: a failed transaction's error number alone does not prove the vault refused. The report must show that the error comes from the vault contract. Does not block; weakens the evidence if ignored. | open |
| O-03 | A7-02, A1-01: the owner is permanent and cannot be changed | high, accepted | A customer who loses the owner wallet or passkey loses control of the vault for good. Does not block the run. Must be said before a deposit. | in progress with the terms page (B-12) |
| O-04 | A4-02: Circle can freeze the vault's USDC | medium, accepted; publishing the disclosure was declined on 2026-08-25 (decision D-5) | The SOW now requires this disclosure. D-5 has to be reversed in public copy. Does not block the run. | in progress with the terms page (B-12) |
| O-05 | A3-02: the first refusal reason differs by path in v0.1.0 | low, fixed in source since v0.1.1 | The journey's refusal (a valid payee, an amount over the limit) is not affected. It is one more reason a new vault must run current code. | follows B-03 |
| O-06 | A1-04: the constructor binds four roles for good, with no read-back step | low, open | Step 2: the wallet path must show the owner what was bound before funding. | open |
| O-07 | A4-04: three payee-side failures give untyped errors (for example a payee with no USDC trustline) | low, open | Step 4 pays our own receiving account, which holds a trustline, so the run is not affected. A payee check (B-04) is what catches it for other payees. | open |
| O-08 | A7-03: the recovery runbook leaves out the freeze step and was never rehearsed | low, open | Step 6 is the freeze. A runbook that freezes first is part of the 2026-12-24 work. | in progress (B-17) |
| O-09 | SECURITY.md: no external audit, on any chain | stated limit | Does not block the run. It is the one item the readiness checklist leaves open, with its plan. | open by design |
| O-10 | The whole-repository review of 20.10.2026 (2 high, 23 medium) | not public | Cannot be re-read from public sources. | open |

Read and found not to touch a journey step: A5-01 and A5-03 (accepted), A5-06 (`set_policy`
overwrites the whole policy; the journey sets it once), the rate-limit note in SECURITY.md
(per process), and the unconfirmed items in `audit/UNCONFIRMED.md` (restoring an archived
entry was never shown on a live network; the December rent extensions keep that case away
from the journey).
