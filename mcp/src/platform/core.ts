/**
 * Platform core: shared domain types, the persisted state singleton, and the small
 * helpers every domain module leans on (ownership, daily spend, activity log).
 * Layering: core imports only flat mcp/src modules. Domain modules import core and
 * lower layers only. The barrel (../platform.ts) re-exports the public surface;
 * internal symbols (state, save, id, ownsAgent, repOf, isShowcase, syncVaultPolicy, ...)
 * must never be re-exported.
 */
import { flushStateDurably, loadState, saveState } from '../storage.js'
import { ARC_CHAIN } from '../chains/index.js'
import type { ActionPolicy, AuditEntry, AgentMeter } from '../policy/index.js'
import type { KyaStatus, Task } from '../marketplace.js'

// ── types ─────────────────────────────────────────────────────────────────────

export type Permissions = {
  dailyCapUsd: number
  autoApproveUnderUsd: number
  payeeAllowlist: string[]
  agentToAgent: boolean
  agentToHuman: boolean
  /** Emergency off switch: when true, every instruction pauses for a human. */
  frozen: boolean
  /**
   * D3 velocity circuit-breaker: at most `maxActions` settled/auto-approved actions per
   * rolling `windowMinutes` window. ABSENT (or null) by default, so existing agents keep
   * their exact behavior. When set, a burst past the limit is DENIED outright (status
   * `rejected`, denyCode `velocity_exceeded`) rather than paused: a compromised or looping
   * agent firing N under-cap payments is the case the daily cap cannot catch, and queueing
   * the flood for a human would invite approval fatigue. Server-side only; the on-chain
   * vault does not know this rule.
   */
  velocity?: VelocityPolicy | null
}

/** D3: the velocity circuit-breaker config. Positive integers, bounded (see sanitizeVelocity). */
export type VelocityPolicy = { maxActions: number; windowMinutes: number }

export type Service = { name: string; priceUsd: number; unit: string }

/**
 * One on-chain AgentSpendPolicy vault, on one chain.
 *
 * The flat `vaultAddress` fields stay the primary and are not going anywhere; this is the
 * additive half that lets an agent hold a vault on more than one chain without a second
 * naming scheme (`vaultAddressArc`, `vaultAddressBase`, ...) appearing field by field.
 */
export type AgentVault = {
  /** CAIP-2 id of the chain. The primary key, alongside the address. */
  chainCaip2: string
  address: string
  explorer?: string
  owner?: string
  operator?: string
  /**
   * How this entry came to exist.
   *   deployed  we broadcast the deployment and hold the receipt
   *   migrated  derived from the flat fields by `migrateAgentVaults`
   * Kept because a migrated row is an INFERENCE (a sound one: vault provisioning was
   * unconditionally Arc-bound), and an inference should not be indistinguishable from an
   * observation in a record people audit.
   */
  source: 'deployed' | 'migrated'
}

/** A cap's size as a band. 'uncapped' is Circle's own word for an absent limit. */
export type CapBand = 'uncapped' | 'dust' | 'small' | 'moderate' | 'large'

export type CirclePolicyBands = {
  transferLimits: { perTx: CapBand; daily: CapBand; weekly: CapBand; monthly: CapBand }
  recipientAllowlist: boolean
  contractAllowlist: boolean
  /** Whether the owner set the policy or Circle's code defaults apply. */
  origin: 'custom' | 'default' | 'mixed' | 'unknown'
  /** True when the pasted JSON had the shape Circle CLI prints; false means the bands
   *  above are all unknown-as-uncapped and only the signed hash carries meaning. */
  parsed: boolean
}

export type CirclePolicyAttestation = {
  address: string
  at: string
  /** sha256 of the exact JSON the owner pasted. */
  policyHash: string
  /** How the signature was checked: a key recovered offline, or a contract account on `chain`. */
  method: 'wallet-signature' | 'erc1271-signature'
  chain?: string
  /** Circle's own chain name from the JSON (BASE, ARB, ...), when present. */
  circleChain?: string
  bands: CirclePolicyBands
  /** The signed message and signature, kept so anyone can re-verify the attestation. */
  message: string
  signature: string
}

