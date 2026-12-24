# Invariants and the tests that hold them

Written 2026-12-24 for crate `agent-spend-policy` 0.1.1 on `soroban-sdk` 30.0.0, commit
`1339c9c584fb2fd4d86406c8feb903d2005f887a`.

The 22 invariants and their numbering are those of the internal review
(`audit/00-threat-model.md`, section 7), so every finding id that cites `INV-nn` still
resolves. The mapping to tests below is new. Each test is named `module::function` as it
lives in `soroban/contracts/agent-spend-policy/src/test/<module>.rs`, and every name was
taken from the output of the test run of 2026-12-24
(`soroban/audit/2026-12-24/cargo-test.txt`: 107 passed, 0 failed, 1 ignored).

Where an invariant is not held by a committed test, the row says so. Three rows do.

Other evidence named in the table:

- **NC** is a negative control in `soroban/audit/run-negative-controls.mjs`: the guard is
  deleted, the suite is run, and the suite must go red. Six controls exist:
  `operator-require-auth`, `owner-require-auth`, `negative-amount-guard`, `checked-add`,
  `self-payee-guard`, `day-bucket-ttl-extension`.
- **CA** is a `const` assertion in `src/storage.rs` that fails the build.
- **FZ** is the fuzz target `fuzz/fuzz_targets/policy_ladder.rs`.

## Authorization

| Id | Invariant | Held by |
| --- | --- | --- |
| INV-01 | `pay` succeeds only if the address stored under `Operator` authorized the invocation. No argument may substitute for it. | `auth::pay_requires_exactly_the_operator_and_nothing_else`, `auth::pay_without_any_auth_fails`, `auth::a_funded_stranger_signing_for_itself_cannot_pay`, `auth::the_operator_is_read_from_storage_not_from_an_argument`, `auth::the_owner_cannot_call_pay`, `auth::the_operator_never_authorizes_the_token_transfer`. NC `operator-require-auth` |
| INV-02 | `owner_pay`, `withdraw`, `set_policy`, `set_allowed`, `set_operator`, `set_session_key_expiry` and `set_frozen` succeed only if the address stored under `Owner` authorized the invocation. | `auth::every_owner_setter_without_auth_fails`, `auth::the_operator_cannot_call_any_owner_function`, `auth::owner_pay_is_authorized_by_the_owner_not_the_operator`, `auth::owner_pay_without_any_auth_fails`, `auth::withdraw_without_any_auth_fails`. NC `owner-require-auth`. Gap: `set_allowed` is covered by the no-auth test only, not by the wrong-signer loop (finding A1-07, open) |
| INV-03 | `Owner != Operator` holds at construction and after every `set_operator`. | `amounts::the_constructor_refuses_an_owner_that_is_also_the_operator`, `behaviour::the_owner_and_the_operator_may_never_be_the_same_address`, `behaviour::set_operator_rotates_who_may_spend` |
| INV-04 | No view function mutates policy state or moves value. | `durability::no_view_extends_the_instance_ttl_but_every_writer_does`, `views::every_view_agrees_with_the_state_the_ladder_uses`. Known exception, pinned on purpose: `durability::the_is_allowed_view_writes_a_ttl_extension_and_the_caller_pays_for_it` (a TTL write, not a policy write; findings A1-05 and A2-07) |

## Money

