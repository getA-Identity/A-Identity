 # Contributing and team split

Two tracks, one repo.

| Track | Owner | Scope |
| --- | --- | --- |
| **Backend / networks** | Meric | `mcp/` end to end: Arc + Circle (done, extend), then Stellar. Contract calls, wallet management, on-chain reads/writes, REST endpoints. |
| **Product / GTM** | Aybars | `src/` frontend, `docs/`, pitch, BD, marketing, distribution, content, applications. |

Keep PRs small and scoped to one track where possible. `main` stays deployable.

## Repository layout

Each top-level folder is one deployable, one published package or one chain's toolchain.
Hosts and registries read some of these paths from their own settings, so moving a
top-level folder is a planned change made together with those settings, not a tidy-up.

| Path | What it is | How it ships |
| --- | --- | --- |
| `src/`, `public/`, `index.html`, `prerendered/`, `scripts/` | The site and the `/app` console (React + Vite). Map: [`src/README.md`](src/README.md) | Vercel, built from the repository root |
| `mcp/` | The backend: REST API, MCP server, chain registry, and the Solidity sources with their Foundry tests (`mcp/contracts`, `mcp/test-sol`). Map: the Module map in [`mcp/README.md`](mcp/README.md) | Render, root directory `mcp` |
| `docs/` | The docs site (`docs/docs.json`) | Mintlify |
| `trust-guard/`, `trust-mcp/`, `sdk/` | The npm packages `@a-identity/trust-guard`, `@a-identity/trust-mcp` and `@a-identity/marketplace-sdk` | npm |
| `agents/` | Reference worker agents for the marketplace | Run by hand |
| `soroban/` | The Stellar contract, a Cargo workspace | Deployed by hand, see its README |
| `near/` | The NEAR entry, with its own package and Cargo workspace | Deployed by hand, see [`near/README.md`](near/README.md) |
| `algorand/` | The Algorand spend-policy contract source and its compiled artifacts | Deployed by hand |
| `audit/` | The security review archive | Not shipped |
| `tools/discord/` | An internal Discord tool | Not shipped |
| `.github/` | CI workflows and Dependabot | GitHub Actions |

The generated files, with the command that regenerates each, are listed under Structure
in [`CLAUDE.md`](CLAUDE.md). Edit their source and rerun the generator, never the file
itself.

## Where the backend lives

Everything is in `mcp/src`. The two entry points (`index.ts` stdio, `http.ts`
REST + MCP) share the same modules:

- `arc.ts` - live Arc testnet status (JSON-RPC block reads).
- `arc-contracts.ts` - the real ERC-8004 and ERC-8183 contracts. Verbatim
  addresses, minimal ABIs, live reads (no key) and env-gated writes
  (`ARC_SIGNER_KEY`). **This is the reference for how a network integrates.**
- `circle.ts` - Circle developer platform link (env-gated ping, `CIRCLE_API_KEY`).
- `platform.ts` - the write side: agents, wallets, instructions (policy engine),
  marketplace. JSON-persisted to `mcp/data/` (gitignored).
- `erc8004.ts` - multi-chain identity provider interface (mock + rpc).

Run `cd mcp && npm run build && npm run smoke` after any change.

## Adding a network

**Do not copy `arc-contracts.ts`.** That was the pre-registry recipe and it does not
scale; Arc is now just the first descriptor served by a generic engine. Config is data,
logic is chain-agnostic. The single source of truth is
`mcp/src/chains/registry.ts`, and everything public is derived from it: the
`GET /api/chains` payload, the `get_chain_status` MCP tool (both via `CHAIN_CONFIG` in
`data.ts`), and the frontend's `src/lib/chains.ts`, which is a GENERATED file.

**Adding an EVM chain (Base, Arbitrum, Avalanche, X Layer) is a data edit:**

1. Add one **descriptor** to `mcp/src/chains/registry.ts` (CAIP-2 as the primary key,
   `evmChainId`, `cctpDomain`, RPC list, explorer, `shortName`/`color`/`role` for the
   UI, `confirmations`, `status: 'planned'`).
2. Deploy the contracts with the same salt via a deterministic factory (so the address
   matches the other chains), paste the addresses into the descriptor `contracts` block.
3. Run `cd mcp && npm run gen:chains` to regenerate the frontend module, then
   `npm test`. There is **no new adapter and no new product code**: the chain gets
   identity register, ERC-8183 escrow, USDC settlement, the AgentSpendPolicy vault and
   ERC-8004 attestation from `chains/evm/adapter.ts` for free.
4. Flip `status`: `planned` -> `beta` (team-only) -> `live`, regenerate, ship.

If adding an EVM chain requires touching anything other than the registry plus a deploy,
the abstraction is leaking. Fix the leak instead of special-casing the chain.

**Adding a non-EVM chain (Stellar) additionally needs one adapter:**

1. Descriptor with `ecosystem: 'stellar'`, the correct CAIP-2 reference (Stellar = a
   network label) and `evmChainId: null`.
2. A new adapter under `mcp/src/chains/<ecosystem>/` behind the same interface, using
   the native SDK (`@stellar/stellar-sdk`), never viem. It owns exactly
   three things: address resolution/validation, balance + account reads, and
   transaction build/sign/submit.
3. Reimplement the contract in the native language (Soroban Rust / Anchor Rust) against
   a VM-neutral interface spec, and prove equivalence with shared test vectors run
   against both it and the Solidity reference.
4. Identity is the native registry (Soroban registry + SEP-10 on Stellar); the ERC-8004
   passport is bridged, not native. See `docs/chains` for the framing.
5. Document the RPC and signer env vars in `.env.example`.

`src/lib/chains.ts` is generated. Never hand-edit it: `npm test` fails if it drifts
from the registry (`mcp/src/chains/frontend-sync.test.ts`). Change the registry and
regenerate.

Golden rules that must hold for every network:

- **No autonomous key custody.** Keys are user-held; the server holds addresses,
  not secrets. Writes are env-gated and human-approved.
- **Honest status.** Live reads are labeled live; simulations are labeled
  simulated; anything unbuilt is labeled `planned`. Never fake traction.
- **Prepared-or-executed.** Every write function returns the exact call it would
  make when no signer is configured, and broadcasts only when one is.

## Env and secrets

Never commit `.env`. `.gitignore` already excludes `.env*` (except
`.env.example`), `mcp/data/`, `node_modules`, and `dist`. If a key ever lands in
a commit, rotate it immediately.

## Style

- Content rules for anything user-facing: plain ASCII punctuation only (no em
  dash, curly quotes, arrows, ellipsis, middle dot). Title Case for eyebrows,
  sentence case for body. Real stablecoins only.
- Backend: keep functions pure where possible; degrade gracefully when an RPC is
  unreachable (return a status object, do not throw into the request handler).