export type PlatformAgent = {
  id: string
  name: string
  description: string
  category: string
  capabilities: string[]
  /** What this agent sells on the marketplace (hire targets). */
  services: Service[]
  /** Where the external agent is reachable (declared at register; shown in its manifest). */
  endpoint?: string
  /** Optional square logo, stored as a small data: URL (uploaded at registration). */
  logoUrl?: string
  /** Optional card style preset the owner picked at registration: a whole number 1..6 the
   *  UI maps onto its six category tokens (--cat-1..--cat-6). Invalid input means unset. */
  cardStyle?: number
  permissions: Permissions
  walletAddress: string | null
  chain: 'arc'
  chainId: number
  /** KYA (Know Your Agent): 'verified' ONLY after the agent proves control of its wallet by
   *  signing a challenge. New agents start 'unverified'. 'revoked' = flagged as an incident.
   *  'unclaimed' = we built this record from someone else's on-chain agent (see `importedFrom`)
   *  and the party who controls it has never spoken to us. See KyaStatus in marketplace.ts. */
  kya: KyaStatus
  /**
   * Where an `unclaimed` record came from, and what the claim has to beat.
   *
   * Present ONLY on a record we created from an on-chain agent someone else owns. It is
   * what makes the claim checkable: a claimant has to sign as `owner`, and `owner` is
   * re-read from the chain at claim time rather than trusted from here, because this
   * field records what was true at import and an on-chain transfer would silently
   * invalidate it.
   */
  importedFrom?: { chain: string; tokenId: string; registry: string; owner: string; at: string; tokenUri?: string }
  /**
   * How an `unclaimed` record was claimed: the signature, and the ownerOf read it beat.
   * overrideAttemptsAtClaim is the override meter at that moment: what the importer did to the record
   * before the real owner arrived is not the owner's conduct. See ownerConductCounts in reputation.ts.
   */
  claimProof?: { address: string; at: string; method: 'wallet-signature'; tokenId: string; chain: string; overrideAttemptsAtClaim?: number }
  /**
   * How KYA was proven. 'wallet-signature' is a key-held wallet recovered offline;
   * 'erc1271-signature' is a smart contract account (a Circle agent wallet, for one)
   * whose `isValidSignature` said yes on `chain`, which is named because a contract
   * account exists per chain and the proof is only as wide as the chain that answered.
   */
  kyaProof?: { address: string; at: string; method: 'wallet-signature' | 'erc1271-signature'; chain?: string }
  /**
   * Wallets this record once proved control of and has since moved off. assignWallet drops the
   * proof when the wallet changes, so without this the old address would read as a stranger's
   * and a record gone bad could be paid at the wallet it just left. Only ever a proven address:
   * state.wallets[].agentId is not, because anyone can record a wallet and point it at an agent.
   * Never trimmed: a record that could roll an address off the end could clear its own DENY there.
   * rememberProvenAddress refuses a further move at the bound instead.
   */
  formerProvenWallets?: string[]
  /**
   * The owner's signed statement that Circle enforces a spending policy on this wallet.
   *
   * Circle exposes no API for reading another party's policy, so this can only ever be
   * self-reported: the owner runs `circle wallet limit --output json`, we hash what they
   * paste, and the wallet signs the hash. What is stored is the hash, the signature and
   * BANDS derived from the policy, never the policy itself: caps and allowlists are the
   * owner's private position. guardrail_check labels it owner-attested and never treats it
   * as enforcement; our vault is the only thing we call enforced.
   */
  circlePolicyAttestation?: CirclePolicyAttestation
  /** Set once the KYA result is attested on the ERC-8004 ValidationRegistry (real tx). */
  kyaOnchainTx?: string
  kyaOnchainExplorer?: string
  kyaRequestHash?: string
  /** Set if KYA was revoked (the agent flagged as an incident). Cleared by re-verifying. */
  kyaRevoked?: { at: string; by: string; reason: string; onchainTx?: string; onchainExplorer?: string }
  /** Session email of the creator; agent-scoped mutations are restricted to them. */
  owner?: string
  onchain: 'queued' | 'registered'
  /** Set once the ERC-8004 identity is broadcast on Arc (real tx). */
  onchainTx?: string
  onchainExplorer?: string
  onchainAgentId?: string
  /**
   * The PRIMARY on-chain AgentSpendPolicy vault: the one this agent's payments settle
   * through. Flat by history, and it stays flat: every read path, every sync, and the
   * live persisted document all name these fields, so moving them would be a rewrite of
   * production data for no behavioural gain.
   */
  vaultAddress?: string
  vaultExplorer?: string
  /** The human owner the vault was deployed with (freeze/override/withdraw). Distinct
   *  from the operator so the on-chain owner≠operator separation is real. */
  vaultOwner?: string
  /** The operator (agent signer) that calls pay(); the server signer in this demo. */
  vaultOperator?: string
  /**
   * CAIP-2 of the chain the primary vault lives on. Added when vault deployment stopped
   * being implicitly single-chain. Absent on rows written before that, which is what
   * `migrateAgentVaults` fills in, and it can only ever be filled in with Arc because
   * `provisionAgentVault` bound the Arc adapter unconditionally.
   */
  vaultChainCaip2?: string
  /**
   * The raw-address payees we have actually pushed onto the vault's allowlist.
   *
   * Neither the Solidity mapping nor the Soroban `Allowed(Address)` key is enumerable, so
   * "what does the chain currently allow" cannot be read back. Without a record of what we
   * wrote, the mirror could only ever ADD: a payee removed off-chain stayed permanently
   * allowed on-chain, which is the opposite of what removing it means. Additive field, so
   * an older build ignores it and an absent value simply means nothing was mirrored yet.
   */
  vaultMirroredPayees?: string[]
  /**
   * Every vault this agent has, including the primary one. Additive on purpose: an older
   * build ignores this array and still reads the flat fields, so a rollback is safe.
   */
  vaults?: AgentVault[]
  /** Circle Agent Wallet (Developer-Controlled, ARC-TESTNET): Circle's hosted
   *  policy engine screens this wallet's transfers at the wallet layer. */
  circleWalletId?: string
  circleWalletAddress?: string
  circleWalletExplorer?: string
  /**
   * The test USDC this agent's hosted wallet was created with, sent once from the Arc testnet
   * signer, with its receipt. Set only after the transfer executed. The per-account and daily
   * ceilings in platform/vault.ts are counted from these stored records, so a restart does not
   * reset them.
   */
  starterFunding?: {
    address: string
    amountUsd: number
    txHash: string
    explorerUrl: string
    at: string
    /** The transfer was broadcast and no receipt arrived inside the wait. It still counts
     *  against the ceilings: the money may have moved. */
    unconfirmed?: true
  }
  /** Owner-authorized auto-yield: idle balance above capUsd is earmarked for USYC
   *  (Circle's yield-bearing token). Off by default; the owner turns it on. */
  treasury?: { autoYieldEnabled: boolean; capUsd: number; authorizedAt?: string }
  /**
   * Policy Engine v2 policy for the action surfaces (trade today, spend next). Distinct
   * from `permissions`, which is this agent's USDC payment policy on Arc: the two govern
   * different surfaces and merging them would put payee allowlists next to ticker
   * allowlists. Absent until the owner configures one, and `resolveActionPolicy` fills in
   * safe defaults meanwhile, so an unconfigured agent is never permissive.
   */
  actionPolicy?: ActionPolicy
  /** Set on agents created by the scheduled canary. Their activity is counted but kept OUT
   *  of every traction headline, so our own monitoring cannot inflate usage. */
  ci?: boolean
  /**
   * Whether the owner published their guardrail badge. Opt-in and default OFF: a badge is
   * a claim the owner chooses to make about themselves, and serving one for every agent by
   * default would publish guardrail state nobody asked us to publish (and undercut the
   * paid third-party pull, which is the product).
   */
  badgePublic?: boolean
  passport: {
    standard: 'ERC-8004'
    registrationJson: Record<string, unknown>
  }
  followers: string[]
  activity: { at: string; text: string }[]
  createdAt: string
  /** Cumulative USD committed today (UTC). Resets at 00:00 UTC. */
  spentTodayUsd?: number
  spendDate?: string
}

