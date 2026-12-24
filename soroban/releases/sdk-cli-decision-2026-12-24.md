# Decision: SDK, CLI and build path for the attested vault release

Date: 2026-12-24. Scope: the AgentSpendPolicy vault wasm built by
`.github/workflows/soroban-release.yml`. This is the "dated decision on the Soroban SDK and
CLI versions" the SOW 3 release item asks for. The SOW text says "for protocol 29" because it
was written on 2026-10-30; both networks have moved since, and the decision is made for what
they run today.

Status on the day of writing: the workflow exists and has not run. No attested build exists
yet, and nothing has been uploaded to any network from it.

## What the networks run

| Network | Protocol | Read on | Source |
|---|---|---|---|
| pubnet | 30 | 2026-12-10 | `protocol-verification-2026-12-10.json` (raw `getVersionInfo`) |
| testnet | 30 | 2026-12-10 | the same file |
| pubnet | 30 | 2026-12-24 | Horizon root, `current_protocol_version` |
| testnet | 30 | 2026-12-24 | Horizon root and RPC `getLatestLedger`, `protocolVersion` |

## The decision

| Item | Value | Where it is pinned |
|---|---|---|
| Contract source | crate `agent-spend-policy` 0.1.1, no change since the v0.1.1 release | `contracts/agent-spend-policy/` |
| soroban-sdk | `=30.0.0`, exact | `Cargo.toml` (workspace dependency), `Cargo.lock` |
| Rust | 1.96.0, target `wasm32v1-none` | `rust-toolchain.toml` |
| Stellar CLI | 30.0.1 | `STELLAR_CLI_VERSION` in `soroban-release.yml`, the same literal as `soroban.yml` |
| Build command | `stellar contract build --locked --package agent-spend-policy --meta source_repo=github:getA-Identity/A-Identity` | `soroban-release.yml` |
| Optimizer | none (`--optimize` is not passed) | `soroban-release.yml` |
| Attestation | `actions/attest-build-provenance@v4` (SLSA build provenance, stored on the repository) | `soroban-release.yml` |

## Why these

**soroban-sdk 30.0.0.** The SDK major follows the protocol, and both networks run protocol
30. It is the pin the workspace has carried since 2026-12-10 (PR #90), chosen then because
30.0.0 is the first release whose `stellar-strkey` takes `heapless` 0.9; `heapless` 0.8.0,
which 27.0.6, 28.0.0 and 29.0.1 all carry, is the crate the advisories RUSTSEC-2026-0574 to
-0582 are filed against, and it is in the wasm's own dependency tree. The reasoning is in
`../README.md` under "Versions" and in the comment above the pin in `Cargo.toml`. The 107
unit tests and the six negative controls pass on it. Nothing newer was evaluated for this
release: a release is not the place to move a dependency.

**Stellar CLI 30.0.1, not 30.1.0.** soroban-sdk 30 refuses to build without CLI 30.0.0 or
newer, so 27.1.0 (the v0.1.1 CLI) is out. 30.1.0 was published on 2026-12-15 and is the
newest; it is not used, for one reason: the CLI writes its own version into the wasm
(`cliver`), so the CLI is part of the bytes. 30.0.1 is the version the drift gate in
`soroban.yml` pins and the version that built the testnet v0.1.2 code, so its output for
this source is known. Moving to 30.1.0 is a separate
change that moves the gate's literal and wants its own rehearsal; it does not ride along
with the first attested release. The local CLI on the maintainer's machine is 30.0.1 too.

**No optimizer.** The drift gate and every vault build uploaded so far are the plain
`stellar contract build` output. `--optimize` rewrites the wasm after the compiler, so it
produces bytes that no upload, rehearsal or gate of ours has run. The wasm is 11.4 KB against a 128 KB limit, so there is no size
reason to take that risk.

**`source_repo` only, no `home_domain`.** SEP-55 defines both keys. `source_repo` is what a
verifier needs. `home_domain` asserts, inside permanent bytes, that a domain hosts our
`stellar.toml`; that file and the accounts' `home_domain` are a separate checklist item, and a
claim in the wasm should not run ahead of it. Left out on purpose. It cannot be added later
without new bytes and a new hash.

**Hand-written workflow, not `stellar-expert/soroban-build-workflow`.** The reusable workflow
was read on 2026-12-24 at commit `17be6f66`. It fits the layout (`relative_path: soroban`,
`package: agent-spend-policy`). It is not used because it installs its own CLI (30.1.0 since
2026-12-22), builds with `--optimize`, is referenced at `@main` in its own documentation,
names the release itself and returns no outputs for a receipt. Our workflow follows the
sample in the SEP-55 text and keeps the reusable workflow's three permissions, its
`--meta source_repo`, its attestation action and its notification call to stellar.expert.

## What is not known yet

- **Whether stellar.expert will show the code as verified.** SEP-55's verification flow
  needs only the wasm hash, the `source_repo` metadata and the attestation on the GitHub
  API, and our workflow produces all three. Whether stellar.expert additionally requires the
  build to come from its own reusable workflow was not established on 2026-12-24 (its
  explorer API answered HTTP 402 to an unpaid read that day, so it could not be probed
  further). The runbook looks at the explorer after the testnet upload, before any mainnet
  XLM is spent, and again after the mainnet upload, which is where it is settled. Fallback if it does not verify: build once more with the reusable workflow pinned by
  commit, accept its CLI and optimizer, rehearse those bytes, and record that change here
  with a new date. That is a new decision, not a quiet edit of this one.
- **The hash.** It exists only after the workflow has run on GitHub. A macOS arm64 build of
  the same command on 2026-12-24 gave `bcc669bc2cb6b7b8cbede1c322e863305addfa3fcdbfe95c41c95f7ae9a11d23`,
  11,471 bytes, against `6bb24241...` and 11,414 bytes without the metadata (which is the
  testnet v0.1.2 hash, reproduced). The Linux runner will produce a third number, as it does
  for the plain build (`cf2958ea...`). The attested hash is the one the workflow prints.

## The name of the release

Proposed: tag `soroban-v0.1.3`. Needs the contract owner's yes before the tag is pushed.

Releases here name bytes, not source. `v0.1.1` is `353e4264...` (SDK 27.0.6), and `v0.1.2`
is `6bb24241...` (the same source on SDK 30.0.0, built on macOS, on testnet since
2026-12-11). The attested build is the same source and the same SDK again, with metadata and
a different host, so it is a third artifact and takes the next name. Calling it `v0.1.2`
would put two hashes under one name in the chain registry's `knownVaultWasmHashes`. The
crate manifest stays 0.1.1, because the contract source is unchanged; the receipt says so,
as the v0.1.2 receipt does. The SOW's wording, "v0.1.1 built by a public workflow from a
tag", describes the source, and that is what this is.

## What does not change

The vault on pubnet (`CB5LYXFK...`) runs `155eb31c...`, built with SDK 27.0.6, and a vault
cannot change its code. This decision reaches a vault only when a new one is deployed from
the new build.
