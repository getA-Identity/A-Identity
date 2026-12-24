// GENERATED from mcp/src/chains/registry.ts.
// Never hand-edit: run cd mcp && npm run gen:chains.

/** The Stellar networks the A-Identity chain registry declares, keyed by x402 network. `usdc`
 *  is the Stellar Asset Contract of Circle USDC on that network, in 7 decimals. */
export const STELLAR_NETWORKS = {
  "stellar:pubnet": {
    "id": "stellar",
    "caip2": "stellar:pubnet",
    "name": "Stellar",
    "testnet": false,
    "usdc": "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75",
    "usdcDecimals": 7,
    "rpcUrls": [
      "https://mainnet.sorobanrpc.com",
      "https://soroban-rpc.mainnet.stellar.gateway.fm",
      "https://rpc.ankr.com/stellar_soroban"
    ],
    "explorer": "https://stellar.expert/explorer/public"
  },
  "stellar:testnet": {
    "id": "stellar-testnet",
    "caip2": "stellar:testnet",
    "name": "Stellar Testnet",
    "testnet": true,
    "usdc": "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    "usdcDecimals": 7,
    "rpcUrls": [
      "https://soroban-testnet.stellar.org",
      "https://soroban-rpc.testnet.stellar.gateway.fm"
    ],
    "explorer": "https://stellar.expert/explorer/testnet"
  }
} as const