export type Wallet = {
  address: string
  agentId: string | null
  chain: 'arc-testnet'
  createdAt: string
}

/**
 * A PERSON with a session here, as opposed to an agent.
 *
 * Until this record existed, a user was only ever a STRING: the verified session subject
 * (an email or a wallet address) that `owner` on an agent, `rater` on a feedback entry and
 * the semantic-quota key all already point at. Nothing was stored ABOUT that subject, so
 * there was nowhere to keep a profile photo.
 *
 * This is the smallest record that changes: keyed by the same subject string those fields
 * already carry, so no existing reference has to be rewritten and there is nothing to
 * migrate. Rows are created LAZILY (the first time someone stores a photo) and dropped
 * again when nothing is left in them. That is deliberate and it is the bound: the whole
 * state is one document serialized in full on every save, so this map has to be the size
 * of the people who uploaded something, not the size of everyone who ever signed in.
 */
export type PlatformUser = {
  /** The verified session subject: a lowercased email or wallet address. The key. */
  subject: string
  /** Optional profile photo, stored as a small inline data: URL under exactly the bound an
   *  agent logo has (sanitizeLogoUrl / MAX_LOGO_DATA_URL_CHARS in agents.ts). Absent means
   *  the console falls back to the initials disc. */
  avatarUrl?: string
  /**
   * Wallets this person has proven control of, beyond the one (if any) their session
   * subject already is. Each entry was linked by signing a nonce with that wallet, on its
   * own ecosystem's signing primitive (see wallet-proof.ts). Addresses are stored in
   * their canonical form (EVM lowercased, Stellar and Algorand as given), never a key.
   */
  wallets?: LinkedWallet[]
  /**
   * Passkeys this person registered while signed in with a verified session, each of which
   * can sign them back in to THIS account and no other (passkey-login.ts). Only the public
   * key is stored; the private key never leaves the person's device.
   */
  passkeys?: UserPasskey[]
  /**
   * The opaque WebAuthn user handle for this account: random bytes, base64url, minted with
   * the first passkey and reused for every later one so a device groups them as one user.
   * Never the subject itself, because authenticators may show or sync the handle.
   */
  webauthnUserId?: string
  createdAt: string
  updatedAt: string
}

