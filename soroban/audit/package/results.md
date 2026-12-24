# Assurance results

Two sets of numbers, kept apart on purpose:

- **2026-12-24, the current source.** Crate `agent-spend-policy` 0.1.1 on `soroban-sdk`
  30.0.0, commit `1339c9c584fb2fd4d86406c8feb903d2005f887a`, rustc 1.96.0, macOS arm64. Raw
  output: `soroban/audit/2026-12-24/`. Local paths in that output were shortened to `<repo>`,
  `<scratch>` and `~`; nothing else was edited.
- **2026-08-25, the internal review.** Crate 0.1.0 on `soroban-sdk` 27.0.6. Raw output:
  `audit/tool-output/`. Those numbers describe the build that runs on mainnet.

Before today, the only checks run on the SDK 30 build were the unit tests, the six negative
controls, fmt, clippy and the advisory checks (noted in
`soroban/releases/stellar-testnet-v0.1.2-2026-12-11.json`). Coverage, mutation testing and
fuzzing had not been re-run since August.

None of this is an audit.

## 1. Summary

| Check | 2026-12-24, crate 0.1.1 on SDK 30.0.0 | 2026-08-25, crate 0.1.0 on SDK 27.0.6 |
| --- | --- | --- |
| Unit tests | 107 passed, 0 failed, 1 ignored | 106 passed, 2 ignored |
| Line coverage | 99.70% (337 lines, 1 missed) | 99.70% |
| Function coverage | 98.18% (55 functions, 1 missed) | 98.18% |
| Region coverage | 99.82% (548 regions, 1 missed) | 99.82% |
| Mutation testing | 137 mutants: 125 caught, 11 unviable, 1 timeout, 0 missed. The 1 timeout was re-run alone and caught | 137 mutants: 126 caught, 11 unviable, 0 missed |
| Fuzzing | 41,496 executions in 241 s, no panic, no crash input written | 20,136 executions, no panic (re-run verified). A further 51,218 is reported and not verifiable |
| Negative controls | 6 of 6 caught | 6 of 6 caught |
| `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings` | Both clean | clippy clean and enforced in CI |
| Clippy security lint set (not enforced anywhere) | Fails with 4 errors, all `unwrap()` at `storage.rs:144,152,160,168` | The same 4 |
| `cargo audit` | No vulnerability over 226 locked crates (231 in the fuzz lockfile); 2 "unmaintained" warnings; 2 advisories ignored with written reasons | 0 vulnerabilities over 215 crates |
| `cargo deny check` | advisories ok, bans ok, licenses ok, sources ok | The same four ok |
| `cargo geiger` | Completed: the contract crate has 0 `unsafe` items | Did not complete |
| CoinFabrik Scout | Could not run (section 7) | Could not analyze the crate, and printed a false green |
| OpenZeppelin Soroban detectors | Could not run (section 8) | Could not run, same panic |
| Release wasm | `6bb24241f440ad75a42f65a4bda1b71fa9d6609d0f62e5b065637d3637a023c8`, 11,414 bytes | `155eb31c1867254eacbf1b7a4755164d15cc6b6f939644705ab6b8df61579239`, 11,625 bytes |

## 2. Unit tests

```
cd soroban && cargo test -j 4 -p agent-spend-policy
```

Run 2026-12-24 15:18 to 15:19 UTC. `test result: ok. 107 passed; 0 failed; 1 ignored`.
Raw: `cargo-test.txt`.

The one ignored test is
`arithmetic::inv_05_as_written_the_sum_of_pay_and_owner_pay_stays_under_the_cap`. It states
an invariant that is false by design (decision D-4: `owner_pay` is charged to the cap and not
limited by it) and is kept ignored so the decision stays visible. The 107 tests are mapped to
the 22 invariants in `invariants.md`.

## 3. Coverage

```
cd soroban && cargo llvm-cov -j 4 -p agent-spend-policy --ignore-filename-regex 'src/test'
```

Run 2026-12-24 15:19 to 15:20 UTC with cargo-llvm-cov 0.8.7. Raw: `cargo-llvm-cov.txt`.

| File | Regions | Functions | Lines |
| --- | --- | --- | --- |
| `lib.rs` | 319, 100.00% | 25, 100.00% | 181, 100.00% |
| `policy.rs` | 68, 100.00% | 5, 100.00% | 42, 100.00% |
| `storage.rs` | 161, 99.38% | 25, 96.00% | 114, 99.12% |
| Total | 548, 99.82% | 55, 98.18% | 337, 99.70% |

The one uncovered line is `storage.rs:110`, the `#[contracttype]` attribute on `DataKey`
(`--show-missing-lines`, same profile data). It is macro-generated code, the same line that
was uncovered in August. `error.rs` and `event.rs` do not appear in the report: they hold
declarations only. Branch coverage is not measured (the tool reports 0 branches on stable).

