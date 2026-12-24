# Release runbook: an attested vault wasm, from tag to mainnet

How one AgentSpendPolicy wasm goes from a git tag to a code entry on pubnet, with the same
bytes at every step. Written 2026-12-24. On that day the workflow existed and had not run, so
no step below has been executed yet for an attested build; the commands were checked against
the tools named (stellar CLI 30.0.1, gh 2.96.0, the scripts in `mcp/scripts/`), not against
a real release. Correct this file from the first real run.

The rule the whole runbook serves: **the file downloaded in step 3 is the only file that is
ever uploaded.** Nobody rebuilds between steps. A local build of the same source has a
different hash (see "Releases" in `../README.md`) and is never a substitute.

Placeholders: `<tag>` the release tag (for example `soroban-v0.1.3`), `<version>` the name
the registry gives the bytes (for example `v0.1.3`), `<wasm>` the downloaded file
`agent_spend_policy_<tag>.wasm`, `<hash>` its sha256, `<C...>` a contract id, `<G...>` an
account id. Key material is named by environment variable or CLI identity only; no secret is
typed into a command, printed or committed.

Who is who: the **maintainer** is whoever holds the repository and the testnet keys. The
**contract owner on the team** is the person contract work is assigned to. The **founder**
approves spending. Steps 1 to 5 are the maintainer's. Step 6 (mainnet) is the founder's or
the contract owner's, never an agent's and never a CI job's.

## 0. Before tagging

| Check | Command | Must be |
|---|---|---|
| The workflow file is on the commit to be tagged | `git show <commit>:.github/workflows/soroban-release.yml \| head -1` | prints `name: Soroban release` |
| The contract job is green on that commit | `gh run list --workflow soroban.yml --commit <commit> --repo getA-Identity/A-Identity` | `success` |
| The versions are the decided ones | read `sdk-cli-decision-2026-12-24.md` against `../Cargo.toml` and the workflow | no difference |
| The tag name is free and agreed | `git ls-remote --tags origin 'soroban-v*'` | `<tag>` absent |

A tag that was built is not reused. If a release has to be redone, it gets the next tag.

## 1. Tag (maintainer)

```bash
git fetch origin && git checkout main && git pull --ff-only origin main
git tag -a <tag> -m "AgentSpendPolicy <version>: crate 0.1.1, soroban-sdk 30.0.0, attested build" <commit>
git push origin <tag>
```

Push the tag to `origin` (getA-Identity/A-Identity). The workflow refuses to run in any other
repository, so a tag that reaches the deploy mirror does nothing there.

To build an existing tag by hand instead, start the run on the tag itself, so the commit the
attestation names is the commit that was built:

```bash
gh workflow run soroban-release.yml --repo getA-Identity/A-Identity --ref <tag> -f tag=<tag>
```

Record: the tag and the commit it points at.

## 2. Wait for the attested build (maintainer)

```bash
gh run list --workflow soroban-release.yml --repo getA-Identity/A-Identity --limit 1
gh run watch <run id> --repo getA-Identity/A-Identity --exit-status
```

The run tests the source, builds once without metadata (to compare with the drift gate),
builds the release wasm with `source_repo`, attests it and publishes the release.

Record: the run URL, and from the job summary the sha256 and whether the build without
metadata equals the drift gate's literal. If it does not, stop: the runner or the toolchain
moved, and that is found out before anything is uploaded.

## 3. Download (whoever uploads, on the machine that will upload)

```bash
mkdir -p /tmp/release-<tag> && cd /tmp/release-<tag>
gh release download <tag> --repo getA-Identity/A-Identity
shasum -a 256 agent_spend_policy_<tag>.wasm          # must equal wasm.sha256 in the receipt
cat agent_spend_policy_<tag>.receipt.json
```

Record: the sha256 as computed locally. From here on it is `<hash>`.

## 4. Verify the attestation (whoever uploads)

```bash
gh attestation verify agent_spend_policy_<tag>.wasm \
  --repo getA-Identity/A-Identity \
  --signer-workflow getA-Identity/A-Identity/.github/workflows/soroban-release.yml \
  --source-ref refs/tags/<tag>
```

It must end with a successful verification for this file's digest. Then the SEP-55 view of
the same thing, which is what an explorer or any third party does without our tools:

```bash
stellar contract info meta --wasm agent_spend_policy_<tag>.wasm      # shows source_repo: github:getA-Identity/A-Identity
curl -s https://api.github.com/repos/getA-Identity/A-Identity/attestations/sha256:<hash> | head -c 400
```

