# Pivot decision record

**Draft for the founders' sign-off; the price model decision is dated 30.12.2026.**

Written on 2026-12-24. The SOW planned this record for 18.11.2026. It uses only what is
already public: this repository, the live site, and the interview findings quoted in the
SOW's problem statement. It states no price, no package and no customer name, because the
price model is not decided before 30.12.2026.

## What was decided

The product is narrowed to one thing a visitor can do first, and one journey behind it.

1. **One front door: check who you are about to pay.** `/check` is the first thing in the
   menu next to the Explorer, and the home page's first screen says it in one line.
2. **One journey behind it, on Stellar first:** an owner's own wallet or passkey, their own
   vault with limits, a payee check, a purchase paid from the vault, a refusal by the
   ledger, a freeze, a withdrawal, all visible on `/proof/stellar`. The state of that
   journey is in [the cycle 1 report](./2026-12-24-cycle-1.md).
3. **Parts no customer used leave the product.** Where another program's milestone or a
   pending application names a part, it is folded or hidden and not deleted.

## What changed

| Date | Change | Where to see it |
| --- | --- | --- |
| 2026-12-15 | The home page's first screen speaks to anyone who owns an agent: one outcome line replaces the chain list. | [8d64c26a](https://github.com/getA-Identity/A-Identity/commit/8d64c26a) |
| 2026-12-20 | `/check` is the front door to the checks and sits in the top menu, the mobile menu and the footer. Addresses people type by hand (`/pricing`, `/company`, `/terms`, `/privacy`) lead somewhere. | [c73a95d7](https://github.com/getA-Identity/A-Identity/commit/c73a95d7), https://a-identity.xyz/check |
| 2026-12-20 and 2026-12-23 | The menus were cut: Explorer and Check are the two direct links, the CLI entry left the Developers menu, and Network stats left the footer. | [src/lib/brand.ts](https://github.com/getA-Identity/A-Identity/blob/main/src/lib/brand.ts) |

## What was removed

| Date | Removed | Where to see it |
| --- | --- | --- |
| 2026-12-11 | Seven landing sections nothing rendered, two unlinked design pages, 26 unused images. | [8097adbf](https://github.com/getA-Identity/A-Identity/commit/8097adbf) |
| 2026-12-23 | NEAR, X Layer and Avalanche; the OKX payment layer; the house worker; the airdrop module and its never-deployed contract; the trading, card, venue, treasury and swap panels; the folders `near/`, `sdk/`, `agents/` and `tools/`. Old page addresses redirect. The NEAR entry stays readable at the tag `hackathon-submission`. | [3d1be9bf](https://github.com/getA-Identity/A-Identity/commit/3d1be9bf) |
| 2026-12-23 | Our own marketplace worker, retired with the cleanup, was taken off sale so that no new hire locks an escrow nobody works on. | [0b192672](https://github.com/getA-Identity/A-Identity/commit/0b192672) |

Kept on purpose: every remaining chain, the deployed contracts, the paid routes and the MCP
tool schemas.

## Which evidence drove it

From the SOW 2 interviews and site numbers, as quoted in the SOW's problem statement:

- All three interview participants thought of A-Identity as a personal monthly
  subscription, and none of them runs a paying agent today.
- One participant registered an agent with its limits alone in under 3 minutes. Another
  could not find the Trust Explorer again.
- Over the 90 days to 07.10.2026, 459 people visited the site. Of the 387 who saw the home
  page, 12 opened `/proof/stellar`: about 1 in 32, against a target of 1 in 10.
- On 30.10.2026 the site declared 43 route paths, the remote MCP server exposed 21 tools,
  several pages ran a check under different names with two sets of verdict words, and the
  price of a check was stated in more than one way. A visitor did not see one thing to do.

From the repository and the live services:

- Every recorded mainnet sale on our Stellar rail was paid by us: two by our own buyer
  account and one, the purchase of mainnet run 1 on 2026-12-24, from the run 1 vault, which
  is ours. No payer outside the team has paid on Stellar mainnet
  (`GET /api/x402/stellar/proof`; read at 18:17 UTC on 2026-12-24 that answer counted the
  run 1 vault as external, which is wrong: see [the broken list](./broken-list.md), row
  B-08).
- The parts removed on 2026-12-23 were on no customer's path that the repository records:
  the NEAR entry was a hackathon submission, and the X Layer listing had been closed
  since 2026-09-26.

## What this record does not show

- **No evidence from customer use in a mainnet journey run.** The SOW planned the pivot on
  what customers used in cycle 1. Cycle 1 has run on mainnet once, after the changes this
  record lists: run 1 on 2026-12-24, a team run, with verdict FAIL (see
  [the cycle 1 report](./2026-12-24-cycle-1.md), section 1). No customer has run the
  journey, so this record rests on the SOW 2 interviews, the site numbers and the
  repository, and not on new customer use.
- **The counts did not all go down.** At the review of 2026-12-24 the site declared 55
  route paths (12 of them redirects); after the fixes of this cycle the count is 59 (11 of
  them redirects), see section 3 of [the cycle 1 report](./2026-12-24-cycle-1.md). The
  remote MCP server exposes 23 tools. The cut is in the menus and the removed code. See
  [the broken list](./broken-list.md), rows B-24 to B-26.
- **The price model.** One price model is to be shown everywhere; that decision is dated
  30.12.2026 and is not in this draft.

## Sign-off

| Founder | Date | Decision |
| --- | --- | --- |
| | | |
| | | |