## 4. Mutation testing

```
cd soroban && cargo mutants -j 4 -p agent-spend-policy --no-shuffle
```

Run 2026-12-24 15:20 to 15:30 UTC with cargo-mutants 27.1.0, while other builds were using
the machine. Raw: `cargo-mutants.txt`, and the per-mutant lists in
`cargo-mutants-outcomes.txt`.

`137 mutants tested in 10m: 125 caught, 11 unviable, 1 timeouts`. No mutant was missed.

The timeout was `storage.rs:271:5: replace get_spent_on_day -> i128 with -1`, which ran past
the 20 second timeout cargo-mutants set from the baseline. A timeout is not a catch, so it
was re-run alone:

```
cd soroban && cargo mutants -p agent-spend-policy -F 'replace get_spent_on_day -> i128 with -1' --timeout 300
```

`1 mutant tested in 2m: 1 caught` (raw: `cargo-mutants-timeout-rerun.txt`). With that, every
viable mutant of the 137 is caught: 126 caught, 11 unviable, 0 missed, which is the August
result on the older build. The 11 unviable mutants do not compile: 5 because a `const`
assertion in `storage.rs` refuses the mutated TTL constant, 6 because `Address` has no
`Default` value to substitute.

## 5. Fuzzing

```
cd soroban/contracts/agent-spend-policy
cargo +nightly fuzz run policy_ladder --sanitizer=thread --build-std -- -max_total_time=240
```

Raw: `cargo-fuzz.txt`, which holds all three attempts.

1. `+nightly` (rustc 1.101.0-nightly, 2026-10-06) failed before building: the toolchain had
   no `rust-src` component.
2. `+nightly-2026-01-01` (rustc 1.94.0-nightly), which had `rust-src`: the target built in
   9 min 43 s and then exited with SIGSEGV before libFuzzer printed its first line. Run again
   directly, the binary did the same with no output. No input was executed and no crash file
   was written, so this is a crash of the instrumented binary at start-up on that toolchain,
   not a finding about the contract.
3. After `rustup component add rust-src --toolchain nightly`, the documented command on
   `+nightly` ran: **`Done 41496 runs in 241 second(s)`**, exit 0, started from an empty
   corpus (seed 4087590400), final `cov: 5278 ft: 10450 corp: 230`. No panic was reached and
   the artifacts directory stayed empty. Run 2026-12-24 15:31 to 15:39 UTC, build included.

The target builds a vault over a real Stellar Asset Contract with an arbitrary cap and
ceiling, optionally freezes it, and calls `pay` four times with arbitrary amounts at
arbitrary timestamps. It asserts that the day total never exceeds the cap and never goes
negative. It does not call `owner_pay`, `withdraw` or the other setters. Under the Soroban
fuzzing rule any raw panic is a bug.

What this is not: a long campaign. 41,496 executions is about twice the August run and still
shallow by fuzzing standards. The SOW asked for "a longer fuzz run"; this one is longer than
the committed August run and was time-boxed to four minutes. No seed corpus is committed. The
corpus of this run (230 inputs) was left in the scratch copy and not committed.

## 6. Negative controls, lints, advisories, unsafe

All run 2026-12-24 15:31 to 15:42 UTC in a temporary copy of `soroban/`, because the
negative-control runner edits the source in place.

| Command | Result | Raw |
| --- | --- | --- |
| `node audit/run-negative-controls.mjs` | `All 6 negative controls were caught`: `operator-require-auth`, `owner-require-auth`, `negative-amount-guard`, `checked-add`, `self-payee-guard`, `day-bucket-ttl-extension` | `negative-controls.txt` |
| `cargo fmt --check` | exit 0 | `fmt-clippy.txt` |
| `cargo clippy -j 4 --all-targets -- -D warnings` | exit 0 | `fmt-clippy.txt` |
| `cargo clippy -p agent-spend-policy --lib -- -D clippy::unwrap_used -D clippy::expect_used -D clippy::panic -D clippy::indexing_slicing -D clippy::arithmetic_side_effects` | exit 101, 4 errors, all `unwrap()` on instance reads at `storage.rs:144,152,160,168` (finding A6-03, accepted). No `panic`, indexing or arithmetic lint fires | `clippy-security-lints.txt` |
| `cargo audit` | exit 0, 226 crates, no vulnerability; warnings: `chrono 0.4.45` (RUSTSEC-2026-0543, unmaintained) and `paste 1.0.15` (RUSTSEC-2024-0436, unmaintained). `soroban/.cargo/audit.toml` ignores RUSTSEC-2026-0387 and RUSTSEC-2026-0620 with reasons: both reach the tree only through the host-side test dependency and are not in the wasm | `cargo-audit-deny.txt` |
| `cargo audit --file contracts/agent-spend-policy/fuzz/Cargo.lock` | exit 0, 231 crates, the same 2 warnings | `cargo-audit-deny.txt` |
| `cargo deny check` | `advisories ok, bans ok, licenses ok, sources ok` | `cargo-audit-deny.txt` |
| `cargo geiger` (in the crate directory) | Completed. `agent-spend-policy 0.1.1`: 0/0 unsafe functions, expressions, impls, traits and methods (the crate does not declare `#![forbid(unsafe_code)]`). `soroban-sdk 30.0.0`: 178 of 183 unsafe expressions used. The tool exits 1 on 39 "dependency file was never scanned" warnings | `cargo-geiger.txt` |