Record: the verify output (keep the text), and the commit the attestation names
(`predicate.buildDefinition.resolvedDependencies[0].digest.gitCommit`), which must be the
tagged commit. If verification fails, nothing is uploaded.

## 5. Testnet: upload the same bytes and rehearse (maintainer, test money)

Testnet only, with the testnet keys. Build the backend once (`cd mcp && npm run build`).

5a. Simulate, then upload and deploy a rehearsal vault from the downloaded file. The script
hashes the file itself; the hash it prints must be `<hash>`.

```bash
cd mcp
node scripts/stellar-deploy-vault.mjs --chain stellar-testnet --wasm /tmp/release-<tag>/agent_spend_policy_<tag>.wasm \
  --version <version> --owner <G owner> --operator <G operator> \
  --daily-cap 100000000 --auto-approve 20000000 --deployer <G deployer> --dry-run
node --env-file=.env scripts/stellar-deploy-vault.mjs --chain stellar-testnet --wasm /tmp/release-<tag>/agent_spend_policy_<tag>.wasm \
  --version <version> --owner <G owner> --operator <G operator> \
  --daily-cap 100000000 --auto-approve 20000000 --source-key-env <NAME OF THE TESTNET DEPLOYER VARIABLE> \
  --notes "Release rehearsal of the attested <tag> build"
```

5b. Prove the ledger holds the attested bytes, not something like them:

```bash
stellar contract fetch --wasm-hash <hash> --network testnet --out-file /tmp/release-<tag>/from-testnet.wasm
shasum -a 256 /tmp/release-<tag>/from-testnet.wasm     # must equal <hash>
```

5c. Rehearse on the new vault `<C...>`. The owner and operator are CLI identities or
script keys that exist on testnet only. Amounts are in stroops of the token (7 decimals).

| Step | Command | Expected |
|---|---|---|
| Fund | `node --env-file=.env scripts/stellar-vault-fund.mjs --chain stellar-testnet --vault <C...> --amount 5 --key-env <NAME>` | balance read back as 5 |
| Settle | `stellar contract invoke --id <C...> --source-account <operator identity> --network testnet -- pay --to <G payee> --amount 10000000` | success, a hash |
| Typed refusal | the same `pay` with `--amount 30000000`, above the auto-approve ceiling | refused with contract error #4, `AboveAutoApprove` |
| Freeze | `stellar contract invoke --id <C...> --source-account <owner identity> --network testnet -- set_frozen --frozen true`, then one more `pay` | success; the `pay` is refused with #1, `Frozen` |
| Withdraw | `stellar contract invoke --id <C...> --source-account <owner identity> --network testnet -- withdraw --to <G owner> --amount <balance>` | success; `balance` reads 0 |

A refused call fails in simulation, so the CLI submits nothing and there is no hash for it:
record the CLI's error text. A refusal that is ON the ledger needs the hold-and-tighten
sequence that `mcp/scripts/stellar-prove-revert.mjs` explains at its top; that script is
written around its own vault, so point it at `<C...>` deliberately or leave the refusal as a
recorded simulation and say so. If `mcp/scripts/stellar-journey.mjs` is in the tree, it is the
scripted form of this table; read its header before relying on it.

5d. Archive every hash from 5a and 5c the same day. A transaction older than about a week
can no longer get its result meta from any free source (see `tx-archive/INDEX.md`).

```bash
node mcp/scripts/stellar-archive-tx.mjs --chain stellar-testnet --hash <tx hash> --caption "<what it is>" --deliverable SOW3-D3
node mcp/scripts/stellar-archive-tx.mjs --index
```

5e. Look at `https://stellar.expert/explorer/testnet/contract/<C...>`. If it shows the source
as verified against this repository, good. If it shows nothing, that does not settle it
(whether the explorer validates testnet code was not established), but say so to whoever does
step 6 before they spend.

Record: the receipt the deploy script wrote (`stellar-testnet-<version>-<date>.json`: upload
hash, deploy hash, vault id, salt), the 5b comparison, each rehearsal hash or error text, and
what 5e showed. Commit the receipt and the archive files.

## 6. Mainnet: simulate, then upload (the founder, or the contract owner on the team)

Real XLM. One person, on a machine that holds the paying key, after reading steps 2 to 5 of
this run. The upload is permissionless: any funded account can pay for it, and paying gives
that account no authority over any vault. The account that has paid for code and rent so far
is the pubnet operator (`GDLAJM25...`, read its full id from the chain registry), whose key
the backend names `STELLAR_PUBNET_SIGNER_SECRET`.

