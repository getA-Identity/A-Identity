# Remediation log: internal findings on the Soroban vault and the Stellar rail

Status of every finding on **2026-12-24**, re-checked against the tree at commit
`1339c9c584fb2fd4d86406c8feb903d2005f887a`. No status below was copied from an older log
without looking: the "Checked today" column says what was looked at. Where a check could not
be made today, the row says so.

## Sources read

| Source | What it holds | Findings that concern the vault or the Stellar rail |
| --- | --- | --- |
| `audit/` (review of 2026-08-24 to 2026-08-25 on v0.1.0; `REMEDIATION_LOG.md`, `findings/A1` to `A8`, `DESIGN-DECISIONS.md`) | The contract review | 62 ids in the register, counted by row today: 0 Critical, 2 High, 7 Medium, 24 Low, 29 Informational. The report's headline says 26 Low, which would make 64; the register is the complete list and has 62 |
| `SECURITY.md` | Key layout and known limitations | 2 on the Stellar rail in the backend: F-04 and F-05 |
| `soroban/audit/` | Two scripts (`ghsa-check.mjs`, `run-negative-controls.mjs`) | No findings of its own |
| `CRITICAL-GAPS.md` | A whole-repository review of 2026-07-18. Git-ignored since `5e35f52b`, so it exists only on the maintainer's machine | 0. It predates the Soroban contract and the Stellar rail, and no line of it names Stellar or Soroban (searched 2026-12-24) |

Not covered here: the whole-repository backend reviews of October and December 2026. They
are not in the repository, and the SOW assigns their re-triage to the journey reports under
`reports/stellar-journey/`.

## The count, reconciled to the SOW's 27

The SOW 3 text says 27 internal findings were open on 2026-10-30. That is the register in
`audit/REMEDIATION_LOG.md` as it stood that day: 62 findings, 21 fixed, 14 accepted, 27 open.

| Date | Fixed | Accepted | Open | What moved |
| --- | --- | --- | --- | --- |
| 2026-10-30 | 21 | 14 | 27 | The SOW's baseline |
| 2026-11-04 | 23 | 14 | 25 | A2-06 and A3-09: the 2x bound across 00:00 UTC is now stated where an owner reads it |
| 2026-12-24, before this pass | 23 | 14 | 25 | Counted from the register's rows today: 23 + 14 + 25 = 62 |
| 2026-12-24, after this pass | 28 | 14 | 20 | A8-06, A3-10, A1-02, A7-05 and A8-09 moved to fixed, each verified below |

**The SOW item is not met by this pass.** 20 findings are still open. None is High or
Critical: 2 are Medium (A4-01, A7-01), 10 are Low and 8 are Informational. None lets an
unauthorized party move money or lets the agent exceed its policy. Section 3 groups them by
what closes each one, and names the 9 that need only a recorded decision by the maintainer.
Accepting a finding is the maintainer's act; this log proposes and does not accept.

One finding was added today (N-01), so 21 rows are open in all.

## 1. Fixed (28 of the 62, plus F-04 and F-05)

