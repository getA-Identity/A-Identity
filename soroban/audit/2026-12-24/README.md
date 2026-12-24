# Raw tool output, 2026-12-24

Assurance refresh of `agent-spend-policy` 0.1.1 on `soroban-sdk` 30.0.0 at commit
`1339c9c584fb2fd4d86406c8feb903d2005f887a`, run on one macOS arm64 machine. The summary and
the exact commands are in `../package/results.md`.

Each file starts with the command that produced it and the time it ran. Local paths were
shortened to `<repo>`, `<scratch>` and `~`, terminal colour codes were removed, and
`Compiling` lines were dropped from the long builds. Nothing else was edited, so the tools'
own punctuation is kept as they printed it.

| File | Tool |
| --- | --- |
| `cargo-test.txt` | `cargo test`: 107 passed, 1 ignored |
| `cargo-llvm-cov.txt` | `cargo llvm-cov`, with the missing-line report appended |
| `cargo-mutants.txt` | `cargo mutants`, the full run of 137 |
| `cargo-mutants-outcomes.txt` | The caught, unviable, timeout and missed lists of that run |
| `cargo-mutants-timeout-rerun.txt` | The one timed-out mutant, re-run alone |
| `cargo-fuzz.txt` | `cargo fuzz`, three attempts; the third ran 41,496 executions |
| `negative-controls.txt` | `node audit/run-negative-controls.mjs`: 6 of 6 caught |
| `fmt-clippy.txt` | `cargo fmt --check` and `cargo clippy -D warnings` |
| `clippy-security-lints.txt` | The clippy security lint set, which fails with 4 `unwrap()` |
| `cargo-audit-deny.txt` | `cargo audit` on both lockfiles and `cargo deny check` |
| `cargo-geiger.txt` | `cargo geiger`, completed |
| `scout-audit.txt` | CoinFabrik Scout, two attempts and the driver build error: did not run |
| `openzeppelin-soroban-scanner.txt` | OpenZeppelin `soroban-scanner`, built from source: panics before reading the target |
| `wasm-build.txt` | `stellar contract build` and the sha256 of the result |
| `onchain-code.txt` | Read-only fetches of the deployed code on testnet and mainnet |
