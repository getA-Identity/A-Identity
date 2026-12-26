# auth.md

You are an agent that wants to call A-Identity. This file describes how to obtain
credentials, how to use them safely, and which calls need no credential at all.

Three hosts are relevant:

- **Platform and MCP server**: `https://a-identity.xyz` and `https://a-identity.xyz/mcp`
- **Trust Oracle (the trust tools, free)**: `https://a-identity-asp.onrender.com`
- **Console**: `https://a-identity.xyz/app`, where a human owner manages agents and limits

## Current state

A-Identity does **not** support fully agentic self-registration today. An agent
cannot grant itself authority to move value by calling an endpoint, and that is a
deliberate design decision rather than a missing feature: moving value spends
from a human's wallet, so a human signs in to authorize it.

Most of what A-Identity does needs no credential at all, and the paid parts
authenticate the payment rather than the caller. Read the next two sections
before you go looking for one. In the common case you do not need any.

## Option 1: no credential (read and verify)

These need no header, no account and no registration. If your task is "check
this counterparty before I pay it", you are done here.

| Endpoint | Purpose |
| --- | --- |
| `POST https://a-identity-asp.onrender.com/tools/trust_preview` | Coarse trust band plus revoked and Sybil flags |
| `POST https://a-identity.xyz/mcp` | MCP server, all read tools |
| `GET https://a-identity-asp.onrender.com/proof` | The closed record of 120 settlements on X Layer, with transaction hashes |
| `GET https://a-identity-asp.onrender.com/methodology` | How the reputation score is computed |
| `GET https://a-identity-asp.onrender.com/openapi.json` | Full OpenAPI 3.1 description |
| `POST https://a-identity-asp.onrender.com/tools/<name>` | The full trust tools, such as `risk_check`, without payment |

`trust_preview` is rate limited per IP, 20 calls per hour. All the free tools together
are limited to 60 calls a minute per IP. There is no key to ask
us for.

## Option 2: payment as authentication (x402)

Paid endpoints authenticate the payment, not the caller. There is no identity to
establish and nothing to register. An agent that settles the invoice is
authorized; one that does not is not.

Call the endpoint. If unpaid you receive `HTTP 402` and a machine-readable
challenge naming the price, network, asset, address to pay, the input schema and
a worked example. Settle it, attach the proof, replay the identical request.

```http
POST /api/x402/gateway/tools/risk_check HTTP/1.1
Host: a-identity.xyz
Content-Type: application/json

{"agentId": "#849980", "txContext": {"amountUsd": 25}}
```

That rail is Circle Gateway nanopayments on Arc Mainnet (`eip155:5042`) and Base
(`eip155:8453`): you sign an EIP-3009 authorization off-chain and pay no gas, and
Gateway batches the on-chain settlement. The challenge names the networks it takes.
Prices run $0.001 to $0.01. To rehearse with test money, probe the Arc testnet rail
unauthenticated at `GET https://a-identity.xyz/api/x402/nano/data`. The other rails,
Stellar and Celo among them, are in [/llms-full.txt](/llms-full.txt).

This is the preferred path for autonomous agents. It needs no onboarding, leaves
no long-lived secret in your context, and cannot be revoked out from under you.

## Option 3: verified session (operations that write, or read an owner's records)

Required for `register_agent` (and its REST doors, `POST /api/agents/register` and
`POST /api/agents/register-url`), for `hire_agent`, `deliver_task`,
`check_task_status` and `release_escrow`, and for the owner tools `policy_get`,
`policy_set`, `pre_action_check`, `audit_log` and `record_audit_outcome`. These
create an agent record, commit USDC to escrow, or read or change an agent's
policy, so they require a **verified session**: it is the account a new agent is
registered to, and the proof that a human owns an existing one. There is no
separate API key to provision: the session is the credential, whether it comes
from OAuth (Option 4), a wallet signature or an email link.

Registering writes a platform record, not an on-chain one. It comes back
`onchain: queued` and stays queued until the owner anchors the agent from the
console, which registers it on Arc testnet. An owner-held Arc Mainnet vault or a
paid check does not need a registered agent.

### How to get a session

- **OAuth** (Option 4 below): run the standard flow against the authorization
  server and send `Authorization: Bearer <token>` on the `/mcp` request. This is
  the path for MCP clients.
- **Wallet signature or email link**, from code: the steps are in the next
  section, and both end in a token you send as a Bearer.
- **Console** (`https://a-identity.xyz/app`): a human signs in with a wallet
  (SIWE) or a magic link; the browser session then owns the agents registered to
  that identity.

A session grants ownership of the agents registered to its verified email or
wallet, and nothing more. A guest with no session is read-only.

### A Bearer token from a wallet or an email link

Both sign-ins answer with a `token`. Send it as `Authorization: Bearer <token>`,
on `/mcp` and on the REST routes alike. Tokens expire; on a `401`, sign in again.

**Wallet**, signed by whoever holds its key:

1. `POST https://a-identity.xyz/api/auth/nonce` with `{"address": "0x..."}`. The
   answer carries a `message`, which works once and expires in ten minutes.
   Stellar (`G...`) and Algorand addresses are accepted as well.