/** One passkey a person registered to their account. */
export type UserPasskey = {
  /** The credential id, base64url, exactly as the authenticator reported it. Unique across all accounts. */
  id: string
  /** The COSE public key, base64url. Public by nature; it verifies, it cannot sign. */
  publicKey: string
  /** The signature counter last seen; 0 for authenticators that do not keep one. */
  counter: number
  /** Transport hints the browser reported, passed back so the browser can find the key again. */
  transports?: string[]
  /** How the account's own session was proven when this passkey was added; a passkey sign-in
   *  issues a session of the same kind, so it never grants more than the account already had. */
  method: 'email' | 'wallet'
  /** The session subject exactly as the token that added this passkey carried it. The row key
   *  is lowercased, but a Stellar or Algorand address is case-sensitive and `agent.owner` is
   *  compared byte for byte, so a passkey sign-in must issue the original spelling. */
  subject: string
  /** Whether the credential may be synced across devices (a multi-device passkey). Display only. */
  backedUp: boolean
  /** A short name the person gave it, or one derived from the browser. Display only. */
  label?: string
  createdAt: string
  lastUsedAt?: string
}

/** One wallet a person linked to their account by signature. */
export type LinkedWallet = {
  ecosystem: 'evm' | 'stellar' | 'algorand'
  address: string
  /** Which wallet software signed, as the client reported it (freighter, pera, metamask...). Display only. */
  wallet?: string
  linkedAt: string
  method: 'wallet-signature'
}

export type InstructionType = 'payment' | 'purchase' | 'rental' | 'batch'