| Id | Sev | Fixed since | The file that fixes it | Checked today |
| --- | --- | --- | --- | --- |
| A1-02 | Low | 2026-12-24 (note written 2026-10-04) | `docs/chains/stellar-d3-selection.mdx` (Part 4 and criterion 4: a contract that is the direct invoker is authorized with no signature, so an owner account contract must not forward arbitrary calls); `soroban/audit/package/threat-model.md` (the `set_operator` row) | Read both. Moved from open today: the finding asked for a note where the roles are documented and a checklist line, and criterion 4 is that line for owner accounts |
| A1-06 | Info | 2026-08-24 (`3ccb10d`) | `audit/00-threat-model.md` says "View entrypoints (13)" | Read; `lib.rs` has 13 views |
| A2-01 | Low | 2026-08-25 (`0d9bd70`) | `src/storage.rs` const assertions; `src/test/durability.rs` | Tests pass today; today's mutation run has 0 missed |
| A2-02 | Low | 2026-08-25 (`0d9bd70`) | Same | Same |
| A2-04 | Medium | 2026-08-25 (`ad8d5b6`) | `mcp/scripts/stellar-vault-archival.mjs`; `.github/workflows/stellar-ops.yml` calls it with `--warn-days 45` | File and workflow step read. The script was not run today (it needs the built backend) |
| A2-06 | Info | 2026-11-04 (`0b3e4789`, `e0dbc202`) | `public/llms.txt` line 25; `docs/chains/stellar.mdx` lines 240 to 247 | Read both |
| A2-09 | Info | 2026-08-25 (`f0c730f`) | `src/test/views.rs` pins `decimals()` | Test passes today; 0 missed mutants |
| A3-01 | Low | 2026-08-25 (`f0c730f`) | `src/test/arithmetic.rs` (`paying_exactly_the_vault_balance_succeeds`, `one_unit_over_the_balance_is_refused_on_every_money_path`) | Pass today |
| A3-02 | Low | 2026-10-02 (`6d1f0043`), in source | `src/lib.rs`: `settle` calls `policy::check_amount` before `require_valid_payee` | Read; `arithmetic::a_doubly_invalid_input_names_the_same_first_reason_on_every_money_path` runs and passes today. **Still live in the mainnet vault**, which runs v0.1.0 (hash read from the ledger today) and cannot be changed |
| A3-03 to A3-06 (4 ids) | Low | 2026-08-25 (`f0c730f`) | `src/test/arithmetic.rs` | Pass today; 0 missed mutants |
| A3-07 | Info | 2026-08-24 (`3ccb10d`) | `audit/00-threat-model.md`: INV-05 is stated over `pay` alone | Read |
| A3-08 | Info | 2026-10-02 | `audit/00-threat-model.md`: INV-17 lists `MathOverflow` | Read |
| A3-09 | Info | 2026-11-04 | Same files as A2-06 | Read |
| A3-10 | Info | 2026-12-24 | `soroban/.gitignore` (tracked since `c3bfca9a`, 2026-08-27) ignores `mutants.out*/`; the current full run is archived at `soroban/audit/2026-12-24/cargo-mutants.txt` | Moved from open today. The finding said a committed `mutants.out` under-reported; `git log --all -- 'soroban/mutants.out*'` is empty, so nothing stale was ever committed, a fresh clone now ignores the directory, and the archived run is today's |
| A5-04 | Info | 2026-10-02 | `audit/00-threat-model.md`: INV-17 names `InvalidPayee` as the second rung | Read |
| A5-05 | Info | 2026-08-25 (`ad8d5b6`) | Comments in `src/error.rs` ("FOUR things"), `src/lib.rs`, `src/policy.rs` | Read |
| A7-05 | Info | 2026-12-24 | `soroban/audit/package/known-limits.md` section 3 and `threat-model.md` section 5 state that the constructor needs no consent from the addresses it names | Moved from open today. Documentation only. The doc comment on `__constructor` itself still does not say it |
| A7-08 | Info | 2026-08-24 (`3ccb10d`) | `soroban/releases/pubnet-v0.1.0.json`: `deployedAt` with `deployedAtNote` | Read |
| A8-01 | High | 2026-08-25 (`670b05f`) | `soroban/audit/ghsa-check.mjs`; `.github/workflows/soroban.yml` runs it on both lockfiles; `.github/dependabot.yml` covers `/soroban` | Files read. The GHSA script was not run today (it needs a GitHub token); `cargo audit` and `cargo deny` were, see `results.md` |
| A8-02 | Medium | 2026-08-25 (`670b05f`, then `3eb8bc4`) | `.github/workflows/soroban.yml`: `stellar contract build` and a hash gate | Read. Today's local build gives the receipted `6bb24241...` |
| A8-03 | Medium | 2026-08-25 (`52b8ed5`, `337c451`) | `.github/workflows/ci.yml`: the gitleaks step | Step read. The repository's secret-scanning setting was not re-read today |
| A8-05 | Low | 2026-08-24 (`3e656f7`) | Comment in `contracts/agent-spend-policy/Cargo.toml` | Read |
| A8-06 | Low | 2026-08-27 (`c3bfca9a`) | Root `.gitignore` no longer ignores `.gitignore` files | Moved from open today: `git ls-files` lists `soroban/.gitignore`, `trust-guard/.gitignore` and the fuzz crate's `.gitignore`. The August register had not caught up with the fix |
| A8-09 | Info | 2026-12-24 | `soroban/audit/2026-12-24/cargo-geiger.txt`: a cargo-geiger run that completed. The contract crate has 0 `unsafe` items | Moved from open today. The finding closed with "a geiger run that completes"; it ran twice today, see `results.md` section 6 |
| A8-08 | Info | 2026-08-25 (`337c451`) | `.github/workflows/soroban.yml` pins `STELLAR_CLI_VERSION` (30.0.1 today) | Read |
| F-04 (rail) | n/a | 2026-08-25 | `mcp/src/x402-stellar/settle.test.ts`, the self-broadcast section | Section read. The backend suite was not run for this package |
| F-05 (rail) | High | 2026-08-24 (`dc14389`) | `mcp/src/storage.ts` tells "empty" from "unreadable"; `mcp/src/x402-stellar/settle.ts` charges an unreadable log as `FEE_BUDGET_UNKNOWN` | Both read; 7 tests named F-05 exist in `settle.test.ts`. Not run for this package |