| Id | Invariant | Held by |
| --- | --- | --- |
| INV-05 | For any UTC day `d` with `daily_cap != 0`, the sum of all amounts successfully moved by `pay` on day `d` is `<= daily_cap`. `owner_pay` is charged to the day and not limited by it. | `behaviour::pay_above_the_daily_cap_returns_daily_cap_exceeded`, `behaviour::the_cap_is_cumulative_across_several_payments_in_one_day`, `arithmetic::a_payment_of_the_last_remaining_unit_succeeds`, `arithmetic::the_operator_ladder_holds_its_money_invariants_over_a_boundary_sweep`, `arithmetic::a_daily_cap_of_i128_max_still_admits_a_payment`, `behaviour::owner_pay_is_counted_by_the_daily_cap_without_being_limited_by_it`. FZ asserts `spent_today <= daily_cap`. The day boundary is pinned, not hidden: `arithmetic::two_full_daily_caps_can_move_across_a_utc_midnight_two_seconds_apart`, `durability::two_payments_straddling_utc_midnight_each_get_a_full_cap_and_no_more`, `time::the_cap_resets_at_utc_midnight_not_24h_after_the_first_spend`. The one ignored test, `arithmetic::inv_05_as_written_the_sum_of_pay_and_owner_pay_stays_under_the_cap`, states the older and false wording and is kept ignored by decision D-4 |
| INV-06 | Every amount successfully moved by `pay` is `<= auto_approve_max` when `auto_approve_max != 0`. | `behaviour::pay_above_the_auto_approve_ceiling_returns_above_auto_approve`, `arithmetic::a_zero_cap_alone_means_unbounded_while_the_ceiling_still_binds`, `arithmetic::the_operator_ladder_holds_its_money_invariants_over_a_boundary_sweep` |
| INV-07 | `withdraw` never changes `SpentOnDay`. | `behaviour::owner_withdraw_moves_the_balance_and_does_not_touch_the_day` |
| INV-08 | No entrypoint moves more than the vault's balance at the moment of the call. | `behaviour::paying_more_than_the_vault_holds_returns_insufficient_balance`, `arithmetic::one_unit_over_the_balance_is_refused_on_every_money_path`, `arithmetic::paying_exactly_the_vault_balance_succeeds`, `arithmetic::owner_pay_of_exactly_the_vault_balance_succeeds`, `arithmetic::withdrawing_exactly_the_vault_balance_succeeds`, `arithmetic::the_owner_ladder_holds_its_money_invariants_over_a_boundary_sweep` |
| INV-09 | Every amount that moves value is strictly positive. | `amounts::pay_with_zero_returns_invalid_amount`, `amounts::pay_with_a_negative_amount_returns_invalid_amount`, `amounts::pay_with_i128_min_returns_invalid_amount`, `amounts::owner_pay_and_withdraw_reject_negative_amounts_too`, `arithmetic::every_money_path_refuses_every_negative_amount`, `arithmetic::the_pure_ladder_never_accepts_a_non_positive_amount`. NC `negative-amount-guard` |
| INV-10 | `pay`, `owner_pay` and `withdraw` never transfer to the vault's own address or to the token's address. | `errors::paying_the_vault_or_the_token_returns_invalid_payee`, `arithmetic::a_doubly_invalid_input_names_the_same_first_reason_on_every_money_path`. NC `self-payee-guard` |
| INV-11 | `SpentOnDay(d)` is monotonically non-decreasing while day `d` is current. | `behaviour::happy_path_operator_pay_moves_the_token_and_charges_the_day`, `behaviour::the_cap_is_cumulative_across_several_payments_in_one_day`, `amounts::the_day_accumulator_uses_checked_add_and_returns_math_overflow`, `arithmetic::the_exact_overflow_boundary_is_off_by_nothing`. FZ asserts `spent_today >= 0`. NC `checked-add`. Follows from INV-09 plus `checked_add`: only strictly positive amounts are added |
| INV-12 | A transfer that fails leaves `SpentOnDay` unchanged (atomicity). | **Not held by a committed test.** It rests on the host rolling back the whole invocation. `availability::a_refused_payment_writes_nothing` covers a refusal by the ladder, which is not the same event as the token's `transfer` trapping. The review exercised a failing token in probe tests that were archived, not added to the suite (`audit/tool-output/A4-hostile-token-tests.rs`) |

## Policy semantics

