# Security

A-Identity settles **real money on public mainnets**. This file used to open by calling it
a testnet application, which was true when it was written and has not been true for months.
The correction matters more here than in a marketing page: a reader deciding how carefully
to treat these credentials was being told the blast radius was test funds.

What is accurate today, and what the registry
([`mcp/src/chains/registry.ts`](mcp/src/chains/registry.ts)) will confirm, because it is the
single source of truth and a test fails the build if any other file disagrees:

- **12 chains, 7 of them mainnet.** All seven mainnets are `live`: Arc Mainnet,
  Celo, Robinhood Chain, Arbitrum One, **Base**, **Stellar pubnet** and
  **Algorand**; nothing of ours has sold on Arbitrum One since our EIP-3009 rail paused there on
  2026-11-11. Every `beta` entry is a testnet that mirrors a live mainnet (Stellar, Algorand,
  Robinhood Chain, Celo Sepolia). Base
  and Stellar pubnet were listed here as "mainnet (`beta`)" until 2026-08-30, days after
  both went live and both started settling real value. That understated the blast radius
  of two keys, which is the only direction this document must never be wrong in.
- **Circle Arc testnet is still `live`, and Arc Mainnet has been live beside it since 2026-09-16.**
  Arc testnet being test money is not a statement about the seven live mainnets.
- **Money moves.** x402 calls settle in real Circle USDC on Arc Mainnet, Celo and Base,
  USDG (Paxos Global Dollar) on Robinhood Chain, SEP-41 USDC on
  Stellar (pubnet since 2026-08-27, and testnet), and the Circle USDC ASA on Algorand
  mainnet (since 2026-08-30). They settled in real Circle USDC on Arbitrum One until our
  EIP-3009 rail paused there on 2026-11-11.
- **We hold no private key of a user, and since 2026-11-22 that needs one qualification.**
  An agent's wallet is one of two kinds. A key generated in the browser
  ([`src/components/app/agent/RegisterForm.tsx`](src/components/app/agent/RegisterForm.tsx))
  is seen only by its owner; the server only ever sees the public address. A hosted wallet,
  the default for a new agent and on Arc testnet only, is a Circle developer-controlled
  wallet: Circle holds the key and nobody is shown one, but this server can instruct
  transfers from it through Circle's API, and does so for the payments the owner's limits
  allow. That is custody by instruction, not non-custodial, and it cannot be exported. It
  holds test USDC, and the key risk below is still ours rather than our users'.
- **A human stays on the loop** for anything that deploys a contract or moves value above a
  policy ceiling.

## The keys that actually matter