export type Instruction = {
  id: string
  agentId: string
  type: InstructionType
  amountUsd: number
  /** For batch: how many identical actions to run. */
  count: number
  payee: string
  memo: string
  status:
    | 'auto_approved'
    | 'pending_approval'
    | 'approved'
    | 'executed_simulated'
    | 'executed_onchain'
    | 'rejected'
  policyNote: string
  /** Machine-readable reason when the policy DENIED this instruction at creation time
   *  (today only the D3 velocity breaker hard-denies; other rules pause for a human). */
  denyCode?: 'velocity_exceeded'
  /** Set when the instruction was broadcast for real on Arc testnet. */
  txHash?: string
  explorerUrl?: string
  /** A settlement broadcast for this instruction that no RPC has a receipt for yet. It may have
   *  landed, so `txHash` stays unset (that means settled) and no second payment is sent while
   *  this is here: executeInstruction reads this hash first. */
  unconfirmedTx?: string
  /** A transfer Circle holds for this instruction and has not finished. Same rule: it can still
   *  complete, so it is read before anything else is sent. */
  unconfirmedCircleTx?: string
  /** Sent with this instruction's Circle transfer, and kept while the outcome is open: if Circle
   *  already took it, sending the same key finds that transfer rather than making another. */
  circleIdempotencyKey?: string
  /** The sender and nonce `unconfirmedTx` was signed with. Once that nonce is used and no RPC has
   *  the hash, it can never land, so the hold does not have to wait out its 24 hours. */
  unconfirmedFrom?: string
  unconfirmedNonce?: number
  /** When the settlement above went out. */
  unconfirmedAt?: string
  /** The UTC day whose cap this held instruction still claims. A payment that may have landed
   *  stays counted, so a held `pending_approval` is the one that does hold a claim. */
  capHeldOn?: string
  /** A hash nobody has a receipt for, given up on by a human long after it went out. If it ever
   *  landed this record is wrong, and this is where to look. */
  abandonedTx?: string
  /** Which layer settled or blocked this: our server pre-check, Circle's hosted
   *  policy engine (Agent Wallet), or the trustless on-chain vault. */
  enforcedBy?: 'server' | 'circle-agent-stack' | 'onchain-vault' | 'session-key'
  /** Set when the settlement was wrapped through Arc's `Memo` precompile: the indexed
   *  on-chain memo id (recomputable from the instruction id) and the decoded reason
   *  payload emitted on-chain. Lets the UI link to an auditable "why" on arcscan. */
  memoId?: string
  memoReason?: string
  /**
   * The APP-LAYER audit record, for the settlement paths that cannot carry an on-chain
   * Memo: the AgentSpendPolicy vault (a contract cannot call Arc's Memo precompile), the
   * Circle Agent Wallet (Circle broadcasts from its own wallet), and batched
   * Multicall3From settlement (the batch itself is the contract call).
   *
   * Same structured payload as `memoReason`, written by THIS server after the receipt
   * rather than emitted on-chain, so it is not verifiable on arcscan and must never be
   * presented as if it were. That is why it is a separate pair of fields: `memoId` and
   * `memoReason` stay unset on these paths, and `offchainAuditId` is a plain app ref
   * rather than a bytes32 that would invite a memo lookup returning nothing.
   */
  offchainAuditId?: string
  offchainAuditReason?: string
  /** The UTC day on which the server signer paid this instruction on the direct rail, or sent
   *  a payment for it that may still land. Counted against what the signer covers in a day
   *  (the direct rail ceilings in platform/instructions.ts). Removed when nothing was sent. */
  directPaidOn?: string
  createdAt: string
}