## 2. Accepted (14)

Each was accepted by the maintainer on the date shown, in `audit/DESIGN-DECISIONS.md` or in
the August register. Nothing was added to this list today.

| Id | Sev | Accepted | Reason | Checked today |
| --- | --- | --- | --- | --- |
| A1-01 | Medium | 2026-08-25 (D-1) | No `set_owner` is a property of the deployed contract. The mainnet owner account was made a 2-of-3 multisig | `lib.rs` has no owner setter. The account's signers were not re-read today |
| A7-02 | High | 2026-08-25 (D-1) | Same as A1-01. "Permanent" and "no timelock" cannot change without a new contract | Same |
| A2-08 | Info | 2026-08-25 | Not a defect: archival does not revoke an allowlist entry | `durability::an_archived_allowlist_entry_comes_back_still_allowed` passes |
| A4-02 | Medium | 2026-08-25 (D-5) | Circle can freeze the vault's USDC and no contract change prevents it. Small balances bound the exposure | Stated in `known-limits.md` section 8. Whether the public legal pages now state it is outside this package |
| A4-05 | Info | 2026-08-25 | Not a defect: the constructor's `decimals()` read is a liveness probe | Read |
| A5-01 | Low | 2026-09-15 (D-4) | `owner_pay` is charged to the cap and not limited by it; the published claim says so | `behaviour::owner_pay_is_counted_by_the_daily_cap_without_being_limited_by_it` passes |
| A5-03 | Low | 2026-08-25 | A compromised operator can burn the cap by paying an allowed payee. Mitigated by the allowlist | Read |
| A6-01 | Low | 2026-08-25 | The TTL bump is work a caller pays for itself; a refusal rolls it back | `availability::a_refused_payment_writes_nothing` passes |
| A6-02 | Info | 2026-08-25 | Not a defect: error codes are frozen by a test | `errors::error_discriminants_are_frozen` passes |
| A6-03 | Info | 2026-08-25 | Four `unwrap()` on instance reads, judged unreachable | Still exactly four in `storage.rs`: `get_owner`, `get_operator`, `get_token`, `get_decimals` |
| A6-04 | Info | 2026-08-25 | Not a defect: size limits are far away | Not re-measured |
| A7-04 | Info | 2026-08-25 | Not a defect: no upgrade path, by design | `lib.rs` read: no upgrade entrypoint |
| A7-06 | Info | 2026-08-25 | Not a defect: deploy front-running is structurally absent | `__constructor` is the only initializer |
| A8-10 | Info | 2026-08-25 | Scout could not analyze the crate and printed a false green | Tried again today: it now fails outright before any detector runs. See `results.md` |

## 3. Open (20 of the 62, plus N-01)

### 3a. Closed by a comment edit in the contract source (6)

The contract source was read-only for this pass, so these were not touched. Each is a wording
fix with no behaviour change. A comment edit should leave the wasm hash unchanged, and that
has to be confirmed by rebuilding before it is claimed.

| Id | Sev | What is still in the tree today | Closes with |
| --- | --- | --- | --- |
| A1-03 | Low | "unbypassable" at `src/error.rs:80`, `src/lib.rs:90`, `src/test/behaviour.rs:243` | Dropping the word at the three sites |
| A1-05 | Info | `is_allowed` at `src/lib.rs:258` has no doc comment saying that it writes a TTL extension the caller pays for | One doc-comment line. The behaviour is pinned by `durability::the_is_allowed_view_writes_a_ttl_extension_and_the_caller_pays_for_it` |
| A2-07 | Info | Duplicate of A1-05 | Closes with A1-05 |
| A2-03 | Low | The comment above `LONG_TTL_THRESHOLD` in `src/storage.rs` does not say which TTL floor wins on which network | Correcting the comment; the tests already pin the outcome |
| A2-05 | Info | `src/storage.rs:59-61` still attaches the trap-versus-clamp sentence to the constants that clamp | Moving the sentence to the day-bucket constants |
| A5-02 | Info | `src/policy.rs:105` and `src/lib.rs:133` still say the day total keeps the record of "total outflow" honest. It resets daily and does not count `withdraw` | Correcting the two sentences |

A2-07 is a duplicate of A1-05 and both ids are counted, as the August register counts them.

