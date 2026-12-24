# Audit-ready package: AgentSpendPolicy on Soroban

Prepared 2026-12-24 for SDF's Audit Bank. This is the package an external auditor needs to
start; it is not an audit, and nothing in it claims one. The contract has had an internal
review only (`audit/AUDIT_REPORT.md`, 2026-08-24 to 2026-08-25, on v0.1.0).

| File | What it holds |
| --- | --- |
| `README.md` | Scope, exact source, build, wasm hashes per network, what is out of scope |
| `threat-model.md` | Actors, trust boundaries, a data-flow diagram, STRIDE per actor and per entrypoint |
| `invariants.md` | The 22 invariants the contract must hold, each mapped by name to the tests that hold it |
| `results.md` | Tests, coverage, mutation, fuzz and static analysis: numbers, dates, exact commands |
| `known-limits.md` | What the contract and its operation cannot do, stated before an auditor has to find it |
| `remediation-log.md` | Every internal finding on the vault and the Stellar rail, with its status on 2026-12-24 |

Raw tool output of the 2026-12-24 refresh is in `soroban/audit/2026-12-24/`. The raw output
of the August review is in `audit/tool-output/`.

## 1. Scope

One contract: `agent-spend-policy`, a single-tenant vault that holds a SEP-41 token (Circle
USDC in every deployment of ours) for one AI agent and enforces the agent's spend policy on
the ledger: a per-UTC-day cap, a per-payment ceiling, a payee allowlist, a freeze switch and
a session key deadline. Two roles: a permanent `owner` (a person, a multisig account or a
smart account) and a replaceable `operator` (the agent key), which may only call `pay`.

| Item | Value |
| --- | --- |
| Repository | https://github.com/getA-Identity/A-Identity |
| Commit this package describes | `1339c9c584fb2fd4d86406c8feb903d2005f887a` (main, 2026-12-23) |
| Crate | `soroban/contracts/agent-spend-policy`, version `0.1.1` |
| Last commit that changed the contract source | `6d1f0043a534ea3a794514aafa80a85e33e28a8c` (2026-10-02, v0.1.1: `settle` checks the amount first) |
| Last commit that changed the dependency pin | `49aa705c8738b907cf5cccfb06ffe69a3e095fa5` (2026-12-11, `soroban-sdk` `=27.0.6` to `=30.0.0`, no source change) |
| Git tree of `src/` at this commit | `0fb4060a18839bbd9a001837981e0472595724aa` |
| SDK | `soroban-sdk = "=30.0.0"`, pinned exactly in `soroban/Cargo.toml` |
| Toolchain | rustc `1.96.0` (`soroban/rust-toolchain.toml`), target `wasm32v1-none` |
| Build command | `stellar contract build` (stellar-cli `30.0.1`), run in `soroban/` |
| Release profile | `opt-level = "z"`, `overflow-checks = true`, `panic = "abort"`, `lto = true`, `codegen-units = 1` |

Files in scope, 913 lines in total, tests excluded:

| File | Lines | Role |
| --- | --- | --- |
| `src/lib.rs` | 343 | The 9 mutating entrypoints, the 13 views, `settle`, the two `require_auth` sites |
| `src/policy.rs` | 131 | The refusal ladder as pure functions (no `Env`, no storage) |
| `src/storage.rs` | 285 | Typed keys, the durability split, every TTL bump and the const assertions on them |
| `src/error.rs` | 82 | The 10 typed errors, discriminants frozen |
| `src/event.rs` | 72 | The 7 events |

The tests (`src/test/*.rs`, 108 test functions), the fuzz target
(`fuzz/fuzz_targets/policy_ladder.rs`) and the negative-control runner
(`soroban/audit/run-negative-controls.mjs`) are supporting material, not audit scope.

## 2. Wasm hashes per network

The wasm is not committed, on purpose: a receipt in `soroban/releases/` records each hash next
to what the network answered, and anyone can fetch the deployed bytes.

| Release | sha256 | Bytes | Source and SDK | Stellar mainnet (pubnet) | Stellar testnet |
| --- | --- | --- | --- | --- | --- |
| v0.1.0 | `155eb31c1867254eacbf1b7a4755164d15cc6b6f939644705ab6b8df61579239` | 11,625 | crate 0.1.0, SDK 27.0.6 | Deployed: the one vault `CB5LYXFKKTKDDSCM6JO6C4GNRQUFBGSLYDET6Q56JNFJQSMBKH6KWSYP` (receipt `releases/pubnet-v0.1.0.json`) | Deployed: `CAIL6ECRAB5FUURQ54R7OTZPXRRCDO2S353YT6N6UZUWIBDG2ZOEB4UI` (receipt `releases/testnet-v0.1.0.json`) |
| v0.1.1 | `353e4264f51e6173b9a2a60603239914cbb1456956e912374caf4d9b358db7c0` | 11,605 | crate 0.1.1, SDK 27.0.6 | Not uploaded | Deployed: `CDEU2D4TFDA5XMFI7QMCOGR2O6HWLV2QMOHYVEQDC4Z6REG73HNF2MKT` (receipt `releases/stellar-testnet-v0.1.1-2026-10-03.json`) |
| v0.1.2 | `6bb24241f440ad75a42f65a4bda1b71fa9d6609d0f62e5b065637d3637a023c8` | 11,414 | crate 0.1.1 unchanged, SDK 30.0.0 | Not uploaded | Code entry uploaded 2026-12-11 (receipt `releases/stellar-testnet-v0.1.2-2026-12-11.json`) |