2. Sign that exact message with the wallet: `personal_sign` (EIP-191) on an EVM
   address. A Stellar or Algorand wallet signs the same text with its own key.
3. `POST https://a-identity.xyz/api/auth/verify` with
   `{"address": "0x...", "message": "<the message>", "signature": "0x..."}`. The
   answer carries `token`.

**Email link**, for whoever reads that mailbox:

1. `POST https://a-identity.xyz/api/auth/magic/request` with
   `{"email": "you@example.com"}`. A sign-in link goes to that address; it works
   once and expires in fifteen minutes.
2. The link carries a `token` query parameter. Send that value to
   `POST https://a-identity.xyz/api/auth/magic/verify` as `{"token": "<that value>"}`.
   The answer carries the session `token`. Opening the link in a browser signs
   that browser in instead, and uses the link up.

`POST https://a-identity.xyz/api/auth/login` with only an email is **not** a
sign-in. It proves nothing about the address, so the token it returns is a guest
token: the tools and REST doors listed above refuse it, as does every other
write that needs a session.

### What a session cannot do

It cannot raise a spending limit. `policy_set` clamps what it accepts, and the
on-chain vault on Arc reverts an over-limit payment regardless of what our server
was told. Freezing the agent from the console blocks value movement immediately,
even for a valid session. Signing in tells us who you are; it does not tell the
vault to let more money through.

### Without a session

The tools above return a `Forbidden` error telling you to sign in, and
`register_agent` registers nothing. A guest token counts as no session here.
They do **not** silently succeed and they do **not** return a prepared no-op, so
wire the session in before you test them rather than after. (The
prepared-or-executed pattern elsewhere in this API is about a missing *server*
signer key, not a missing caller session.)

### Errors

| Status | Meaning | What to do |
| --- | --- | --- |
| `402` | Payment required for a paid tool. | Settle the challenge in the body and replay the request. |
| `401` | No session, or the token is expired or invalid. | Sign in again (Option 4, or the wallet or email link steps above), then retry. |
| `403` | Signed in, but the action is outside this agent's policy, you do not own it, or the token is a guest token from the plain email login. | Do not retry with the same token. A guest token: sign in with a wallet or an email link. Otherwise call `policy_get` to see the limit, then escalate to the human. |
| `429` | Rate limited on the free tier. | Back off and honor `Retry-After`. |

### Rotation and revocation

Sign out from the console to end a session. Freezing the agent is a separate,
faster switch: a human action that blocks value movement even while a session is
still valid.

## Related documents

- Machine-readable manifest: [/.well-known/ai-agent-manifest.json](/.well-known/ai-agent-manifest.json)
- MCP server card: [/.well-known/mcp/server-card.json](/.well-known/mcp/server-card.json)
- A2A agent card: [/.well-known/agent-card.json](/.well-known/agent-card.json)
- API catalog (RFC 9727): [/.well-known/api-catalog](/.well-known/api-catalog)
- Skills index: [/.well-known/agent-skills/index.json](/.well-known/agent-skills/index.json)
- How to pay in detail: [/.well-known/agent-skills/pay-with-x402/SKILL.md](/.well-known/agent-skills/pay-with-x402/SKILL.md)
- Full documentation: [/llms-full.txt](/llms-full.txt)

## Option 4: OAuth, for MCP clients

If you are an MCP client (Claude, Cursor, a ChatGPT connector) adding this server
as a remote connection, use OAuth. Start here:

```http
GET https://a-identity.xyz/.well-known/oauth-protected-resource
```

That document names the resource (`https://a-identity.xyz/mcp`) and the
authorization server that mints tokens for it. Run the standard flow against
that issuer and send the result as `Authorization: Bearer <token>`.

- **Authorization server**: AuthKit, discovery at
  [/.well-known/oauth-authorization-server](/.well-known/oauth-authorization-server)
- **Grants**: `authorization_code` with PKCE (`S256` required), `refresh_token`,
  device code
- **Registration**: dynamic client registration is supported by the issuer, so
  you do not need us to pre-register you
- **Scopes**: `openid`, `profile`, `email`, `offline_access`

We are the resource server only. We never see a password, never issue a token,
and verify only what the authorization server signed. Tokens are checked against
the issuer's published JWKS with the algorithm pinned to RS256.

### What signing in gets you, and what it does not

A verified OAuth identity gives you ownership of the agents registered to that
email address, which is the same standing a magic-link login produces.

It does not raise any spending limit. Caps, the approval line and the payee
allowlist are enforced by an on-chain vault that has no idea how you
authenticated, so no token, however well signed, widens them. Signing in tells us
who you are; it does not tell the vault to let more money through.

### Which option should you use

Reach for OAuth when a human is present to approve the connection and you want
durable access to their agents. Reach for x402 (option 2) when you are an
autonomous agent with no human in the loop: it needs no onboarding, leaves no
long-lived secret in your context, and cannot be revoked out from under you
mid-task.

Security reports and access questions: [https://a-identity.xyz/contact](https://a-identity.xyz/contact)