export type State = {
  agents: PlatformAgent[]
  wallets: Wallet[]
  instructions: Instruction[]
  tasks: Task[]
  /** Policy Engine v2 decision trail, keyed by agent id. Bounded per agent
   *  (capAudits), because this whole state is persisted as one document. */
  audits: Record<string, AuditEntry[]>
  /** Monotonic per-agent counters. NOT trimmed, unlike `audits`: traction counted from
   *  capped rows would understate exactly the agents busy enough to matter. */
  meters: Record<string, AgentMeter>
  /** User ratings per agent (1-10 + comment), one entry per rater per agent. */
  feedback: Record<string, FeedbackEntry[]>
  /** Daily free-tier usage of the semantic search, keyed by caller. */
  semanticQuota: Record<string, { day: string; used: number }>
  /** People, keyed by session subject. A key exists only while that person has stored
   *  something (today: a profile photo); see PlatformUser. */
  users: Record<string, PlatformUser>
}

export type FeedbackEntry = {
  id: string
  agentId: string
  /** The verified session that rated (email/wallet subject). */
  rater: string
  /** 1..10, whole numbers. */
  score: number
  comment: string
  at: string
  /**
   * Whether this rater had actually transacted with this agent when the rating was
   * written: a task between the two that had reached a terminal state.
   *
   * The weakness ERC-8004's ReputationRegistry is criticised for is feedback that is
   * UNGROUNDED, meaning anybody may write it about anybody without having bought
   * anything. Ours had the same hole. Stamped at write time rather than derived later,
   * because "was there a settled job between these two on the day the rating was given"
   * stops being answerable once tasks age out or are trimmed.
   *
   * Absent on rows written before this field existed. Absent is NOT false: those rows
   * were written when nothing recorded the answer, and treating unknown as ungrounded
   * would retroactively accuse them. `groundedOnly` filters on `=== true`, so they are
   * excluded from the scored set either way, but the record does not claim to know.
   */
  grounded?: boolean
}

// ── persistence ───────────────────────────────────────────────────────────────

export const state: State = { agents: [], wallets: [], instructions: [], tasks: [], audits: {}, meters: {}, feedback: {}, semanticQuota: {}, users: {} }

// Persistence is routed through this local wrapper so the TEST-ONLY reset below can turn
// it off: a unit test that seeds in-memory state must never overwrite the real persisted
// store (mcp/data/platform.json, or Postgres via DATABASE_URL). Production code never
// flips the flag; every existing call site keeps calling `save(state)` unchanged.
let persistEnabled = true
export const save = (s: State): void => {
  if (persistEnabled) saveState(s)
}

type DurableWrite = (s: State) => Promise<{ ok: true } | { ok: false; reason: string }>
let durableWriteForTests: DurableWrite | null = null

/** Write the state now and report whether it was written, for a save that money is waiting on. */
export const saveDurably: DurableWrite = async (s) => {
  if (durableWriteForTests) return durableWriteForTests(s)
  return persistEnabled ? flushStateDurably(s) : { ok: true }
}

/** TEST-ONLY: replace the durable write; returns the restore function. */
export function __setDurableSaveForTests(write: DurableWrite): () => void {
  durableWriteForTests = write
  return () => {
    durableWriteForTests = null
  }
}

/**
 * TEST-ONLY: replace the in-memory state with a seed and DISABLE persistence for the rest
 * of the process, so tests can exercise the real aggregation code paths (marketplace,
 * platformStats, createAgent, feedback) without ever touching the persisted dev state.
 * Returns the live state object so a test can push tasks/instructions/feedback directly.
 */
export function __resetPlatformStateForTests(seed: Partial<State> = {}): State {
  persistEnabled = false
  state.agents = seed.agents ?? []
  state.wallets = seed.wallets ?? []
  state.instructions = seed.instructions ?? []
  state.tasks = seed.tasks ?? []
  state.audits = seed.audits ?? {}
  state.meters = seed.meters ?? {}
  state.feedback = seed.feedback ?? {}
  state.semanticQuota = seed.semanticQuota ?? {}
  state.users = seed.users ?? {}
  return state
}

/**
 * Load persisted state (Postgres via DATABASE_URL, else the local JSON file) into
 * memory. Call once before serving requests.
 */
