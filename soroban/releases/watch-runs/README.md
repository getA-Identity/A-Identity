# Logs of the Stellar watch jobs

This directory keeps the full logs of single runs of our two Stellar watch workflows. It
exists because the page of a workflow run on GitHub is public, but GitHub shows the log of a
run only to signed-in readers. A reader without an account can read the same lines here.

Each file is the output of `gh run view <id> --log`, unchanged: one line per log line, with
the job name, the step name and a UTC timestamp in front. All times below are UTC.

| File | Workflow | Run |
| --- | --- | --- |
| [2026-12-24-stellar-ops-51657186269.log](./2026-12-24-stellar-ops-51657186269.log) | The weekly watch, [.github/workflows/stellar-ops.yml](../../../.github/workflows/stellar-ops.yml) | [51657186269](https://github.com/getA-Identity/A-Identity/actions/runs/51657186269) |
| [2026-12-24-stellar-alerts-51657182095.log](./2026-12-24-stellar-alerts-51657182095.log) | The alert job, [.github/workflows/stellar-alerts.yml](../../../.github/workflows/stellar-alerts.yml) | [51657182095](https://github.com/getA-Identity/A-Identity/actions/runs/51657182095) |

Both runs were started by hand by our team (event `workflow_dispatch`), not by the schedule,
on the `main` branch at the commit the logs name in their checkout step (`f97717a6...`).
Neither run signs or submits a transaction on any network. The weekly watch only reads: the
ledger and our live backend. The alert job reads the two networks and writes in two places
outside the ledger: it opens GitHub issues and saves its cursor in the Actions cache.

## What was scanned before publishing

Both logs were scanned on 2026-12-24 for the shape of a Stellar secret key, GitHub tokens,
`Bearer` headers, `sk-` keys, e-mail addresses, home directory paths and URLs with a key or
token in the query. No secret was found and nothing was redacted. What the scan did match,
and why it stays:

- `/home/runner/...`: the working directory of GitHub's hosted runner, the same for every
  public repository. It names no person.
- `mcp@0.2.0`: the name and version of our backend package in npm's output, which the
  e-mail pattern matches.
- `***`: GitHub masks secrets in logs with three asterisks (`token: ***`,
  `AUTHORIZATION: basic ***`, `GITHUB_TOKEN: ***`). They are kept as GitHub wrote them.

The logs are not plain ASCII in one respect: GitHub puts a byte order mark (U+FEFF) in front
of the first timestamp of each step, 14 times in the weekly watch log and 11 times in the
alert job log. They are kept so that the files stay byte for byte what GitHub served. The
lines that show commands also carry terminal color codes.

## The weekly watch, run 51657186269

- Started 2026-12-24 at 19:57:45, by hand. Its one job ran from 19:57:54 to 19:58:29.
- It ended red (conclusion `failure`). Two of its gating checks went red, and both for the
  same cause: the Ed25519 verifier on mainnet, which the log calls a third-party deployment
  and the watch treats as gating, was about 37.8 days from archival, under the 45 day
  threshold.
- This is the first run of the watch that read the entries of the vault of mainnet journey
  run 1, `CCDUKAAC7UEBVW7YH6IUBFKBPAVKRHQAUADHKSJQNNDSJ655LLKKTIIQ`. The watch found it
  through its receipt, [pubnet-journey-vault-2026-12-24.json](../pubnet-journey-vault-2026-12-24.json).

Lines to look for, in the step `Rent watch (every entry the journey depends on)`, under
`stellar:pubnet  ledger now 66170172`:

```
  instance receipt vault (pubnet-journey-vault-2026-12-24.json)  CCDUKAAC7UEBVW7YH6IUBFKBPAVKRHQAUADHKSJQNNDSJ655LLKKTIIQ  [reported only]
           live until ledger 68242233, about 119.9 days, archives around 2027-04-23
  balance  receipt vault (pubnet-journey-vault-2026-12-24.json) USDC balance  CCDUKAAC7UEBVW7YH6IUBFKBPAVKRHQAUADHKSJQNNDSJ655LLKKTIIQ  [reported only]
           live until ledger 68242251, about 119.9 days, archives around 2027-04-23
  code     code 554219a7 (receipt vault (pubnet-journey-vault-2026-12-24.json); code new vaults instantiate against)
           live until ledger 68241789, about 119.9 days, archives around 2027-04-23
```

`[reported only]` means the watch prints the entry and does not fail the job on it. The two
vault entries carry that mark; the code entry `554219a7` (the v0.1.3 vault code) does not.

The check that went red, in the same step:

```
  instance Ed25519 verifier  CBOOZV2BK5OETGL4Q4KGEBESPRLJFN7DOFWDT7OZGLD7EQEZUVOWUEMC
           live until ledger 66824189, about 37.8 days, archives around 2027-01-31  WARNING: under 45 days
  code     code 60e8798d (Ed25519 verifier)
           live until ledger 66824189, about 37.8 days, archives around 2027-01-31  WARNING: under 45 days
  RED: 2 gating entries are within 45 days of archival. Extend with: stellar contract extend (see docs/chains/stellar-operations.mdx).
```

The testnet half of the same step ends with
`ok: every gating entry has more than 45 days left.`, so the red of this step is the two
mainnet lines above.

In the step `Key and balance calendar` the vault's balance is on this row:

```
| stellar:pubnet | vault balance | receipt vault (pubnet-journey-vault-2026-12-24.json) CCDUKA...TIIQ | 0.049 USDC | none | top up when low | report |
```

and the step ends with:

```
rows 64: alerting 2, unreadable 0, past a threshold but report-only 11
ALERT: stellar:pubnet rent: instance: Ed25519 verifier CBOOZV...UEMC: ledger 66824189, 37.8 days
ALERT: stellar:pubnet rent: code: code 60e8798d (Ed25519 verifier): ledger 66824189, 37.8 days
```

The calendar counts two alerting rows, the instance and the code of that one verifier. The
11 report-only rows are all `stellar:testnet` rows, archived or under the threshold; they
do not fail the job.

The last step, `Fail the job if a gating check went red`, sums it up:

```
archival=failure  allowlist=success  balance=success  calendar=failure  roles(warn only)=success
```

What this log does not show: it reads state at one moment (ledger 66170172 on mainnet,
about 19:58). It does not show whether anything was extended afterwards; that was not
checked for this file. The vault balance of 0.049 USDC is the balance at that moment.

## The alert job, run 51657182095

- Started 2026-12-24 at 19:57:43, by hand. Its one job ran from 19:57:58 to 19:58:23.
- It ended red (conclusion `failure`) on purpose: the job fails whenever it raises an alert,
  so that a raised alert cannot pass as a green run.
- No run of this workflow started by its schedule exists yet. Read on 2026-12-24 at 20:46,
  the workflow had three runs, all started by hand on 2026-12-24 (17:28:42, 17:31:09 and
  this one), all red.

Lines to look for, in the step `Read events and raise alerts`:

```
stellar:pubnet: ledgers 66168401 to 66170173 (cursor 66168413), 2 vault(s)
  vault events read: 4
  USDC transfers to payTo GARC7OFB read: 1
  fee payer GAFVDEN6 (X402_STELLAR_PUBNET_FEE_PAYER): 2.9976521 XLM, threshold 2 XLM
```

```
ALERT opened: [stellar-alert] set_policy on the stellar:pubnet receipt vault (pubnet-journey-vault-2026-12-24.json) CCDUKAAC
    https://github.com/getA-Identity/A-Identity/issues/137
ALERT opened: [stellar-alert] set_frozen on the stellar:pubnet receipt vault (pubnet-journey-vault-2026-12-24.json) CCDUKAAC
    https://github.com/getA-Identity/A-Identity/issues/138
cursor written: stellar:pubnet=66170173 stellar:testnet=6423727

alerts found 2: opened 2, already had an issue 0, prepared only 0
RED ON PURPOSE: an alert was raised. Read the issue.
```

The two issues are [#137](https://github.com/getA-Identity/A-Identity/issues/137) and
[#138](https://github.com/getA-Identity/A-Identity/issues/138). GitHub records both as
opened on 2026-12-24 at 19:58:20 by the workflow's own account, and both were open when
read on 2026-12-24 at 20:46.

What the alerts are about: two owner calls on the vault `CCDUKAAC...` during mainnet
journey run 1, made by the founder's own browser wallet: the call that set the limits
([eeaace5a...](https://stellar.expert/explorer/public/tx/eeaace5ace7c6659004b45042833ab23c71bd0bad839e44eb26f1ee9af376d41),
17:50:54) and the freeze
([ebfe29c0...](https://stellar.expert/explorer/public/tx/ebfe29c07cff01308a5a73e33d73574531dc78e5cc6920056650ca191047d10f),
17:53:49). The times are those of the owner account's transactions on Horizon, read on
2026-12-24 at 20:44. The log itself names the events and the issues, not the transaction
hashes; that these two transactions are the two events is our reading of the run 1 record,
[pubnet-2026-12-24-wallet-owner-run1.md](../../../reports/stellar-journey/mainnet-runs/pubnet-2026-12-24-wallet-owner-run1.md).

What this log does not show: the alerts were raised about two hours after the calls, by a
run a person started, not within minutes by the schedule. It shows that the job finds such
calls and opens issues once it runs. It does not show that the schedule works, and it does
not show an alert about a call made by anyone outside our team: the vault, its owner and
the calls are ours.
