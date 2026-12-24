# A-Identity: before your AI agent pays, we check who gets the money.

> One of three answers, and the reason for it. We never hold your money. The
> final decision is yours.

This is the text version of <https://a-identity.xyz>, for AI readers and for any
client that asks for `Accept: text/markdown`. It says what the page says, in the
same order. The exact technical names are at the end, under "For developers".

## What we do

A-Identity is for companies whose product lets an AI agent send money to
somebody the customer may never have dealt with. Limits and approvals already say
how much an agent may spend. They do not say who gets the money. We check that,
just before the payment.

## Three answers, each with its reason

- **OK to pay.** The receiver has a record, and we found nothing against it.
- **Be careful.** It is new or unusual, or we know too little. A person should
  look first. A new receiver is unknown, not bad.
- **Don't pay.** There is a clear reason to stop, or we could not read our own
  records and stayed strict. The reasons say which.

Sometimes there is no answer: we could not read enough, or there is not enough
history yet. We say so, and it never counts as an OK. Treat it like Be careful.

An answer is information, not a guarantee. Your rule decides what happens next.

## One answer, inside your product

The answer is the same everywhere. What your product does with it is yours to
decide. Six examples:

- **A wallet for agents** asks its owner before it pays.
- **A marketplace** checks the seller before a buyer pays.
- **A payment service** holds one payment and lets the others go on.
- **A shopping agent** asks before it places the order.
- **Company spending** has the amount approved, and then asks who gets it.
- **A tool that builds agents** stops the payment step and shows the reason.

How it works: <https://a-identity.xyz/how-it-works>

## Networks

- **Arc**: a check is paid in USDC, and the network fee is USDC too.
- **Stellar**: paid in USDC. The buyer pays no network fee.
- **Celo**: paid in USDC, through the payment service Celo runs.
- **Base**: paid in USDC, for now only through Circle's service.

Algorand and Robinhood Chain take real payments too. On Arbitrum One we have
sold nothing since 2026-11-11, and its past payments stay on record. Every
network has a page with its real payments, most of them our own:
<https://a-identity.xyz/proof>

A-Identity is a member of the Circle Alliance Program.

## One payment, in six stops

1. **An agent wants to pay.** It has an address and a price. It does not know who
   is behind them.
2. **The answer comes first.** OK to pay, Be careful or Don't pay, with the reason,
   before the money moves.
3. **Your rule decides.** Go on, ask a person or stop. You choose what each answer
   does.
4. **We never touch the payment.** The money goes from the agent's own wallet to
   the receiver.
5. **Every paid check leaves a receipt.** Which check it was, when, what it cost,
   and the payment behind it.
6. **It fits into what you have.** One question before each payment. Your
   developers add our package or ask our service directly.

## Try it on a real address

Free, no account: <https://a-identity.xyz/check>. Paste an address, an agent
number or a payment link. It reads Arbitrum One, and the other networks are one
step away on the same page.

## An agent can have a public ID

It is a number that anyone can look up, like a passport for software. We hold
five: #0 on Arc, #0 on Robinhood Chain and #9759 on Celo with real money, and
#849980 on Arc and #0 on Robinhood Chain with test money.

Two more that we registered, #73232 on Base and #1259 on Arbitrum One, are not
ours any more. An address we gave up on 2026-11-11 still holds them. We do not
vouch for them: never pay that address and never send it money.

## The questions worth asking first

**We already have limits. What does this add?**
Your limits say how much. We say who. A payment can be inside every limit,
approved by everybody, and still go to the wrong receiver. The check is one
more question just before the payment, and your limits stay as they are.