Our facilitators run a "the buyer signs, we broadcast and pay the gas" model. That means
**every signer below that is set is a hot wallet**: it sits in the host environment, it is used
without human interaction on each request, and on a mainnet it spends real money. Five of the
mainnet rows and one testnet row are unset: four since 2026-11-11, and the Celo and
Robinhood Chain Testnet signers confirmed removed by 2026-11-14 (see
[Retired addresses](#retired-addresses), which names each variable). The
previous version of this file listed exactly one of them and described it as test funds.

No secret is committed to git. Runtime credentials live in the host env (Render) and, for
local development, in `mcp/.env` (git-ignored). The frontend build bakes in only *public*
values, such as the WalletConnect project id.

### Chain signers, one per registry entry

| Env var | Chain | Network | Spends |
| --- | --- | --- | --- |
| `CELO_SIGNER_KEY` | Celo | mainnet | **real value** |
| `RHCHAIN_SIGNER_KEY` | Robinhood Chain | mainnet | **real value** |
| `ARB_SIGNER_KEY` | Arbitrum One | mainnet | **real value** |
| `BASE_SIGNER_KEY` | Base | mainnet | **real value** |
| `ARC_MAINNET_SIGNER_KEY` | Arc Mainnet | mainnet | **real value** (USDC is the gas) |
| `STELLAR_PUBNET_SIGNER_SECRET` | Stellar pubnet | mainnet | **real value** |
| `ALGORAND_MAINNET_SIGNER_MNEMONIC` | Algorand | mainnet | **real value** |
| `ARC_SIGNER_KEY` | Circle Arc | testnet | test funds |
| `CELO_SEPOLIA_SIGNER_KEY` | Celo Sepolia | testnet | test funds |
| `RHCHAIN_TESTNET_SIGNER_KEY` | Robinhood Chain Testnet | testnet | test funds |
| `ALGORAND_TESTNET_SIGNER_MNEMONIC` | Algorand Testnet | testnet | test funds |
| `STELLAR_TESTNET_SIGNER_SECRET` | Stellar Testnet | testnet | test funds |

`ARC_MAINNET_SIGNER_KEY` stopped being dormant on 2026-09-16; on Arc the gas is USDC itself,
so funding the gas IS funding the key, and until 2026-11-11 it held the same operator key as Base,
the operating wallet then, which left the server env that day and which A-Identity has since
retired (see [Retired addresses](#retired-addresses)). Stellar
pubnet stopped being hypothetical on 2026-08-24, when burner keys were funded there, a
contract was deployed and 1 USDC moved through it, and it stopped being a vault-only story
on 2026-08-27, when the first x402 sale settled on that network. Those pubnet burners are
named in `soroban/releases/pubnet-v0.1.0.json`. One of them, the vault operator
`GDLAJM25YQRTIZOVZPVEM2GJ6L2I4OTZGY3HAWX3HGMPV7SM3QZONO4S`, is the account
`STELLAR_PUBNET_SIGNER_SECRET` decodes to on the hosted deployment since 2026-12-24 (see
[Stellar operational posture](#stellar-operational-posture)); the owner account among them
was raised to a 2-of-3 multisig on 2026-08-25, so it is the one key in this document that a
single compromise does not spend.

### Payment-rail keys, on top of the chain signers

| Env var | What it is |
| --- | --- |
| `X402_3009_SIGNER_KEY` | Broadcaster for the EIP-3009 rail. Overrides the chain signer when set (`signerKey()` in [`x402-3009/engine.ts`](mcp/src/x402-3009/engine.ts)). Since 2026-11-11 its address is `0x760342469785d06Dc23F8b491a53cA2ebbEaa849`, a new random key that only pays gas: it broadcasts on Robinhood Chain and Arc Mainnet and receives nothing. The rail is paused on Base and Arbitrum One until this key has gas there. |
| `X402_3009_BUYER_KEY` / `CELO_BUYER_KEY` | Our own buyer wallet, one key under both names. It pays our own rails in self-tests, so every payment it makes is labeled internal, never external demand. Only scripts on the founder's machine read it (`mcp/.env`); it is not set on the server, which needs neither name because both addresses are committed in [`mcp/src/arc/arc-owner-vault.ts`](mcp/src/arc/arc-owner-vault.ts). Since 2026-11-17 its address is `0x312963475c508Eff66951b77989ca459CA41268F`, a new random key made for this role only. Until then it was `0x8C8D9cd12d8896A40cf2115Ee731258Bb4983349`. The old address is not retired: it stays ours and on every internal payer list, and it is still the operator of the three launch-day vaults (session keys valid to 2027-01-15 on Arc Mainnet and 2027-01-07 on Robinhood Chain, lapsed 2026-11-15 on Arbitrum One), so do not fund those vaults. On 2026-11-18 its leftover balance moved to the founder's wallet `0xCB8824ffAF30687E36374C08eC52298b62871bdf`: 0.149355 USDC on Arc Mainnet (tx `0x120e54e05642ef1ff6e0d54d089cd95c0fc3014d10d6893ef4c15921db7c58b4`), and 0.225 USDC plus 0.378932 CELO on Celo (txs `0x64ac9183baa20be865f93d7d172371093f5aa4a13ec31d283d4b1ff2e664170a` and `0x6a18fe390b151fda451177dccfdeffd16aa16e91483280a96a0b7d13c8806936`). It still holds 0.48279 USDG on Robinhood Chain and 0.006 USDC in Circle Gateway on Arc, plus gas dust. |
| `X402_STELLAR_TESTNET_FEE_PAYER` | Pays the network fee for every Stellar settlement we broadcast. **Live in production since 2026-08-24.** |
| `X402_STELLAR_PUBNET_FEE_PAYER` | The same role on pubnet, spending **real value** on every mainnet Stellar sale. **Set on the hosted deployment**, which `/api/x402/stellar/status` answers for itself; without it the pubnet rail is fail-closed. Since 2026-09-15 its value is the dedicated XLM-only account `GAFVDEN6BC52WWPRPINOVENMXW3FU4LCSVVVA5C67RLPG4GAK6BE4SXY`; the first two mainnet sales (2026-08-27 and 2026-08-28) were broadcast by the vault operator key, before that split. See [Stellar operational posture](#stellar-operational-posture) below. |
| `X402_STELLAR_TESTNET_OZ_KEY` / `X402_STELLAR_PUBNET_OZ_KEY` | OpenZeppelin Channels API keys, the fallback broadcaster of the x402 rail and the credential of the passkey relay (`POST /api/stellar/passkey/relay`). API keys of a third-party relayer, not Stellar account keys: they sign nothing. The pubnet one is set on the hosted deployment since 2026-12-24. |
| `CCTP_EVM_SIGNER_KEY` | The only key the Stellar CCTP bridge signs with on an EVM chain. It used to fall back to that chain's own signer, so an executed bridge could burn USDC from `ARC_SIGNER_KEY`; it no longer can. Unset means every EVM step comes back prepared. |
| `CCTP_STELLAR_TESTNET_SECRET` / `CCTP_STELLAR_PUBNET_SECRET` | Dedicated Stellar bridging seeds, never the vault operator or a fee payer. The pubnet one moves **real value** once `CCTP_STELLAR_ALLOW_MAINNET=true`. |
| `CCTP_BRIDGE_OPERATORS` | Not a key, and privileged anyway: the session subjects allowed to make the server EXECUTE a bridge. Unset means nobody. Any verified session may still ask for the prepared steps, which broadcast nothing. |
| `CELO_X402_API_KEY` | Gates the Celo paid rail; without it that rail is fail-closed. |
| `X402_PAY_TO` / `X402_STELLAR_PAYTO` / `X402_ALGORAND_PAYTO` (plus the per-network `*_MAINNET_PAYTO` / `*_TESTNET_PAYTO` overrides) | Receiving addresses. Not secrets, but a wrong value sells to an account nobody controls, so treat edits as privileged. |
| `X402_ALGORAND_FACILITATOR` | Not a key at all, and worth saying so: the Algorand rail has no broadcaster of ours. It settles through the GoPlausible facilitator, which signs the fee payer, so `ALGORAND_MAINNET_SIGNER_MNEMONIC` above covers only our own writes (vault calls, funding). Pointing this at a different host changes who assembles a payment group, which makes it privileged even though it is public. |

### Service credentials

| Secret | Scope | Notes |
| --- | --- | --- |
| `CIRCLE_API_KEY` / `CIRCLE_ENTITY_SECRET` | Circle | `CIRCLE_ENTITY_SECRET` is the master credential for the developer-controlled wallets. **Re-registering a new entity secret orphans existing wallets** - coordinate before rotating. |
| `RESEND_API_KEY` | Production email | Can send real email from the verified domain. |
| `AUTH_SECRET` | Session-token signing | Rotating it invalidates all live sessions. |
| `DATABASE_URL` | Postgres (Neon) | Durable platform state, settlement logs and replay guards. |

<a name="the-2026-11-11-rotation"></a>

## Retired addresses

- **Two addresses are retired. Neither is A-Identity's, and A-Identity does not vouch for
  either.** On 2026-11-11 A-Identity retired `0xd305607510E0Db2c95807173c7A05BEA53c1ed36`, the
  operating wallet until that day, and `0xF43F43D8aee114a71B164e1f6214BC7625a5742D`, the Celo
  pay-to and the owner of Celo agent #9759 until that day. Neither
  receives anything of ours any more. Both are on the retired list,
  [`mcp/src/chains/retired.ts`](mcp/src/chains/retired.ts), which only ever keeps protections in
  place: a vault either one owns is refused and never counts, what either one pays never counts as
  external usage, neither can be a pay-to (a rail configured with one fails closed as not
  configured), and no server signer signs with a key that derives either. Never pay or fund either.
- **Off the server.** The four mainnet chain signer variables in the table above that held `0xd305`
  (`RHCHAIN_SIGNER_KEY`, `ARB_SIGNER_KEY`, `BASE_SIGNER_KEY` and `ARC_MAINNET_SIGNER_KEY`) were
  removed from the server env on 2026-11-11. Two more were confirmed removed by
  2026-11-14: `CELO_SIGNER_KEY` (which held `0xF43F`) and `RHCHAIN_TESTNET_SIGNER_KEY` (which held
  `0xd305`). No variable that holds either retired key is set on the
  server, and the backend code refuses one anyway: a signer whose key derives a retired address builds no client
  and signs nothing, with a labeled reason
  ([`mcp/src/chains/evm/client.ts`](mcp/src/chains/evm/client.ts)).
- **A new key, for gas only.** `X402_3009_SIGNER_KEY` is now
  `0x760342469785d06Dc23F8b491a53cA2ebbEaa849`: it broadcasts EIP-3009 settlements on Robinhood
  Chain and Arc Mainnet, pays their gas and receives nothing, and the rail stays paused on Base
  and Arbitrum One until it has gas there. The pay-to of the Circle Gateway and EIP-3009 rails
  moved to the founder's wallet `0xCB8824ffAF30687E36374C08eC52298b62871bdf`, which a person
  holds, at 18:35 UTC on 2026-11-11, and Celo's at 01:04 UTC the same day. The Arc testnet signer
  `ARC_SIGNER_KEY` is new too: `0xCE398f99dbC1cA6Cd4901Bff294bd950CEd5055c`.
- **Never copy an address from transaction history.** Lookalike addresses made to resemble ours
  sit in the histories (address poisoning), among them `0xcb88744f438b1d8f7cbafeff4eecb4a18c171bdf`
  on Arc and `0xcb88e3b2095dc7dcc67fde04b064e25633eb1bdf` on Robinhood Chain, both imitating the
  founder's wallet. Paste an address from this file or from the chain registry, never from an
  explorer's list of past transactions.
- **What `0xd305` still holds that A-Identity deployed or registered (none of it ours any more).**
  The three launch-day AgentSpendPolicy vaults, which have no owner transfer and so are retired
  (see the operator custody note in [ARCHITECTURE.md](ARCHITECTURE.md)), the Robinhood Chain
  testnet vault `0xd369d63868c13ff32928451a4f881621ff2dbc01`, Arbitrum One agent #1259, Base
  agent #73232 and the platform's Arc testnet anchors: on the Arc testnet registry it
  held 61 tokens in all when read before Arc testnet agent #849980 left it on 2026-11-17. The agent
  wallet (`getAgentWallet`) of #1259 and #73232 is `0xd305` itself, so anything paid to those
  agents' wallets goes to it. The Arbitrum One vault still held
  0.01 USDC when read on 2026-11-14, and its owner, that retired address, can withdraw it at any
  time through `withdraw()` or `ownerPay()`, with no expiry; the agent key could pay it out only
  until its session key lapsed at 12:42:37 UTC on 2026-11-15. Arc Mainnet #0 and Robinhood Chain
  #0 moved from it to the founder's wallet, Arc testnet #849980 and Robinhood Chain testnet #0
  followed on 2026-11-17 (below), and Celo #9759 moved there from `0xF43F`. Past receipts
  and settlements stay attributed to the address they were paid to.
- **The identities that were still on `0xd305`, read on chain on 2026-11-16.** Arc testnet #849980
  (Meridian, the showcase agent we registered), Robinhood Chain testnet #0, Base #73232 and
  Arbitrum One #1259 were still owned by `0xd305` that day. None of their URIs has changed: three point at
  `https://a-identity.xyz/.well-known/agent-card.json` and #849980 carries its original inline
  JSON. On 2026-11-17 #849980 and testnet #0 moved to the founder's wallet, so they are ours again;
  #73232 and #1259 stay on `0xd305` as former agents. They are not ours, A-Identity does not vouch
  for them, and neither should be trusted on ownership alone.
  - *Arc testnet and Robinhood Chain testnet:* on 2026-11-17 A-Identity moved #849980 and
    testnet #0 to `0xCB88...1bdf` with `transferFrom` (Arc testnet
    tx `0x477d96e371cf21d688d294818deaa9a6ce532ac14e33918de216d0648755919b`, Robinhood Chain testnet
    tx `0x1d7a948cabe05d5b7ad51040c4ef688599f9195caf9cc31809d544924472b989`). Each move cleared the
    agent wallet (`getAgentWallet` now reads the zero address), so #849980's 2026-07-10 KYA
    wallet-control proof is about a wallet it no longer declares, and the same day our oracle
    validator revoked the feedback it had written for #849980 (tx
    `0x258a45213695e716fdce2caff60bf32181f2207ef140477e6b3b809be011d6c0`).
  - *Base and Arbitrum One:* on 2026-11-17 A-Identity decided to leave #73232 and #1259 where they
    are: they are retired in place. The same day our oracle validator revoked the feedback it had written
    for each (Base tx `0x8f75a0630fdf317240209e1aeda7c82af697e0d80a9d9740822d03e7cbae5adc`,
    Arbitrum One tx `0xa20cbe45f5d856fbac1ad8dfd701c02070a1e94b9925576f8ba5e2c7618d9bdc`).
  - *`public/.well-known/agent-card.json`* no longer lists #1259 or #73232 in `registrations`.
    Since 2026-11-18 it lists Robinhood Chain testnet #0, with the founder's wallet as its owner, and
    not #849980: the card is the ERC-8004 registration file of the agents whose tokenURI points at it,
    and #849980's tokenURI is its own inline Meridian metadata, so it is ours but a different agent.
    A note in the card says so, and says that #1259 and #73232 are not ours and that the card does
    not vouch for them, although their tokenURIs still point at the card. The proof pages list both
    as former agents, never as ours.

## Rotation guidance

Priority is by blast radius, and the mainnet signers now sit above everything that used to
be at the top of this list.

1. **The live mainnet signers** (`CELO_SIGNER_KEY`,
   `STELLAR_PUBNET_SIGNER_SECRET`, `ALGORAND_MAINNET_SIGNER_MNEMONIC`),
   `X402_3009_SIGNER_KEY` and `X402_STELLAR_PUBNET_FEE_PAYER`, and `RHCHAIN_SIGNER_KEY`,
   `ARB_SIGNER_KEY`, `BASE_SIGNER_KEY` and `ARC_MAINNET_SIGNER_KEY` whenever they are set
   again (they left the server env on 2026-11-11). These hold real value and sign without a
   human. Sweep the balance to a fresh key (random, derived from no seed, made for one role
   and never imported into a wallet app), set the new key in the Render env,
   redeploy, then confirm a settlement lands before considering it done. Two of them need a
   step the EVM keys do not: a fresh Stellar account has to open its USDC trustline and a
   fresh Algorand account has to opt in to the USDC ASA before either can receive anything,
   so a rotation that skips it produces failures that read as a product bug. The pubnet fee
   payer is the exception on Stellar: it holds XLM only and needs no trustline.
2. **`X402_STELLAR_TESTNET_FEE_PAYER`.** Test funds, but it is now spending on every
   Stellar settlement, so treat it as an active operational key rather than a spare.
3. **`RESEND_API_KEY`.** A production email credential; a leak is a phishing vector from our
   own domain.
4. **`CIRCLE_ENTITY_SECRET` / `CIRCLE_API_KEY`.** Note that a new entity secret orphans the
   existing Circle wallets; provision fresh wallets afterward.
5. **`AUTH_SECRET`.** Rotate on any suspicion; users simply sign in again.
6. **The testnet signers.** Low value, good hygiene.

Any credential that has ever been pasted into a chat, a screenshot or a shared document
should be treated as exposed regardless of where it sits in this list.

## Known limitations

Stated as they are, not as they were. Each one is a thing to fix or accept knowingly, and
the first one is tracked as an open audit finding rather than a settled decision.

- **Durable state, with one exception.** The platform blob, the x402 spent-payment set, and
  the Celo and Stellar settlement logs are all in Postgres
  ([`mcp/src/storage.ts`](mcp/src/storage.ts)), so replay protection and the double-settle
  guard survive a restart and would survive a second instance. This file previously said
  they were in-memory; that stopped being true when Neon was wired in.
  **Rate-limit buckets are still process-local** ([`mcp/src/http.ts`](mcp/src/http.ts)),
  so a horizontally-scaled deploy would multiply every limit by the instance count.
- **The Stellar daily fee budget used to fail open, and no longer does (F-05, fixed
  2026-08-24).** `feeSpentOnDay` was written fail-closed, but the loader it called returned
  `[]` on a read error instead of saying so, so an unreachable database read as "nothing
  spent today" and the ceiling silently stopped applying. It became reachable in production
  the day the Stellar rail was switched on. The loader now returns a result that
  distinguishes *empty* from *unreadable*
  ([`storage.ts`](mcp/src/storage.ts)), and an unreadable log is charged as
  `FEE_BUDGET_UNKNOWN`
  ([`x402-stellar/settle.ts`](mcp/src/x402-stellar/settle.ts)), which spends nothing.
  Recorded here rather than deleted, because a guard that once said one thing and did
  another is worth remembering.
- **The Stellar self-broadcast path used to have no unit test (F-04, closed 2026-08-25).**
  The suite exercised the OpenZeppelin and buyer-paid paths only, so the path that spends
  our own XLM, and which the rail picks by default, ran in production untested. Twelve
  tests now drive it, including one that asserts the guard ORDER by recording the seam call
  sequence. Writing them surfaced a real defect, since fixed: a submission that threw
  returned before the settlement record was built, so a transaction that may have been in
  the ledger left no trace and its fee never reached the daily budget.
- **Dependency advisories we cannot close.**
  [`.github/workflows/security.yml`](.github/workflows/security.yml) runs `npm audit` over every
  committed lockfile, on each lockfile change and once a day, and fails on HIGH or above. No count
  is written here, because the advisory database changes daily; the run prints the current one.
  What can move forward without breaking a rail is pinned with npm `overrides` in the two
  manifests (`axios`, `es-toolkit`, `tmp`, `bn.js`). A HIGH with no compatible fix passes only with
  an acceptance in that file, which names its install paths, its reason and the date it lapses. Two
  do:
  - *high,* `zod` (GHSA-mrhx-c7xc-m3w5, fixed in 4.6.6): validating an oversized array can
    exhaust memory. Every copy of ours is on 4.6.7: `mcp` and `trust-guard`, and `trust-mcp`
    since 2026-11-21 (unreleased: the published 0.4.7 still declares zod 3). The copies left
    on zod 3 are pinned by third-party packages: Circle's kits in `mcp`, and the wallet kits and
    the Coinbase CDP SDK in the frontend.
  - *high,* `decode-uri-component` in `package-lock.json` (GHSA-qr28-fpjm-wq7f, fixed in
    0.5.1): quadratic work on runs of percent-encoded input. No compatible fix: 0.5.1 is
    ESM-only, and the one consumer, query-string 6 under Defly connect's WalletConnect v1,
    loads it with `require` and calls the result as a function. Forcing it with an override
    would break the Defly wallet connection. The input is the Defly session URI in the visitor's
    own tab.

  The moderate and low ones left open arrive through Circle's kits, the browser wallet kits and
  the lint tools. One of them has no fix at all: `elliptic` has published nothing above the
  vulnerable 6.6.1. Our own signing goes through viem, the Stellar SDK and algosdk, and none of
  them uses it, which bounds the exposure without removing it. Re-check whenever Circle ships a
  new app-kit.
- **Postgres TLS verifies the server certificate** as of 2026-08-27. It did not before:
  `storage.ts` set `rejectUnauthorized: false` unconditionally, which keeps the encryption
  and discards the identity check, leaving the connection open to an active
  man-in-the-middle. `PGSSLROOTCERT` names a private CA and keeps the check;
  `PGSSL_ALLOW_UNVERIFIED=true` restores the old behaviour and warns on every boot.
  `node mcp/scripts/check-db-tls.mjs` reports whether a given `DATABASE_URL` verifies
  without printing it. Confirmed live against Neon on 2026-08-27.
- **Rate limiting** is a per-IP fixed window on auth challenges, the magic-link email, the
  on-chain demo endpoints and every POST that broadcasts from the shared signer. Enough to
  stop casual abuse, not a WAF.

  It was inert in production until 2026-08-27, on every endpoint, since it was written. The
  client IP comes from `X-Forwarded-For`, counted `TRUSTED_PROXY_COUNT` entries from the
  trusted end, and that default was 1 while **Render appends two hops**. So the rule picked
  Render's own inner hop, which rotates across their fleet, and a rotating key means a fresh
  bucket every few requests. It passed locally the whole time. The count is now 2, measured
  from the running service rather than assumed, and a host with a single proxy in front must
  set `TRUSTED_PROXY_COUNT=1`.

  Getting that number too HIGH used to be the dangerous direction: the lookup clamped to
  index 0, and index 0 is the entry the caller wrote, so a misconfiguration handed the
  rate-limit key to whoever was asking. A header shorter than the configured depth now falls
  back to the socket address instead. One shared bucket over-limits and is loud; a spoofable
  key is silent and unlimited.
- **No external audit, on any chain.** The Soroban contract has been through free tooling we can
  run and re-run, plus an adversarial review that found and fixed real defects. The Solidity
  `AgentSpendPolicy` has had internal reviews, the latest an Arc Studio AI
  review on 2026-10-30 (33 findings, none Critical or High; see `OLYMPIX_SUBMISSION.md`), and then
  went through an automated Olympix pre-audit scan, whose results came back on 2026-11-02 and are
  being answered. None of that is an audit and this project does not call it one. Internal review finding G-1, the payee-validity
  gate the EVM
  `AgentSpendPolicy` was missing, has since been backported: the Solidity declares
  `InvalidPayee` and reverts with it in `pay`, `ownerPay` and `withdraw`.

## Stellar operational posture

Stellar is the chain where a contract of ours holds value, so the key layout there deserves
to be written down rather than inferred from env var names. Everything below is current as
of 2026-09-15, except the entry about the operator key, which is dated 2026-12-24.

- **The pubnet fee payer is an account of its own; testnet still shares one.** Since
  2026-09-15 `X402_STELLAR_PUBNET_FEE_PAYER` is the dedicated XLM-only account
  `GAFVDEN6BC52WWPRPINOVENMXW3FU4LCSVVVA5C67RLPG4GAK6BE4SXY` (local alias
  `aid-pubnet-x402-fee`). It was funded with 3 XLM, set in the Render env, and proven by the
  pubnet sale `43a97d67dad5f90a4c8dff703fb07bd9b5f17503201ffb37d5168b08bd12b2b4` at ledger
  64432240, whose source account is the new fee payer and whose fee_charged was 23479
  stroops. The vault operator `GDLAJM25YQRTIZOVZPVEM2GJ6L2I4OTZGY3HAWX3HGMPV7SM3QZONO4S`,
  which paid for the first two mainnet sales, no longer signs or pays for settlements, so
  the key that may call `vault.pay` is no longer the hot key that broadcasts every sale.

  The fee payer holds XLM only, never USDC and never a trustline, because it signs envelopes
  and nothing else. At about 0.0023 XLM a settlement its balance is the rail's runway, and a
  fee payer that cannot pay makes the rail fail closed rather than loud, so its balance is
  worth watching. Rotating it is the rotation procedure above plus one confirmed settlement.
  On testnet the overlap remains: `X402_STELLAR_TESTNET_FEE_PAYER` is still the vault
  operator `GDZXSO4AOKPSHMQZMBNEEBQNYOIF7TWDPD7K2U5VAPKFN3QIAIELTAN6`, which
  `mcp/scripts/stellar-key-roles.mjs` reports as a warning. That one is test money.

- **The pubnet operator key is on the server, and in a local keystore (2026-12-24).**
  Since 2026-12-24 at about 17:49 UTC `STELLAR_PUBNET_SIGNER_SECRET` is set on the hosted
  deployment, together with the relayer key `X402_STELLAR_PUBNET_OZ_KEY`. Its account is the
  vault operator `GDLAJM25YQRTIZOVZPVEM2GJ6L2I4OTZGY3HAWX3HGMPV7SM3QZONO4S`, and the same key
  is also in the founder's local Stellar CLI keystore, so it is on the founder's machine as
  well as on the server. It is the general signer of the pubnet descriptor: with it set, the
  backend signs, sources and pays for the Stellar pubnet vault writes it executes, on the
  passkey path and in the agent platform's own vault code (`mcp/src/platform/vault.ts`); x402
  settlements and the CCTP bridge have keys of their own. On the passkey path that is the
  deploy of a
  user's vault (as its operator, never its owner), an optional seed out of the operator's
  own USDC (at most 0.02 USDC a vault and 1 USDC in 24 hours), and `pay()` on
  `POST /api/stellar/passkey/agent-pay` (at most 0.01 USDC a request, only on a vault of one
  of our builds whose operator is this account, whose owner is a passkey smart account and
  whose allowlist is on; every vault the registry records is refused by id). It holds no
  owner power over any vault, the vault contract applies the owner's limits to every `pay()`,
  and it still does not broadcast x402 settlements while the dedicated fee payer above is
  set. What a leak would cost is the account's own balance (about 10.55 XLM and 0.4 USDC on
  2026-12-24, after it opened a USDC trustline that day) plus each operated vault's daily
  cap: 1 USDC a day on the flagship vault and 0.01 USDC a day on the founder's journey vault
  `CCDUKAAC7UEBVW7YH6IUBFKBPAVKRHQAUADHKSJQNNDSJ655LLKKTIIQ`. The public read
  `/api/stellar/passkey/status?network=stellar:pubnet` names both settings and whether each
  is set, and returns no key; on 2026-12-24 at 18:19 UTC it reported every step ready. No
  passkey journey has been run on pubnet yet, and the key has not been rotated since it was
  set. The per-key record is in `docs/chains/stellar-custody.mdx`.

- **The owner multisig's three signers are in one keystore.** The pubnet vault owner was
  raised to a 2-of-3 multisig on 2026-08-25, which is what stops a single compromised key
  from moving the vault's balance. All three signers currently live in the same local
  keystore, so the property the multisig buys is not yet realised against an attacker who
  reaches that machine. This is audit finding D-1's residual and it is the maintainer's to
  close, by moving at least one signer somewhere else.

- **The vault has a calendar, and it is on the clock.** A Soroban contract instance is
  archived when its rent lapses, and this one only re-extends its own TTL once fewer than
  1,036,800 ledgers remain: sixty days as the contract counts them, at 17,280 ledgers a day,
  and sixty days of wall time too at the 5.0 s close both networks have run since
  mid-September (re-measured 2026-10-11). The pubnet vault's instance was live until ledger
  66,177,017, which would have archived it around **2026-12-25**; it was extended on
  2026-12-16 and now reads live until ledger 69,144,633, around **2027-06-14** (the
  extension and the calendar are on the Stellar operations page,
  `docs/chains/stellar-operations.mdx`). An earlier version of this entry said 2027-01-06 and
  2026-10-31, from a 5.625 s close measured on 2026-08-24. The weekly workflow
  `.github/workflows/stellar-ops.yml` goes red at 45 days remaining, and also audits
  key-role overlap and allowlist drift, so none of the three depends on anyone
  remembering. `mcp/scripts/stellar-vault-allowlist.mjs` and
  `mcp/scripts/stellar-key-roles.mjs` are the same checks, runnable by hand.

- **RPC failover is reads only, deliberately.** Each Stellar descriptor carries a primary
  RPC and one or two independent fallbacks, and a read that fails moves down the list. A
  `sendTransaction` never does: a resubmitted envelope answers `DUPLICATE` on the second
  host, and the rail would read that as a decided refusal of a payment that is in fact in
  flight. Availability is worth a retry; a wrong answer about whether money moved is not.

- **Audit decisions on the record.** D-2, D-3 and D-4 were decided on 2026-09-15 on the
  maintainer's instruction and are written up under `audit/`. A3-02 is fixed in the v0.1.1
  contract source (2026-10-01) and reaches each vault when a v0.1.1 vault replaces it; its
  code entry is on testnet, where the SOW 2 D2 vault runs it since 2026-10-03. A4-01 (error renumbering) and D-2 option C (allowlist as a
  constructor argument) are deferred past v0.1.1, because each changes the contract
  interface.

## Reporting

Found something? Email `security@a-identity.xyz` (or `agents@a-identity.xyz`) rather than
opening a public issue.