What was read on 2026-12-24 for this package (raw output: `soroban/audit/2026-12-24/wasm-build.txt`
and `onchain-code.txt`):

- `stellar contract build` on the source at the commit above, on macOS arm64, produced
  `6bb24241...a023c8`, 11,414 bytes: the same hash the testnet receipt of 2026-12-11 records.
  This is a same-machine-class rebuild, not a cross-machine reproducibility claim. The CI job
  in `.github/workflows/soroban.yml` pins the hash its own Linux runner produces.
- `stellar contract fetch --wasm-hash 6bb24241...` against the testnet RPC returned bytes with
  that sha256, so the v0.1.2 code entry is live on testnet. The testnet reset announced for
  2026-12-16 had not happened by this read: Horizon testnet reported ledger 6,420,434, above
  the upload ledger 6,184,011.
- `stellar contract fetch --id CB5LYXFK...KWSYP` against a mainnet RPC returned bytes with
  sha256 `155eb31c...579239`. The mainnet vault runs v0.1.0, built on SDK 27.0.6.

**What an auditor should take from the table.** The source under review (crate 0.1.1 on SDK
30) is the build new vaults are meant to deploy. It is on testnet only. The single mainnet
vault runs v0.1.0 and cannot be changed (no upgrade entrypoint): it differs from the source
under review in one behaviour, the order of the first two refusal rungs on `pay` and
`owner_pay` (finding A3-02, see `remediation-log.md`), and in the SDK it was compiled against.

A wasm hash names code, not a deployment. Anyone can instantiate a byte-identical clone with
their own owner (finding A7-07), so a vault is identified by its contract id and by reading
`owner()`, `operator()` and `token()` from it, never by its hash alone.

## 3. How to reproduce

```bash
cd soroban
cargo test -p agent-spend-policy              # 107 pass, 1 ignored (by design, see results.md)
stellar contract build                        # writes target/wasm32v1-none/release/agent_spend_policy.wasm
shasum -a 256 target/wasm32v1-none/release/agent_spend_policy.wasm
node audit/run-negative-controls.mjs          # deletes each guard in turn, requires the suite to go red
cargo llvm-cov -p agent-spend-policy --ignore-filename-regex 'src/test'
cargo mutants -p agent-spend-policy
cd contracts/agent-spend-policy && cargo +nightly fuzz run policy_ladder --sanitizer=thread --build-std -- -max_total_time=300
```

`fuzz/README.md` explains the four fuzz flags that are not optional on macOS.

## 4. Out of scope

- The Solidity sibling `mcp/contracts/AgentSpendPolicy.sol` and every EVM deployment. They
  have their own reviews, funded by other programs.
- The TypeScript backend (`mcp/src/`), including the x402 Stellar rail in
  `mcp/src/x402-stellar/`, the relay and the facilitator. They appear in the threat model as
  actors because they hold keys that reach the vault, and `remediation-log.md` lists the two
  internal rail findings, but their code is not what the Audit Bank is asked to review.
- The frontend, the docs site and the published npm packages.
- The Circle USDC Stellar Asset Contract and the Stellar host. Their behaviour is an
  assumption, stated in `threat-model.md`.
- OpenZeppelin's smart-account and WebAuthn verifier contracts used on the passkey owner
  path. They are third-party code with their own audit report, pinned under
  `soroban/third-party/openzeppelin-smart-account/`; this package covers only the vault they
  own.
- Key custody and operations. `known-limits.md` states the operational limits an auditor
  should know; the custody record and runbooks are separate documents.

## 5. What we would ask an auditor to look at first

1. The two `require_auth` sites (`lib.rs`: `pay`, `require_owner`). The whole authorization
   surface rests on them, because the vault moves its own balance and the token's `from`-side
   authorization is satisfied by the direct call.
2. The durability split in `storage.rs` and the TTL arithmetic behind INV-18 (the day bucket
   must outlive its own UTC day) and INV-20 (`withdraw` stays reachable).
3. The token boundary: `settle` trusts the token's `balance` and `transfer` (findings A4-01,
   A4-03, A4-04, all still open and listed in `remediation-log.md`).
4. Anything SDK 30 changed under an unchanged source. The August review and its tool output
   were on SDK 27.0.6; only the numbers in `results.md` dated 2026-12-24 are on SDK 30.
