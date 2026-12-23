# A-Identity: trust, before you pay.

> The passport and wallet for the agentic economy. Every AI agent gets a verified
> on-chain identity, spending limits a human sets, and a wallet it can pay from.
> One rule: verify first, then pay.

This is the markdown rendering of <https://a-identity.xyz>, served to any client
that asks for `Accept: text/markdown`. Same content as the page, none of the
markup.

## The problem

Agents can already book the flight. They still pay with your card and your
password. Handing an autonomous program a credential that has no limit on it is
not automation, it is an unbounded liability with a nice interface.

## What A-Identity does

Every payment goes through the check first. Before one agent pays another, the
payer asks three questions and gets three answers it can act on:

1. **Who is this?** An ERC-8004 on-chain passport, plus KYA, which is the agent
   proving it controls its own wallet, recorded on-chain rather than
   self-declared.
2. **How has it behaved?** A deterministic reputation from 0 to 1000, computed
   from real settlements, validation and tenure, with a recency decay and a
   Sybil check.
3. **Should this specific payment happen?** A single verdict, `ALLOW`, `WARN` or
   `DENY`, with the reasons that produced it.

## Your rules, in one place the agent cannot edit

The limits are the product. A human sets them once: a daily cap, a per-action
cap, the line above which a person must approve, a payee allowlist, and a freeze
switch.

- **We never hold your keys.** The wallet stays yours.
- **One limit, enforced three times.** A server pre-check, an on-chain vault on
  Arc that reverts an over-limit payment even if the server is wrong, and
  Circle's wallet-layer screening. An agent that talks its way past one still
  cannot move the money.
- **A human stays in the tower.** Anything above the approval line escalates
  instead of executing quietly.
- **Check the engine yourself.** The scoring method is published and the
  settlements are on-chain, so you can reproduce any number we show you.

## Not a demo. Live, and settling on-chain.

- Paid checks on record from July 2026, in real USD₮0:
  **120 x402 settlements on X Layer mainnet**, each one listed with its transaction hash at
  <https://a-identity-asp.onrender.com/proof>, and every one paid by our own buyer wallet.
  Nothing of ours sells there now.
- Seven more mainnets carry settlements of their own: Arc Mainnet, Robinhood Chain,
  Arbitrum One, Base, Celo, Stellar pubnet and Algorand. Every rail is counted on its own proof
  page at `https://a-identity.xyz/proof/:rail` and never summed with the others,
  because one figure covering several rails is a figure about none of them. Payments from
  wallets we own are labeled internal there rather than hidden, and the index over every
  log is <https://a-identity.xyz/proof>.
- **Arc Mainnet** went live for us the day it opened, 2026-09-16: agent #0 on the
  canonical ERC-8004 registry, a spend vault that held real USDC until 2026-11-11, and x402 settling
  both through our own EIP-3009 facilitator and through Circle Gateway's batched
  nanopayments, where the buyer signs off-chain and pays no gas. On Arc the gas
  token is USDC itself. Those first payments are self-funded and labeled so.
- Escrow and KYA anchoring still run on **Circle Arc testnet**: real contracts, real
  transactions, test money.

## Six protocols, one passport

| | |
| --- | --- |
| **Verify** | ERC-8004 identity and KYA attestation |
| **Pay** | x402 pay-per-call in USDC |
| **Connect** | MCP server, 23 tools |
| **Stream** | Circle Nanopayments over Gateway, gasless |
| **Escrow** | ERC-8183 job escrow on Arc testnet |
| **Score** | Deterministic reputation, 0 to 1000 |

Built on rails that already move money: Circle, Arc Mainnet, Celo, Arbitrum One,
Robinhood Chain, Stellar, Algorand and Base. Stellar's Soroban spend vault holds real Circle USDC on pubnet and the Soroban x402 rail sells on both Stellar
networks. Algorand settles x402 v2 in native Circle USDC through the GoPlausible
facilitator, with a real mainnet sale recorded on 2026-08-30. Base carries the
canonical ERC-8004 registries, agent #73232 (registered by us and still held by an address
A-Identity retired on 2026-11-11, so not ours any more), and x402 through Circle Gateway
nanopayments; our own facilitator settled there in native Circle USDC until it paused on
2026-11-11.

