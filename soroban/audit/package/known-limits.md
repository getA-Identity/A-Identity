# Known limits

Written 2026-12-24 for crate `agent-spend-policy` 0.1.1 on `soroban-sdk` 30.0.0. Each limit
is something the contract or its operation cannot do today. They are listed so an auditor
reads them from us first. Sources: `soroban/README.md`, `audit/` (the internal review of
2026-08-24 to 2026-08-25 and its decisions D-1 to D-5), `SECURITY.md`, the header comment of
`.github/workflows/stellar-ops.yml`, and reads made on 2026-12-24 where the text says so.

## 1. No external audit

The contract has had an internal, AI-assisted review with free tooling and a maintainer in
the loop. Its verdict was GO for small balances with conditions and NO-GO for anything
larger. That is not an audit. The planned path is an SCF Build Award application and then
SDF's Audit Bank; this package is the input to it.

## 2. No upgrade

There is no `upgrade` entrypoint and no call to `update_current_contract_wasm` (finding
A7-04, confirmed at bytecode level in August). This is deliberate: an upgrade path is a
second total-authority door. The cost is that a defect in a deployed vault cannot be patched
in place. The only remedy is `withdraw`, deploy a new vault, repoint, and that produces a new
contract id every time.

Consequence today: the one mainnet vault runs v0.1.0
(`155eb31c1867254eacbf1b7a4755164d15cc6b6f939644705ab6b8df61579239`, read from the ledger on
2026-12-24) and will keep the v0.1.0 refusal order (finding A3-02) for its whole life.

## 3. Permanent owner, no owner transfer

There is no `set_owner`. The address given to the constructor is the owner for the life of
the vault (findings A7-02 High and A1-01 Medium, accepted by decision D-1).

- A lost owner key, or a lost passkey on a smart account with no second signer, strands the
  balance permanently.
- A compromised owner key is total: the owner can `withdraw` everything, with no timelock.
- What can change is the account behind the address, not the address. A classic account can
  add signers and thresholds; a smart account can change its own signers if its code allows
  it. The mainnet vault's owner `GARC7OFBBQCZJ5N3LCI7HTTYJ2MMPDAFDNGIHSQMZ7EPJ5EAWQJ5R6I5`
  was made a 2-of-3 multisig account on 2026-08-25 this way.
- Residual stated in `SECURITY.md` as of 2026-09-15: the three signer keys of that account
  were in one local keystore. Whether that has changed is a question for the custody record,
  not something this package verified.
- The constructor takes the owner address without that address consenting (finding A7-05).
  Read `owner()`, `operator()` and `token()` back before funding a new vault (finding A1-04).

## 4. The owner is not bound by the policy

`owner_pay` bypasses the freeze, the ceiling and the allowlist. It is added to the day total
and is not limited by the cap (finding A5-01, accepted by decision D-4). The correct claim is:
the daily cap bounds the agent; the owner is bounded by the balance. A large `owner_pay` uses
up the agent's day.

## 5. The cap is a calendar UTC day, and zero means no bound

- Up to twice the daily cap can move within seconds around 00:00 UTC, once at the end of one
  day and once at the start of the next (findings A2-06 and A3-09; pinned by
  `arithmetic::two_full_daily_caps_can_move_across_a_utc_midnight_two_seconds_apart`).
- `daily_cap == 0`, `auto_approve_max == 0` and `session_key_expiry == 0` each mean "no
  bound". A vault deployed or set with a zero cap lets the operator spend the whole balance.
- The session key deadline is compared with `>`: a payment at exactly the expiry second goes
  through.
- `set_policy` writes all three fields at once with no compare-and-swap, so a writer working
  from a stale read overwrites a concurrent change (finding A5-06, open).
- The allowlist can be switched on while empty, which locks the agent out until the owner
  adds a payee (finding A5-07, open as a decision).

## 6. Instance TTL behaviour: rent cannot be prepaid through the contract

Every writing entrypoint calls `extend_ttl(LONG_TTL_THRESHOLD, LONG_TTL_EXTEND)` on the
instance entry: threshold 60 days, extension to 150 days, counted at 17,280 ledgers a day.

- The call does nothing while more than 60 days remain. Demonstrated on mainnet on
  2026-08-25: a `set_frozen(false)` landed at ledger 64,120,302 and the entry's
  live-until ledger did not move. So a vault cannot be "topped up and forgotten" by calling
  it.
- No view extends the instance entry. A vault that is funded and then left alone moves toward
  archival on a timer.
- Archival is not loss: an archived instance or persistent entry is restored with its value
  (protocol 23, CAP-0066), at the cost of rent and a restore step. Restoration was proven in
  test, not on a live network (`audit/UNCONFIRMED.md`).
- The permissionless route is the `ExtendFootprintTTL` operation, which anyone can submit for
  any entry and which is not gated by the contract's threshold. The project records three
  such extensions on mainnet in December 2026: the vault instance (transaction
  `07b771c8dfec476db581dc811402fdcbc3138029f79511993427829fece4a512`, 2026-12-16 UTC, live to
  ledger 69,144,633), the contract code (transaction
  `5c9368e1bf5cb9e590a21eb02b94d06cdf8061ee9f515f9629296d0a49c11bf7`, 2026-12-19 UTC, live to
  ledger 69,196,769) and the vault's USDC balance entry (2026-12-23, live to ledger
  69,251,717). This package cites them as recorded and did not re-read the entries.
