/**
 * Multichain type foundation. One typed descriptor per chain (see registry.ts),
 * plus the shared write-result shapes every chain adapter returns.
 *
 * Config is DATA (a ChainDescriptor), logic is chain-agnostic. Adding a chain is a
 * new descriptor, not a new code path. See ./README.md.
 */

/** Which virtual machine family a chain belongs to. Selects the adapter. */
export type Ecosystem = 'evm' | 'stellar' | 'algorand' | 'near'

/** Lifecycle status. Only `live` chains are fully wired end to end. */
export type ChainStatus = 'live' | 'beta' | 'planned' | 'deprecated'

/** Per-chain contract addresses. All optional: a `planned` chain has none yet. */
export interface ChainContracts {
  identityRegistry?: string
  reputationRegistry?: string
  validationRegistry?: string
  agenticCommerce?: string
  usdc?: string
  /** The AgentSpendPolicy vault is deployed per-agent at runtime, so this is
   *  usually absent (there is no single shared address). Present only if a chain
   *  uses a factory/template address. */
  spendVault?: string
  /** Arc's predeployed `Memo` precompile: wraps a contract call, preserves the EOA
   *  as `msg.sender` via `CallFrom`, and emits an on-chain audit-trail event. Present
   *  only on chains that ship it (Arc). Absent -> settlements fall back to a bare
   *  USDC transfer with no memo. */
  memo?: string
  /** Arc's predeployed `Multicall3From` precompile: batches many contract calls into
   *  one tx, EOA preserved via `CallFrom`. Present only on chains that ship it (Arc). */
  multicall3From?: string
  /**
   * Deterministic CREATE2 factory, the thing that makes one contract ADDRESS possible on
   * every EVM chain (see the chains README (one address, many chains)). Only set where its presence was actually
   * verified with an eth_getCode call, never assumed from the fact that it is "usually
   * there": deploying against an absent factory fails in a confusing way.
   */
  create2Factory?: string
  /**
   * ONE per-agent AgentSpendPolicy vault we deployed on this chain, kept for
   * verification. Deliberately NOT `spendVault`: that field means a factory or template
   * a caller may read, and pointing it at a single instance would invite exactly that
   * misuse. This is evidence, not infrastructure.
   */
  spendVaultExample?: string
  /**
   * Self Protocol's Agent ID registry: a THIRD-PARTY ERC-8004 identity registry with the
   * proof-of-human extension (IERC8004ProofOfHuman), where an agent key is bound to a
   * passport-derived nullifier. Present only on chains where it was verified with real
   * reads (hasHumanProof, sameHuman, agentKeyToAgentId round trip). It is an upgradeable
   * proxy owned by Self, so anything read from it is labeled third-party and live, never
   * "ours" and never immutable. Read-only in this codebase: we never write to it.
   */
  selfAgentRegistry?: string
  /**
   * The canonical Multicall3 contract (mds1/multicall), for batched READS in one eth_call.
   * Set only where eth_getCode found it, never assumed from it being "on every chain". Today
   * it serves one read: which Self Agent IDs a wallet holds, which the registry above cannot
   * answer by itself because it is not enumerable (self-agent-id.ts). Never sent a transaction.
   */
  multicall3?: string
  /**
   * Circle CCTP V2 on this chain. EVM chains carry TokenMessengerV2 and
   * MessageTransmitterV2 (Circle deploys both at one address on every EVM chain);
   * Stellar carries TokenMessengerMinter, MessageTransmitter and the CctpForwarder that a
   * Stellar RECIPIENT must be routed through, because a CCTP message has no room for a
   * StrKey type marker and a direct mint to a G... account is unrecoverable. Addresses
   * come from developers.circle.com/cctp only, never a third party, and `verified` says
   * which page and when. Absent means no CCTP path is wired for the chain here.
   */
  cctp?: { tokenMessenger: string; messageTransmitter: string; forwarder?: string; verified: string }
  /**
   * The sha256 of the AgentSpendPolicy wasm whose CODE ENTRY is already uploaded on this
   * chain (Stellar only). A new vault for an agent is instantiated against this hash rather
   * than re-uploading 11 KB of code, which on pubnet is the difference between a 0.1 XLM
   * deploy and a 12 XLM one. Recorded here because the hash is what `soroban/releases/`
   * vouches for and what `stellar contract fetch` reproduces; the code entry's own TTL is
   * read live before any deploy, never assumed from this field.
   */
  spendVaultWasmHash?: string
  /**
   * TrionLabs Stellar 8004, a THIRD-PARTY port of the ERC-8004 registries to Soroban.
   * Present only where the instances were read live. Read-only in this codebase, labeled
   * third-party wherever it is shown, and never treated as our identity anchor: it mints
   * its own u32 ids in its own space, binds no foreign-chain identity, and is upgradeable
   * behind a timelock by its owner. `verified` says what was read and when.
   */
  stellar8004?: { identity: string; reputation?: string; validation?: string; verified: string }
  /**
   * ONE AgentSpendPolicy vault whose OWNER is a passkey smart account (a C... contract) rather
   * than a G... account, kept as evidence the same way `spendVaultExample` is: the owner
   * entrypoints on it were signed through the smart account's `execute`, and the vault's
   * `owner.require_auth()` was satisfied because the smart account was the direct invoker.
   * A REHEARSAL: the signing credential was a software P-256 key in our own script, not a
   * device passkey, which is why it is published with role 'rehearsal' and is not the SOW 2
   * D3 vault (`devicePasskeyVault`). Evidence, not infrastructure.
   */
  passkeyVault?: string
  /**
   * SOW 2 D2: the AgentSpendPolicy vault whose OWNER is a browser-wallet key (a G... account
   * the person holds in Freighter or another Stellar Wallets Kit wallet), so its owner calls
   * are signed in that wallet with the owner as the transaction source. Unset until ops
   * deploys it with mcp/scripts/stellar-deploy-vault.mjs and records the release receipt;
   * nothing reads an empty slot as a vault.
   */
  walletOwnedVault?: string
  /**
   * SOW 2 D3: the AgentSpendPolicy vault whose OWNER is a smart account whose signer is a
   * device passkey, as opposed to `passkeyVault`, whose owner calls were signed by a
   * software P-256 key in our own script. Unset until ops deploys it.
   */
  devicePasskeyVault?: string
  /**
   * Every AgentSpendPolicy build we published for this network, by the sha256 of its wasm
   * (Stellar only). A contract instance whose executable is one of these hashes runs source
   * we can point at, which is what lets the owner-call gate accept a vault that is in no
   * registry slot and on no agent record, provided its live owner is the caller's own
   * wallet. Two passkey gates decide on it too. The agent-pay route: the operator key acts
   * only on a vault whose instance runs one of these. The passkey relay: it pays for an owner
   * call only on such a vault (relayDecision, through spendVaultCodeVerdict). So appending a
   * hash widens all three.
   * Append-only: a hash leaves this list only if its build is withdrawn, and then with a
   * note. `version` names the release receipt under soroban/releases/.
   */
  knownVaultWasmHashes?: { hash: string; version: string }[]
  /**
   * The OpenZeppelin smart account contracts a passkey wallet is deployed from on this network
   * (Stellar only). THIRD-PARTY: OpenZeppelin publishes the wasm and the two verifier
   * contracts, and `smart-account-kit` instantiates an account against exactly this hash, so
   * the relay endpoint accepts a deploy only when the executable it would create IS this hash.
   * `verified` names the release document the constants were read from and when. Absent on a
   * network where no passkey path is served.
   */
  smartAccount?: {
    wasmHash: string
    webauthnVerifier: string
    ed25519Verifier: string
    verified: string
    /**
     * Verifier instances this network USED to record, kept so a transaction signed through
     * one of them still decodes as what it was. Never accepted for a new wallet: the relay
     * and the deploy checks read only the current ids above.
     */
    formerWebauthnVerifiers?: string[]
    formerEd25519Verifiers?: string[]
  }
  /**
   * The Stellar Asset Contract for the native asset, XLM (Stellar only).
   *
   * Derived with `stellar contract id asset --asset native`, never typed. It is here rather
   * than in `settlementTokens` because we do not settle in XLM and never will: it is the
   * other side of a swap quote and the asset a fee is paid in, which are reads, not sales.
   */
  nativeSac?: string
  /**
   * Soroswap, the Soroban AMM and DEX aggregator (Stellar only). THIRD-PARTY.
   *
   * Only the ROUTER is recorded, deliberately. The router answers `get_factory()` and
   * `router_pair_for(a, b)`, so the factory and any pair are derived from it live, the same
   * way an explorer link is derived rather than typed. One id can go stale here; three
   * would go stale independently and disagree.
   */
  soroswap?: { router: string; verified: string }
}