/**
 * Fill in the multichain vault fields from the flat ones. PURE and IDEMPOTENT: it takes
 * the agents and the chain to attribute to, mutates only the two new fields, and returns
 * how many rows it touched.
 *
 * ── why a backfill is honest here, when backfills usually are not ────────────────────
 *
 * Attributing existing vaults to Arc is not a guess. `provisionAgentVault` bound the Arc
 * adapter unconditionally and there was no other deployment path, so every vault that
 * exists IS an Arc vault. That is the bar a backfill has to clear: the old code could not
 * have produced anything else. (Compare the audit trail's provenance field, which is left
 * absent on old rows precisely because the old code COULD have had any provenance.)
 *
 * An agent with no `vaultAddress` gets nothing. Inventing a vault entry for an agent that
 * never deployed one would be the one failure mode worth caring about here.
 *
 * State is a single JSONB document, so there is no DDL and no migration table. The
 * discipline that replaces them: only ADD fields, never move or drop one, so a rollback to
 * an older build still reads the same blob.
 */
export function migrateAgentVaults(agents: PlatformAgent[], chainCaip2: string): number {
  let touched = 0
  for (const agent of agents) {
    if (!agent.vaultAddress) continue
    let changed = false
    if (!agent.vaultChainCaip2) {
      agent.vaultChainCaip2 = chainCaip2
      changed = true
    }
    const existing = agent.vaults ?? []
    const already = existing.some(
      (v) => v.chainCaip2 === agent.vaultChainCaip2 && v.address.toLowerCase() === agent.vaultAddress!.toLowerCase(),
    )
    if (!already) {
      agent.vaults = [
        ...existing,
        {
          chainCaip2: agent.vaultChainCaip2!,
          address: agent.vaultAddress,
          ...(agent.vaultExplorer ? { explorer: agent.vaultExplorer } : {}),
          ...(agent.vaultOwner ? { owner: agent.vaultOwner } : {}),
          ...(agent.vaultOperator ? { operator: agent.vaultOperator } : {}),
          source: 'migrated',
        },
      ]
      changed = true
    }
    if (changed) touched++
  }
  return touched
}

export async function initState() {
  const loaded = await loadState<State>()
  if (loaded) {
    state.agents = loaded.agents ?? []
    state.wallets = loaded.wallets ?? []
    state.instructions = loaded.instructions ?? []
    state.tasks = loaded.tasks ?? []
    // Older persisted documents predate the audit trail, so default it rather than
    // letting an undefined map reach the decision path.
    state.audits = loaded.audits ?? {}
    state.meters = loaded.meters ?? {}
    // Both maps postdate older persisted documents; default rather than crash.
    state.feedback = loaded.feedback ?? {}
    state.semanticQuota = loaded.semanticQuota ?? {}
    // Postdates every document written before profile photos existed; default rather
    // than let an undefined map reach the profile read path.
    state.users = loaded.users ?? {}
  }
  // Run once per boot, after load and before serving. Idempotent, so a restart that
  // already migrated logs zero rather than doing it again. The count is logged because a
  // silent migration over live data is a migration nobody can confirm ran.
  const migrated = migrateAgentVaults(state.agents, ARC_CHAIN.caip2)
  if (migrated > 0) {
    console.log(`[a-identity] vault migration: attributed ${migrated} vault(s) to ${ARC_CHAIN.caip2}`)
    save(state)
  }
}

