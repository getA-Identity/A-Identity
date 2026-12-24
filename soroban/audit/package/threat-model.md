# Threat model: AgentSpendPolicy on Soroban and the system around it

Written 2026-12-24 for the source at commit `1339c9c584fb2fd4d86406c8feb903d2005f887a`
(crate 0.1.1, `soroban-sdk` 30.0.0). It extends the contract-only model of the internal
review (`audit/00-threat-model.md`, 2026-08-24) to the off-chain actors that hold a key or
sit on a path to the vault. Where a threat is already an internal finding, its id is given;
the status of every id is in `remediation-log.md`.

Method: STRIDE (Spoofing, Tampering, Repudiation, Information disclosure, Denial of service,
Elevation of privilege), once per actor and once per entrypoint. "Held by" names the control
that answers the threat today. "Residual" names what is left.

## 1. Assets

1. The vault's token balance (Circle USDC). Bounded only by what the owner funds.
2. The agent's daily budget. Burning it without moving value denies the agent for the rest
   of the UTC day.
3. Reachability of `withdraw`. There is no upgrade path, so a vault that cannot be withdrawn
   from is a permanent loss even if no attacker gains anything.
4. The truth of the typed refusal. A wrong reason sends the human-in-the-loop to the wrong
   recovery, so it is a security property here.
5. The relay and fee-payer XLM balances. Not customer money, but the paths stop when they
   are empty.

## 2. Actors

| Actor | Holds | Can do | Trusted for |
| --- | --- | --- | --- |
| Owner wallet (a classic account, a multisig account) | The owner key or keys, user-held | Every setter, `owner_pay`, `withdraw` | Everything. The contract enforces only arithmetic, balance and payee validity against the owner |
| Owner passkey (a smart account contract verified by WebAuthn) | A device passkey; the account contract is OpenZeppelin's | The same owner calls, authorized by the smart account's `__check_auth` | Everything, as above. The account contract and its verifier are third-party code |
| Agent / operator key | One ed25519 key, usually on a server | `pay`, inside the policy | Starting payments. Not trusted for amount, payee or frequency |
| Vault contract | The balance | Moves its own balance when a ladder passes | Enforcing the policy. This is the audit target |
| USDC token contract (SAC) | Balances, authorization flags | `balance`, `transfer`, `decimals`; the issuer can freeze or claw back where the asset allows it | Honest balances and exact transfers |
| x402 seller | A payTo account | Receives the payment; serves the paid resource after settlement | Nothing on chain. It can be any account the allowlist admits |
| Our backend: relay and facilitator | The fee-payer key (XLM only); on the passkey path, the relay's submit key | Builds, sponsors and broadcasts transactions; verifies and settles x402 payments | Liveness and honest reporting. It holds no owner key and, on mainnet, not the operator key |
| RPC and Horizon providers | Nothing | Simulation, submission, reads | Liveness. A lying RPC can mislead a client but cannot authorize anything |
| Anyone | Nothing | The 13 views; `ExtendFootprintTTL` on any entry; deploying a clone | Nothing |

## 3. Data flow and trust boundaries

```mermaid
flowchart LR
  subgraph TB1["Boundary 1: user-held keys"]
    OW["Owner wallet or passkey"]
  end
  subgraph TB2["Boundary 2: agent runtime"]
    AG["Agent / operator key"]
  end
  subgraph TB3["Boundary 3: our backend (no owner key)"]
    RL["Relay and x402 facilitator"]
    FP["Fee-payer key (XLM only)"]
  end
  subgraph TB4["Boundary 4: third-party infrastructure"]
    RPC["RPC and Horizon"]
  end
  subgraph TB5["Boundary 5: the ledger"]
    V["Vault contract"]
    T["USDC token contract (SAC)"]
    SA["Smart account + WebAuthn verifier (passkey path)"]
  end
  SE["x402 seller (payTo)"]

  OW -- "1 signed owner call: set_policy, set_allowed, set_frozen, withdraw" --> RPC
  OW -- "1b passkey assertion" --> RL
  RL -- "1c sponsored envelope" --> RPC
  AG -- "2 HTTP request, then signed pay authorization" --> SE
  SE -- "3 verify and settle" --> RL
  RL -- "4 fee-bumped or self-broadcast transaction" --> RPC
  FP -. "signs the envelope only" .-> RL
  RPC -- "5 submit" --> V
  SA -- "__check_auth for a passkey owner" --> V
  V -- "6 balance(), transfer()" --> T
  T -- "7 USDC" --> SE
  V -- "8 events: Paid, Withdrawn, FrozenSet, ..." --> RPC
  RPC -- "9 reads, events" --> RL
```