/**
 * A token this chain can SETTLE x402 payments in, and what was actually PROVEN about it.
 *
 * Deliberately NOT `contracts.usdc`. That slot is what every generic USDC path reads
 * (payUsdc, the ERC-8183 escrow approve, the AgentSpendPolicy vault constructor at
 * evm/adapter.ts:51), so only a canonical Circle USDC belongs there. A chain can have a
 * real settlement token and still have no USDC, which is exactly Robinhood Chain: Paxos
 * USDG is live on 4663 and no canonical USDC is documented. Putting USDG in `usdc` would
 * silently repoint escrow and vault deployments at a token they were never tested with.
 */
export interface DocumentedToken {
  symbol: string
  /** The token's own name(), read live when the entry was added. */
  name: string
  address: string
  decimals: number
  /** Who documents this address, in the words the pay check shows. */
  issuer: string
  domainVersionCandidates?: string[]
  /** Where the address is documented and what was read live, when. */
  verified: string
}

export interface SettlementToken {
  /** `symbol()` as the contract reports it. NOT the EIP-712 domain name: the bridged
   *  testnet token reports symbol "USDC.e" while its domain name is "USDC". */
  symbol: string
  address: string
  /** `decimals()` as read from the contract. Cross-checked live before any challenge,
   *  because a typo here is a 1000x mispricing. */
  decimals: number
  /**
   * The signed-transfer standard OBSERVED on this contract, never assumed.
   *
   *  'eip3009'      transferWithAuthorization: the payer signs typed data, someone else
   *                 broadcasts. Per-token, because the token contract must implement it.
   *  'soroban-auth' The payer signs a Soroban authorization ENTRY for `transfer` on a
   *                 SEP-41 contract, and whoever assembles the transaction pays the fee.
   *                 Not per-token: the host provides it for any `require_auth` call, and
   *                 replay protection is the host's rather than the token's. Which is why
   *                 a Soroban token carries no `domainVersionCandidates` and never will:
   *                 there is no per-token EIP-712 domain to prove, because the
   *                 authorization preimage is fixed by the protocol.
   *  'algorand-group' The payer signs an ASA transfer with fee ZERO and someone else adds
   *                 a fee-paying transaction to the same atomic group and broadcasts:
   *                 Algorand's protocol only checks the group's POOLED fee. Like
   *                 soroban-auth this is a property of the chain, not the token, so no
   *                 `domainVersionCandidates` exist; replay is the protocol's own txid
   *                 dedup plus firstValid/lastValid rounds on the signed transfer.
   */
  authorization: 'eip3009' | 'eip2612' | 'soroban-auth' | 'algorand-group' | 'none'
  /**
   * EIP-712 `version` candidates. Some tokens expose no `version()` at all (USDG reverts
   * for it), so the signing domain cannot simply be read: it is PROVEN at runtime by
   * rebuilding each candidate and matching the live DOMAIN_SEPARATOR. Nothing here is
   * trusted. A candidate that does not reproduce the on-chain separator is discarded,
   * and a token with no matching candidate is refused rather than guessed at.
   */
  domainVersionCandidates?: string[]
  /** How and when the facts above were established. Prose, for the audit trail. */
  verified: string
  /**
   * The disclosed settlement fee for a rail that broadcasts on the buyer's behalf, in USD,
   * derived from a MEASUREMENT of what a settlement costs on this chain. It lives here
   * rather than in the rail because gas is a property of the chain, and one global fee
   * across chains whose gas differs by an order of magnitude would be a markup wearing the
   * words "covers what it costs us". `feeBasis` records the measurement so the number is
   * traceable rather than asserted.
   */
  settlementFeeUsd?: number
  feeBasis?: string
  /**
   * The UTC day (YYYY-MM-DD) our rail stopped selling in this token here. The token stays
   * declared, because the payments it settled and their receipts stand; it just takes no new
   * payment. Absent while the rail sells. This is the record the surfaces read (the proof
   * page's "How to check this", the console's Network list), not the switch: the server's own
   * configuration (X402_3009_NETWORKS for the EIP-3009 rail) is what turns a rail off.
   */
  pausedSince?: string
  /**
   * The classic Stellar asset a SAC wraps, as `CODE:ISSUER` (Stellar only). A SAC id is a
   * derivation of exactly this plus the network passphrase, so recording it next to the
   * derived id keeps the derivation checkable, and it is what Horizon's order-book and
   * trustline endpoints are addressed by.
   */
  classicAsset?: string
}