6a. Simulate the cost with the SAME file. Nothing is signed.

```bash
cd mcp
node scripts/stellar-deploy-vault.mjs --chain stellar --wasm /tmp/release-<tag>/agent_spend_policy_<tag>.wasm \
  --version <version> --owner <G owner> --operator <G operator> \
  --daily-cap <cap> --auto-approve <ceiling> --deployer <G payer> --dry-run
```

The SOW estimated about 12.2 XLM, from the v0.1.0 upload (12.2319214 XLM for 11,625 bytes).
This file is a little smaller. Compare the simulated fee with the payer's spendable balance
(the account reserve is not spendable) and stop if the simulation is far from the estimate.
Budget for rent as well as for the upload: extending the v0.1.0 code entry by 3,110,399
ledgers on 2026-12-19 cost 17.8023681 XLM (`5c9368e1...`, in the archive), more than the
upload itself.

6b. Upload the code only. No vault is created by this command.

```bash
stellar contract upload --wasm /tmp/release-<tag>/agent_spend_policy_<tag>.wasm \
  --source-account <CLI identity of the payer> --network mainnet
```

It prints the wasm hash, which must be `<hash>`. A new vault from this code is a separate,
later step with its own owner decision (the owner is permanent).

6c. Read it back, and read its rent:

```bash
stellar contract fetch --wasm-hash <hash> --network mainnet --out-file /tmp/release-<tag>/from-mainnet.wasm
shasum -a 256 /tmp/release-<tag>/from-mainnet.wasm     # must equal <hash>
```

Read the code entry's `liveUntilLedgerSeq` (the vault archival script, or a `getLedgerEntries`
read) and write it down with the date it corresponds to. If it is closer than the rent policy
allows, extend it (`stellar contract extend --wasm-hash <hash> --ledgers-to-extend <n>
--source-account <identity> --network mainnet`) and record that hash too. Add the entry to
the rent watch.

Record: the upload hash, ledger, fee charged and paying account; the 6c comparison; the
expiry ledger.

## 7. Write the upload receipt (maintainer, from what the network answered)

A new file `soroban/releases/pubnet-<version>-<yyyy-mm-dd>.json`, in the shape of
`stellar-testnet-v0.1.2-2026-12-11.json`: `version`, `network`, `source` (crate, SDK pin,
commit, tag), `build` (the release receipt's `build` block and its URL), `wasm` (sha256,
bytes), `attestation` (URL and the verify command), `uploadTx` (hash, ledger,
feeChargedStroops, source), `extendTx` if there was one, and `notes`. Every value comes from
a network read or from the release receipt, none from memory. Existing receipts are not
edited: a new fact gets a new file. Then archive the transactions:

```bash
node mcp/scripts/stellar-archive-tx.mjs --chain stellar --hash <upload hash> --caption "The attested <version> code, uploaded to mainnet" --deliverable SOW3-D3
node mcp/scripts/stellar-archive-tx.mjs --index
```

## 8. Add the hash to the chain registry (maintainer, by pull request)

In `mcp/src/chains/registry.ts`, for each network the code is on, add
`{ hash: '<hash>', version: '<version>' }` to `contracts.knownVaultWasmHashes`. Move
`contracts.spendVaultWasmHash` on a network only when new vaults on that network should be
deployed from this code; that is a product decision with its own line in the pull request,
not a side effect of an upload. Then:

```bash
cd mcp && npm run gen:chains && npm test
```

Record: the pull request and the merged commit.

## 9. Check that stellar.expert shows it verified (anyone)

The explorer shows source verification on the page of a contract that runs the code, so this
needs one vault deployed from `<hash>` on pubnet: `https://stellar.expert/explorer/public/contract/<C...>`.
Done means the page names this repository and the commit of step 4. Keep a dated screenshot
or the page text with the receipt.

If it does not show as verified within a day of the first vault:

1. The attestation itself is not in doubt: step 4 can be repeated by anyone, from the ledger's
   own bytes (`stellar contract fetch`, then `gh attestation verify`).
2. Read the last step of the workflow run. It notifies the explorer and prints the HTTP
   status it got back.
3. Then it is a decision, written down in a new dated note beside
   `sdk-cli-decision-2026-12-24.md`: ask stellar.expert what it requires, or build once more
   with their reusable workflow pinned by commit and repeat this runbook for those bytes.

Until the page shows it, the checklist item "stellar.expert shows the code as verified" is
open, and no page of ours says otherwise.