| Id | Invariant | Held by |
| --- | --- | --- |
| INV-13 | While `Frozen`, `pay` always fails; `owner_pay` and `withdraw` still work. | `behaviour::pay_while_frozen_returns_frozen`, `behaviour::owner_pay_bypasses_the_ceiling_the_allowlist_and_the_freeze`, `availability::withdraw_is_reachable_in_every_reachable_state`, `views::frozen_reports_both_states_and_follows_the_setter` |
| INV-14 | While `SessionKeyExpiry != 0 && now > SessionKeyExpiry`, `pay` always fails; owner paths are unaffected. | `time::pay_after_the_session_key_expires_returns_session_key_expired`, `time::a_payment_at_exactly_the_expiry_second_still_goes_through`, `time::the_owner_revokes_the_session_key_by_setting_it_into_the_past`, `views::session_key_expiry_reports_the_stored_deadline_and_zero_means_unbounded` |
| INV-15 | While `AllowlistEnabled`, `pay` succeeds only to a payee with a live `Allowed` entry; `owner_pay` bypasses the allowlist. | `behaviour::pay_to_an_unallowlisted_payee_returns_payee_not_allowed`, `behaviour::owner_pay_bypasses_the_ceiling_the_allowlist_and_the_freeze`, `durability::an_archived_allowlist_entry_comes_back_still_allowed`, `durability::a_revoked_payee_leaves_no_residue_in_any_durability`, `durability::revoking_a_payee_that_was_never_allowed_is_a_no_op`, `storage_shape::removing_an_allowlist_entry_deletes_it_rather_than_storing_false`, `views::allowlist_enabled_reports_both_states_and_follows_set_policy` |
| INV-16 | A zero `daily_cap`, a zero `auto_approve_max` and a zero `SessionKeyExpiry` each mean "no bound", never "bound of zero". | `behaviour::a_zero_cap_and_a_zero_ceiling_both_mean_unbounded`, `arithmetic::a_zero_cap_alone_means_unbounded_while_the_ceiling_still_binds`, `arithmetic::a_zero_ceiling_alone_means_unbounded_while_the_cap_still_binds`, `arithmetic::a_zero_session_key_expiry_means_unbounded_after_a_real_one_was_set`, `arithmetic::the_pure_ladder_treats_each_zero_as_no_bound_at_extreme_inputs`, `arithmetic::set_policy_accepts_a_zero_cap_and_a_zero_ceiling`, `time::a_session_key_expiry_of_zero_means_no_time_bound` |
| INV-17 | The refusal ladder order is fixed and observable: `InvalidAmount`, `InvalidPayee`, `Frozen`, `SessionKeyExpired`, `PayeeNotAllowed`, `AboveAutoApprove`, `MathOverflow`, `DailyCapExceeded`, `InsufficientBalance`; `owner_pay` and `withdraw` keep the same order for the rungs they have. | `errors::the_gate_order_matches_the_solidity_original`, `arithmetic::the_whole_operator_ladder_fires_in_order_including_the_last_two_rungs`, `arithmetic::math_overflow_is_reported_before_the_daily_cap_and_the_balance`, `arithmetic::the_daily_cap_is_reported_before_the_balance`, `arithmetic::the_owner_ladder_overflows_by_name_rather_than_panicking`, `arithmetic::a_doubly_invalid_input_names_the_same_first_reason_on_every_money_path`. Holds for a v0.1.1 or later wasm only: the mainnet vault runs v0.1.0, where `pay` and `owner_pay` check the payee before the amount (finding A3-02) |

## Durability and liveness