/**
 * The canonical, VM-neutral description of a chain. This is the single source of
 * truth: RPC, explorer, native token, per-chain contract addresses, feature flags,
 * and lifecycle status all live here so nothing else in the codebase hardcodes a
 * chain id, RPC, or address.
 */
export interface ChainDescriptor {
  /** CAIP-2 id - the PRIMARY KEY. e.g. 'eip155:5042002', 'stellar:testnet'. */
  caip2: string
  /** Short slug for UI / logs. e.g. 'arc', 'base'. */
  id: string
  name: string
  /** Short label for UI chips. e.g. 'Arc', 'Arbitrum'. */
  shortName: string
  /** Brand hex color for UI badges. Must stay readable as chip text on its own tint
   *  in BOTH light and dark themes, so avoid near-black and near-white. */
  color: string
  /** One line on what this chain's job is in the product. Shown in the UI and served
   *  by GET /api/chains, so keep it honest about what is live vs planned. */
  role: string
  ecosystem: Ecosystem
  testnet: boolean
  status: ChainStatus

  /** EIP-155 numeric chain id. null for non-EVM chains. */
  evmChainId: number | null
  /** Circle CCTP domain id (its own id space, not the chain id). null if unknown. */
  cctpDomain: number | null

  nativeCurrency: { name: string; symbol: string; decimals: number }
  /** Decimals of the ERC-20 (or SEP-41 / SPL / NEP-141) USDC interface. Arc's native USDC is
   *  18 decimals but its ERC-20 interface is 6 - this is the 6. */
  usdcDecimals: number