export const id = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`

/**
 * Reload persisted state into this process. The ASP gateway is a separate service that
 * calls initState() once at boot, so without this its view of the audit trail is frozen at
 * whatever the store held then. Callers should cache: this is a full document read.
 */
export async function refreshPlatformState(): Promise<void> {
  await initState()
}

/** Agent on-chain ops (anchor / vault deploy) in flight, so a client timeout-retry can't
 *  fire a second real broadcast for the same agent. Process-local (single-instance deploy). */
export const inFlightAgentOps = new Set<string>()

export function todayUTC(): string {
  return new Date().toISOString().slice(0, 10)
}

/** Reset-aware daily spend: returns 0 once the UTC date rolls over. */
export function dailySpent(agent: PlatformAgent): number {
  return agent.spendDate === todayUTC() ? agent.spentTodayUsd ?? 0 : 0
}

export function addSpend(agent: PlatformAgent, amount: number) {
  const today = todayUTC()
  if (agent.spendDate !== today) {
    agent.spendDate = today
    agent.spentTodayUsd = 0
  }
  agent.spentTodayUsd = (agent.spentTodayUsd ?? 0) + amount
}

/**
 * Give back cap that a settlement consumed and then did not spend.
 *
 * An instruction commits against the daily cap when it is auto-approved or approved, which
 * is correct: the cap is an authorization budget, not a record of what cleared. But four
 * paths in instructions.ts push an instruction back to `pending_approval` when the
 * settlement was BROADCAST AND FAILED, and nothing gave the cap back. So a payment that
 * moved nothing still ate the day's budget, and re-approving it called addSpend a second
 * time and counted it twice.
 *
 * Only for reversals of a spend this process actually added. It refuses to go below zero
 * and refuses to touch a spend recorded on an earlier UTC day: yesterday's counter is
 * already gone, and reversing into today's would hand back budget that was never taken
 * from it.
 */
export function reverseSpend(agent: PlatformAgent, amount: number) {
  if (!(amount > 0)) return
  if (agent.spendDate !== todayUTC()) return
  agent.spentTodayUsd = Math.max(0, (agent.spentTodayUsd ?? 0) - amount)
}

/** Next 00:00 UTC, for the UI "resets at" display. */
export function nextUtcMidnight(): string {
  const now = new Date()
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0),
  ).toISOString()
}

/** True only if the caller is this agent's recorded owner. Fail closed: an agent with no
 *  owner is actable by NO ONE (previously any verified caller could act on an ownerless
 *  agent). Every API-created agent gets an owner (http.ts sets owner=callerId), so this
 *  just closes the latent authorization gap without affecting real agents. */
/** Enough for any honest record, and a bound on the state document. See rememberProvenAddress. */
export const MAX_FORMER_PROVEN_WALLETS = 64

/**
 * Whether this address can be added to the proven history. Once it holds the bound, a move that would
 * forget a proven address is refused rather than dropping the oldest, because a DENY binds every
 * address a record proved, and dropping one would let the record clear that DENY by moving enough times.
 */
export function canRememberProvenAddress(agent: Pick<PlatformAgent, 'formerProvenWallets'>, address: string): boolean {
  const held = agent.formerProvenWallets ?? []
  return held.length < MAX_FORMER_PROVEN_WALLETS || held.some((w) => w.toLowerCase() === address.toLowerCase())
}

/** Add an address this record proved to its history, once. Check canRememberProvenAddress first. */
export function rememberProvenAddress(agent: Pick<PlatformAgent, 'formerProvenWallets'>, address: string): void {
  const held = agent.formerProvenWallets ?? []
  if (!held.some((w) => w.toLowerCase() === address.toLowerCase())) agent.formerProvenWallets = [...held, address]
}

export function ownsAgent(agent: PlatformAgent, caller?: string): boolean {
  return Boolean(agent.owner) && agent.owner === caller
}

/** Canonical form of a session subject. Tokens are issued with the subject already
 *  lowercased (email and wallet alike), so this mostly guards a subject that arrived from
 *  a request body. It is deliberately dull: two spellings of one subject would be two
 *  accounts, and a clever normalizer would be a way to land on someone else's. */
export function normalizeSubject(v: unknown): string {
  return typeof v === 'string' ? v.trim().toLowerCase() : ''
}

/** True only if the caller IS this user: the user-scoped twin of `ownsAgent`, fail-closed
 *  in the same way. No caller owns nothing, and an empty subject is owned by no one. */
export function ownsUser(subject: string, caller?: string): boolean {
  const s = normalizeSubject(subject)
  return s.length > 0 && s === normalizeSubject(caller)
}

// ── helpers ───────────────────────────────────────────────────────────────────

export function pushActivity(agent: PlatformAgent, text: string) {
  agent.activity.push({ at: new Date().toISOString(), text })
  if (agent.activity.length > 50) agent.activity.splice(0, agent.activity.length - 50)
}

export const short = (a: string) => `${a.slice(0, 6)}...${a.slice(-4)}`
export const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