Not run today: `node audit/ghsa-check.mjs` (it needs a GitHub token; CI runs it on every push
and daily).

## 7. CoinFabrik Scout: could not run

`cargo scout-audit` 0.3.16, the version installed. Raw: `scout-audit.txt`.

- Attempt 1: `Failed to build detector library` for its pinned `nightly-2025-08-07`.
- Attempt 2, after adding `rust-src`, `rustc-dev` and `llvm-tools-preview` to that toolchain:
  `Failed to build detector-helper`. Running the failed command by hand shows the cause:
  Scout's build script installs `dylint-link v6.7.0` for `nightly-2025-09-18` without
  `--locked`, and that install fails with `cargo-platform@0.3.5 requires rustc 1.97` against
  the nightly's rustc 1.92.

**Stated reason: Scout's own driver does not build on this machine today, so no detector ran
against any line of the contract.** Exit code 1 both times, so unlike August there is no
false green. Scout 0.3.19 exists; installing it was outside the time box and is not known to
fix this. In August the blocker was different: Scout's nightly could not compile
`soroban-sdk` 27.

## 8. OpenZeppelin Soroban detectors: could not run

`soroban-scanner` from https://github.com/OpenZeppelin/soroban-security-detectors-sdk, built
from source at `f3888e0619c8cb6a718ee48c69cfe6daa527ed00` (the repository's latest commit,
dated 2025-10-01). Raw: `openzeppelin-soroban-scanner.txt`.

The build succeeds and `soroban-scanner metadata` lists its detectors. The scan does not:

```
$ soroban-scanner scan <copy>/contracts/agent-spend-policy/src --project-root <copy>/contracts/agent-spend-policy
thread 'main' panicked at sdk/src/ast_types_builder.rs:254:60:
Invalid UTF-8 sequence: FromUtf8Error { bytes: [97, 195, 40, 100], error: Utf8Error { valid_up_to: 1, error_len: Some(1) } }
```

**Stated reason: the scanner panics while parsing its own bundled prelude, before it reads
the target.** It is the same panic the August review recorded
(`audit/research/R4-tooling.md`, section 2b), on the same upstream commit. A locally patched
fork would run, and its output would not be evidence about the upstream tool.

## 9. Static analysis findings: fixed or answered

No Soroban-specific static analyzer produced a finding, because none ran. What did run:

| Tool | Findings | Answer |
| --- | --- | --- |
| clippy, default set with `-D warnings` | 0 | n/a |
| clippy, security lint set | 4 `unwrap()` on instance reads | Answered, not fixed: finding A6-03, accepted in August as unreachable because an archived instance entry is restored with its value. A typed error instead of `unwrap()` is a contract change |
| cargo audit | 0 vulnerabilities, 2 unmaintained warnings | Both crates are host-side dependencies of the SDK, not in the wasm. No action available short of an SDK release |
| cargo deny | 0 | n/a |
| cargo geiger | 0 unsafe in the contract | n/a |

## 10. Build and on-chain reads

| Command | Result | Raw |
| --- | --- | --- |
| `stellar contract build` (stellar-cli 30.0.1) | `6bb24241f440ad75a42f65a4bda1b71fa9d6609d0f62e5b065637d3637a023c8`, 11,414 bytes: equal to the testnet receipt of 2026-12-11 | `wasm-build.txt` |
| `stellar contract fetch --wasm-hash 6bb24241...` on testnet | Returned bytes with that sha256 | `onchain-code.txt` |
| `stellar contract fetch --id CB5LYXFK...KWSYP` on mainnet (read-only) | sha256 `155eb31c1867254eacbf1b7a4755164d15cc6b6f939644705ab6b8df61579239` | `onchain-code.txt` |

No transaction was submitted on any network for this package.

## 11. What is still missing

- A static analysis result from a Soroban-aware tool. Both free ones fail for reasons outside
  this repository.
- A long fuzz campaign with a committed seed corpus.
- Tests for INV-12 (a failing token transfer) and INV-21 (events), see `invariants.md`.
- Coverage, mutation and fuzz runs as CI gates (finding A8-04).
- Any of these numbers on a Linux build. Everything above ran on one macOS arm64 machine.