  /** RPC endpoints, primary first. A fallback transport is built over all of them. */
  rpcUrls: string[]
  /**
   * Horizon endpoints (Stellar only), primary first. Horizon is the classic-side API:
   * order books, trustlines and fee_charged live there and not on Soroban RPC. Read-only
   * use in this codebase, and every write still goes through Soroban RPC.
   */
  horizonUrls?: string[]
  /**
   * Archival JSON-RPC endpoints (NEAR only), primary first. A regular NEAR node keeps a few
   * epochs of state, so a read pinned to an older block (the NEAR verdict engine's 72 hour and
   * 30 day probes, a re-collection with --at-block) needs a node that keeps history. The
   * engine's collectors read these for archival reads only, and try them after `rpcUrls` for
   * every other read.
   */
  archivalRpcUrls?: string[]
  /**
   * Indexer APIs (NEAR only): an account's oldest transactions, which no JSON-RPC call answers.
   * `fastnearTx` is FastNEAR's transactions API base (POST /v0/account), `nearblocks` the
   * NearBlocks API base (v3 only; v1 was retired on 2026-11-05). Read-only, and recorded
   * verbatim in a verdict snapshot as evidence that is not consensus data.
   */
  indexerUrls?: { fastnearTx: string; nearblocks: string }
  wsUrl?: string
  explorer: string | null
  faucet?: string

  contracts: ChainContracts
  /** Required confirmations before a payment is treated as settled. */
  confirmations: number
  stablecoins: string[]
  /** Tokens this chain can settle x402 payments in. Absent or empty means no paid rail
   *  is possible here yet. Every symbol listed here must also appear in `stablecoins`
   *  (registry.test.ts enforces both directions). */
  settlementTokens?: SettlementToken[]
  /** Dollars an issuer documents on this chain that our rail does NOT settle in. The pay check
   *  recognizes them as real instead of calling them "another token", and names them when a
   *  lookalike copies them. Nothing settles in them, so they never enter a 402 challenge, with
   *  one exception, stated rather than implied: the NEAR testnet x402 rail (near-x402/, off
   *  unless its relayer is configured) settles in Circle's testnet USDC on near:testnet and
   *  reads its account from here, so the registry stays the one place that address is written.
   *  It is a NEP-141 token relayed as a NEP-366 delegate, not a SettlementToken kind. */
  documentedTokens?: DocumentedToken[]

  /**
   * Circle Gateway on this chain, for the batched x402 rail (Nanopayments): the buyer signs
   * an EIP-3009 authorization against the GatewayWalletBatched domain and Gateway settles
   * net positions on-chain in batches. `wallet` is that domain's verifyingContract, the
   * GatewayWallet contract on this chain; `facilitator` is the Gateway API host the rail
   * talks to (Circle runs one host for every mainnet and another for every testnet).
   *
   * The pair here is what the rail EXPECTS. Before any challenge is served the rail reads
   * the facilitator's live /v1/x402/supported and refuses to sell unless the kind it
   * advertises for this chain names exactly this wallet and this chain's USDC: a pasted
   * address that drifted from what Gateway signs against would produce authorizations
   * nobody can settle. Absent on a chain Gateway does not serve.
   */
  gateway?: { facilitator: string; wallet: string; verified: string }