- Three separate clocks matter for one vault: the instance entry, the contract code entry,
  and the vault's balance entry inside the USDC token contract. The contract can bump only
  the first. The balance entry has its own, shorter life
  (`durability::the_vault_balance_entry_has_its_own_shorter_clock_inside_the_token`).
- The day bucket is temporary: when it expires it is deleted, not archived. It is extended to
  a two-day floor on every write so that it outlives its own UTC day. If the network ever
  lowered `max_entry_ttl` to that floor, `pay` would trap untyped
  (`durability::pay_traps_untyped_if_the_network_lowers_max_entry_ttl_to_the_day_bucket_floor`).
- Validators can freeze ledger entries by a settings upgrade (CAP-0077). If a vault's entries
  were frozen, `withdraw` would be unreachable and no contract code could prevent it.

## 7. The allowlist is not enumerable, and a redeploy drops it

Each allowed payee is its own persistent entry keyed by address, so the instance entry cannot
grow without bound. The price is that no view lists the allowlist.

- A new vault starts with an empty allowlist and `allowlist_enabled = false`. Moving to a new
  vault silently drops the old one's allowlist (finding A7-01, open, mitigated).
- The `AllowlistSet` events that would let it be rebuilt leave RPC retention after about 7.9
  days.
- Mitigation in force (decision D-2 option A): `mcp/scripts/stellar-vault-allowlist.mjs`
  writes a snapshot to `soroban/releases/*-allowlist.json`, the redeploy runbook has a
  snapshot step, and the weekly `stellar-ops.yml` job checks the snapshot against the chain.
  The snapshot is a probed lower bound, not a replay of history.
- Passing the allowlist to the constructor (option C) changes the permanent constructor and is
  out of scope for v0.1.x.
- `is_allowed` is a view that writes: it extends the entry's TTL and the caller pays for it
  (findings A1-05 and A2-07).

## 8. Circle can freeze or claw back the vault's USDC

The vault holds Circle USDC through the Stellar Asset Contract. The issuer account has
`auth_revocable` set (read in August 2026), so Circle can freeze the vault's balance, and no
contract change can prevent it (finding A4-02, accepted by decision D-5). What bounds the
exposure is keeping balances small. The disclosure was declined for the proof page in August;
the SOW 3 legal pages are where it is meant to be stated to users.

## 9. The token boundary is trusted

- Any SEP-41 address is accepted at construction. A fee-on-transfer or rebasing token would
  break the accounting; settlement is not verified by a balance delta (finding A4-03, open).
- The token's error numbers overlap this contract's, so an error number alone does not say
  which contract refused (finding A4-01, open; renumbering is an ABI break and out of scope
  for v0.1.x).
- Three payee-side failures (for example a payee without a trustline) abort untyped from the
  token, and a muxed destination cannot be paid (finding A4-04, open).
- A failed `require_auth` is a host trap with no error number. There is no `NotOwner` or
  `NotOperator` code.

## 10. One key doing two jobs

A fee payer is a hot server key that signs every broadcast; an operator can spend a vault's
daily budget. Those are different threat models.

- **Testnet: still one key.** `GDZXSO4AOKPSHMQZMBNEEBQNYOIF7TWDPD7K2U5VAPKFN3QIAIELTAN6` is
  both the x402 fee payer (read from `/api/x402/stellar/status` on 2026-12-24) and the
  operator of the testnet vault (`soroban/releases/testnet-v0.1.0.json`).
- **Mainnet: split since 2026-09-15.** The live status endpoint, read on 2026-12-24, names
  `GAFVDEN6BC52WWPRPINOVENMXW3FU4LCSVVVA5C67RLPG4GAK6BE4SXY` as the mainnet broadcaster, and
  the mainnet vault's operator in its deploy receipt is
  `GDLAJM25YQRTIZOVZPVEM2GJ6L2I4OTZGY3HAWX3HGMPV7SM3QZONO4S`. The operator was not re-read
  from the ledger for this package.
- **A stale sentence to correct.** The header comment of `.github/workflows/stellar-ops.yml`
  still says "The pubnet x402 fee payer IS the pubnet vault operator". `soroban/README.md`,
  `SECURITY.md` and the live endpoint all say otherwise since 2026-09-15. The job's check
  itself reads the live state; only the comment is out of date.
- `mcp/scripts/stellar-key-roles.mjs` reports the overlap weekly and exits 1 only if a fee
  payer ever becomes a vault owner.
- On mainnet the x402 payTo is the vault owner account. That is where sales are meant to
  land, and it means the 2-of-3 account also receives revenue.

## 11. Evidence limits

- Events are not asserted by any committed test (INV-21, logged as N-01).
- A failing token transfer is not exercised by any committed test (INV-12).
- Fuzzing is shallow by fuzzing standards, and no seed corpus is committed. See
  `results.md` for what ran on 2026-12-24.
- The Soroban static analyzers we could try did not produce a usable result. See
  `results.md` for each tool and its stated reason.
- The clippy security lint set (`unwrap_used`, `expect_used`, `panic`, `indexing_slicing`,
  `arithmetic_side_effects`) is not enforced. Four `unwrap()` calls read instance storage in
  `storage.rs`; the review judged them unreachable because an archived instance entry is
  restored with its value (finding A6-03, accepted as a measurement).
- Refusals have no transaction hash unless a refused call is submitted on purpose, because
  clients simulate first.
- Wasm builds are not claimed to be bit-reproducible across machines. Receipts and a CI hash
  gate stand in for that claim.
- What the internal review could not confirm is listed in `audit/UNCONFIRMED.md`.