### 3b. Needs a recorded decision by the maintainer, nothing to build (9)

Proposed disposition for each: **accept for v0.1.x**, for the reason given. Until the
maintainer records that in `audit/DESIGN-DECISIONS.md` with a date, they are open.

| Id | Sev | The finding | Proposed reason to accept |
| --- | --- | --- | --- |
| A4-01 | Medium | The token's error numbers overlap this contract's | Renumbering is an ABI break that the backend and frontend decode tables would have to follow, and a deployed vault can never take it. Deferred past v0.1.1 on 2026-10-01. Stated in `known-limits.md` section 9 |
| A7-01 | Medium | A redeploy silently drops the allowlist | Mitigated by D-2 option A (snapshot script, runbook step, weekly drift check). Option C changes the permanent constructor. Stated in `known-limits.md` section 7 |
| A4-03 | Low | Settlement is not verified by a balance delta | A contract change. Every deployment of ours uses the Circle USDC SAC, which moves exactly the amount asked. Stated in section 9 |
| A4-04 | Low | Three payee-side failures abort untyped; a muxed destination cannot be paid | A contract change. The payee check before paying is where a missing trustline is meant to be caught. Stated in section 9 |
| A5-06 | Low | `set_policy` overwrites all three fields with no compare-and-swap | A contract change. One owner writes policy; the panel reads before it writes. Stated in section 5 |
| A5-07 | Info | The allowlist can be enabled while empty | Intended: an owner may want to stop every agent payment without freezing. Stated in section 5 |
| A5-08 | Info | A setter that changes nothing still publishes an event | A contract change with no safety effect; indexers must treat events as "set", not "changed" |
| A5-09 | Info | Exposure before a freeze lands is the remaining daily headroom, and has no bound when `daily_cap == 0` | Intended; zero means no bound is INV-16. Stated in section 5 and in the `set_frozen` row of the threat model |
| A8-04 | Low | Coverage floor, mutation run, fuzz smoke run, `cargo deny check`, the clippy security lint set and `--locked` are not CI gates | They are run by hand per release and archived (`soroban/audit/2026-12-24/`). Adding them to CI is the better answer and is a workflow change, not made in this pass |

### 3c. Needs a small piece of work outside the contract (5)

| Id | Sev | The finding | State today | Closes with |
| --- | --- | --- | --- | --- |
| A1-04 | Low | No read-back of the four roles before a new vault is funded | Stated as a rule in `known-limits.md` section 3. Not a step in the deploy script or the deploy runbook | A read-back step in `mcp/scripts/stellar-deploy-vault.mjs` or a line in the runbook |
| A1-07 | Low | Seven named test gaps | Gap 1 is still open: `set_allowed` appears in `src/test/auth.rs` only in the no-auth test (line 153), not in the wrong-signer loop | Adding it to the loop (a test edit, read-only for this pass) |
| A7-03 | Low | The redeploy runbook omitted the freeze step and was never rehearsed | Half closed: `soroban/README.md`, "Redeploy runbook", step 1 is now "Freeze the old vault". The rehearsal half is open: no end-to-end redeploy rehearsal on testnet is on record | One recorded testnet rehearsal of the whole sequence |
| A7-07 | Info | A wasm hash does not identify a deployment | Stated in `soroban/audit/package/README.md` section 2. Not stated in `docs/chains/stellar.mdx` or on the proof page, where the hash is also published | One sentence at each place the hash is published |
| A8-07 | Low | "with output committed" is claimed without naming where | Still unnamed at `soroban/releases/pubnet-v0.1.0.json:178` and `mcp/src/chains/provenance.ts:1500`. The claim is true: the output is in `audit/tool-output/` and now `soroban/audit/2026-12-24/` | Naming those two directories in the two sentences |

### 3d. New on 2026-12-24

| Id | Sev | The finding | Closes with |
| --- | --- | --- | --- |
| N-01 | Low (proposed) | No committed test asserts an event. INV-21 ("every successful state change emits exactly one event") rests on reading the source. Found while mapping invariants to tests | One test per event that reads `env.events()` after the call, or one table-driven test over the 8 state-changing entrypoints |

## 4. What this pass did not do

- It did not edit the contract, its tests, any workflow, the docs pages or the backend.
- It did not accept anything on the maintainer's behalf.
- It did not re-read the mainnet owner account's signers, the repository's security
  settings, or the public legal pages.
- It did not run the backend test suite or the GHSA advisory script.
- The older log `audit/REMEDIATION_LOG.md` was left as it is. Its header still counts 25 open;
  this file is the current count.