Boundaries, and what crosses each:

- **1 to 5 (owner to ledger).** A signed authorization entry. The vault reads the owner from
  storage and calls `require_auth` on it; no argument can substitute. The owner can reach the
  ledger without our backend (any RPC, any Stellar tool), which is what makes a freeze that
  does not depend on our website possible.
- **2 to 5 (agent to ledger).** A signed authorization for `pay(to, amount)`. The agent key
  never holds the balance; the ledger decides.
- **3 to 5 (backend to ledger).** A transaction envelope signed by the fee payer. The fee
  payer pays the fee and has no role in the vault. If the backend is down, payments stop;
  owner calls do not.
- **4 (RPC).** Untrusted for authorization, trusted for liveness. Clients simulate through
  it, so it can show a wrong preview; it cannot forge a signature.
- **5 internal (vault to token).** The only cross-contract calls: `decimals()` once at
  construction, then `balance()` and `transfer()` on the money paths. The token is chosen at
  deploy and trusted afterwards.

## 4. STRIDE per actor

### Owner wallet or passkey

| | Threat | Held by | Residual |
| --- | --- | --- | --- |
| S | Someone else acts as the owner | `require_owner` reads `Owner` from storage and calls `require_auth` (INV-02); `auth::every_owner_setter_without_auth_fails`, `auth::the_operator_cannot_call_any_owner_function`; negative control on the guard | A stolen owner key is total and permanent: no `set_owner`, no timelock (A7-02, A1-01, accepted). On mainnet the owner is a 2-of-3 multisig account |
| T | Owner changes the policy by mistake or under a stale read | Typed setters; `set_policy` refuses negatives | `set_policy` overwrites all three fields with no compare-and-swap (A5-06, open); the allowlist can be switched on while empty (A5-07, open) |
| R | Owner denies having changed something | Every setter publishes one event (INV-21); the transaction is signed | RPC event retention is about 7.9 days, so the events must be archived off-ledger to stay available |
| I | Policy is private | Not a goal: every value is a public view | None intended |
| D | Owner locked out | `withdraw` is reachable in every reachable state (INV-20); instance TTL bumped by every writer | A lost owner key, or a lost passkey with no second signer, strands the balance. Circle can freeze the vault's USDC (A4-02, accepted) |
| E | Owner exceeds the policy | By design the owner is not bound: `owner_pay` bypasses freeze, ceiling and allowlist and is charged to the day without being limited by it (A5-01, accepted) | The daily cap bounds the agent only. Stated in the docs since 2026-11-04 |

### Agent / operator key

| | Threat | Held by | Residual |
| --- | --- | --- | --- |
| S | A stranger calls `pay` | `operator.require_auth()` on the stored operator (INV-01); `auth::a_funded_stranger_signing_for_itself_cannot_pay`, `auth::the_operator_is_read_from_storage_not_from_an_argument`; negative control | None found |
| T | A compromised operator pays what it should not | The ladder: freeze, session deadline, allowlist, ceiling, daily cap, balance (INV-05, 06, 13 to 15) | Inside the policy the operator can pay any allowed payee. With `daily_cap == 0` there is no cap at all (INV-16), and the day boundary lets up to 2x the cap move around 00:00 UTC (A2-06) |
| R | Agent denies a payment | `Paid` event carries payee, day, amount and `by_owner` | Same retention note as above |
| I | n/a | | |
| D | A compromised operator burns the day's budget on an allowed payee it colludes with | The allowlist; `InvalidPayee` stops the zero-cost variant of paying the vault or the token | Accepted (A5-03) |
| E | Operator reaches an owner function, or becomes the owner | `Owner != Operator` at construction and on `set_operator` (INV-03); `auth::the_operator_cannot_call_any_owner_function` | If one classic account were a signer on both the owner and the operator accounts, the separation would be lost off-contract (listed in `audit/UNCONFIRMED.md`) |

### Vault contract

