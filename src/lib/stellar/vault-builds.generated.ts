/**
 * GENERATED FILE - DO NOT EDIT BY HAND.
 *
 * Source of truth: mcp/src/chains/registry.ts, projected by frontendVaultBuilds in
 * mcp/src/stellar/stellar-vault.ts. Regenerate with: cd mcp && npm run gen:chains
 *
 * What the console needs to create a vault with the owner wallet as the source and no
 * backend in the path: the build a NEW vault is created from, the USDC contract it holds,
 * the network passphrase, and the coded limits on a real-money network. A network whose
 * newVaultWasmHash is null offers no deploy, and newVaultClosedReason says why.
 */
export type StellarVaultBuild = {
  chainId: string
  caip2: string
  realMoney: boolean
  networkPassphrase: string
  newVaultWasmHash: string | null
  newVaultVersion: string | null
  newVaultClosedReason: string | null
  knownBuilds: { hash: string; version: string; retiredForNewVaults: boolean }[]
  token: { symbol: string; address: string; decimals: number } | null
  newVaultLimits: { dailyCap: string; perPayment: string } | null
}

export const STELLAR_VAULT_BUILDS: readonly StellarVaultBuild[] = [
  {
    "chainId": "stellar",
    "caip2": "stellar:pubnet",
    "realMoney": true,
    "networkPassphrase": "Public Global Stellar Network ; September 2015",
    "newVaultWasmHash": "554219a7c98aba903476fe2244bac0046435ac26841ef20028c506799b28b9bf",
    "newVaultVersion": "v0.1.3",
    "newVaultClosedReason": null,
    "knownBuilds": [
      {
        "hash": "155eb31c1867254eacbf1b7a4755164d15cc6b6f939644705ab6b8df61579239",
        "version": "v0.1.0",
        "retiredForNewVaults": true
      },
      {
        "hash": "554219a7c98aba903476fe2244bac0046435ac26841ef20028c506799b28b9bf",
        "version": "v0.1.3",
        "retiredForNewVaults": false
      }
    ],
    "token": {
      "symbol": "USDC",
      "address": "CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75",
      "decimals": 7
    },
    "newVaultLimits": {
      "dailyCap": "1",
      "perPayment": "0.25"
    }
  },
  {
    "chainId": "stellar-testnet",
    "caip2": "stellar:testnet",
    "realMoney": false,
    "networkPassphrase": "Test SDF Network ; September 2015",
    "newVaultWasmHash": "554219a7c98aba903476fe2244bac0046435ac26841ef20028c506799b28b9bf",
    "newVaultVersion": "v0.1.3",
    "newVaultClosedReason": null,
    "knownBuilds": [
      {
        "hash": "155eb31c1867254eacbf1b7a4755164d15cc6b6f939644705ab6b8df61579239",
        "version": "v0.1.0",
        "retiredForNewVaults": true
      },
      {
        "hash": "353e4264f51e6173b9a2a60603239914cbb1456956e912374caf4d9b358db7c0",
        "version": "v0.1.1",
        "retiredForNewVaults": false
      },
      {
        "hash": "6bb24241f440ad75a42f65a4bda1b71fa9d6609d0f62e5b065637d3637a023c8",
        "version": "v0.1.2",
        "retiredForNewVaults": false
      },
      {
        "hash": "554219a7c98aba903476fe2244bac0046435ac26841ef20028c506799b28b9bf",
        "version": "v0.1.3",
        "retiredForNewVaults": false
      }
    ],
    "token": {
      "symbol": "USDC",
      "address": "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
      "decimals": 7
    },
    "newVaultLimits": null
  }
]