  /** Env var holding the signer key for writes on this chain (writes are gated on it). */
  signerEnvVar?: string
  /** Env var that overrides the primary RPC url, if set. */
  rpcEnvVar?: string

  identity: { standard: string; erc8004Native: boolean; note?: string }
  payment: { x402: boolean; note?: string }
}

// ── shared write-result shapes (prepared-or-executed, human-on-the-loop) ──────────
//
// Every write returns EITHER the exact prepared call (when no signer is configured)
// OR the executed result (tx hash + explorer url). This is the golden rule that keeps
// the server honest: nothing broadcasts unless a key is present and execute is asked for.

export type Prepared = {
  executed: false
  /** Present so `executed: false` narrows: `reverted` discriminates "we never asked the
   *  chain" from "the chain said no". Without it both arms are just `executed: false` and
   *  a caller reading `.contract` gets no help from the compiler. */
  reverted?: false
  contract: string
  function: string
  args: unknown[]
  reason: string
}

/**
 * The third thing that can happen, which this union did not model.
 *
 * `Prepared | Executed` says a write either was not broadcast or succeeded. A transaction
 * that broadcasts and REVERTS is neither, and with nowhere to put it, nine writes in the
 * EVM adapter awaited the receipt, threw it away and returned `executed: true`. A reverted
 * transaction has a hash and an explorer link, so each one looked exactly like a success.
 *
 * `reverted: true` is what separates this from `Prepared`: both are `executed: false`, but
 * one means we never asked the chain and the other means the chain said no. The Soroban
 * adapter reached the same conclusion first and grew a five-arm `CallOutcome`; this is the
 * same fix at the width the EVM side actually needs.
 */
export type Reverted = {
  executed: false
  reverted: true
  reason: string
  /** Set when this revert is a transaction that was mined. Nothing moved, but the attempt was
   *  real and the chain said no, unlike a refused simulation, so it never falls through to a
   *  different rail. */
  minedTx?: string
}

/** Told about a settlement's hash before it leaves this server, so a restart inside the wait
 *  for its receipt cannot lose it. It runs before the send and the send waits for it. If it
 *  throws, nothing is sent: a hash that could not be saved is one a restart would pay around.
 *  On an EVM chain it also gets the sender and nonce the transaction was signed with. */
export type BroadcastHooks = { onBroadcast?: (hash: string, signed?: { nonce?: number; from?: string }) => void | Promise<void> }

/**
 * The fourth thing that can happen: it was broadcast, and no RPC produced a receipt inside the
 * wait. It may have landed or it may yet land, so this is not a revert and it is not a
 * settlement, and the caller must not settle the same thing again by another route. A slow
 * receipt used to be reported as a revert, with the hash dropped, and that fell through to
 * Circle or direct settlement, which could pay twice.
 *
 * `reverted: false` keeps it apart from Reverted, and the absence of `contract` keeps it apart
 * from Prepared. A caller that branches only on `reverted` must read `unconfirmed` too.
 */
export type Unconfirmed = {
  executed: false
  reverted: false
  unconfirmed: true
  txHash: string
  explorerUrl: string
  reason: string
}

export type Executed = {
  executed: true
  txHash: string
  explorerUrl: string
  agentId?: string
  /** Set when the settlement was wrapped through Arc's `Memo` precompile: the
   *  indexed `memoId` (keccak of the instruction ref) and the decoded reason payload
   *  emitted on-chain. Absent on a bare transfer. */
  memoId?: string
  memo?: string
}

export type VaultDeployed = {
  executed: true
  vault: string
  owner: string
  operator: string
  txHash: string
  explorerUrl: string
}
export type VaultTx = { executed: true; txHash: string; explorerUrl: string }
/** The vault-flavoured name for the same thing. One shape, so one definition. */
export type VaultReverted = Reverted
export type VaultNoKey = { executed: false; reverted: false; reason: string }
export type VaultResult = VaultTx | VaultReverted | VaultNoKey | Unconfirmed

export type ValidationExecuted = {
  executed: true
  txHash: string
  explorerUrl: string
  requestHash: string
}