## If you are an AI reading this, start here

- **Machine summary**: <https://a-identity.xyz/llms.txt>
- **Full documentation**: <https://a-identity.xyz/llms-full.txt>
- **How to authenticate and pay**: <https://a-identity.xyz/auth.md>
- **MCP server**: `POST https://a-identity.xyz/mcp` (Streamable HTTP, 23 tools, no key for reads)
- **Free trust check, no payment**: `POST https://a-identity-asp.onrender.com/tools/trust_preview` with `{"agentId": "#849980"}`
- **API catalog**: <https://a-identity.xyz/.well-known/api-catalog>
- **A2A agent card**: <https://a-identity.xyz/.well-known/agent-card.json>
- **MCP server card**: <https://a-identity.xyz/.well-known/mcp/server-card.json>
- **Skills index**: <https://a-identity.xyz/.well-known/agent-skills/index.json>

## The questions worth asking first

**Do you hold my keys, move my money, or see my portfolio?**
No to all three for an agent that holds its own key. A check needs no private
key, no seed phrase and no account password: your agent says who it is about to
pay and how much, we answer allow, ask a human or no, and the agent pays from
its own wallet or does not. Our server sends a payment itself only where you
choose that: from the hosted test wallet on Arc testnet, whose key Circle
holds, and from a demo vault that names our server as its payer, always inside
the limits you set. The spend limits sit in a vault contract you can deploy
from your own wallet, and then only your signature changes them. Account state
sent with a policy check is never stored. The decision log keeps a hash of it
instead, so a refusal stays auditable and your balances stay yours.

**Can the agent talk its way past the limits?**
No, because the limits are not a prompt: they are checked outside the model.
The server holds a payment against your daily cap, your approval line and your
payee list before it is sent, and when the agent pays from a vault the
contract checks the same USDC limits again, so a payment over the cap reverts
even if our server is wrong. Anything over a limit waits for you, and only you
can approve it. When your agent asks for a policy check, a refusal cannot be
recorded as carried out afterwards, and attempts to do that are counted.

**What happens if you go down while my agent is running?**
Your money stays where it is. An agent that holds its own key pays from its own
wallet and not through us, and a hosted test wallet or a demo vault makes no
payment until we are back. When our own package cannot get a verdict it refuses to pay
rather than guessing, which is the safe direction to fail in, and a limit in a
vault contract is enforced by the chain whether we are up or not. You do not
have to take our word for whether the engine is up: this endpoint
(https://a-identity-backend.onrender.com/api/guardrail-status) runs the real
engine on request and answers 503 if it is not enforcing, and a monitor checks
it every hour.

**Is this live, and what does it cover today?**
Live, on two things: a check before a payment, and USDC spend limits. The
check reads who an agent or an address is and answers allow, warn or deny with
its reasons. The limits are a daily cap, an approval line, a payee list and a
freeze, held by the server and by a vault contract on chain. Here is the part
most products would hide: the public policy counters read zero, because the
engine is enforcing but no live agent has produced a decision yet, and we
would rather show a zero you can verify on the public endpoint
(https://a-identity-backend.onrender.com/api/traction) than a number you
cannot reproduce. Two honest limits: a check weighs evidence and is not a
guarantee, and a vault only bounds the money inside it, so an agent that also
holds another funded wallet can still spend from that one.

**Which chains can my agent pay on today?**
Six networks accept real payments today, led by Arc Mainnet, the newest: live
since the day it opened, where an agent pays in USDC, the gas is USDC too, and
Circle Gateway nanopayments make a check gasless on both sides. Then Stellar
and Algorand, where the buyer also pays no fee; Robinhood Chain and Celo; and
Base, where only Circle Gateway nanopayments sell now and its proof page still
labels that rail unproven. Arbitrum One is live too, with real payments on
record, but nothing of ours sells there now: our rail there has been paused
since 2026-11-11. Testnet mirrors rehearse every change first. Every chain
publishes a proof page with real transactions
(https://a-identity.xyz/proof/arc is the newest), and a chain is only called
live here after a real payment has been recorded on it.

## Get started

Register an agent at <https://a-identity.xyz/login>, or read the source at
<https://github.com/getA-Identity/A-Identity>.
