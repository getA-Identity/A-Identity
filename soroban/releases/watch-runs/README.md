# Logs of the Stellar watch jobs

This directory keeps the full logs of single runs of our two Stellar watch workflows. It
exists because the page of a workflow run on GitHub is public, but GitHub shows the log of a
run only to signed-in readers. A reader without an account can read the same lines here.

Each file is the output of `gh run view <id> --log`, unchanged: one line per log line, with
the job name, the step name and a UTC timestamp in front. All times below are UTC.

Added on 2026-12-25: one file differs in the step name. For run 51675921669 the command
printed `UNKNOWN STEP` where the step name stands, on every line, when it was run on
2026-12-25 at 02:16 and again at 02:24; the two outputs were the same byte for byte. The
file is kept as the command printed it. Where a step begins can still be read from the
lines themselves: a step that runs a command or an action opens with a `##[group]Run ...`
line, and the log has seven of them.

| File | Workflow | Run |
| --- | --- | --- |
| [2026-12-24-stellar-ops-51657186269.log](./2026-12-24-stellar-ops-51657186269.log) | The weekly watch, [.github/workflows/stellar-ops.yml](../../../.github/workflows/stellar-ops.yml) | [51657186269](https://github.com/getA-Identity/A-Identity/actions/runs/51657186269) |
| [2026-12-24-stellar-alerts-51657182095.log](./2026-12-24-stellar-alerts-51657182095.log) | The alert job, [.github/workflows/stellar-alerts.yml](../../../.github/workflows/stellar-alerts.yml) | [51657182095](https://github.com/getA-Identity/A-Identity/actions/runs/51657182095) |
| [2026-12-24-stellar-ops-51635301796.log](./2026-12-24-stellar-ops-51635301796.log) (added on 2026-12-25) | The weekly watch | [51635301796](https://github.com/getA-Identity/A-Identity/actions/runs/51635301796), the earlier of the watch's two runs of 2026-12-24 |
| [2026-12-24-stellar-alerts-51675921669.log](./2026-12-24-stellar-alerts-51675921669.log) (added on 2026-12-25) | The alert job | [51675921669](https://github.com/getA-Identity/A-Identity/actions/runs/51675921669), the first run of the alert job started by its schedule |
| [2026-12-25-stellar-alerts-51711611768.log](./2026-12-25-stellar-alerts-51711611768.log) (added on 2026-12-25) | The alert job | [51711611768](https://github.com/getA-Identity/A-Identity/actions/runs/51711611768), the second run of the alert job started by its schedule, the one that raised the alerts for mainnet journey run 2 |

Each file is named for the day its run happened, not for the day the file was added:
2026-12-24 for the first four, 2026-12-25 for run 51711611768.

The first two runs in the table (51657186269 and 51657182095) were started by hand by our
team (event `workflow_dispatch`), not by the schedule, on the `main` branch at the commit the
logs name in their checkout step (`f97717a6...`). Of the three logs added on 2026-12-25, run
51635301796 was started by hand too, at commit `3c414ef1...`, and runs 51675921669 and
51711611768 were started by the schedule (event `schedule`), at commits `896de67b...` and
`cb28ea18...`. None of the five runs signs or submits a transaction on any network. The weekly watch only reads: the ledger and our live
backend. The alert job reads the two networks and writes in two places outside the ledger:
it opens GitHub issues and saves its cursor in the Actions cache.

## What was scanned before publishing

The first two logs (runs 51657186269 and 51657182095) were scanned on 2026-12-24 for the
shape of a Stellar secret key, GitHub tokens,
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
of the first timestamp of each step, 14 times in the log of run 51657186269 and 11 times in
the log of run 51657182095. They are kept so that the files stay byte for byte what GitHub served. The
lines that show commands also carry terminal color codes.

Added on 2026-12-25: the first two logs added that day (runs 51635301796 and 51675921669)
were scanned the same way on 2026-12-25, before they were saved, and the alert job log was
also read line by line. No secret was found and nothing was redacted. The scan matched the same three things as above
(`/home/runner/...`, `mcp@0.2.0` and the `***` masks) and, in the weekly watch log, the
names of two settings that are not set (`CCTP_STELLAR_PUBNET_SECRET` and
`CCTP_STELLAR_TESTNET_SECRET`, each on a line that says `not configured`) and one line of
help text that names a CLI key alias, not a key. Every 56-character string in the two logs
that looks like a Stellar key starts with `G` or `C`: public accounts and contracts. The
byte order mark stands 14 times in the log of run 51635301796 and once in the log of run
51675921669, which has no step names (see above).

Added later on 2026-12-25: the log of run 51711611768 was saved on 2026-12-25 at 02:51 and
scanned the same way right after, before it was kept; its alert step was also read line by
line. The command was run again at 02:55 and printed the same bytes. No secret was found
and nothing was redacted. The scan matched the same three things as above
(`/home/runner/...`, `mcp@0.2.0` and the `***` masks) and two lines of GitHub's own job
setup that carry the words without a value (`GITHUB_TOKEN Permissions` and
`Secret source: Actions`). The log holds no 56-character string at all: it names accounts
and the vault by their first eight characters only. This log has its step names, and the
byte order mark stands in it 11 times.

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

## The weekly watch, run 51635301796 (added on 2026-12-25)

- Started 2026-12-24 at 17:33:06, by hand, on `main` at commit `3c414ef1...`. Its one job
  ran from 17:33:14 to 17:33:51. It is the earlier of the watch's two runs of that day and
  not the first run of the workflow, which has run since September 2026.
- It ended red (conclusion `failure`), for the same cause as the run of 19:57 above: the
  Ed25519 verifier on mainnet, about 37.9 days from archival at this read, under the 45 day
  threshold. Two gating checks went red, the rent watch and the calendar.
- The calendar was red on two rows, the instance and the code of that one verifier. The
  error note GitHub shows on the page of the run speaks of "a row". The log has the count
  and, under it, the two lines that name the two rows, in the step
  `Key and balance calendar`:

```
rows 60: alerting 2, unreadable 0, past a threshold but report-only 11
ALERT: stellar:pubnet rent: instance: Ed25519 verifier CBOOZV...UEMC: ledger 66824189, 37.9 days
ALERT: stellar:pubnet rent: code: code 60e8798d (Ed25519 verifier): ledger 66824189, 37.9 days
```

The note on the run's page, as the last step of the log prints it:

```
##[error]The key and balance calendar has a row under its threshold or unreadable:
```

The rent watch step of the same run, under `stellar:pubnet  ledger now 66168435`, shows the
same two entries and ends with:

```
  RED: 2 gating entries are within 45 days of archival. Extend with: stellar contract extend (see docs/chains/stellar-operations.mdx).
```

and the last step sums it up as the later run does:

```
archival=failure  allowlist=success  balance=success  calendar=failure  roles(warn only)=success
```

What this log does not show: the vault of mainnet journey run 1. The run read mainnet at
ledger 66168435, about 17:33, and that vault was created at 17:49:59 in ledger 66168634, so
no line of this log names it. The log reads state at one moment and does not show whether
anything was extended afterwards; that was not checked for this file.

## The alert job, run 51657182095

- Started 2026-12-24 at 19:57:43, by hand. Its one job ran from 19:57:58 to 19:58:23.
- It ended red (conclusion `failure`) on purpose: the job fails whenever it raises an alert,
  so that a raised alert cannot pass as a green run.
- Read on 2026-12-24 at 20:46, no run of this workflow started by its schedule existed yet:
  the workflow had three runs, all started by hand on 2026-12-24 (17:28:42, 17:31:09 and
  this one), all red.
- Added on 2026-12-25: the line above is the reading of 2026-12-24 at 20:46. A run started
  by the schedule followed at 22:10:19 the same day, and a second at 02:44:49 on
  2026-12-25; each has its own section below.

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

## The alert job, run 51675921669 (added on 2026-12-25)

- Started 2026-12-24 at 22:10:19 by the schedule (event `schedule`), on `main` at commit
  `896de67b...`. Its one job ran from 22:10:27 to 22:10:51.
- It ended green (conclusion `success`): it found nothing new, raised no alert and opened no
  issue. GitHub's record of the run marks the step that fails the run on an alert as
  skipped.
- It is the first run of this workflow that the schedule started. The schedule asks for two
  runs an hour (minutes 7 and 37). Read on 2026-12-25 at 02:25, this was still the only
  scheduled run: the workflow had four runs, three started by hand and this one.
- Added later on 2026-12-25: the schedule started a second run at 02:44:49, four hours and
  34 minutes after this one. It is the next section.

The step names are missing from this log (see the head of this file). The lines to look
for come after the line `##[group]Run set +e`:

```
stellar:pubnet: ledgers 66170161 to 66171763 (cursor 66170173), 2 vault(s)
  vault events read: 0
  USDC transfers to payTo GARC7OFB read: 1
  fee payer GAFVDEN6 (X402_STELLAR_PUBNET_FEE_PAYER): 2.9964417 XLM, threshold 2 XLM
stellar:testnet: ledgers 6423715 to 6425317 (cursor 6423727), 8 vault(s)
  vault events read: 0
  USDC transfers to payTo GBMRWLL7 read: 0
  fee payer GDZXSO4A (X402_STELLAR_TESTNET_FEE_PAYER): 9839.2011955 XLM, threshold 100 XLM
cursor written: stellar:pubnet=66171763 stellar:testnet=6425317

alerts found 0: opened 0, already had an issue 0, prepared only 0
ok: nothing new.
```

The run started where the run of 19:57 had stopped: the log says the cursor was restored
from the cache key `stellar-alerts-cursor-51657182095-1`.

What this log does not show: an alert. It shows that the schedule started the job once and
that the job ran through and raised nothing: it read no vault event, and one USDC transfer
to our receiving account on mainnet, for which it raised no alert. It does not show that
the schedule keeps the half hour it asks for: in the four hours after this run the schedule
started no other. It does not show a low fee payer alert either: the balance was above the
threshold. And it says nothing about mainnet journey run 2 of 2026-12-25 (01:57 to 01:59),
which came after it: the three `set_frozen` calls and the withdrawal of that run are owner
calls on a vault the job watches, and read on 2026-12-25 at 02:25 no run of the job had
happened since this one, so no alert existed for them. By design the run that reads them
opens issues and ends red.

Added later on 2026-12-25: that run came at 02:44:49, started by the schedule
([51711611768](https://github.com/getA-Identity/A-Identity/actions/runs/51711611768)). It
resumed from the cursor this run saved, opened issues 140 to 143 for those four calls at
02:45 and ended red on purpose. Its log is in this directory and has the next section.

## The alert job, run 51711611768 (added on 2026-12-25)

- Started 2026-12-25 at 02:44:49 by the schedule (event `schedule`), on `main` at commit
  `cb28ea18...`. Its one job ran from 02:44:54 to 02:45:18.
- It ended red (conclusion `failure`) on purpose: it raised four alerts and opened four
  issues. GitHub's record of the run marks the step
  `Fail the run when an alert was raised or a read failed` as failed.
- It is the second run of this workflow that the schedule started, four hours and 34
  minutes after the first (22:10:19 on 2026-12-24), where the schedule asks for two runs an
  hour (minutes 7 and 37). Read on 2026-12-25 at 02:51, the workflow had five runs: three
  started by hand on 2026-12-24 and two started by the schedule.

This log has its step names. Lines to look for, in the step `Read events and raise alerts`:

```
stellar:pubnet: ledgers 66171751 to 66175054 (cursor 66171763), 2 vault(s)
  vault events read: 5
  USDC transfers to payTo GARC7OFB read: 1
  fee payer GAFVDEN6 (X402_STELLAR_PUBNET_FEE_PAYER): 2.9964417 XLM, threshold 2 XLM
stellar:testnet: ledgers 6425305 to 6428610 (cursor 6425317), 8 vault(s)
  vault events read: 0
  USDC transfers to payTo GBMRWLL7 read: 0
  fee payer GDZXSO4A (X402_STELLAR_TESTNET_FEE_PAYER): 9839.2011955 XLM, threshold 100 XLM
```

```
ALERT opened: [stellar-alert] set_frozen on the stellar:pubnet receipt vault (pubnet-journey-vault-2026-12-24.json) CCDUKAAC
    https://github.com/getA-Identity/A-Identity/issues/140
ALERT opened: [stellar-alert] set_frozen on the stellar:pubnet receipt vault (pubnet-journey-vault-2026-12-24.json) CCDUKAAC
    https://github.com/getA-Identity/A-Identity/issues/141
ALERT opened: [stellar-alert] set_frozen on the stellar:pubnet receipt vault (pubnet-journey-vault-2026-12-24.json) CCDUKAAC
    https://github.com/getA-Identity/A-Identity/issues/142
ALERT opened: [stellar-alert] withdraw on the stellar:pubnet receipt vault (pubnet-journey-vault-2026-12-24.json) CCDUKAAC
    https://github.com/getA-Identity/A-Identity/issues/143
cursor written: stellar:pubnet=66175054 stellar:testnet=6428610

alerts found 4: opened 4, already had an issue 0, prepared only 0
RED ON PURPOSE: an alert was raised. Read the issue.
```

The run started where the scheduled run of 22:10 had stopped: the log says the cursor was
restored from the cache key `stellar-alerts-cursor-51675921669-1`.

The four issues are [#140](https://github.com/getA-Identity/A-Identity/issues/140),
[#141](https://github.com/getA-Identity/A-Identity/issues/141),
[#142](https://github.com/getA-Identity/A-Identity/issues/142) and
[#143](https://github.com/getA-Identity/A-Identity/issues/143). GitHub records #140 and #141
as opened on 2026-12-25 at 02:45:14 and #142 and #143 at 02:45:15, all four by the
workflow's own account, and all four were open when read on 2026-12-25 at 02:54.

What the alerts are about: the four owner calls on the vault `CCDUKAAC...` of mainnet
journey run 2 of 2026-12-25, each signed by the vault's owner account, which is the
founder's:

| Issue | Call | Transaction | Ledger closed |
| --- | --- | --- | --- |
| #140 | `set_frozen`, unfreeze, made before the script started | [8ceb4f75...](https://stellar.expert/explorer/public/tx/8ceb4f7537e1ce3ff379cca1fc372dd1a9126e8a719a9672de45dc2e17253b93) | 01:57:34 |
| #141 | `set_frozen`, freeze | [298ff8d0...](https://stellar.expert/explorer/public/tx/298ff8d0bc31b0ceffead82b6053ed31f931035258eea44369b3680d2eb84c5f) | 01:58:09 |
| #142 | `set_frozen`, unfreeze | [9814a5fe...](https://stellar.expert/explorer/public/tx/9814a5fe3f2e5b7023eef7abf1b9dc0cd6be922783340b4421e3b60b92afa271) | 01:58:29 |
| #143 | `withdraw`, 0.048 USDC back to the owner's account | [6a033d19...](https://stellar.expert/explorer/public/tx/6a033d19f604ea4c8c827533780625eddb5003d390aad2018aae4288619f2de0) | 01:58:59 |

The log itself names the events and the issues, not the transaction hashes. Here the tie
is not our reading: each issue names its transaction, its ledger, the time the ledger
closed and the event with its data (`frozen` false, true and false, and `amount` 480000,
which is 0.048 USDC). The hash, the time and the direction of each row are copied from the
four issues, read on 2026-12-25 between 02:52 and 02:53. That the first call came before
the script started, and that the withdrawal went to the owner's own account, is from the
record of that run,
[pubnet-2026-12-25-wallet-owner-run2.md](../../../reports/stellar-journey/mainnet-runs/pubnet-2026-12-25-wallet-owner-run2.md).

The fifth vault event the log counts raised no alert. Read from Stellar RPC on 2026-12-25
at 02:53, the vault has five events from ledger 66171751 on: the four above and one `paid`
event at 01:57:49, the agent's payment of 0.001 USDC in the same run
([16e6afe8...](https://stellar.expert/explorer/public/tx/16e6afe83da5cb8f74841b706fbc193f9d67cb7fa6c6d72c7cf95446953fb6f0)).
A payment is alerted on only at or above the large payment threshold, 0.25 USDC on mainnet.
The one USDC transfer to our receiving account that the log counts raised no alert either;
the log does not name it.

What this log does not show: an alert within the half hour the schedule asks for. The four
issues were opened about 46 to 48 minutes after their calls (01:57:34 to 01:58:59 for the
calls, 02:45:14 and 02:45:15 for the issues). It does not show that the schedule keeps the
half hour: read on 2026-12-25 at 02:51, the schedule had started two runs, and they are
four hours and 34 minutes apart. It does not
show an alert about a call made by anyone outside our team: the vault, its owner and the
calls are ours. It does not show a large payment alert or a low fee payer alert: read on
2026-12-25 at 02:54, the twelve issues labeled `stellar-alert` are the five of the first
run by hand (a testnet rehearsal vault), the test alert, #137 and #138, and these four.
And it says nothing about the two payments the vault refused in run 2 (over the cap, and
while frozen): the job is built to alert on owner calls, large payments and a low fee
payer ([docs/chains/stellar-operations.mdx](../../../docs/chains/stellar-operations.mdx)),
and the log has no line about a refused payment.