| Id | Invariant | Held by |
| --- | --- | --- |
| INV-18 | `SpentOnDay(d)` survives to the end of UTC day `d`. | `durability::the_day_bucket_outlives_its_own_day_and_then_expires`, `durability::the_first_write_of_a_day_reaches_the_two_day_floor_on_both_networks`, `durability::the_day_bucket_floor_tolerates_a_close_time_down_to_2_5_seconds`, `durability::a_later_payment_the_same_day_re_arms_the_floor`, `durability::the_bucket_threshold_is_never_above_the_created_ttl_on_either_network`, `arithmetic::the_day_bucket_outlives_its_own_day_with_a_full_day_to_spare`, `arithmetic::the_ttl_constants_are_the_numbers_the_safety_argument_rests_on`, `storage_shape::the_day_bucket_survives_the_rest_of_its_own_day`, `time::an_expired_day_bucket_reads_as_zero_rather_than_erroring`, `storage_shape::a_bucket_from_a_past_day_is_gone_and_reads_as_zero`. CA: `DAY_BUCKET_TTL_EXTEND >= 2 * 17_280` and `DAY_BUCKET_TTL_THRESHOLD <= DAY_BUCKET_TTL_EXTEND`. NC `day-bucket-ttl-extension`. Stated limit: `durability::pay_traps_untyped_if_the_network_lowers_max_entry_ttl_to_the_day_bucket_floor` |
| INV-19 | The instance entry cannot grow without bound. No key whose count is driven by untrusted input lives in instance storage. | `durability::the_instance_map_stays_nine_keys_under_untrusted_input`, `storage_shape::two_hundred_allowlist_entries_do_not_grow_the_instance_entry`, `storage_shape::the_day_accumulator_is_temporary_and_never_instance`, `storage_shape::allowlist_entries_are_independent_persistent_entries`, `durability::every_datakey_variant_is_a_distinct_storage_key`, `durability::the_same_key_in_three_durabilities_is_three_entries` |
| INV-20 | `withdraw` remains reachable for the owner for as long as the vault holds a balance. | `availability::withdraw_is_reachable_in_every_reachable_state`, `durability::withdraw_still_works_after_every_other_entry_has_lapsed`, `durability::an_archived_instance_entry_is_restored_not_lost`, `durability::the_instance_bump_clamps_instead_of_trapping`, `durability::the_instance_entry_gets_its_life_from_the_network_on_pubnet`, `durability::the_instance_entry_gets_the_code_floor_on_testnet`, `storage_shape::the_instance_ttl_is_extended_by_a_payment`, `arithmetic::a_payment_leaves_the_instance_entry_above_a_literal_floor`, `availability::worst_case_pay_fits_the_pubnet_budget`. CA: `LONG_TTL_THRESHOLD > 0 && LONG_TTL_EXTEND > LONG_TTL_THRESHOLD`, and both floors below `max_entry_ttl`. Outside the contract's reach and pinned as such: `durability::the_vault_balance_entry_has_its_own_shorter_clock_inside_the_token`. Not demonstrated on a live network: restoring an archived instance entry (listed in `audit/UNCONFIRMED.md`) |

## Integrity of the record

| Id | Invariant | Held by |
| --- | --- | --- |
| INV-21 | Every successful state change emits exactly one event naming what changed. | **Not held by a committed test.** No test in `src/test/` reads `env.events()`. The events are visible in the recorded `test_snapshots/` files, which the SDK rewrites on each run and does not compare, so they are a record and not an assertion. Found while writing this mapping on 2026-12-24; logged as N-01 in `remediation-log.md`. Reading the source instead: each of the 8 state-changing entrypoints reaches exactly one `publish` call, after its last fallible step (7 call sites; `pay` and `owner_pay` share the one in `settle`). The constructor publishes nothing |
| INV-22 | Error codes are stable: a given numeric code always means the same condition. | `errors::error_discriminants_are_frozen`, `errors::every_policy_error_is_reachable_through_the_public_abi`, `errors::every_gate_returns_a_typed_error_rather_than_trapping`. Limit: the token's own error numbers overlap this contract's, so a number alone does not say which contract refused (finding A4-01, open) |

## Supporting properties without a number in the August model

| Property | Held by |
| --- | --- |
| The constructor refuses a negative cap or ceiling, and `set_policy` does too | `amounts::the_constructor_refuses_a_negative_daily_cap`, `amounts::the_constructor_refuses_a_negative_auto_approve_ceiling`, `amounts::set_policy_refuses_a_negative_policy` |
| The UTC day index is `timestamp / 86400` and is safe at both ends of `u64` | `time::the_day_index_is_the_timestamp_divided_by_86400`, `arithmetic::the_day_index_is_safe_at_both_ends_of_u64` |
| A refusal writes nothing, including no TTL bump that survives | `availability::a_refused_payment_writes_nothing` |
| An allowlist entry's lifetime on each network | `durability::an_allowlist_entry_lives_on_the_network_minimum_on_pubnet_and_the_code_floor_on_testnet` |
| `decimals()` is the token's value, stored once | `views::every_view_agrees_with_the_state_the_ladder_uses` |

## Count

108 test functions: 107 run and pass, 1 is ignored by decision (D-4). Every one of the 107 is
named in a row above, checked by script against the test run. 20 of the 22 invariants have at
least one committed test; INV-12 and INV-21 have none, and INV-02 has the one named gap.