| | Threat | Held by | Residual |
| --- | --- | --- | --- |
| S | A clone poses as our vault | Contract id, not wasm hash, identifies a vault | Anyone can deploy the same bytes with their own owner (A7-07, open as documentation) |
| T | Stored policy or the day total is changed outside the entrypoints | Soroban storage is contract-private; state is written before the token call and the whole invocation rolls back together (INV-12) | None found |
| R | A refusal leaves no trace | A refused call fails in simulation and never reaches the ledger unless it is submitted anyway | Refusals have a hash only when deliberately submitted |
| I | n/a | | |
| D | The vault is bricked or archived | The instance entry stays at 9 keys (INV-19); the day bucket is temporary; every writer bumps the instance TTL; rent watch outside the contract | `bump_instance` does nothing while more than 60 days remain, so rent cannot be prepaid by calling the contract; an idle vault archives and must be restored (see `known-limits.md`). Validators can freeze entries (CAP-0077), which no contract can prevent |
| E | A code path moves value without a guard | Exactly two `require_auth` sites and two `transfer` sites, each transfer dominated by a guard; no upgrade entrypoint, no `initialize` | A defect cannot be patched in place: fix means withdraw, redeploy, repoint |

### USDC token contract

| | Threat | Held by | Residual |
| --- | --- | --- | --- |
| S | The vault is constructed over a token that is not USDC | Constructor reads `decimals()`; our deploy path passes the registry's USDC contract | Any SEP-41 address is accepted; the constructor does not prove which token it is (A4-05, accepted) |
| T | Token reports a wrong balance or moves a different amount | Trusted by design for the SAC | No balance-delta check around `transfer` (A4-03, open); a fee-on-transfer or rebasing token would break accounting |
| R | n/a | | |
| I | n/a | | |
| D | Issuer freezes or claws back the vault's USDC | Small balances | No contract change can prevent it (A4-02, accepted). The vault's USDC balance entry inside the token has its own, shorter TTL |
| E | Token errors are read as vault errors | Typed vault errors for the common cases | SAC error codes overlap the vault's numbers, so a caller cannot always tell them apart (A4-01, open); three payee-side failures abort untyped and a muxed destination cannot be paid (A4-04, open) |

### x402 seller

| | Threat | Held by | Residual |
| --- | --- | --- | --- |
| S | A fake seller presents a payTo it does not control, or imitates a known seller | The allowlist; the payee check before paying (off-chain) | The contract knows addresses, not identities |
| T | Seller changes price or payTo between quote and payment | The agent signs an exact `(to, amount)`; the ladder checks that amount | Off-chain, the client must compare the quote to what it signs |
| R | Seller denies being paid | `Paid` event and the token transfer are on the ledger | None on chain |
| I | n/a | | |
| D | Seller takes payment and serves nothing | Per-payment ceiling and daily cap bound the loss | Accepted as the nature of prepaid calls |
| E | n/a | | |

### Our backend: relay and facilitator

| | Threat | Held by | Residual |
| --- | --- | --- | --- |
| S | The backend acts as the owner | It holds no owner key; `stellar-key-roles.mjs` exits 1 if the fee payer ever becomes a vault owner | None by design |
| T | The backend alters a transaction before broadcast | The owner's and the agent's authorization entries are signed over the exact call; the fee payer signs only the envelope | The backend can decline or delay, not rewrite |
| R | A settlement is claimed without a ledger result | The rail's own code and tests (`mcp/src/x402-stellar/`), not this contract | Out of contract scope; not reviewed for this package |
| I | The fee-payer or relay key leaks | XLM only, no trustline, no vault role on mainnet | On testnet the fee payer is also the vault operator (one key, two jobs, see `known-limits.md`) |
| D | Backend down, or the fee payer runs out of XLM | Owner calls do not need it; the daily fee budget fails closed (F-05) | Agent payments and the passkey path stop until it is back |
| E | The fee payer gains spend authority | Mainnet: fee payer and operator are different accounts since 2026-09-15 | Testnet: they are the same account |

### RPC and Horizon

| | Threat | Held by | Residual |
| --- | --- | --- | --- |
| S, T | A lying RPC returns a false simulation or false reads | Signatures are checked by validators, not the RPC | A client can be shown a wrong preview or a wrong balance |
| I | The RPC sees which accounts act | Public data anyway | None |
| D | RPC unavailable | The chain registry (`mcp/src/chains/registry.ts`) lists three RPC endpoints for mainnet, with failover on reads only; the owner can use any RPC | Submission stops while every endpoint a client knows is down |
| R, E | n/a | | |

