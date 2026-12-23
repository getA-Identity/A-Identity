# Service descriptors of the Trust Oracle

Two JSON files describe the trust service in `src/asp-gateway.ts` to buyers and directories. The
service reads both at boot and serves them, so their addresses stay.

- `circle-agent-marketplace.json`: the service manifest in the form Circle's Agent Marketplace
  reads (name, tools, prices, x402 networks, the provider's ERC-8004 identity, discovery links).
  Served at `GET https://a-identity-asp.onrender.com/.well-known/agent.json` and `/manifest`.
- `openapi.json`: the OpenAPI 3.1 description of the endpoints. Served at `/openapi.json` and
  `/.well-known/openapi.json`.

`src/asp/marketplace-listing.test.ts` pins the tools and prices in both files to `PRICES` in
`src/asp/payment.ts`.

The tools answer without payment at that address, and `GET /health` says so in `payment.mode`. The
prices are the base prices of the same tools on the EVM and Stellar x402 rails.