**Can you check a shop, a supplier or a bank account?**
Not today. We do not check bank accounts, card shops or company names. We check
wallet addresses, agents by their public number, and payment links. Addresses
work on Arbitrum One, Robinhood Chain and Algorand. Agent numbers work on
Arbitrum One, Robinhood Chain, Arc, Base and Celo. Payment links work on
Arbitrum One and Robinhood Chain. So what you can paste depends on the network.
You can try it with an address (https://a-identity.xyz/check).

**Do you hold our money or our keys?**
Neither. You tell us who is about to be paid, we answer, and the payment leaves
from the wallet it always did. We need no key and no password. Our own server
sends a payment only where you choose that: from a test wallet with test money,
whose key Circle keeps, or from a demo vault, a locked box with your limits,
that names our server as the one who pays. If a decision needs facts about your
account, we store only a fingerprint of them.

**What happens if you are slow or down?**
The payment waits, and your money stays where it is. Our package lets a payment
go on only after a clear answer. If you ask our service directly, you decide
how long to wait. Payments that our server sends for you, from a test wallet or
a demo vault, stop until we are back. The limits in a vault hold without us.
Our status check (https://a-identity-backend.onrender.com/api/guardrail-status)
tests the limits each time you open it, and shows an error if they do not work.
A monitor opens it every hour.

**Is this live, and what does it cover today?**
Two things are live: the check before a payment, and spending limits in USDC.
The check gives one of three answers with its reasons, or says that it could
not read enough. The limits are a daily limit, an amount from which a person
has to approve, an approved list and a stop for everything. A check weighs what
is known, so it is not a guarantee. A vault limits only the money inside it,
and an agent with a second wallet can still spend from that one. Few decisions
about limits have been made so far. The public count
(https://a-identity-backend.onrender.com/api/traction) shows how few.

**Which networks can we use today?**
Our checks can be paid for on six: Arc, since the day it opened, then Stellar,
Algorand, Robinhood Chain, Celo and Base. The buyer pays no network fee for a
check on any of them. When a payment comes straight from a wallet on Arc or
Robinhood Chain, a small fixed fee of ours is part of the price, and you see it
before you pay. On Base it works only through a service Circle runs, and no
payment is recorded that came that way yet. On Arbitrum One we have sold
nothing since 2026-11-11, but the free check still reads it. Where we can check
a receiver is a different list, and it depends on what you paste. Each network
has a page (https://a-identity.xyz/proof) with its real payments, most of them
our own.

## Contact

Tell us who your agent pays: <https://a-identity.xyz/contact>

## For developers

This part uses the exact technical names.

### Start here

- **Machine summary**: <https://a-identity.xyz/llms.txt>
- **Full documentation**: <https://a-identity.xyz/llms-full.txt>
- **How to authenticate and pay**: <https://a-identity.xyz/auth.md>
- **Package**: `npm install @a-identity/trust-guard`. `guard()` returns on `ALLOW`
  and throws on `WARN` and `DENY`.
- **MCP server**: `POST https://a-identity.xyz/mcp` (Streamable HTTP, 23 tools, no key for reads)
- **Free trust check, no payment**: `POST https://a-identity-asp.onrender.com/tools/trust_preview` with `{"agentId": "#849980"}`
- **API catalog**: <https://a-identity.xyz/.well-known/api-catalog>
- **A2A agent card**: <https://a-identity.xyz/.well-known/agent-card.json>
- **MCP server card**: <https://a-identity.xyz/.well-known/mcp/server-card.json>
- **Skills index**: <https://a-identity.xyz/.well-known/agent-skills/index.json>
- **Source**: <https://github.com/getA-Identity/A-Identity>

### What a check reads

- **Verdict**: `ALLOW` is OK to pay, `WARN` is Be careful, `DENY` is Don't pay.
- **Identity**: an ERC-8004 registration, plus KYA, which is the agent proving that
  it controls its own wallet. KYA proves wallet control. It is not an audit of how
  the agent behaves.
- **Reputation**: a deterministic score from 0 to 1000, computed from real
  settlements, validation and tenure, with a recency decay and a Sybil check. The
  method is published: <https://a-identity-asp.onrender.com/methodology>

### Spending limits

A daily cap, a per-action cap, an approval line, a payee allowlist and a freeze
switch. They are checked by the server before it sends, by a vault contract that
reverts an over-limit payment, and by Circle's wallet-layer screening. The vault
contracts have not been audited by an outside company.

### What has settled, and where

- A closed record: **120 x402 settlements on X Layer mainnet**, from July 2026, in
  real USD₮0, each listed with its transaction hash at
  <https://a-identity-asp.onrender.com/proof>, and every one paid by our own buyer
  wallet. Nothing of ours sells there now.
- Seven more mainnets carry settlements of their own: Arc Mainnet, Robinhood Chain,
  Arbitrum One, Base, Celo, Stellar pubnet and Algorand. Every rail is counted on its
  own proof page at `https://a-identity.xyz/proof/:rail` and never summed with the
  others, because one figure covering several rails is a figure about none of them.
  Payments from wallets we own are labeled internal there rather than hidden.
- **Arc Mainnet**, live for us since the day it opened, 2026-09-16: agent #0 on the
  canonical ERC-8004 registry, a spend vault that held real USDC until 2026-11-11, and
  x402 settling both through our own EIP-3009 facilitator and through Circle Gateway
  nanopayments, where the buyer signs off-chain and pays no gas. The gas token is USDC
  itself. The first payments were self-funded and are labeled so.
- **Stellar**: a Soroban spend vault on pubnet holds real Circle USDC, and our Soroban
  x402 rail sells on pubnet and on testnet.
- **Algorand**: x402 v2 in native Circle USDC through the GoPlausible facilitator, first
  mainnet sale on 2026-08-30.
- **Celo**: x402 in USDC through the facilitator Celo runs.
- **Robinhood Chain**: x402 in USDG through our own EIP-3009 facilitator.
- **Base**: only Circle Gateway nanopayments sell now. No Gateway-credited call has been
  read back there yet, so its proof page labels that rail unproven. Our own facilitator
  settled there in native Circle USDC until it paused on 2026-11-11. Agent #73232 was
  registered by us and is still held by an address A-Identity retired on 2026-11-11, so
  it is not ours any more.
- **Arbitrum One**: our own facilitator settled there in native Circle USDC until it
  paused on 2026-11-11. Nothing of ours sells there now.
- ERC-8183 job escrow and KYA anchoring run on **Circle Arc testnet**: real contracts,
  real transactions, test money.