## 5. STRIDE per entrypoint

"Auth" is the stored address that must authorize. Tests are named as `module::test_name` in
`src/test/`.

| Entrypoint | Auth | S | T | R | D | E |
| --- | --- | --- | --- | --- | --- | --- |
| `__constructor(owner, operator, token_id, daily_cap, auto_approve_max)` | none, atomic at deploy | Deployer names any owner without that owner's consent (A7-05, open as documentation). Front-running the initializer is structurally absent (A7-06) | Refuses `owner == operator` and negative cap or ceiling (`amounts::the_constructor_refuses_*`) | No event; the deploy transaction is the record | A token without `decimals()` fails the deploy | Roles are permanent from here: no read-back gate before funding (A1-04, open) |
| `pay(to, amount)` | operator | INV-01, tests in `auth::` | Full ladder, state before transfer, rollback on failure (INV-05 to INV-12) | `Paid` | Refusals write nothing (`availability::a_refused_payment_writes_nothing`); worst case fits the budget (`availability::worst_case_pay_fits_the_pubnet_budget`) | Cannot exceed cap, ceiling or allowlist; cannot pay the vault or the token (INV-10) |
| `owner_pay(to, amount)` | owner | INV-02 | Amount, payee, overflow and balance still apply | `Paid` with `by_owner = true` | A large `owner_pay` uses up the agent's day (documented) | Bypasses freeze, ceiling and allowlist by design (A5-01) |
| `withdraw(to, amount)` | owner | INV-02 | Amount, payee and balance checked; never touches the day total (INV-07) | `Withdrawn` | Reachable in every state (INV-20) | Total authority over the balance, by design |
| `set_policy(daily_cap, auto_approve_max, allowlist_enabled)` | owner | INV-02 | Refuses negatives; whole-struct overwrite (A5-06) | `PolicyUpdated`, also on a no-op (A5-08) | Enabling the allowlist over an empty set locks the agent out (A5-07) | Zero means unbounded (INV-16) |
| `set_allowed(payee, ok)` | owner | INV-02; not yet in the wrong-signer test loop (A1-07, open) | Remove deletes the entry instead of storing false | `AllowlistSet` | Entries are persistent and per payee, so they cannot grow the instance entry (INV-19) | A redeploy starts with an empty allowlist (A7-01, open, mitigated by a snapshot) |
| `set_operator(operator)` | owner | INV-02 | Refuses the owner's own address (INV-03) | `OperatorSet` | n/a | A contract address as operator is authorized by the invoker rule (A1-02, open as documentation) |
| `set_session_key_expiry(expiry)` | owner | INV-02 | Compared against the ledger clock, never against storage expiry | `SessionKeyExpirySet` | A past value revokes at once | Zero removes the time bound (INV-16) |
| `set_frozen(frozen)` | owner | INV-02 | n/a | `FrozenSet` | Freeze stops `pay` only; exposure before the freeze lands is the remaining daily headroom (A5-09) | n/a |
| 12 plain views | none | n/a | Read-only (INV-04) | n/a | Read an archived instance entry only after restore | n/a |
| `is_allowed(payee)` | none | n/a | Extends the entry's TTL as a side effect, paid by the caller (A1-05 / A2-07, open as documentation) | n/a | n/a | n/a |

Information disclosure is left out of the per-entrypoint table: every stored value is public
by design and no entrypoint handles a secret.

## 6. Assumptions an auditor should test rather than accept

1. The Stellar host forbids contract re-entry, so the state-before-call order in `settle` is
   defence in depth and not the only guard.
2. The token is the Circle USDC SAC and behaves as the SAC does (sign check, no fee on
   transfer, no rebasing).
3. `require_auth` on a classic account honours that account's multisig thresholds; on a
   contract address it runs that contract's `__check_auth`.
4. A returned contract error rolls back every write of the invocation, including TTL bumps.
5. Ledger close time stays above 2.5 seconds on average, which is what the two-day floor on
   the day bucket tolerates (`durability::the_day_bucket_floor_tolerates_a_close_time_down_to_2_5_seconds`).
6. The network's `max_entry_ttl` is not lowered to the day bucket floor
   (`durability::pay_traps_untyped_if_the_network_lowers_max_entry_ttl_to_the_day_bucket_floor`
   shows what happens if it is).

What the internal review could not establish is listed in `audit/UNCONFIRMED.md`.
