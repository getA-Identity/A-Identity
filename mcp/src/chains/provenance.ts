/**
 * The provenance ledger: what we actually did on a chain, with the transaction that
 * proves each claim.
 *
 * A mint hash that exists only in a git commit message is not evidence. This module is
 * the machine-readable record behind the public proof pages, and it is deliberately a
 * SIBLING of the registry rather than a field on ChainDescriptor: a descriptor is chain
 * CONFIGURATION, this is chain HISTORY. Putting kilobytes of tx hashes into the
 * descriptor would push them through renderFrontendChains() into the byte-pinned
 * src/lib/chains.ts, so every note would force a regeneration and a stale prerender.
 *
 * Two rules keep it honest, and provenance.test.ts enforces both:
 *   - no explorer URL is written by hand; every link derives from the descriptor of the
 *     chain the transaction actually landed on (which is why an artifact names its own
 *     `onChain`, and why a funding hop can point at a different chain than its entry),
 *   - a `beta` chain's `caveats` may not be empty. A chain with nothing it cannot do is
 *     a chain someone forgot to be honest about.
 */
import { getChainById } from './registry.js'
import { FORMER_OPERATING_WALLET, shortAddress } from './retired.js'
// Ecosystem-aware on purpose. Importing these from evm/client.js rendered
// `<explorer>/address/<addr>` for every chain, which is a dead route on Stellar Expert
// (their API answers 404 for it). See ./explorer.ts for the verification.
import { txUrl, addressUrl, applicationUrl } from './explorer.js'

/**
 * Which body of work an artifact is evidence FOR, so the proof page can say which
 * transactions answer which commitment instead of leaving a reviewer to guess.
 *
 *   SOW1          the first Stellar Instawards statement of work (testnet spend policy,
 *                 the under/over-limit pair, the x402 purchase, freeze and override).
 *   SOW2-D1..D3   the second one, by deliverable.
 *   rehearsal     work done to learn a path before it is evidence of anything, and
 *                 labeled so it can never be mistaken for a deliverable.
 *   self-funded   beyond any statement of work: pubnet, CCTP, funding hops.
 */
export type Deliverable = 'SOW1' | 'SOW2-D1' | 'SOW2-D2' | 'SOW2-D3' | 'rehearsal' | 'self-funded'

export type ChainArtifact = {
  /**
   * `owner-action` is a call only the vault OWNER can make (set_policy, set_frozen,
   * set_allowed, owner_pay, withdraw). It is its own kind rather than a `settlement`
   * because who signed it is the claim: an owner action signed by a key of ours and one
   * signed inside a person's own wallet are different statements, and the accounts list
   * below says which key each owner is.
   */
  kind: 'mint' | 'deploy' | 'session-key' | 'bridge' | 'settlement' | 'funding' | 'attestation' | 'owner-action'
  label: string
  txHash: string
  /** Registry id of the chain this transaction lives on. Usually the entry's own chain;
   *  a funding hop names another, which is exactly why the link derives from THIS.
   *
   *  Absent only when the transaction landed on a chain the registry does not model, in
   *  which case `externalChain` names it and the artifact carries no explorer link. */
  onChain?: string
  /**
   * A chain we transacted on but do not wire, in plain words rather than a registry id.
   *
   * The Sepolia funding hop below used to set `onChain: 'arbitrum'` and explain in a note
   * that it was really Sepolia. The note was honest and the field was not, and it is the
   * field that renders: the proof page printed "on arbitrum" and derived an Arbitrum One
   * explorer link for a hash that Arbitrum One has never seen, so the one thing a reader
   * could click to check us was guaranteed to come back empty.
   *
   * The alternative was adding Ethereum Sepolia to the registry, which would claim it as a
   * chain we support and move every chain count on the site. We do not support it; we sent
   * one funding transaction through it. So it is named here, and it gets no link, because
   * the registry is the only thing allowed to produce one.
   */
  externalChain?: string
  blockNumber?: number
  /**
   * The UTC day the transaction's ledger closed, as YYYY-MM-DD. Read from Horizon's
   * created_at for the transaction (which is its ledger's close time) or from a release
   * receipt, never from a commit date or memory: a commit can land days after the
   * transaction it records. Required on every SOW 2 artifact by provenance.test.ts.
   */
  date?: string
  deliverable?: Deliverable
  note?: string
}

/**
 * Who holds the key behind a published account, in a closed vocabulary.
 *
 * Closed on purpose: custody is the claim a reviewer of an owner action actually needs, and
 * free text is how "held by the user" quietly comes to mean "held by our script". The two
 * `owner:` values are for owners we do NOT hold; nothing of ours may be labeled with them.
 */
export type AccountCustody =
  | 'ours: backend environment key'
  | 'ours: local CLI keystore'
  | 'third party: OpenZeppelin Channels'
  | 'owner: generated inside a browser wallet, secret never on our systems'
  | 'owner: passkey smart account'

/**
 * An account we publish, so anyone can tell our keys apart from an owner's.
 *
 * SOW 2 asks for the owner of each new vault to be published before its first owner
 * action, next to the backend accounts we also run. Publishing ours is the other half of
 * that: an owner action is only evidence that we did NOT sign it if every key we do hold
 * is named somewhere a reader can compare against.
 */
export type ProvenanceAccount = {
  role: string
  /** A Stellar account (G...) or contract (C...) id, copied from the registry, a release
   *  receipt or stellar.toml, never typed from memory. */
  address: string
  /** Registry id; provenance.test.ts requires it to equal the entry's own chain. */
  network: string
  custody: AccountCustody
  usedFor: string
  /** The UTC day the address first appeared in a release receipt or published doc of ours. */
  publishedAt: string
}

/**
 * An agent A-Identity registered that is still held by a retired address (chains/retired.ts) whose
 * key someone else holds, so A-Identity does not control it alone and it is not ours. History, never
 * a claim. Nothing that advertises our agents reads it (the agent card, admission's list of ours, the
 * page's key list, the rail index), we do not vouch for it, and the proof page re-reads who holds it now.
 */
export type FormerAgent = { tokenId: string; caip: string; heldBy: string; tokenUri: string; note: string }

export type ChainProvenance = {
  /** Registry id. */
  chain: string
  summary: string
  /** Our agent on this chain: one A-Identity holds today. */
  agent?: {
    tokenId: string
    caip: string
    owner: string
    tokenUri: string
    /** Set when a transfer cleared the agent's ERC-8004 agent wallet: a wallet-control (KYA) proof made
     *  before it is about a wallet the agent no longer declares, so readers narrow a stored "verified". */
    agentWalletCleared?: { on: string; txHash: string }
  }
  /** An agent A-Identity registered here that a retired address still holds (see FormerAgent). */
  formerAgent?: FormerAgent
  contracts: { name: string; address: string; note?: string }[]
  artifacts: ChainArtifact[]
  /** Every account on this chain whose key we hold or whose role we publish. */
  accounts?: ProvenanceAccount[]
  /** What is NOT true here. Never empty for a chain that is not fully wired. */
  caveats: string[]
}

// The former operating wallet: it held the server keys until 2026-11-11, when A-Identity retired it
// because someone else holds its key (chains/retired.ts). It is not ours. What it still holds is
// recorded below as history: the agents as formerAgent, the vaults with notes that say so.
const FORMER_OPERATING = FORMER_OPERATING_WALLET.checksum
const FORMER_OPERATING_SHORT = shortAddress(FORMER_OPERATING_WALLET.checksum)
/**
 * What every agent the former operating wallet still holds says of itself: Arbitrum One #1259 and Base
 * #73232. Our oracle validator had written feedback for each of them on chain and revoked it on
 * 2026-11-17 (`revokedIn` is that revokeFeedback transaction, shortened, also recorded as an artifact on
 * the entry), the day A-Identity decided not to try to move them.
 */
const formerAgentNote = (revokedIn: string): string =>
  `Registered by A-Identity, and still held by ${FORMER_OPERATING_SHORT}, ${FORMER_OPERATING_WALLET.label}, which A-Identity retired on ${FORMER_OPERATING_WALLET.retiredOn}. It is not ours and we do not vouch for it: the feedback our oracle validator wrote for it on chain was revoked on 2026-11-17 (revokeFeedback, tx ${revokedIn}), and A-Identity decided that day to leave it where it is. Never pay or fund its owner or its agent wallet.`
// The founder's own wallet. A person holds its key and it is never on a server. Agent #0 on Arc
// Mainnet and on Robinhood Chain and agent #9759 on Celo moved to it on 2026-11-10 and 2026-11-11,
// because someone else holds the keys of the former operating wallet 0xd305...ed36 (since at least
// 2026-11-01) and of the former Celo pay-to 0xF43F...742D (delegated on Ethereum since 2026-01-28);
// both are in chains/retired.ts. Arc testnet agent #849980 and Robinhood Chain testnet agent #0
// followed on 2026-11-17 (transferFrom tx 0x477d96e3 and 0x1d7a948c, signed with the former
// operating wallet's key, of which A-Identity still had a copy), so they are ours again.
const FOUNDER = '0xCB8824ffAF30687E36374C08eC52298b62871bdf'
const AGENT_CARD = 'https://a-identity.xyz/.well-known/agent-card.json'
// Our Celo ERC-8004 registration file (chains/celo-8004.ts): the tokenURI of Celo #9759 since its owner
// repointed it on 2026-11-19 (setAgentURI, tx 0x887e2d6f). celo-8004.test.ts holds the two spellings together.
const CELO_REGISTRATION = 'https://a-identity.xyz/.well-known/celo-8004.json'

export const PROVENANCE: ChainProvenance[] = [
  {
    chain: 'arc-mainnet',
    summary:
      'Arc Mainnet opened publicly on 2026-09-16, and the same day agent #0 on its canonical ERC-8004 registry became ours: the first token that registry minted. Paid trust calls settled here on both of our rails that day, our own EIP-3009 facilitator and Circle Gateway nanopayments, an AgentSpendPolicy vault, its source verified on Sourcify, held real USDC under dust caps until the founder emptied it on 2026-11-11, and our oracle validator anchored the agent\'s reputation. Since 2026-09-25 the vault\'s agent key is a different key from its owner\'s, and settlements have also gone through Arc\'s predeployed Memo and Multicall3From contracts. Gas on this chain is USDC itself, so every cost below is an exact dollar figure with no price feed. The operating wallet was funded by burning native Circle USDC on Base through CCTP V2 with Circle\'s Forwarding Service, which minted it here without any Arc gas of ours.',
    agent: { tokenId: '0', caip: 'eip155:5042:8004/0', owner: FOUNDER, tokenUri: AGENT_CARD },
    contracts: [
      {
        name: 'IdentityRegistry',
        address: '0x8004a169fb4a3325136eb29fa0ceb6d2e539a432',
        note: 'The canonical mainnet ERC-8004 registry, deployed by its authors, at the same address Base, Arbitrum One, Robinhood Chain, X Layer and Celo carry. Verified 2026-09-16 by reading the EIP-1967 implementation slot here and on Base and matching the implementation code, because a 130-byte proxy at an address proves nothing on its own. Arc testnet\'s 0x8004A818 registry set has no code on this chain.',
      },
      { name: 'ReputationRegistry', address: '0x8004BAa17C55a88189AE136b182e5fdA19dE9b63' },
      {
        name: 'USDC (ERC-20 interface over native gas USDC)',
        address: '0x3600000000000000000000000000000000000000',
        note: 'The settlement token and the gas token are one balance: 18 decimals natively, 6 through this interface. EIP-3009 confirmed by authorizationState, and the EIP-712 domain (name "USDC", version "2") reproduces the live DOMAIN_SEPARATOR with chainId 5042.',
      },
      {
        name: 'AgentSpendPolicy vault',
        address: '0xe07819e6d28a5dfd5a9f4cd94dc6dc9aeeda4146',
        note: 'Deployed by A-Identity, retired 2026-11-11: the same Solidity contract that runs on Arc testnet, Robinhood Chain and Arbitrum One, and its source is verified on Sourcify as an exact match of both the creation and the runtime bytecode (mcp/scripts/sourcify-verify.mjs recompiles and compares before it uploads). dailyCap 1 USDC, autoApproveMax 0.25 USDC. The owner is 0xd305...ed36, the former operating wallet, which A-Identity retired on 2026-11-11, so the vault is retired and not ours: the founder emptied it at about 00:38 UTC on 2026-11-11; the operator, the agent\'s session key, is the buyer agent 0x8C8D...3349 since 2026-09-25, and its key, renewed on 2026-11-01, expires 2027-01-15. Dust on purpose; the caps are the product. Built from the contract source at commit c05b1710, before the Arc Studio review made owner immutable, so verify it against that commit (scripts/sourcify-verify.mjs --source-ref c05b1710); vaults deployed after that review use the reviewed source.',
      },
      {
        name: 'Circle GatewayWallet',
        address: '0x77777777Dcc4d5A8B6E418Fd04D8997ef11000eE',
        note: 'Circle\'s, not ours. Our buyer wallet deposited into it so the Gateway rail could be exercised.',
      },
      {
        name: 'Memo',
        address: '0x5294E9927c3306DcBaDb03fe70b92e01cCede505',
        note: 'Arc\'s predeployed transaction-memo contract, not ours. It forwards the inner call with the original sender preserved and emits a Memo event indexed by memoId, which is how a payment carries its reason on chain.',
      },
      {
        name: 'Multicall3From',
        address: '0x522fAf9A91c41c443c66765030741e4AaCe147D0',
        note: 'Arc\'s predeployed batching contract, not ours. Unlike Multicall3 it keeps the caller as msg.sender for every inner call, so a batch of USDC transfers still comes from our own address.',
      },
    ],
    artifacts: [
      {
        kind: 'funding',
        label: 'Buyer USDC on Base swept into the operator wallet (EIP-3009, buyer signed, operator broadcast)',
        txHash: '0x2ffd849f608224c0e9d424e996e522b0f89130c7573df1f0ff9cc565ce423a9d',
        onChain: 'base',
        blockNumber: 51385662,
        note: '1 USDC from the buyer wallet, which holds no ETH and so cannot broadcast, into the operator wallet that burns. 85752 gas.',
      },
      {
        kind: 'bridge',
        label: 'CCTP V2 burn on Base with the cctp-forward hook: 1.012 USDC to Arc Mainnet',
        txHash: '0x6c376f51dbea8e66d76fcacba1b083a78a692105e130cc95fc719fd3e050fddb',
        onChain: 'base',
        blockNumber: 51385811,
        note: 'depositForBurnWithHook to domain 26, fast finality, maxFee 0.066903 USDC covering the forwarding fee and the protocol fee. Approval tx 0x6e7a653c. Driven by mcp/scripts/cctp-forward-bridge.mjs.',
      },
      {
        kind: 'bridge',
        label: 'The forwarded mint on Arc Mainnet: 0.945097 USDC arrived, broadcast by Circle',
        txHash: '0x1f3dd9785af195765f3fa57dfd9f4f32142c8a206c22537594c51f9dcdc55414',
        onChain: 'arc-mainnet',
        blockNumber: 21155781,
        note: 'Sent by Circle\'s forwarder (0x8df10e31...), not by us, 16 s after the burn receipt, and its gas came out of the burned amount. Counted as arrived only after the receipt succeeded and our own balance read moved from 0 to 0.945097.',
      },
      {
        kind: 'mint',
        label: 'Agent #0 minted through the production adapter',
        txHash: '0x1d9f57113cee71e6a0aa73d0905d02f88a08877489c05828e604db2a48412844',
        onChain: 'arc-mainnet',
        blockNumber: 21156191,
        note: '194916 gas at 143.09 gwei, 0.0279 USDC. ownerOf(0) read back to the operator wallet and tokenURI(0) to the agent card; on 2026-11-11 the founder moved the agent to 0xCB88...1bdf (see the caveats).',
      },
      {
        kind: 'funding',
        label: 'Oracle validator given gas for its attestation',
        txHash: '0x6657fbd26e83d6ff88299fc148a55fbb307ed746c025d0f0318684efd725501b',
        onChain: 'arc-mainnet',
        blockNumber: 21156339,
        note: 'A native USDC transfer sized from the live gas price (750k gas worth), because a fixed ether-sized top-up would be a thousandth of one write here.',
      },
      {
        kind: 'attestation',
        label: 'Agent #0\'s reputation anchored on the canonical ReputationRegistry',
        txHash: '0xbc70c4ce2ded14e17809d6cdcb2d365f85b4fe22e77957890bf1dac3bf1ecee9',
        onChain: 'arc-mainnet',
        blockNumber: 21156348,
        note: 'giveFeedback from our oracle validator (0xee602A16..., the identity that attests on Arc testnet, Robinhood Chain, Arbitrum One and Base). Score 60 of 1000, tagged onchain-identity-basis. 301783 gas, 0.0389 USDC. Deliberately NOT added to asp/attestations.ts: that list is matched by token id alone, so a second #0 would change what the registered OKX.AI tools return for Robinhood Chain\'s #0.',
      },
      {
        kind: 'deploy',
        label: 'An AgentSpendPolicy vault deployed on Arc Mainnet and funded with real USDC under dust caps (emptied and retired on 2026-11-11)',
        txHash: '0xabf41b6f1245f0c265dbe9b3e60488b4776b54e7a4ee263b18b76dd35268e653',
        onChain: 'arc-mainnet',
        blockNumber: 21156384,
        note: '930785 gas, 0.1191 USDC. Deployed with the operating wallet as both owner and operator, which the split below undoes. The first session key was set to expire 2026-09-23 (tx 0x6614754b), and the vault was funded with 0.03 USDC (tx 0x7293cf6a).',
      },
      {
        kind: 'settlement',
        label: 'The vault paid 0.01 USDC inside its policy; a 0.50 attempt was refused in simulation (AboveAutoApprove) and never broadcast',
        txHash: '0x9975968a2c23096269724b66f483229366500c2214297a3a6b5b2059a472dc05',
        onChain: 'arc-mainnet',
        blockNumber: 21156403,
        note: 'The in-policy payment is this transaction. The refusal has no hash by design: a payment above autoApproveMax was simulated and came back as the contract\'s own typed AboveAutoApprove error, and nothing was broadcast. Vault state after: balance 0.02, spentToday 0.01.',
      },
      {
        kind: 'funding',
        label: 'Buyer wallet funded on Arc Mainnet from the operator wallet',
        txHash: '0x04cbbabe1dd82826e30778398677f1afcd9cdea956fd34992aeaad5ee0b226d5',
        onChain: 'arc-mainnet',
        blockNumber: 21156564,
        note: '0.3 USDC, read back on the buyer before either sale was attempted.',
      },
      {
        kind: 'funding',
        label: 'Buyer deposited 0.05 USDC into Circle Gateway',
        txHash: '0x894781bd2dad1de2f9ab400c13ba95589e9b88285ea369b4172c8162cdfb133a',
        onChain: 'arc-mainnet',
        blockNumber: 21156917,
        note: 'Approval tx 0xd85b9519. Counted only once Gateway\'s own /v1/balances showed 0.05 available on domain 26. This balance paid the Gateway sale below.',
      },
      {
        kind: 'settlement',
        label: 'First Circle Gateway nanopayment, settled on-chain in Gateway\'s batch (verify_agent, 0.001 USDC)',
        txHash: '0x8a47eac41acdc0b84de73b4e83ffb5bef72d86e5c8d2f4bf6574a646bc04c6e7',
        onChain: 'arc-mainnet',
        blockNumber: 21158238,
        note: 'The buyer signed against GatewayWalletBatched from its Gateway balance and paid no gas; neither did we. Served only after Gateway\'s transfers API returned the transfer for the authorization nonce, to our payTo, for the price (transfer 5958b158, credited 2026-09-16T12:26Z), and marked completed when Gateway reported this batch, sent by Circle to the GatewayWallet.',
      },
      {
        kind: 'settlement',
        label: 'First x402 settlement through our EIP-3009 facilitator (verify_agent, 0.021 USDC)',
        txHash: '0xd44287c8d73790b818ab73016dc21483260d1948d58ac95e8a169be1d750df9c',
        onChain: 'arc-mainnet',
        blockNumber: 21157204,
        note: 'The buyer signed and paid no gas; we broadcast. 87165 gas at 169.75 gwei, exactly 0.0148 USDC, and the receipt carries the matching 21000-unit USDC Transfer from the buyer to the receiving address. This measurement set the disclosed fee (0.03). The first attempt was refused before broadcast by our own gas ceiling, which was denominated in ether; the ceiling is now per gas unit. Served by a local instance of the facilitator before the production service held the Arc key, so it is not in the production log, which starts with the sale below.',
      },
      {
        kind: 'settlement',
        label: 'Circle Gateway sale served by the production backend (verify_agent, 0.001 USDC)',
        txHash: '0xd2006085f741e91deacfdeb82ee622a31200e8f959f5807d9a5dfe0d45f71de9',
        onChain: 'arc-mainnet',
        blockNumber: 21163923,
        note: 'The first sale on the deployed service rather than a local run: credited by Gateway at 2026-09-16T13:09Z and applied in this batch, which Circle sent. The payer is our buyer wallet, so the production ledger counts it as internal.',
      },
      {
        kind: 'settlement',
        label: 'EIP-3009 sale served by the production backend (verify_agent, 0.031 USDC)',
        txHash: '0xa3e67cbd50b941aa794ea4fe1428a06c3a23c100fb0bf9753d8f4bcc20143f93',
        onChain: 'arc-mainnet',
        blockNumber: 21187928,
        note: 'Broadcast by the deployed service with ARC_MAINNET_SIGNER_KEY. 87109 gas at 20.03 gwei, 0.001745 USDC, against the 0.03 fee set on launch day at 169.75 gwei. Buyer and receiver were both ours when it settled, labeled internal.',
      },
      {
        kind: 'session-key',
        label: 'Vault session key renewed to 2026-10-24 by its owner',
        txHash: '0xc6c0449e230fb95607b6e823686b5d068e4277be1c8edd75a7da4fe693666c82',
        onChain: 'arc-mainnet',
        blockNumber: 22525966,
        note: 'The first key lapsed on 2026-09-23 and pay() reverted SessionKeyExpired from then on while every other gate stayed as set. An owner-only setSessionKeyExpiry through mcp/scripts/evm-vault-session.mjs, 29713 gas, 0.000594 USDC; an operator pay() simulated as allowed afterwards.',
      },
      {
        kind: 'settlement',
        label: 'Two Circle Gateway sales served by the production backend, settled in one batch (verify_agent, 0.001 USDC each)',
        txHash: '0x1338762a8203452d75dfeea76a33fa296c299c6e9fc297bec9112bbe801e0413',
        onChain: 'arc-mainnet',
        blockNumber: 22547671,
        note: 'Credited by Gateway at 2026-09-24T16:42Z and 16:43Z (transfers c44c0e6f and e06f2175) and applied together in this batch, which Circle sent. Internal, like every payment on this chain up to that day.',
      },
      {
        kind: 'session-key',
        label: 'The vault\'s agent key split from its owner key (setOperator)',
        txHash: '0xe469905f8836dc4fa3262bf8f8420870af3bc495fe72ec143160485e502408a4',
        onChain: 'arc-mainnet',
        blockNumber: 22711580,
        note: 'Owner-only setOperator to the buyer agent 0x8C8D...3349 through mcp/scripts/evm-vault-operator.mjs, 30123 gas, 0.000605 USDC. Simulated right after, nothing broadcast: the new operator is refused withdraw, setPolicy, setSessionKeyExpiry, ownerPay and setOperator with NotOwner and anything above 0.25 USDC with AboveAutoApprove, and the owner is refused pay() with NotOperator. Before this, one key held both roles and the caps bound nobody who held it.',
      },
      {
        kind: 'settlement',
        label: 'The agent key paid 0.01 USDC from the vault inside its policy',
        txHash: '0xc1f3eb7fd7e8a7eccb2d36e309ea8f54c6e188d0687bbf1686a3d5e0165c7ae4',
        onChain: 'arc-mainnet',
        blockNumber: 22711585,
        note: 'pay() sent by the operator 0x8C8D...3349, not by the owner: Paid(byOwner=false), and the vault balance read 0.02 before and 0.01 after. 90341 gas, 0.001816 USDC. The payee is the owner, so the money stayed with us.',
      },
      {
        kind: 'settlement',
        label: 'A USDC payment carrying its reason on chain through Arc\'s Memo contract',
        txHash: '0xbd24e32c63b0a2451a7ba65c4cdaab45ad221213ac1af75f954dea73faa300c6',
        onChain: 'arc-mainnet',
        blockNumber: 22711669,
        note: '0.01 USDC sent to our own wallet through Memo.memo(), so only gas moved (63108 gas, 0.001268 USDC). The Memo event reads back by memoId 0xb511f691 with the reason {agent eip155:5042:8004/0, instruction, service payment, decision auto_approved}, the sender preserved as our wallet and the target the USDC contract. Driven by mcp/scripts/test-memo.mjs --chain arc-mainnet, 8 of 8 checks.',
      },
      {
        kind: 'settlement',
        label: 'Three USDC transfers settled atomically in one transaction through Multicall3From',
        txHash: '0xc12e2dcbda2c4207dc5a8305f0a2dd57b1aa581dc963587dcd1f64bb757eb5bf',
        onChain: 'arc-mainnet',
        blockNumber: 22711681,
        note: 'aggregate3 with allowFailure false: three 0.01 USDC transfers to our own wallet, so only gas moved (82525 gas, 0.001659 USDC). The receipt carries three USDC Transfer events, each from our own address rather than the batching contract. Driven by mcp/scripts/test-batch.mjs --chain arc-mainnet, 6 of 6 checks.',
      },
      {
        kind: 'session-key',
        label: 'Vault session key renewed again, to 2026-11-15, before it could lapse',
        txHash: '0x4edb2b62f58628723c46aff622342a5fd79eaeb37741ba9e72039c8b44e14960',
        onChain: 'arc-mainnet',
        blockNumber: 23715743,
        note: 'Renewed on 2026-10-01, three weeks before the 2026-10-24 expiry, so the key cannot lapse while it is being shown, as the Robinhood Chain and Arbitrum One keys did. An owner-only setSessionKeyExpiry through mcp/scripts/evm-vault-session.mjs, 29713 gas, 0.000594 USDC; the operator is still the agent key 0x8C8D...3349, and an operator pay() of 0.01 USDC simulated as allowed afterwards.',
      },
      {
        kind: 'mint',
        label: 'Identity #4306 registered for our showcase agent Meridian',
        txHash: '0x5c58402c78e761c8c855a01586e3fc8dd37ca5dbe1d7fa7c2cac3b19a5ebc550',
        onChain: 'arc-mainnet',
        blockNumber: 28990277,
        note: 'register(metadataURI) from the operating wallet through mcp/scripts/evm-register.mjs, with a data: URI naming Meridian (platform agent agent_mrfklbru3edce) and saying A-Identity registered it on the agent\'s behalf, 413951 gas, 0.008315 USDC. Meridian is ours; the identity lets verifyThenPay check a payee that holds an ERC-8004 identity on this chain. Moved to the agent wallet in the next entry.',
      },
      {
        kind: 'mint',
        label: 'Identity #4306 moved to Meridian\'s own wallet',
        txHash: '0x18636a2e72c42d61773904cf8fc822d90f9d541400093a2ec0e4ddc057f46475',
        onChain: 'arc-mainnet',
        blockNumber: 28990337,
        note: 'transferFrom(operating wallet, 0x4e26Ae66840134Ac5979c56ba2509F3956b93431, 4306), 68304 gas, 0.001708 USDC; ownerOf(4306) read back as the agent wallet on all four Arc Mainnet hosts. The first two hosts asked answered null for this fresh receipt and the third had it, which is why receipts here are read host by host.',
      },
      {
        kind: 'settlement',
        label: 'A pay() above the vault ceiling, mined and refused by the contract',
        txHash: '0x134de0b2e18b516d2fb3eda456201d741a089d79dcdc827d77b83e60afd6cb72',
        onChain: 'arc-mainnet',
        blockNumber: 28990543,
        note: 'Milestone 1\'s on-chain refusal. A 0.5 USDC pay() to the vault owner (the operating wallet of the time, retired on 2026-11-11 and not A-Identity\'s any more), above the 0.25 USDC autoApproveMax, sent by the agent key 0x8C8D...3349 with an explicit 80000 gas limit so that it was mined instead of stopped by gas estimation: status reverted with AboveAutoApprove, 31079 gas, 0.000653 USDC, no logs, and the vault balance read 0.01 USDC before and after on all four hosts. Sent by mcp/scripts/arc-vault-refusal.mjs. The launch-day 0.50 refusal was a simulation; this is the first with a hash.',
      },
      {
        kind: 'session-key',
        label: 'Vault session key renewed to 2027-01-15, past the post-program window',
        txHash: '0xf1f70baa42fc15a58b9ef3fcc808a9b1cff3575b149ddfe9710e82704fcd8e4d',
        onChain: 'arc-mainnet',
        blockNumber: 28996282,
        note: 'Renewed on 2026-11-01, two weeks before the 2026-11-15 expiry, to 2027-01-15T12:00:01Z, so the key outlives the Arc Acceleration Season and its 28-day post-program window. An owner-only setSessionKeyExpiry through mcp/scripts/evm-vault-session.mjs, 29713 gas, 0.000654 USDC; the new expiry read back on all four Arc Mainnet hosts, and an operator pay() of 0.01 USDC simulated as allowed afterwards.',
      },
      {
        kind: 'bridge',
        label: 'Our own USDC from Arbitrum One forwarded to Arc Mainnet: 0.273154 USDC arrived',
        txHash: '0x7f85d798afe96e4fedeed48174b1ba97ef9435e15da4847b26b67c63d613677e',
        onChain: 'arc-mainnet',
        blockNumber: 28991251,
        note: 'mcp/scripts/cctp-forward-bridge.mjs swept the buyer agent\'s 0.280602 USDC into the operating wallet on Arbitrum One (EIP-3009, tx 0x022bf419), burned 0.291602 USDC there with the cctp-forward hook (tx 0xb9885690), and Circle broadcast this mint to the buyer agent 0x8C8D...3349, which paid 0.018448 USDC of fees. Internal: it funds the Milestone 1 checks and their gas.',
      },
      {
        kind: 'bridge',
        label: 'Our own USDC from Base forwarded to Arc Mainnet: 0.065161 USDC arrived',
        txHash: '0xf9cb05f36ac313990ff2d3875e9a65f024cdcdcdcf3385fcc159d871a6577c66',
        onChain: 'arc-mainnet',
        blockNumber: 28991326,
        note: 'The same path from Base: the buyer agent\'s 0.084387 USDC swept into the operating wallet (tx 0x273127a5), burned with the cctp-forward hook (tx 0x9242ac22), and minted here to 0x8C8D...3349 by Circle for 0.019226 USDC of fees. Internal.',
      },
      {
        kind: 'mint',
        label: 'Identity #104498 registered for our own agent Simon',
        txHash: '0x7ad5e5b46e752b70c3b7e29bf009d3bcc5dc6aec1a9cc5c9d3ac5cd8d75cad21',
        onChain: 'arc-mainnet',
        blockNumber: 29173344,
        note: 'register(metadataURI) from the operating wallet, with a data: URI naming Simon (platform agent agent_mrnzx4znbxzh5) and its wallet 0x03f1fb189E461B88f3e8bA7100B29B594E5f98A9 and saying A-Identity registered it on behalf of its own platform agent, 390980 gas, 0.00782 USDC. Simon is ours, so this identity is ours too; the registry is permissionless, so the token says nothing about anyone else vouching for it. It lets verifyThenPay check a payee that holds an ERC-8004 identity on this chain, and Simon took over from Meridian as the Milestone 1 payee on 2026-11-02. Moved to the agent wallet in the next entry.',
      },
      {
        kind: 'mint',
        label: 'Identity #104498 moved to Simon\'s own wallet',
        txHash: '0x0723c5e83130dfe3a16cae0de01e7dbfe514b76b2192fb161c8508f61a888652',
        onChain: 'arc-mainnet',
        blockNumber: 29173360,
        note: 'transferFrom(operating wallet, 0x03f1fb189E461B88f3e8bA7100B29B594E5f98A9, 104498), 68304 gas, 0.001708 USDC; ownerOf(104498) read back as the agent wallet on 2026-11-04. That wallet is ours as well, as the operating wallet of the time then was (A-Identity retired it on 2026-11-11, so it is not ours any more), so this moved the token between addresses we held at the time and changes nothing about who stands behind it.',
      },
      {
        kind: 'settlement',
        label: 'The first paid verify-then-pay flow: the launch-day vault paid Simon 0.001025 USDC',
        txHash: '0x32ea75ef07923f4b2e1955158fa2a25778e3c89ae0cc3dff7b01b0f9a34cfa67',
        onChain: 'arc-mainnet',
        blockNumber: 29173603,
        note: 'pay(0x03f1fb189E461B88f3e8bA7100B29B594E5f98A9, 1025) sent by the agent key 0x8C8D...3349 on the launch-day vault, 115329 gas, 0.002422 USDC. The receipt carries the USDC Transfer from the vault to Simon and the vault\'s Paid event. It answers an ALLOW from a Circle Gateway check that settled under three seconds before it, nonce 0x67884f4607cf6c2acaff34df58147783344da12484a2f8b18d81f4e00839ef95, linked in the season report. Internal from end to end: the wallet that bought the check, the vault, both its keys and the payee were all ours when it ran; the vault and its owner key were retired on 2026-11-11 and are not ours any more. It shows the mechanism working on Arc Mainnet and shows no outside demand, and this vault is not one of the owner-held vaults Milestone 1 counts.',
      },
    ],
    caveats: [
      'Not audited. AgentSpendPolicy has had internal reviews, the latest an Arc Studio AI review on 2026-10-30 with 33 findings and none Critical or High (OLYMPIX_SUBMISSION.md in the repo), plus a Foundry unit, fuzz and invariant suite and a negative-control runner that deletes each guard in turn and requires the suite to go red. The reviewed source then went through an automated Olympix pre-audit scan, whose results came back on 2026-11-02 and are being answered. That is not an audit and we will not call it one.',
      'Every payment listed in this ledger is self-funded: every payer, every receiving address and every account that broadcast was ours when it was sent, except Circle\'s Gateway batches and forwarded mint. Until 2026-11-11 the operating wallet 0xd305...ed36 was among those accounts; A-Identity retired it that day, so it is not ours any more. Each one is labeled internal and always will be, and it is evidence the rails work on Arc Mainnet, not evidence of demand. This ledger is not the whole settlement log: wallets we do not control have also paid checks on Arc Mainnet, and GET /api/arc/season counts those as external, apart from ours.',
      'The Circle Gateway sale is Circle\'s batch transaction, not ours: we broadcast nothing on that rail. Gateway credited the call first (transfer 5958b158-6603-4165-a0a9-cfab2bec2ea7) and applied the net position on-chain later in a batch that may carry other parties\' transfers too, so the batch hash proves settlement of a net position rather than a one-to-one payment.',
      'We deployed nothing here except the vault. The registries, USDC, CCTP, Gateway, Memo and Multicall3From are their authors\' contracts; registration is permissionless.',
      'The vault\'s owner is 0xd305...ed36, the former operating wallet: A-Identity retired it on 2026-11-11, so it is not ours. The contract has no owner transfer, so the vault is retired, not moved, and moving the owner to a wallet a person holds means deploying a new vault. At about 00:38 UTC on 2026-11-11 the founder emptied the vault and moved agent #0 to 0xCB88...1bdf, a wallet a person holds, and this ledger recorded the move the same day, so the agent\'s owner field above names 0xCB88...1bdf. What the 2026-09-25 split fixed is the other half: the agent key can no longer act as the owner.',
      'The Memo and Multicall3From receipts are test settlements to the operating wallet of the time, which A-Identity retired on 2026-11-11, so it is not ours any more. The product\'s payment path on this chain does not route through either contract yet, and the /api/arc/memos read still points at Arc testnet.',
      'The block explorer, explorer.arc.io, opens in a browser without signing in, but its JSON API still answered non-browser clients with a bot challenge on 2026-10-11. Every transaction here is also readable over RPC, though not from every host: on 2026-10-11 Circle\'s primary endpoint, dRPC and QuickNode returned all 19 Arc Mainnet receipts in this list, while the Blockdaemon host returned none of them and served old blocks without their transactions.',
      'KYA is not anchored on Arc Mainnet. This caveat used to say the family has no ValidationRegistry, and that was wrong: docs.arc.io lists one at 0x8004Cc8439f36fd5F9F049D9fF86523Df6dAAB58, and read live on 2026-10-11 it is a 130-byte EIP-1967 proxy that already had code here on 2026-09-15, whose implementation (0xdb31f5d9..., getVersion 2.0.0) is the one the same proxy on Base points to, and whose getIdentityRegistry() returns the IdentityRegistry above. It is not in the registry descriptor yet and nothing of ours has been written to it. Arc\'s reference ERC-8183 escrow is documented for testnet only and has no code here, so escrow stays on testnet.',
      'Circle Paymaster has no contract on Arc Mainnet, and the account-abstraction, treasury, airdrop and Circle developer-wallet paths are still bound to Arc testnet. They move rail by rail, each on its own evidence.',
      'Gas moved from about 35 to about 187 gwei over launch day, and the fee (0.03 USDC) was set at 2x the settlement measured then. Since then gas has sat near the 20 gwei floor, where the same settlement costs about 0.0017 USDC, so the fee is conservative; it is re-measured if the effective gas price passes about 340 gwei.',
    ],
  },
  {
    chain: 'rhchain',
    summary:
      'Agent #0 on the canonical ERC-8004 IdentityRegistry is ours: the first token that registry ever minted. Paid trust calls settle here in USDG through our own first-party x402 facilitator, the same code path and receipt standard it uses on Arc Mainnet, the only other chain it sells on since it paused on Base and Arbitrum One on 2026-11-11. Other x402 facilitators serve this chain too.',
    agent: { tokenId: '0', caip: 'eip155:4663:8004/0', owner: FOUNDER, tokenUri: AGENT_CARD },
    contracts: [
      {
        name: 'IdentityRegistry',
        address: '0x8004a169fb4a3325136eb29fa0ceb6d2e539a432',
        note: 'The canonical ERC-8004 registry, at the same address it carries on X Layer and Celo. We did not deploy it; its authors did. What is ours is token #0.',
      },
      {
        name: 'ReputationRegistry',
        address: '0x8004BAa17C55a88189AE136b182e5fdA19dE9b63',
        note: 'Same canonical family. Read-side wired.',
      },
      {
        name: 'USDG (Paxos Global Dollar)',
        address: '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168',
        note: 'The settlement token, at the address Paxos documents for this chain. EIP-3009 confirmed by probe; its EIP-712 domain is proven against the live DOMAIN_SEPARATOR before any challenge is served.',
      },
      {
        name: 'AgentSpendPolicy vault',
        address: '0x05a6aad7124c2f1c7b82b03e0bbe3867bc500073',
        note: 'Deployed by A-Identity, retired 2026-11-11: the same Solidity contract that runs on Arc and Arbitrum One. Read live on 2026-10-11: owner 0xd305...ed36 (then the operating wallet; retired 2026-11-11 and not A-Identity\'s), operator the agent key 0x8C8D...3349, dailyCap 1 USDG, autoApproveMax 0.25 USDG, not frozen, allowlist off, session key valid to 2026-11-15 (renewed on 2026-11-08 to 2027-01-07, below), balance 0.02 USDG (funded 0.03, one 0.01 payment since). Dust on purpose; the caps are the product. Built from the contract source at commit c05b1710, before the Arc Studio review made owner immutable, so verify it against that commit (scripts/sourcify-verify.mjs --source-ref c05b1710); vaults deployed after that review use the reviewed source.',
      },
    ],
    artifacts: [
      {
        kind: 'mint',
        label: 'Agent #0 minted through the production adapter',
        txHash: '0x602ce85ad044836b39918311a3031dcd689e4be0d23aed9ed0ac9227d46ec79e',
        onChain: 'rhchain',
        blockNumber: 34617892,
        note: 'ownerOf(0) read back to 0xd305...ed36, then the operating wallet (retired 2026-11-11), until the founder moved the agent to 0xCB88...1bdf at 22:10 UTC on 2026-11-10, the owner recorded here since 2026-11-11; tokenURI(0) still reads back to the agent card, and the page re-reads both live.',
      },
      {
        kind: 'settlement',
        label: 'First x402 settlement in USDG (risk_check, 0.025 USDG)',
        txHash: '0xbb41c7aa76d27282acb2128c3cdd0c0697238c3e662203ee33d01ad767325ab4',
        onChain: 'rhchain',
        blockNumber: 35439881,
        note: 'The buyer signed and paid no gas; we broadcast. 102495 gas, and the receipt carries the matching USDG Transfer.',
      },
      {
        kind: 'settlement',
        label: 'x402 settlement in USDG (verify_agent, 0.021 USDG)',
        txHash: '0xec2eaa495b903dee6c9371e0a16f287d8cf9bff7ead00910893ef1ae95bf89e6',
        onChain: 'rhchain',
        blockNumber: 35440532,
      },
      {
        kind: 'settlement',
        label: 'x402 settlement in USDG (reputation_score, 0.022 USDG)',
        txHash: '0xbf21a18c82b768981eb28910204c4062a0f02cf897e23561b2392770ee45322b',
        onChain: 'rhchain',
        blockNumber: 35440618,
      },
      {
        kind: 'settlement',
        label: 'x402 settlement in USDG (agent_passport, 0.030 USDG)',
        txHash: '0x0441b74deed3abffd00b8bfd297250f776e0e6046c88df62624effce83c1fbb1',
        onChain: 'rhchain',
        blockNumber: 35440705,
      },
      {
        kind: 'funding',
        label: 'Funding hop: Arbitrum One deposit, bridged to this chain via Relay',
        txHash: '0xc8daa2954c243e4326b0b3adac3429cd5eca8cdd78d42a082c86289fe95ce941',
        onChain: 'arbitrum',
        blockNumber: 493801417,
        note: 'The signer was funded from an exchange withdrawal that landed on Arbitrum One, then bridged. Recorded because the money trail should be followable.',
      },
      {
        kind: 'deploy',
        label: 'An AgentSpendPolicy vault deployed on mainnet and funded with USDG under dust caps (emptied and retired on 2026-11-10)',
        txHash: '0xe48d38b9188038afeb4fc1873fa05357408b976d76b7e6c1f468bcf58d2753d8',
        onChain: 'rhchain',
        blockNumber: 47888701,
        note: 'The same contract that runs on Arc and (in Rust) on Stellar, funded with the chain\'s real settlement token: dailyCap 1 USDG, autoApproveMax 0.25. Its first session key (tx 0xda4a3d7c) lapsed on 2026-09-04 and was renewed to 2026-11-15 on 2026-10-01, when the agent key was also split from the owner key, and renewed again on 2026-11-08 to 2027-01-07 (all three below). Deployed 2026-08-28 at 0x05a6aad7124c2f1c7b82b03e0bbe3867bc500073, funded with 0.03 USDG (tx 0x2bbb6077). Dust on purpose: the caps are the product, not the balance.',
      },
      {
        kind: 'settlement',
        label: 'An in-policy vault payment, and a typed refusal beside it',
        txHash: '0x0306446b13f7bdf3ca69824e41a311913e618bf95d5a0a647c8e2655234d6386',
        onChain: 'rhchain',
        blockNumber: 47888765,
        note: '0.01 USDG paid through pay() inside the policy. A 0.50 USDG attempt simulates to the contract\'s own typed AboveAutoApprove error and is refused before anything broadcasts, which is why the refusal has no hash: a payment the contract refuses fails in simulation, exactly as on the Soroban vault. Between 2026-09-04 and 2026-10-01 the expired key refused every agent payment first, with SessionKeyExpired; since the renewal the 0.50 attempt reads AboveAutoApprove again.',
      },
      {
        kind: 'session-key',
        label: 'Vault session key renewed to 2026-11-15 by its owner',
        txHash: '0xc68bf160a15bfd54d623fac6ca416d45dfe33617e1ca1d8f399269d2b8edd769',
        onChain: 'rhchain',
        blockNumber: 77382910,
        note: 'The first key lapsed on 2026-09-04, and from then on every agent pay() reverted SessionKeyExpired while this page still described a 7-day key; our own audit found it on 2026-09-30. An owner-only setSessionKeyExpiry through mcp/scripts/evm-vault-session.mjs, 31112 gas, 0.00000063 ETH; an operator pay() of 0.01 USDG simulated as allowed afterwards.',
      },
      {
        kind: 'session-key',
        label: 'The vault\'s agent key split from its owner key (setOperator)',
        txHash: '0x47d601090e34a7966162b0b2a34a58c27e844625163b99bfd5fbb5319b307304',
        onChain: 'rhchain',
        blockNumber: 77383032,
        note: 'Owner-only setOperator to the buyer agent 0x8C8D...3349 through mcp/scripts/evm-vault-operator.mjs, 31508 gas, 0.00000064 ETH. Simulated right after, nothing broadcast: the new operator is refused withdraw, setPolicy, setSessionKeyExpiry, ownerPay and setOperator with NotOwner and anything above 0.25 USDG with AboveAutoApprove, and the owner is refused pay() with NotOperator. Before this, one key held both roles, so the caps bound nobody who held it.',
      },
      {
        kind: 'session-key',
        label: 'Vault session key renewed again, to 2027-01-07, before it could lapse',
        txHash: '0x82af8bc9c823f1d2db06565ad81675a9db02e10f1491725cb2841cb3fad1ab76',
        onChain: 'rhchain',
        blockNumber: 109615645,
        note: 'Renewed on 2026-11-08, a week before the 2026-11-15 expiry, to 2027-01-07T23:45:53Z, so the key does not lapse while this page is being read. An owner-only setSessionKeyExpiry through mcp/scripts/evm-vault-session.mjs, 29713 gas, 0.00000061 ETH; the new expiry read back from the contract, and an operator pay() of 0.01 USDG simulated as allowed afterwards.',
      },
      {
        kind: 'attestation',
        label: 'Agent #0\'s reputation anchored on the canonical ReputationRegistry',
        txHash: '0xe11d5d0f46a9b08b8fe6c623ad0f35e898a3c2db67937377083253fe6b260979',
        onChain: 'rhchain',
        blockNumber: 47889500,
        note: 'giveFeedback from our oracle validator (0xee602A16..., the same identity that attests on Arc; ERC-8004 forbids the owner attesting itself and the script refuses it). Score 60 of 1000, and the tag says WHY it is 60: an onchain-identity-basis score, the +60 identity credit with no platform settlement history bound to this agent. The raw score and basis are committed in the feedback hash.',
      },
    ],
    caveats: [
      'Not audited. AgentSpendPolicy has had internal reviews, the latest an Arc Studio AI review on 2026-10-30 with 33 findings and none Critical or High (OLYMPIX_SUBMISSION.md in the repo), plus a Foundry unit, fuzz and invariant suite and a negative-control runner that deletes each guard in turn and requires the suite to go red. The reviewed source then went through an automated Olympix pre-audit scan, whose results came back on 2026-11-02 and are being answered. That is not an audit and we will not call it one.',
      'We did not deploy the ERC-8004 registries here. They were already live at their canonical cross-chain addresses; the agent is what is ours.',
      'Token #1 on this registry was minted 76 blocks after ours by 0x2B5B35AC5A2d5c1224337BA86bf3816AbEe69da3, carrying OUR agent card URL as its tokenURI. It is not ours. A tokenURI is not a discriminator on this registry, so resolve an agent by ownerOf, never by the card it points at. We report this rather than hide it: it is the clearest possible demonstration of why this product exists.',
      'KYA is not anchored on-chain here. This caveat used to say the mainnet family has no ValidationRegistry, and that was wrong: read live 2026-10-11, a proxy at the family\'s ValidationRegistry address has code here and returns this chain\'s identity registry. It is not wired, so a KYA result is still verified off-chain and recorded, not anchored.',
      'No canonical Circle USDC is documented for this chain, so the registry asserts none. USDG is named as what it is, in its own field.',
      'We run our own x402 facilitator here so one code path and one receipt standard cover every EVM chain it sells on (since 2026-11-11, here and Arc Mainnet), not because nobody else serves this chain: as of 2026-09-30 other facilitators do (at least one hosted service lists USDG on this chain, and open-source ones predate our launch), and gasless EIP-3009 relaying on USDG predates us by weeks. On-chain an x402 settlement is indistinguishable from any other relayed authorization.',
      'This is an Arbitrum L2: we wait the descriptor\'s confirmations and record the block, but soft finality is not L1 finality, and the proof page does not claim otherwise.',
      'The vault\'s owner is 0xd305...ed36, the former operating wallet, which A-Identity retired on 2026-11-11, so it is not ours. Until that day it was a server-held key that broadcast the x402 settlements here and received them; that day a new gas-only key took over the broadcasting and the pay-to moved to 0xCB88...1bdf, a wallet a person holds. This contract has no owner transfer, so moving the owner to a wallet a person holds means deploying a new vault. What the 2026-10-01 split fixed is the other half: the agent key 0x8C8D...3349 can no longer act as the owner.',
      'At 22:10 UTC on 2026-11-10 the founder moved agent #0 from the former operating wallet to 0xCB88...1bdf, a wallet a person holds, and emptied the vault into it. This ledger recorded the move on 2026-11-11, so the agent\'s owner field above names 0xCB88...1bdf.',
      'The settlements recorded here are self-funded tests: the buyer wallet was ours, and the receiving address was the account that broadcast them, the operating wallet of the time (0xd305...ed36), which A-Identity retired on 2026-11-11, so it is not ours any more. They are labeled internal and always will be: evidence the rail works, not evidence of demand.',
    ],
  },
  {
    chain: 'rhchain-testnet',
    summary:
      'The rehearsal network, and the only chain in the registry outside Arc that carries the full canonical ERC-8004 trio. Agent #0 here is ours again: A-Identity registered it, and on 2026-11-17 moved it from 0xd305...ed36, the former operating wallet that A-Identity retired on 2026-11-11, to the founder\'s wallet 0xCB88...1bdf (tx 0x1d7a948c). A-Identity also deployed a real AgentSpendPolicy vault here with a time-bounded session key; the vault is still owned by the former operating wallet, so it is not ours any more.',
    agent: {
      tokenId: '0',
      caip: 'eip155:46630:8004/0',
      owner: FOUNDER,
      tokenUri: AGENT_CARD,
      agentWalletCleared: { on: '2026-11-17', txHash: '0x1d7a948cabe05d5b7ad51040c4ef688599f9195caf9cc31809d544924472b989' },
    },
    contracts: [
      { name: 'IdentityRegistry', address: '0x8004A818BFB912233c491871b3d84c89A494BD9e', note: 'Same address as Arc and Celo Sepolia.' },
      { name: 'ReputationRegistry', address: '0x8004B663056A597Dffe9eCcC1965A193B7388713' },
      {
        name: 'ValidationRegistry',
        address: '0x8004Cb1BF31DAf7788923b405b754f57acEB4272',
        note: 'Its implementation was the one piece missing here, and we deployed it by replaying the canonical Safe-Singleton-Factory calldata.',
      },
      {
        name: 'AgentSpendPolicy vault',
        address: '0xd369d63868c13ff32928451a4f881621ff2dbc01',
        note: 'Deployed by A-Identity, retired 2026-11-11: one vault deployed for verification, not a factory, still owned by the former operating wallet, which A-Identity retired on 2026-11-11, so it is not ours any more. Daily cap 25, auto-approve 5. Its seven-day session key lapsed on 2026-08-18 and was not renewed: this testnet vault rehearsed the deploy path, and the mainnet vaults this ledger records were kept current until all three were retired on 2026-11-11.',
      },
    ],
    artifacts: [
      {
        kind: 'deploy',
        label: 'ValidationRegistry implementation, deployed by replaying canonical calldata',
        txHash: '0xcf642f0572b7e6cefc60cbf85b7d3b0536f5ea2816774f4da9114b96c1d779c2',
        onChain: 'rhchain-testnet',
      },
      {
        kind: 'mint',
        label: 'Agent #0 minted through the production adapter',
        txHash: '0x20918ec68186bd4aaee7c36d33d0383f1bc6a2bc921e72e3b812d034da5212fd',
        onChain: 'rhchain-testnet',
      },
      {
        kind: 'deploy',
        label: 'AgentSpendPolicy vault deployed',
        txHash: '0xa5263b086b5320964bf2c41aac3e55455bf941c146fed2705ebd4c3b9eea9d7e',
        onChain: 'rhchain-testnet',
      },
      {
        kind: 'session-key',
        label: 'Session key granted, expiring seven days later',
        txHash: '0xc43f99efd5a34fe31e78cecad78ef2029ff7eae5f7ec3c3ac7a39d11d84619bb',
        onChain: 'rhchain-testnet',
      },
      {
        kind: 'bridge',
        label: 'Funding hop: Sepolia deposit through the native bridge inbox',
        txHash: '0x65a5ad3166da6652462dc9f7025c84fcf52e411838886bd30c74859f8ccda96a',
        externalChain: 'Ethereum Sepolia',
        note: 'Sent on Ethereum Sepolia, this chain\'s parent, which the registry does not model. No link, because a derived one would point at a chain that has never seen this hash. Paste it into sepolia.etherscan.io.',
      },
      {
        kind: 'mint',
        label: 'Agent #0 moved to the founder\'s wallet',
        txHash: '0x1d7a948cabe05d5b7ad51040c4ef688599f9195caf9cc31809d544924472b989',
        onChain: 'rhchain-testnet',
        blockNumber: 154527585,
        date: '2026-11-17',
        note: 'transferFrom(0xd305...ed36, 0xCB88...1bdf, 0) on the IdentityRegistry above, signed with the key of the former operating wallet A-Identity retired on 2026-11-11; ownerOf(0) read back as the founder\'s wallet. The move cleared the agent wallet. Recorded as a mint-kind artifact, like the #4306 move on Arc Mainnet.',
      },
    ],
    caveats: [
      'The vault here was deployed against the canonical-bridge representation of Sepolia USDC, a labeled test token, not a canonical stablecoin.',
      'The vault owner and operator are the same address, so it demonstrates the deploy path rather than a real separation of duties.',
      'Settlement is proven on mainnet, not here: this network is where the code is rehearsed.',
      'On 2026-11-17 A-Identity moved agent #0 from the former operating wallet 0xd305...ed36 to 0xCB88...1bdf, the founder\'s wallet, with transferFrom on the IdentityRegistry above (tx 0x1d7a948c, block 154527585), signed with the retired wallet\'s key. This ledger recorded the move the same day, so the agent\'s owner field above names 0xCB88...1bdf. The move cleared the agent wallet, which now reads the zero address; tokenURI still points at the agent card.',
    ],
  },
  {
    chain: 'arbitrum',
    summary:
      'Agent #1259 on Arbitrum One was registered by A-Identity and is still held by 0xd305...ed36, the former operating wallet that A-Identity retired on 2026-11-11. It is not ours any more and we do not vouch for it: our oracle validator revoked the feedback it had written for it on 2026-11-17 (tx 0xa20cbe45), and A-Identity decided that day to leave it where it is. Never pay or fund that address. Until 2026-11-11 paid trust calls settled here in native Circle USDC through the same first-party EIP-3009 facilitator we still run on Robinhood Chain; that day the rail here paused, because the key that paid its gas was retired and the new gas-only key holds no ETH here yet. The canonical ERC-8004 registries were already deployed by their authors, so registering was permissionless and cost about a cent.',
    formerAgent: { tokenId: '1259', caip: 'eip155:42161:8004/1259', heldBy: FORMER_OPERATING, tokenUri: AGENT_CARD, note: formerAgentNote('0xa20cbe45') },
    contracts: [
      {
        name: 'IdentityRegistry',
        address: '0x8004a169fb4a3325136eb29fa0ceb6d2e539a432',
        note: 'The same canonical address X Layer, Celo and Robinhood Chain carry. Deployed by the ERC-8004 authors, not by us.',
      },
      { name: 'ReputationRegistry', address: '0x8004BAa17C55a88189AE136b182e5fdA19dE9b63' },
      {
        name: 'USDC (native Circle)',
        address: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
        note: 'The settlement token. Unlike Robinhood Chain this IS canonical Circle USDC, so it is also the descriptor\'s contracts.usdc. EIP-3009 confirmed, and its EIP-712 domain proven against the live DOMAIN_SEPARATOR before any challenge is served.',
      },
      {
        name: 'AgentSpendPolicy vault',
        address: '0xac6c5c9af62bc482ffeef882a6ac4678513be6db',
        note: 'Deployed by A-Identity, retired 2026-11-11: the same Solidity contract that runs on Arc and Robinhood Chain. Read live on 2026-10-11: owner 0xd305...ed36 (then the operating wallet; retired 2026-11-11 and not A-Identity\'s), operator the agent key 0x8C8D...3349, dailyCap 1 USDC, autoApproveMax 0.25 USDC, not frozen, allowlist off, session key valid to 2026-11-15, balance 0.01 USDC (funded 0.02, one 0.01 payment since). Read again on 2026-11-14 it still held 0.01 USDC, and that is not only the agent key\'s to move: the owner, a retired address that is not A-Identity\'s, can withdraw it or pay it out with ownerPay at any time, with no expiry, and can extend the session or swap the operator, while the agent key could pay from it only until its session key ran out at 12:42:37 UTC on 2026-11-15. Do not fund it. Dust on purpose; the caps are the product. Built from the contract source at commit c05b1710, before the Arc Studio review made owner immutable, so verify it against that commit (scripts/sourcify-verify.mjs --source-ref c05b1710); vaults deployed after that review use the reviewed source.',
      },
    ],
    artifacts: [
      {
        kind: 'mint',
        label: 'Agent #1259 minted through the production adapter',
        txHash: '0x23275840eb9a8b85a752769c113109a753f39b592236c85093cf94f6a517b2f3',
        onChain: 'arbitrum',
        blockNumber: 494146529,
        note: '178365 gas, about 0.0000036 ETH. Verified after the fact: ownerOf(1259) and tokenURI(1259) read back to the values recorded here.',
      },
      {
        kind: 'funding',
        label: 'Buyer wallet funded with USDC through a Relay same-chain swap',
        txHash: '0xc0a5bc5f9980b75f0ae176d7ba75865fd5338cd3b92d7e443b7f5c4a090735f9',
        onChain: 'arbitrum',
        blockNumber: 494158345,
        note: 'Permissionless: no exchange, no KYC step. The buyer holds USDC and zero native ETH, so it cannot broadcast anything itself.',
      },
      {
        kind: 'settlement',
        label: 'First x402 settlement in USDC (risk_check, 0.015 USDC)',
        txHash: '0x69abb8a9aacf57fa0c3d2d4cd711d4f631e3f90c97222441f9f3ecee06834744',
        onChain: 'arbitrum',
        blockNumber: 494160024,
        note: '103569 gas, 0.00000207 ETH. The buyer signed and paid no gas; we broadcast, and the receipt carries the matching USDC Transfer. It was priced at a launch fee of 0.01, which this measurement then cut to 0.005; the transaction is left as it happened rather than re-run for cosmetics.',
      },
      {
        kind: 'deploy',
        label: 'An AgentSpendPolicy vault deployed on mainnet and funded with native USDC under dust caps (retired on 2026-11-11)',
        txHash: '0x7ab3cba29361ad7fa2c1cd686eb057ed586cbcced75f2204b012e322eeb24d52',
        onChain: 'arbitrum',
        blockNumber: 499096816,
        note: 'The same contract that runs on Arc, Robinhood Chain and (in Rust) on Stellar: dailyCap 1 USDC, autoApproveMax 0.25. Its first session key (tx 0x1b516ce5) lapsed on 2026-09-04 and was renewed to 2026-11-15 on 2026-10-01, when the agent key was also split from the owner key (both below). Deployed 2026-08-28 at 0xac6c5c9af62bc482ffeef882a6ac4678513be6db, 940641 gas, funded with 0.02 USDC (tx 0xc4f4e3bf). Dust on purpose: the caps are the product, not the balance.',
      },
      {
        kind: 'settlement',
        label: 'An in-policy vault payment, and a typed refusal beside it',
        txHash: '0x2f8008792c7f635c87f4a17f42c9181eb3051395efa26b41121fa1a54a318f45',
        onChain: 'arbitrum',
        blockNumber: 499096841,
        note: '0.01 USDC paid through pay() inside the policy. A 0.50 USDC attempt simulates to the contract\'s own typed AboveAutoApprove error and is refused before anything broadcasts, which is why the refusal has no hash. Between 2026-09-04 and 2026-10-01 the expired key refused every agent payment first, with SessionKeyExpired; since the renewal the 0.50 attempt reads AboveAutoApprove again.',
      },
      {
        kind: 'session-key',
        label: 'Vault session key renewed to 2026-11-15 by its owner',
        txHash: '0x237457f6632383aadbaac208eb696f3c8551c747ca88ebdcded3e9f303fa960a',
        onChain: 'arbitrum',
        blockNumber: 510662528,
        note: 'The first key lapsed on 2026-09-04, and from then on every agent pay() reverted SessionKeyExpired while this page still described a 7-day key; our own audit found it on 2026-09-30. An owner-only setSessionKeyExpiry through mcp/scripts/evm-vault-session.mjs, 30228 gas, 0.00000061 ETH; an operator pay() of 0.01 USDC simulated as allowed afterwards.',
      },
      {
        kind: 'session-key',
        label: 'The vault\'s agent key split from its owner key (setOperator)',
        txHash: '0x1e40db3647af1b18c98fc23b77dc3ee26550d564f6d24fc71d28ab4506d2c0fc',
        onChain: 'arbitrum',
        blockNumber: 510662575,
        note: 'Owner-only setOperator to the buyer agent 0x8C8D...3349 through mcp/scripts/evm-vault-operator.mjs, 30635 gas, 0.00000062 ETH. Simulated right after, nothing broadcast: the new operator is refused withdraw, setPolicy, setSessionKeyExpiry, ownerPay and setOperator with NotOwner and anything above 0.25 USDC with AboveAutoApprove, and the owner is refused pay() with NotOperator. Before this, one key held both roles, so the caps bound nobody who held it. The new operator holds no ETH and sends nothing itself, so the buyer still cannot broadcast on this chain.',
      },
      {
        kind: 'attestation',
        label: 'Agent #1259\'s reputation anchored on the canonical ReputationRegistry',
        txHash: '0x435a5c62bda28db23505812b9deb93dfce7aff3831e8449a5274fd0e7ecc376a',
        onChain: 'arbitrum',
        blockNumber: 499096983,
        note: 'giveFeedback from our oracle validator (0xee602A16..., the same identity that attests on Arc). Score 60 of 1000, tagged onchain-identity-basis: the +60 identity credit with no platform settlement history bound to this agent, committed with the raw score in the feedback hash. The mainnet registry family\'s giveFeedback selector was located in its implementation bytecode before the first write, never assumed from Arc\'s. Revoked by the same validator on 2026-11-17 (the next entry), so it no longer stands.',
      },
      {
        kind: 'attestation',
        label: 'Agent #1259\'s reputation anchor revoked by our oracle validator',
        txHash: '0xa20cbe45f5d856fbac1ad8dfd701c02070a1e94b9925576f8ba5e2c7618d9bdc',
        onChain: 'arbitrum',
        blockNumber: 525042197,
        date: '2026-11-17',
        note: 'revokeFeedback(1259, 1) from our oracle validator (0xee602A16...) on the ReputationRegistry above: it takes back feedback index 1, value 6 under tag a-identity:reputation:v1:onchain-identity-basis, the 2026-08-28 anchor in the previous entry. The agent is still held by the former operating wallet, so it is a former agent, and A-Identity decided the same day to leave it where it is.',
      },
    ],
    caveats: [
      'Not audited. AgentSpendPolicy has had internal reviews, the latest an Arc Studio AI review on 2026-10-30 with 33 findings and none Critical or High (OLYMPIX_SUBMISSION.md in the repo), plus a Foundry unit, fuzz and invariant suite and a negative-control runner that deletes each guard in turn and requires the suite to go red. The reviewed source then went through an automated Olympix pre-audit scan, whose results came back on 2026-11-02 and are being answered. That is not an audit and we will not call it one.',
      'We deployed nothing here except the vault. The registries were already live, and registering on them is permissionless. A-Identity registered agent #1259 here, deployed the vault and ran the rail; the agent is still held by, and the vault still owned by, 0xd305...ed36, which A-Identity retired on 2026-11-11, so neither is ours any more, and the rail is paused.',
      'This chain is ALREADY served by other x402 facilitators, Coinbase\'s among them. We ran ours here anyway, so that one code path and one receipt standard covered every EVM chain our EIP-3009 rail sold on, until it paused here on 2026-11-11, and no rail of ours sells here now. Its receipts here can still be checked against a well-served baseline, which is more useful to you than being first would have been.',
      'Gasless EIP-3009 relaying on this USDC contract predates us by years and runs constantly. We did not bring gasless USDC to Arbitrum and do not claim to; on-chain an x402 settlement is indistinguishable from any other relayed authorization.',
      'The settlements recorded here are self-funded tests: the buyer wallet was ours, and the receiving address was the account that broadcast them, the operating wallet of the time (0xd305...ed36), which A-Identity retired on 2026-11-11, so it is not ours any more. They are labeled internal and always will be: evidence the rail works, not evidence of demand.',
      'KYA is not anchored on Arbitrum One. This caveat used to say the family has no ValidationRegistry, and that was wrong: read live 2026-10-11, the family\'s ValidationRegistry proxy has code here and returns this chain\'s identity registry. It is not wired, so a KYA result is still verified off-chain and recorded, not anchored.',
      'The vault\'s owner is 0xd305...ed36, the former operating wallet, which A-Identity retired on 2026-11-11, so it is not ours. Until that day it was a server-held key that broadcast the x402 settlements here and received them; that day the rail here paused and the pay-to moved to 0xCB88...1bdf, a wallet a person holds. This contract has no owner transfer, so moving the owner to a wallet a person holds means deploying a new vault. What the 2026-10-01 split fixed is the other half: the agent key 0x8C8D...3349 can no longer act as the owner.',
      'Robinhood Chain is an Arbitrum L2, and being live there is a different statement from being live on Arbitrum One. Both are true today; neither substitutes for the other.',
      'This is an L2 that settles to Ethereum, so "settled" has layers and we name them: we wait the descriptor\'s confirmations, which is the sequencer\'s ordering commitment, and we record the block. That is not Ethereum finality, and these USDC cannot leave for Ethereum until the fraud-proof window passes.',
    ],
  },
  {
    chain: 'base',
    summary:
      'Agent #73232 on Base was registered by A-Identity and is still held by 0xd305...ed36, the former operating wallet that A-Identity retired on 2026-11-11. It is not ours any more and we do not vouch for it: our oracle validator revoked the feedback it had written for it on 2026-11-17 (tx 0x8f75a063), and A-Identity decided that day to leave it where it is. Never pay or fund that address. Until 2026-11-11 paid trust calls settled here in native Circle USDC through the same first-party EIP-3009 facilitator that still serves Robinhood Chain; that day it paused here, because the key that paid its gas was retired and the new gas-only key holds no ETH here yet. Circle Gateway nanopayments still sell here. The canonical ERC-8004 registries were already deployed by their authors; registering was permissionless and cost well under a cent. The operating wallets were funded from Stellar pubnet USDC through a NEAR Intents market-maker swap, recorded below, because a chain claim without its funding trail is a claim with a hole in it.',
    formerAgent: { tokenId: '73232', caip: 'eip155:8453:8004/73232', heldBy: FORMER_OPERATING, tokenUri: AGENT_CARD, note: formerAgentNote('0x8f75a063') },
    contracts: [
      {
        name: 'IdentityRegistry',
        address: '0x8004a169fb4a3325136eb29fa0ceb6d2e539a432',
        note: 'The same canonical address X Layer, Celo, Robinhood Chain and Arbitrum One carry. Deployed by the ERC-8004 authors as an EIP-1967 proxy; verified 2026-08-28 by reading the implementation slot on Base and on Arbitrum One and matching the implementation code byte for byte, because eth_getCode alone is not proof on this chain (Arc\'s testnet-era addresses hold NON-canonical minimal proxies here at the same addresses).',
      },
      { name: 'ReputationRegistry', address: '0x8004BAa17C55a88189AE136b182e5fdA19dE9b63' },
      {
        name: 'USDC (native Circle)',
        address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
        note: 'The settlement token, canonical Circle USDC, so it is also the descriptor\'s contracts.usdc. EIP-3009 confirmed by a read-only authorizationState call, and its EIP-712 domain (version "2", read from version() itself) reproduces the live DOMAIN_SEPARATOR exactly.',
      },
    ],
    artifacts: [
      {
        kind: 'funding',
        label: 'Gas wallet funded from Stellar pubnet USDC via a NEAR Intents swap',
        txHash: 'a945bc92b62adf0c01d900ccffd2d7d024abd3c6551672260a67424239d2e198',
        onChain: 'stellar',
        note: '1.4 USDC left a pubnet burner into the market-maker deposit with a routing memo, and 0.000555 ETH arrived on Base for the operator wallet about 30 seconds later. The market maker\'s Base-side delivery transaction is theirs, not ours, so it is not claimed here.',
      },
      {
        kind: 'funding',
        label: 'Buyer wallet funded with USDC through the same NEAR Intents hop',
        txHash: '90a52cacf353f416c3a35c81a1c9a77d34d1206004d2dfd1a61b1bf471b692c7',
        onChain: 'stellar',
        note: '1.1 Stellar USDC became 1.096 native Base USDC at the buyer address. The buyer holds zero native ETH on purpose, so it cannot broadcast anything itself.',
      },
      {
        kind: 'mint',
        label: 'Agent #73232 minted through the production adapter',
        txHash: '0xb428bf8e79df3c44157c134df1858eb75fe3758b74868445c1dcd07948705bf0',
        onChain: 'base',
        blockNumber: 50540749,
        note: '177816 gas at an effective 0.006 gwei, about 0.0000011 ETH including the L1 data fee (0.00000107 ETH on L2 plus 0.00000000056 on L1, read from the receipt). Verified after the fact: ownerOf(73232) and tokenURI(73232) read back to the values recorded here.',
      },
      {
        kind: 'settlement',
        label: 'First x402 settlement in USDC (verify_agent, 0.006 USDC)',
        txHash: '0xb59ae67ced56426bdc1d85a71adadb35b0db59bcffeb3ff637eba23fe49a1450',
        onChain: 'base',
        blockNumber: 50540810,
        note: '102828 gas at an effective 0.006 gwei, about 0.00000062 ETH including the L1 fee. The buyer signed and paid no gas; we broadcast, and the receipt carries the matching 6000-unit USDC Transfer from the buyer to the receiving address plus the token\'s own AuthorizationUsed event binding it to the signed authorization. This measurement set the disclosed fee\'s basis.',
      },
      {
        kind: 'attestation',
        label: 'Agent #73232\'s reputation anchored on the canonical ReputationRegistry',
        txHash: '0x4f0295d12dcdc356cc7ac12b8317f1ff07289e4584725895f9b482a2223b2aa6',
        onChain: 'base',
        blockNumber: 50544732,
        note: 'giveFeedback from our oracle validator (0xee602A16..., the same identity that attests on Arc and, since 2026-08-28, the day it wrote all three, on Robinhood Chain and Arbitrum One). Score 60 of 1000, tagged onchain-identity-basis: the +60 identity credit with no platform settlement history bound to this agent, committed with the raw score in the feedback hash. Revoked by the same validator on 2026-11-17 (the next entry), so it no longer stands.',
      },
      {
        kind: 'attestation',
        label: 'Agent #73232\'s reputation anchor revoked by our oracle validator',
        txHash: '0x8f75a0630fdf317240209e1aeda7c82af697e0d80a9d9740822d03e7cbae5adc',
        onChain: 'base',
        blockNumber: 58653618,
        date: '2026-11-17',
        note: 'revokeFeedback(73232, 1) from our oracle validator (0xee602A16...) on the canonical ReputationRegistry above: it takes back feedback index 1, value 6 under tag a-identity:reputation:v1:onchain-identity-basis, the 2026-08-28 anchor in the previous entry. The agent is still held by the former operating wallet, so it is a former agent, and A-Identity decided the same day to leave it where it is.',
      },
    ],
    caveats: [
      'We deployed nothing here. The registries were already live and registering on them is permissionless. A-Identity registered agent #73232 here, and the rails here are its own; the agent is still held by 0xd305...ed36, which A-Identity retired on 2026-11-11, so it is not ours any more.',
      'The settlement recorded here is a self-funded test: the buyer wallet was ours, and the receiving address was the account that broadcast it, the operating wallet of the time (0xd305...ed36), which A-Identity retired on 2026-11-11, so it is not ours any more. It is labeled internal and always will be: evidence the rail works, not evidence of demand.',
      'This chain is ALREADY served by other x402 facilitators, Coinbase\'s among them. We ran ours here anyway, so that one code path and one receipt standard covered every EVM chain our EIP-3009 rail sold on, until it paused here on 2026-11-11; since then Circle Gateway nanopayments are the only rail of ours that sells here.',
      'The operating wallets were funded through a NEAR Intents market-maker swap from Stellar pubnet USDC: a custodial hop that took under a minute. The Stellar-side transactions are recorded above; the market maker\'s Base-side delivery transactions are not ours to claim. On 2026-09-16 the operating wallet\'s whole Base USDC balance, 0.012 from sales here plus 1 swept from the buyer, was burned through CCTP to fund Arc Mainnet; both transactions are on the Arc proof page, and as of 2026-10-11 the wallet holds no Base USDC and has received none since.',
      'KYA is not anchored on Base. This caveat used to say the family has no ValidationRegistry, and that was wrong: read live 2026-10-11, the family\'s ValidationRegistry proxy has code here and returns this chain\'s identity registry. It is not wired, so a KYA result is still verified off-chain and recorded, not anchored.',
      'This is an L2 that settles to Ethereum, so "settled" has layers and we name them: we wait the descriptor\'s confirmations, which is the sequencer\'s ordering commitment, and we record the block. That is not Ethereum finality.',
      'A second paid rail exists here in code, through Circle Gateway nanopayments (the buyer signs against GatewayWalletBatched, Gateway credits and batches, we broadcast nothing), for buyers arriving from Circle Agent Marketplace. As of 2026-10-11 it is configured and unproven: Gateway\'s live supported-kinds read for Base still matches the registry, but every Gateway-credited call in the production log so far is on Arc Mainnet and none has been read back on this chain, so no artifact for it appears above. It counts only once one does, and that row will be labeled internal because the first buyer wallet is ours.',
    ],
  },
  {
    chain: 'stellar-testnet',
    summary:
      'The first non-EVM rail here, and the only one where the spending limit is enforced by a contract before the payment exists. A Soroban spend policy holds the money, the agent asks it to pay, and the policy answers with a typed error or a transfer. Paid calls settle in SEP-41 USDC through the Soroban x402 facilitator we run ourselves, and every settlement is confirmed by reading the transfer event, whoever broadcast it.',
    contracts: [
      {
        name: 'AgentSpendPolicy (Soroban)',
        address: 'CAIL6ECRAB5FUURQ54R7OTZPXRRCDO2S353YT6N6UZUWIBDG2ZOEB4UI',
        note: 'Ours, written in Rust for this chain rather than translated from the Solidity original: Soroban has no msg.sender, so the whole authorization surface collapses onto one require_auth line, and the test suite proves it would notice if that line went missing. Immutable by design, with no upgrade entrypoint.',
      },
      {
        name: 'AgentSpendPolicy, passkey-owned (Soroban)',
        address: 'CBGTXWFBYAOZBR6EN3UK4PTLUAY6BRV2C36D3DPOTE5JSOLQXANS6J6U',
        note: 'Ours, and the same wasm as the vault above, byte for byte: instantiated against the code entry already on the ledger rather than uploaded again, which is the difference between about 0.1 XLM and about 12 XLM. What is new is the owner. It is not an account but a CONTRACT, the smart account below, so `owner.require_auth()` dispatches to that contract\'s `__check_auth` and a passkey signature is what satisfies it. A separate vault rather than a migration because the contract has `set_operator` and deliberately no `set_owner`: the owner is permanent, so proving a passkey can own a vault meant deploying one that a passkey owned from its first ledger. Policy 5 USDC a day, 1 USDC a payment, allowlist on. Recorded in soroban/releases/testnet-passkey-owner-2026-09-19.json. A rehearsal: every owner call it has received was signed by a software P-256 key in our own script, so it is not SOW 2 D3 evidence.',
      },
      {
        name: 'OpenZeppelin smart account (third party)',
        address: 'CC5RNXNHKKPAHFP5YEOTZDFOQDQVC6AQKX3EH3W6QKFKGVBAXPVM3RWA',
        note: 'The instance is ours, the code is not. OpenZeppelin\'s Stellar smart account, deployed through the `smart-account-kit` npm package 0.8.0 (stellar/smart-account-kit, formerly kalepail) against account wasm hash 1b5f4534..., with OpenZeppelin\'s testnet WebAuthn verifier CC7EKIHQ... as its one signer\'s verifier. Both of those are third-party testnet deployments read out of the kit\'s deployment manifest, not built or verified by us. The kit says of itself that it is unaudited and that the contracts under it were audited at rc-v0.7.0 with a different scope; we repeat that rather than improve on it.',
      },
      {
        name: 'USDC (Stellar Asset Contract)',
        address: 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA',
        note: 'Circle\'s testnet USDC as a SEP-41 contract. Derived with `stellar contract id asset` and matched against the literal rather than pasted, and read back live: the contract reports USDC with 7 decimals, which is what the registry declares. Seven, not the six every EVM USDC uses.',
      },
    ],
    artifacts: [
      {
        kind: 'bridge',
        label: 'CCTP inbound: 0.2 USDC burned on Arc testnet, minted here through the CctpForwarder in one call',
        txHash: '32a09568d56bb0f0eeda54b6529f8756cc1e7e60e0bc235e914aec0898dd1fa2',
        onChain: 'stellar-testnet',
        blockNumber: 4607724,
        date: '2026-09-10',
        deliverable: 'self-funded',
        note: 'mint_and_forward(message, attestation) on Circle\'s CctpForwarder CA66Q2WF..., 2026-09-10, ledger 4607724. The recipient G... account rode in the hook data of the Arc burn (tx 0x09d6a77e, block 61433933) with the forwarder in both address slots, which is the only way a Stellar account can receive a CCTP mint; Iris attested in seconds and the whole leg took 16 s. Driven by mcp/src/cctp-stellar.ts, not Bridge Kit, which has no Stellar adapter.',
      },
      {
        kind: 'bridge',
        label: 'CCTP outbound: 0.15 USDC burned here for the Arc testnet signer',
        txHash: 'b5766784c5409a877ae28039182824978dd306c147a30d469b7f3fdc204dd458',
        onChain: 'stellar-testnet',
        blockNumber: 4607728,
        date: '2026-09-10',
        deliverable: 'self-funded',
        note: 'deposit_for_burn on Circle\'s TokenMessengerMinter CDNG7HXA..., 2026-09-10, ledger 4607728, after a SAC approve with a 100-ledger expiry (tx ec96149d). Amount passed as 1500000 seven-decimal subunits for a 150000-unit message; the mint landed on Arc as receiveMessage tx 0x072be2ef (block 61434003) 21 s after the burn. The round trip closes the NEAR Intents caveat for test money: USDC now crosses between Stellar and an EVM chain natively.',
      },
      {
        kind: 'deploy',
        label: 'The spend policy wasm, uploaded',
        txHash: '242c4ec6291e31348c0dc6a92ab016aa042ca467eb522abc287d69e6a9e9e644',
        onChain: 'stellar-testnet',
        blockNumber: 4147601,
        date: '2026-08-15',
        deliverable: 'SOW1',
        note: 'The first of the two deploy transactions: an UploadContractWasm host function sourced by the owner account GBLHNAL5..., one ledger before the instance was created. Read off Horizon on 2026-10-02 (the account\'s transaction list and this transaction\'s operation). An earlier version of this ledger called the deploy one transaction and listed only the create below; soroban/releases/testnet-v0.1.0.json still omits this upload.',
      },
      {
        kind: 'deploy',
        label: 'The spend policy, instantiated',
        txHash: '718f050b962b6e645d8cca5cc053d9f1c11a7264d3ddc266f7e36661bd82c68c',
        onChain: 'stellar-testnet',
        blockNumber: 4147602,
        date: '2026-08-15',
        deliverable: 'SOW1',
        note: 'The second deploy transaction: CreateContractV2 against the code entry uploaded one ledger earlier, with the five constructor arguments. The wasm sha256 is 155eb31c1867254eacbf1b7a4755164d15cc6b6f939644705ab6b8df61579239, recorded in soroban/releases/testnet-v0.1.0.json and confirmed by Stellar Expert as the code this contract carries. The binary itself is deliberately not committed: Rust wasm is not bit-reproducible across machines by default, so shipping one would invite a reproducibility claim we cannot honour. Pull it with `stellar contract fetch` and compare.',
      },
      {
        kind: 'settlement',
        label: 'An under-limit payment the policy allowed',
        txHash: '3da7463422c7d122202b009bb27442199ffc3b6da87da12a7112963bf4bcc999',
        onChain: 'stellar-testnet',
        blockNumber: 4147945,
        date: '2026-08-15',
        deliverable: 'SOW1',
        note: 'The first half of the pair the SoW measures. The operator paid 1 USDC inside a 2 USDC per-payment ceiling and a 10 USDC daily cap; the payee went to 1.0000000, the vault from 15 to 14, and spent_today to 1 USDC.',
      },
      {
        kind: 'settlement',
        label: 'An over-limit payment the policy refused, with a typed error',
        txHash: '12df418f21d329f606f412b1aee498714f1178d68fd0db0a97c64f0de6f209d3',
        onChain: 'stellar-testnet',
        blockNumber: 4147972,
        date: '2026-08-15',
        deliverable: 'SOW1',
        note: 'The other half, and the one that took work to produce. On Soroban a refused call normally leaves NO transaction at all, because the contract says no during simulation and nothing is ever submitted. To get a hash a reviewer can open, the policy was tightened while this payment was in flight, so it failed at apply time and the ledger recorded error #5, DailyCapExceeded.',
      },
      {
        kind: 'funding',
        label: '15 USDC into the vault, through the SAC',
        txHash: 'bec1b68be5861fdf7cc71b50ce7c8a5b5cb311326a240ca8e1f6a6af99e2a400',
        onChain: 'stellar-testnet',
        blockNumber: 4147942,
        date: '2026-08-15',
        deliverable: 'SOW1',
        note: 'The vault holds the token in contract storage rather than through a trustline, so it needs none. Both classic accounts do, and that is easy to learn the hard way: paying an account with no USDC trustline fails with op_no_trust, which a buyer reads as our bug.',
      },
      {
        kind: 'settlement',
        label: 'A gasless x402 purchase: the buyer signed, we paid the fee',
        txHash: '6d87799242b9fb36a26ac6f2d2fb11c5e7fb8bdd52bc6cf0471dcc8a8caba09c',
        onChain: 'stellar-testnet',
        blockNumber: 4149194,
        date: '2026-08-15',
        deliverable: 'SOW1',
        note: 'A buyer agent answered a 402 with a signed Soroban authorization entry and got the tool back. Horizon records the fee as charged to our operator account, not to the buyer, which is the gasless claim as a number somebody else can look up.',
      },
      {
        kind: 'owner-action',
        label: 'The owner freezes the vault, and the agent stops',
        txHash: 'fd0fb958923c5e5e70bedae6451cc9a492b250d3cec3750313814b7e4ccdf117',
        onChain: 'stellar-testnet',
        blockNumber: 4259182,
        date: '2026-08-21',
        deliverable: 'SOW1',
        note: 'Signed by the owner account GBLHNAL5..., whose key is ours, in a local CLI keystore: this vault was never meant to show an owner we do not hold. The kill switch, exercised rather than described. With the vault frozen the operator\'s next payment was refused with error #1, Frozen. That refusal has no hash of its own, for the reason every Soroban refusal here has none: the contract answers during simulation and nothing is submitted.',
      },
      {
        kind: 'owner-action',
        label: 'The owner overrides: a payment past the freeze AND past the allowlist',
        txHash: 'f05c2f5be029d7403c6241c85f894160fe83f5866f1993de6ba1c3be7911b3eb',
        onChain: 'stellar-testnet',
        blockNumber: 4259183,
        date: '2026-08-21',
        deliverable: 'SOW1',
        note: 'owner_pay to an account that is NOT on the allowlist while the vault is frozen. It settles, because the human path is meant to work exactly when the agent path does not. It was still CHARGED to the daily cap, which is the Solidity original\'s behaviour ported deliberately. Note the exact claim, because an earlier version of this note overstated it: owner_pay increments the day accumulator, but it is not LIMITED by the cap. `check_owner_pay` in policy.rs runs the amount, arithmetic and balance guards and no cap comparison, so the override bypasses the budget as well as the gates. What it does not bypass is the accounting: the outflow is recorded.',
      },
      {
        kind: 'owner-action',
        label: 'The owner unfreezes, and the agent spends again',
        txHash: 'e92fcd5ff1c02b812419891da8a8c915d1d67e5f6d97d1d4da12f516bb227115',
        onChain: 'stellar-testnet',
        blockNumber: 4259184,
        date: '2026-08-21',
        deliverable: 'SOW1',
        note: 'The other half of a kill switch is that it turns back off. A freeze you cannot lift is a loss, not a control.',
      },
      {
        kind: 'settlement',
        label: 'The same purchase through the on-chain policy',
        txHash: 'fab5c864939da4165c21384afb24d690662c58ec17d46e36f7bc35ddf60b321f',
        onChain: 'stellar-testnet',
        blockNumber: 4149294,
        date: '2026-08-15',
        deliverable: 'SOW1',
        note: 'The agent paid from the vault instead of from a wallet, so the allowlist, the ceiling and the daily cap all ran on chain before the transaction existed. The same call to an unlisted payee was refused by the contract with error #3, PayeeNotAllowed, and produced no transaction at all, which is why that refusal has no hash here. The passkey vault below does have one, for a reason its own note gives.',
      },
      // The 2026-09-19 passkey rehearsal, two runs on one day. Every owner call in both runs
      // was signed by a SOFTWARE P-256 key held by our own script, so these artifacts prove
      // the contract path accepts a WebAuthn signature and nothing about who held the key.
      // They are labeled `rehearsal` and are not SOW 2 D3 evidence; the test that keys on
      // `deliverable` keeps it that way.
      {
        kind: 'deploy',
        label: 'Rehearsal: a passkey smart account, deployed as an owner that is not a key',
        txHash: 'dcd3c4227b0a773bf3d825a8fb0c5d37196b9cb7366377bf8a2c76162d3d914c',
        onChain: 'stellar-testnet',
        blockNumber: 4760408,
        date: '2026-09-19',
        deliverable: 'rehearsal',
        note: 'OpenZeppelin\'s Stellar smart account, deployed through smart-account-kit 0.8.0 with one WebAuthn P-256 signer and no recovery signer. Third-party code, our instance. The "passkey" was a SOFTWARE P-256 key generated inside our own script (mcp/scripts/stellar-passkey-proof.mjs), standing in for a platform authenticator: the same verifier contract and the same WebAuthn signature format, but the private key lived in a process of ours, not on anyone\'s device. Fee paid by our dedicated testnet deployer GDNRET2G... over direct RPC.',
      },
      {
        kind: 'deploy',
        label: 'Rehearsal: a second spend vault, owned by that smart account from its first ledger',
        txHash: 'ccac0b30612a216deea7d84035cac3e3acbb5884c827f60065ed33ff61729fd2',
        onChain: 'stellar-testnet',
        blockNumber: 4760409,
        date: '2026-09-19',
        deliverable: 'rehearsal',
        note: 'The same wasm 155eb31c..., instantiated against the existing code entry with no upload, with the smart account as owner and our usual testnet operator as operator, which also paid the fee. The daily cap is 5 USDC and the per-payment ceiling 1 USDC. The vault above keeps its plain account owner, because there is no `set_owner` to move it.',
      },
      {
        kind: 'owner-action',
        label: 'Rehearsal: set_policy signed by a software P-256 key, and the vault accepts it',
        txHash: '994b5cb92c5dee9ce733109e9b7cecd35625aeb3b3edc35903a22cc93a0dd758',
        onChain: 'stellar-testnet',
        blockNumber: 4760411,
        date: '2026-09-19',
        deliverable: 'rehearsal',
        note: 'set_policy(5 USDC, 1 USDC, allowlist on), delivered through the smart account\'s `execute`. The chain of custody on the ledger: a P-256 signature over the authorization digest, verified by OpenZeppelin\'s WebAuthn verifier in the account\'s `__check_auth`, which satisfies the vault\'s `owner.require_auth()`. The signature came from a software key in our own script and the fee from our deployer GDNRET2G..., so this proves the contract path and does NOT prove that a key outside our systems authorized anything.',
      },
      {
        kind: 'owner-action',
        label: 'Rehearsal: the software key allowlists a payee, which is what a KYA ALLOW writes',
        txHash: 'e371b1b38cb1f31aca91709d7ace18fe974f5673a8eafc00012df442dc15ef47',
        onChain: 'stellar-testnet',
        blockNumber: 4760413,
        date: '2026-09-19',
        deliverable: 'rehearsal',
        note: 'Signed by the same software P-256 key, fee paid by our deployer. The on-chain allowlist is binary and the KYA verdict has three states, so the mapping is stated rather than implied: ALLOW writes set_allowed(payee, true), WARN is a server-side flag that writes nothing on chain, and DENY writes set_allowed(payee, false). WARN never reaches the ledger, and nothing here should be read as if it did.',
      },
      {
        kind: 'funding',
        label: 'Rehearsal: 3 USDC into the passkey vault, through the SAC',
        txHash: 'b84b70de3a087a316bf2267c9bdccb9c191fd9be1ac5b0a741bdbd73aa238faf',
        onChain: 'stellar-testnet',
        blockNumber: 4760414,
        date: '2026-09-19',
        deliverable: 'rehearsal',
        note: 'A plain SEP-41 transfer into contract storage, so this vault needs no trustline either. Sent from the older vault\'s owner account, which is the only role these two deployments share.',
      },
      {
        kind: 'settlement',
        label: 'Rehearsal: the agent pays an allowed payee under a policy the software key set',
        txHash: 'bf375df0b03b7e4a9644676cd4d157df0fe4c4139d870ec2706fcdbe56fb7e4f',
        onChain: 'stellar-testnet',
        blockNumber: 4760415,
        date: '2026-09-19',
        deliverable: 'rehearsal',
        note: '0.5 USDC, inside the 1 USDC ceiling and the 5 USDC daily cap, to the payee the owner allowed. The vault went to 2.5 USDC and spent_today to 0.5. The operator key that paid is ours and can spend only inside these limits.',
      },
      {
        kind: 'owner-action',
        label: 'Rehearsal: the owner allows an untrusted payee, on purpose, to arm the race',
        txHash: 'b7ea4c33b19b487b6ee2aadcd6e5486b9917d08325a0e8444e2ac7c643707c33',
        onChain: 'stellar-testnet',
        blockNumber: 4760419,
        date: '2026-09-19',
        deliverable: 'rehearsal',
        note: 'Signed by the software P-256 key, fee paid by our deployer. The payee here is a fresh account nobody has vouched for. Asked to pay it before this, the vault refused in simulation with error #3 and no transaction was ever created, which is the normal and unlinkable shape of a Soroban refusal. Allowing it is step one of forcing a refusal that a reviewer can open.',
      },
      {
        kind: 'owner-action',
        label: 'Rehearsal: the owner revokes while the agent\'s payment is already signed',
        txHash: '9a3aece13d12279be23864a8131b0cf96d18801bd6eb01e966b74f330d22ca88',
        onChain: 'stellar-testnet',
        blockNumber: 4760420,
        date: '2026-09-19',
        deliverable: 'rehearsal',
        note: 'set_allowed(payee, false), signed by the software P-256 key, which is what a KYA DENY writes. The agent had already simulated, built and signed its payment and was holding it. This is not a contrivance: it is the race a real agent hits when a human, or a KYA verdict, changes the allowlist mid-flight.',
      },
      {
        kind: 'settlement',
        label: 'Rehearsal: the held payment lands and the contract refuses it on chain',
        txHash: '22b33018c807946df066365bde2a72293372bf7768ab96688acb623c290357a0',
        onChain: 'stellar-testnet',
        blockNumber: 4760421,
        date: '2026-09-19',
        deliverable: 'rehearsal',
        note: 'Included in the ledger and refused by the contract: Horizon reports it unsuccessful with the fee charged, and the result carries Error(Contract, #3), PayeeNotAllowed. spent_today stayed at 0.5 USDC and is_allowed read false afterwards, so the revoke cost the agent its fee and nothing else. This is the one refusal on this network with a hash a reviewer can open, and it exists only because the policy was tightened between build and apply.',
      },
      {
        kind: 'deploy',
        label: 'Rehearsal, sponsored: a smart account deployed with its fee paid by OpenZeppelin Channels',
        txHash: '9df1bbb1d29e623bcdce1dc8919f0f8add4941e148e390d789d80a755b795b32',
        onChain: 'stellar-testnet',
        blockNumber: 4764131,
        date: '2026-09-19',
        deliverable: 'rehearsal',
        note: 'The artifacts above were paid by our own testnet deployer over direct RPC, which proved the contract path and not the fee path the public /stellar page uses. This run exercised that fee path, and it was OUR run, not a visitor\'s: our own script drove the smart-account kit, which posted { func, auth } to our relay; the relay decoded the XDR, refused everything outside the three shapes it allows, and forwarded the rest to OpenZeppelin Channels, whose channel account supplied the source and sequence while a Channels account (GCNJB6V5..., read off Horizon as this transaction\'s fee account) paid the fee. The P-256 key was again a software key in our process.',
      },
      {
        kind: 'owner-action',
        label: 'Rehearsal, sponsored: set_policy signed by a software key, fee paid by Channels',
        txHash: 'fb2b59a05f5f5988d5ec0e625212d7af8e6c5067a945c9544e146f5180c5982e',
        onChain: 'stellar-testnet',
        blockNumber: 4764136,
        date: '2026-09-19',
        deliverable: 'rehearsal',
        note: 'set_policy on a second vault (CCV2MMK4WFJJVYITOWAH6Z3OW5RW7MYOYB3WGOZJ54NEL4PIJHV3KA7T), sponsored through the same relay. What this shows is that an owner call can land with the fee paid by a third party and no XLM in the owner\'s hands. What it does not show is a person holding the key: the signer was a software P-256 key in our own run.',
      },
      {
        kind: 'owner-action',
        label: 'Rehearsal, sponsored: the owner overrides a DENY, and the override is itself on chain',
        txHash: '6b083e8340d8585aa800b022bba843c74e03547ee4cf360243029b8a81c0b86a',
        onChain: 'stellar-testnet',
        blockNumber: 4764142,
        date: '2026-09-19',
        deliverable: 'rehearsal',
        note: 'risk_check answered DENY for this payee, correctly: the agent id it was given did not resolve to an on-chain identity, so there was no reputation or tenure to score. That was the rule of that day: since 2026-11-04 such a payee gets WARN, and this record stands as it was answered. The owner allowed it anyway, which the /stellar page offers as its own button; in this run the "owner" pressing it was our own script with a software key. Worth stating plainly because it cuts against the pitch: the guardrail is a bound on the AGENT, not on the owner, and an owner who overrides it leaves an owner-signed transaction behind rather than a silent exception.',
      },
      {
        kind: 'settlement',
        label: 'Rehearsal, sponsored: one payment allowed, one refused',
        txHash: '8590694194da891361734f541042870e1a297f829a0fc701c82b988c34a23410',
        onChain: 'stellar-testnet',
        blockNumber: 4764146,
        date: '2026-09-19',
        deliverable: 'rehearsal',
        note: '0.05 USDC to the allowed payee, paid by our operator, settled. The same call to the payee the owner had revoked at ledger 4764144 answered contract error #3, PayeeNotAllowed, in simulation, so it has no hash of its own. That pairing, a settlement and a typed refusal under a policy an owner call set, is the 90-second demonstration the /stellar page rehearses.',
      },
      {
        kind: 'owner-action',
        label: 'The flagship vault\'s owner withdraws 5 test USDC to our operator',
        txHash: '9536bd1a7fefcb516c9dc67ed71f304a9f9a86362e5401836143cbd09c7ef0b3',
        onChain: 'stellar-testnet',
        blockNumber: 4760510,
        date: '2026-09-19',
        deliverable: 'self-funded',
        note: 'withdraw(GDZXSO4A..., 5 USDC) on CAIL6ECR..., sourced, paid and signed by the owner GBLHNAL5..., a key of ours in a local CLI keystore: test money moved between two of our own accounts. Recorded on 2026-10-03, when a ledger read showed the vault at 8.988 USDC rather than the 13.988 read on 2026-09-16. It is the last owner or operator transaction on this vault, read off Horizon on 2026-10-03.',
      },
      {
        kind: 'deploy',
        label: 'The v0.1.1 vault code, uploaded: the A3-02 fix every SoW 2 vault runs',
        txHash: '09d041ab3c0dbae95b902b0c22be8f6587f43542798701db98a09df948119e02',
        onChain: 'stellar-testnet',
        blockNumber: 4974389,
        date: '2026-10-01',
        deliverable: 'SOW2-D2',
        note: 'UploadContractWasm for sha256 353e4264..., 11605 bytes, the v0.1.1 build in which settle checks the amount before the payee (finding A3-02), sourced by our deployer GDNRET2G.... Uploading code creates no vault: the D2 and D3 vaults are instantiated against this code entry, and the flagship testnet vault stays on v0.1.0 because a vault cannot change its code.',
      },
      {
        kind: 'deploy',
        label: 'Our WebAuthn verifier instance, OpenZeppelin v0.7.2 code',
        txHash: '8c6894a8bc0ee1aa8168a49f1de0c4dbdc7f7bf3e86b731277754b81d8242005',
        onChain: 'stellar-testnet',
        blockNumber: 4974910,
        date: '2026-10-01',
        deliverable: 'SOW2-D3',
        note: 'Instance CABPDJH4... of wasm e63a030d..., which we built from OpenZeppelin/stellar-contracts v0.7.2 (soroban/third-party/openzeppelin-smart-account). It is the verifier every D3 passkey signature passes through. The code is OpenZeppelin\'s and was already on testnet; this instance is ours, with a salt derived from the source commit.',
      },
      {
        kind: 'deploy',
        label: 'Our Ed25519 verifier instance, OpenZeppelin v0.7.2 code',
        txHash: '33642444e71dbda544e61e728019ac728d10a38f9ebfce65ed955bf29fb06a4b',
        onChain: 'stellar-testnet',
        blockNumber: 4974913,
        date: '2026-10-01',
        deliverable: 'SOW2-D3',
        note: 'Instance CCKPFIAA... of wasm 60e8798d..., built the same way. The smart-account kit requires an Ed25519 verifier in its configuration; a D3 passkey wallet has no Ed25519 signer, and the vault deploy refuses an owner account that carries one.',
      },
      {
        kind: 'deploy',
        label: 'The v0.1.1 vault code, its rent extended past the 2026-12-16 testnet reset',
        txHash: '5106db1d74522efa9b5b89d7db9d672ebd204b1ed74a78b4ab45e668e55d21ea',
        onChain: 'stellar-testnet',
        blockNumber: 4981800,
        date: '2026-10-02',
        deliverable: 'SOW2-D2',
        note: 'A newly uploaded code entry gets the network minimum TTL, about seven days, and every SoW 2 vault instantiates against this one, so it was extended to ledger 6281800 by our deployer GDNRET2G... before any vault needed it.',
      },
      {
        kind: 'deploy',
        label: 'The v0.1.2 vault code, uploaded: v0.1.1 rebuilt on soroban-sdk 30.0.0',
        txHash: '9e3185b338bf3264fd908fe9af94bb43c88c19c799e63ea590c0bfbe60a61882',
        onChain: 'stellar-testnet',
        blockNumber: 6184011,
        date: '2026-12-11',
        deliverable: 'self-funded',
        note: 'UploadContractWasm for sha256 6bb24241..., 11414 bytes: the v0.1.1 contract source with no change, built on soroban-sdk 30.0.0 with stellar CLI 30.0.1 on macOS arm64, sourced by our testnet operator GDZXSO4A.... The SDK move takes heapless off 0.8.0, which nine unsoundness advisories name. Uploading code creates no vault: passkey vaults deployed from 2026-12-11 instantiate against it, and every earlier vault keeps the code it was deployed with. Not audited on this build; the audit under audit/ was run on the 27.0.6 build.',
      },
      {
        kind: 'deploy',
        label: 'The v0.1.2 vault code, its rent extended to ledger 8774854',
        txHash: 'c7eaecdff7fef71bc703ca9e7a2cf0e1c1504d7bb39462ba56ea25704fb9493e',
        onChain: 'stellar-testnet',
        blockNumber: 6184026,
        date: '2026-12-11',
        deliverable: 'self-funded',
        note: 'ExtendFootprintTTL on the code entry above, from the network minimum (about seven days, to ledger 6304970) to ledger 8774854, the same ledger the v0.1.1 code entry lives until, so the passkey deploy finds it live for about 150 days. Paid by our testnet operator GDZXSO4A..., 38.8929306 test XLM.',
      },
      {
        kind: 'funding',
        label: 'The D2 owner account, created by Friendbot rather than by any account of ours',
        txHash: 'ebd666aacdbcbee7ebcf1723c4c29b86f4449134b7d0be86495edd213c5ba69d',
        onChain: 'stellar-testnet',
        blockNumber: 5000410,
        date: '2026-10-03',
        deliverable: 'SOW2-D2',
        note: 'GDIZE6XJ... was generated inside Freighter by the user and did not exist on the testnet ledger until the public testnet Friendbot (source GCG75HSV..., not ours) created and funded it with test XLM. That is the account that sources, pays for and signs the D2 owner actions.',
      },
      {
        kind: 'deploy',
        label: 'The D2 vault, deployed from v0.1.1, owner = a key generated inside Freighter',
        txHash: 'c57f0bf6ba1dad27d23a42612cd11a396fc0af08957b2353ff80a36fe64768c0',
        onChain: 'stellar-testnet',
        blockNumber: 5001000,
        date: '2026-10-03',
        deliverable: 'SOW2-D2',
        note: 'Vault CDEU2D4T... instantiated against the v0.1.1 code entry 353e4264... with a recorded salt (soroban/releases/stellar-testnet-v0.1.1-2026-10-03.json), sourced and paid by our deployer GDNRET2G.... Constructor: owner GDIZE6XJ..., operator GAFVKKMD..., daily cap 5 USDC, auto-approve 1 USDC. owner(), operator() and the code hash were read back from the ledger after the deploy. The deployer cannot act on the vault: only the owner can call set_policy, set_frozen and withdraw.',
      },
      {
        kind: 'funding',
        label: 'The D2 vault funded with 1 test USDC',
        txHash: '4c715d7b34d59a2479098ded4f8b542d094de96a12974fcbd80ab3e9014c2221',
        onChain: 'stellar-testnet',
        blockNumber: 5001017,
        date: '2026-10-03',
        deliverable: 'SOW2-D2',
        note: 'A plain SAC transfer from GBLHNAL5... (ours) to the vault; it is not an owner action and it touches no other vault. The vault read its balance back as 1 USDC.',
      },
      {
        kind: 'owner-action',
        label: 'The D2 owner freezes its vault from the panel, signed in Freighter',
        txHash: '60a7dd67cf5c999a74129a7201289402b51373d481e79b1e979273ff4abb4c6e',
        onChain: 'stellar-testnet',
        blockNumber: 5006288,
        date: '2026-10-03',
        deliverable: 'SOW2-D2',
        note: 'set_frozen(true) on CDEU2D4T..., the first owner action on this vault, landed 19:17:07 UTC. GDIZE6XJ... is the transaction source and the fee payer (0.0007196 XLM), its signature is the only one on the envelope, and the authorization entry is a source-account credential: the wallet signature over the whole transaction is the authorization, and nothing our backend holds could produce it. Our backend built and simulated the unsigned call for the signed-in session; Freighter showed the owner account, the network and the call before the user approved it.',
      },
      {
        kind: 'owner-action',
        label: 'The D2 owner withdraws 0.5 test USDC to its own account, signed in Freighter',
        txHash: 'b59f6ed844c511d6e4fce4f8385235da6a009dcc0ca6dcb424891b10f9eb61c4',
        onChain: 'stellar-testnet',
        blockNumber: 5006299,
        date: '2026-10-03',
        deliverable: 'SOW2-D2',
        note: 'withdraw(GDIZE6XJ..., 5000000) on CDEU2D4T..., 0.5 test USDC at seven decimals, landed 19:18:02 UTC while the vault was frozen: the freeze stops the agent, not the owner. Same shape as the freeze: GDIZE6XJ... sources it, pays the fee (0.0014252 XLM) and signs the whole transaction in Freighter, after the panel restated the amount, the destination and the vault on a review screen. Read back afterwards: the vault frozen with 0.5 USDC, the owner account holding 0.5 USDC.',
      },
      // SOW 2 D3: the owner's own device passkey, enrolled in a browser on the production site
      // on 2026-10-04, and the vault it owns. Read back off the ledger before publication:
      // soroban/releases/testnet-passkey-d3-2026-10-04.json.
      {
        kind: 'deploy',
        label: 'The D3 smart account, created from the owner\'s device passkey on the production site',
        txHash: '5af017bda75de876508400dc9e973467608a151d49d402d9cb0df662fac3ff9b',
        onChain: 'stellar-testnet',
        blockNumber: 5019008,
        date: '2026-10-04',
        deliverable: 'SOW2-D3',
        note: 'Smart account CBII2K5R... on the account wasm a12747ff... (our OpenZeppelin v0.7.2 build), created at 12:57:07 UTC when the owner made a passkey on /stellar?network=testnet in a browser. Read back off the ledger: one context rule (Default, no policy, no expiry) holding exactly one signer, External under the WebAuthn verifier CABPDJH4... with the device public key 04560be2...; no Ed25519 and no Delegated signer. The page reported a platform passkey synced in Apple Passwords (backup eligible, backed up, user verified); that report is the browser\'s, not the ledger\'s. The kit posted the deploy to our relay, which forwarded it to OpenZeppelin Channels: a Channels channel account sourced it and the Channels account GCNJB6V5... paid the fee.',
      },
      {
        kind: 'deploy',
        label: 'The D3 vault, deployed from v0.1.1, owner = that smart account',
        txHash: 'fa1080f6787f82bf3ca2b9c41828cd2ee16ee20bb78ee65818cdad5801f82c38',
        onChain: 'stellar-testnet',
        blockNumber: 5019022,
        date: '2026-10-04',
        deliverable: 'SOW2-D3',
        note: 'Vault CCTYM23I... on the v0.1.1 code 353e4264..., deployed at 12:58:17 UTC by POST /api/stellar/passkey/vault/deploy after the route read the smart account\'s code and its one passkey signer off the ledger. Sourced and paid (0.6559942 XLM) by GDZXSO4A..., which is the vault\'s operator and cannot call an owner entrypoint. Constructor: owner CBII2K5R..., daily cap 10 USDC, auto-approve 2 USDC. owner(), operator() and the code hash were read back from the ledger after the deploy.',
      },
      {
        kind: 'funding',
        label: 'The D3 vault seeded with 0.2 test USDC',
        txHash: '62dc830950ba3322019c928fa35a47a509bac886a52c4a316cb31666236bbf10',
        onChain: 'stellar-testnet',
        blockNumber: 5019023,
        date: '2026-10-04',
        deliverable: 'SOW2-D3',
        note: 'A plain SAC transfer of 0.2 test USDC from GDZXSO4A... into CCTYM23I..., made by the same deploy route at 12:58:22 UTC; it is not an owner action. The vault read its balance back as 0.2 USDC.',
      },
      {
        kind: 'owner-action',
        label: 'The D3 owner freezes its vault with the device passkey, from the page',
        txHash: '2d4cb917c415c68b2c9eb14079d6634f9b9f65432c7558a6e5d152231f2d6fe6',
        onChain: 'stellar-testnet',
        blockNumber: 5019748,
        date: '2026-10-04',
        deliverable: 'SOW2-D3',
        note: 'set_frozen(true) on CCTYM23I..., the first owner action on this vault, landed 13:58:47 UTC, called through execute on the smart account CBII2K5R.... Decoded off the ledger (archive soroban/releases/tx-archive/stellar-testnet/2d4cb917c415c68b2c9eb14079d6634f9b9f65432c7558a6e5d152231f2d6fe6.json): the one authorization entry is an address credential for the smart account, signed by a webauthn-secp256r1 signer under the WebAuthn verifier CABPDJH4... with the device public key 04560be2..., on context rule 0; flags UP, UV, BE and BS; the origin is the a-identity.xyz site; the challenge is the authorization digest and the signature re-verifies. A Channels channel account sourced it and the Channels account GCNJB6V5... paid the fee (0.1048712 XLM) through a fee bump; the smart account paid nothing. The owner approved it with Touch ID in a recorded browser session. The chain itself cannot tell a device authenticator from a software key; the recording and the enrolment are what show the device.',
      },
      // The 2026-10-03 rehearsal: the whole D3 owner path, run once on our own OpenZeppelin
      // v0.7.2 build before any person runs it, so the recorded device session is not its
      // first run. Same rule as 2026-09-19: SOFTWARE P-256 keys in our own script
      // (mcp/scripts/stellar-passkey-proof.mjs --backend), so `rehearsal` in the field and in
      // the label, and never D3 evidence. Record: soroban/releases/testnet-passkey-rehearsal-v072-2026-10-03.json.
      {
        kind: 'deploy',
        label: 'Rehearsal, v0.7.2: a smart account on our own OpenZeppelin build, deployed through our relay',
        txHash: 'ac287daf11b3b9bd8219d57582dc92c0dada49bf3474a8f7ecbe00ef57873027',
        onChain: 'stellar-testnet',
        blockNumber: 5001527,
        date: '2026-10-03',
        deliverable: 'rehearsal',
        note: 'Smart account CD5WPJ5O..., the first instance of the account wasm a12747ff... we built from OpenZeppelin v0.7.2, with one WebAuthn signer under our verifier CABPDJH4.... The kit was configured as the /stellar page configures it and posted { func, auth } to our relay, which forwarded it to OpenZeppelin Channels; Channels sourced it and its account GCNJB6V5... paid the fee. The "passkey" was a software P-256 key in our own script, so this proves the path, not a device.',
      },
      {
        kind: 'deploy',
        label: 'Rehearsal, v0.7.2: a v0.1.1 vault owned by that smart account, from the deploy route',
        txHash: 'd5b44ad8c0abdfce90f1a3f3aaf2903dd26b4a26e9be5cd6bf5c458d4e7b0b40',
        onChain: 'stellar-testnet',
        blockNumber: 5001529,
        date: '2026-10-03',
        deliverable: 'rehearsal',
        note: 'Vault CCFQEMTY... on the v0.1.1 code 353e4264..., deployed by POST /api/stellar/passkey/vault/deploy after the route read the smart account\'s code and its one passkey signer off the ledger. Sourced and paid by our operator GDZXSO4A..., which is also its operator; daily cap 10 USDC, ceiling 2 USDC.',
      },
      {
        kind: 'funding',
        label: 'Rehearsal, v0.7.2: 0.2 test USDC seeded by the deploy route',
        txHash: '66433fb8251b2213147dce36c1c49dbba7b64188def7ec4cde3601c5615ded3d',
        onChain: 'stellar-testnet',
        blockNumber: 5001530,
        date: '2026-10-03',
        deliverable: 'rehearsal',
        note: 'A SAC transfer from our operator into the new vault, so the agent has something to pay with. Every unit of it came back to the operator by the end of the run (one agent payment and two withdrawals).',
      },
      {
        kind: 'owner-action',
        label: 'Rehearsal, v0.7.2: set_policy signed by a software key through our verifier',
        txHash: '68971bde0327080686e76bff3a8df01ddef90162de19d255782ebc6fb9d7913f',
        onChain: 'stellar-testnet',
        blockNumber: 5001532,
        date: '2026-10-03',
        deliverable: 'rehearsal',
        note: 'set_policy(10 USDC, 2 USDC, allowlist on) through the account\'s execute, relayed and fee-bumped by Channels. Decoded off the ledger: a webauthn-secp256r1 signer under CABPDJH4..., bound to context rule 0, its challenge the entry\'s auth digest and its signature re-verifying. A software key signed it.',
      },
      {
        kind: 'owner-action',
        label: 'Rehearsal, v0.7.2: set_allowed for the payee, signed by the software key',
        txHash: '5d78975e422627055438e06477c3476054b9fd35973e2de7d2beb890ccbd1bd7',
        onChain: 'stellar-testnet',
        blockNumber: 5001535,
        date: '2026-10-03',
        deliverable: 'rehearsal',
        note: 'The payee was our operator account, which holds a USDC trustline, so the run needed no second funded account. Relayed and fee-bumped by Channels.',
      },
      {
        kind: 'settlement',
        label: 'Rehearsal, v0.7.2: the agent pays the allowed payee, through the agent-pay route',
        txHash: '40753e65ed63e31c2583a06e628cda91bd11513b3fa72975c38b2ba3267f55fb',
        onChain: 'stellar-testnet',
        blockNumber: 5001538,
        date: '2026-10-03',
        deliverable: 'rehearsal',
        note: '0.1 USDC by POST /api/stellar/passkey/agent-pay, signed and paid by our operator inside the policy. The same call to a payee nobody allowed was refused with PayeeNotAllowed (#3) in simulation, so that refusal has no hash.',
      },
      {
        kind: 'owner-action',
        label: 'Rehearsal, v0.7.2: the software key freezes the vault, and the agent stops',
        txHash: '6176ed231dc5f3442eba125ba8143bb27fc3057fd81849c61b0899297b0057e3',
        onChain: 'stellar-testnet',
        blockNumber: 5001540,
        date: '2026-10-03',
        deliverable: 'rehearsal',
        note: 'set_frozen(true), the button the D3 recording will press. With the vault frozen, agent-pay was refused with Frozen (#1) in simulation, so that refusal has no hash. Relayed and fee-bumped by Channels; signed by a software key.',
      },
      {
        kind: 'owner-action',
        label: 'Rehearsal, v0.7.2: the software key unfreezes the vault',
        txHash: 'ac4a2f8f0fc4c198924cf2caf2c08d4818408ce5a7bb525f0a0422228eda8019',
        onChain: 'stellar-testnet',
        blockNumber: 5001543,
        date: '2026-10-03',
        deliverable: 'rehearsal',
        note: 'set_frozen(false), read back as not frozen right after.',
      },
      {
        kind: 'owner-action',
        label: 'Rehearsal, v0.7.2: withdraw to a G account, its trustline checked first',
        txHash: 'd946a1ff310281e2e79ba8017af4b2ee5c5f9cc744ce5e8f4994015126bc4a2c',
        onChain: 'stellar-testnet',
        blockNumber: 5001545,
        date: '2026-10-03',
        deliverable: 'rehearsal',
        note: 'withdraw(GDZXSO4A..., 0.05 USDC), after Horizon confirmed the destination holds an authorized USDC trustline; the destination\'s balance rose by exactly 0.05. Signed by the software key under rule 0, relayed and fee-bumped by Channels.',
      },
      {
        kind: 'owner-action',
        label: 'Rehearsal, v0.7.2: a second passkey added as its own context rule, never rule 0',
        txHash: 'b57f931d874bb4d53ed8ec1d8e52bd53cfb2e7f1e1ede026989c0467d0cc85aa',
        onChain: 'stellar-testnet',
        blockNumber: 5001548,
        date: '2026-10-03',
        deliverable: 'rehearsal',
        note: 'add_context_rule on the smart account itself: a Default rule, id 1, holding one new WebAuthn signer under CABPDJH4... and no policy, approved by the first passkey, the way the page\'s "Add another device" builds it. Read back afterwards: rule 0 still holds the first passkey alone and rule 1 the second alone, so either can act. An action on the account, not on the vault; both keys were software keys.',
      },
      {
        kind: 'owner-action',
        label: 'Rehearsal, v0.7.2: signed in with the second passkey alone, it withdraws the rest',
        txHash: '741ad16c32d84dfe226eb25a4c0571665ac8c815fbe0bb8de77fb6b38c1bae16',
        onChain: 'stellar-testnet',
        blockNumber: 5001551,
        date: '2026-10-03',
        deliverable: 'rehearsal',
        note: 'After signing out and back in with the second credential, withdraw(GDZXSO4A..., 0.05 USDC) emptied the vault. Decoded off the ledger: the webauthn-secp256r1 signature is bound to context rule 1, so the second device authorized it on its own. What the recovery page promises for a second device, shown on the contract path with software keys; a device enrolment is still to be shown.',
      },
    ],
    // Every address below is copied from soroban/releases/testnet-v0.1.0.json or
    // testnet-passkey-owner-2026-09-19.json, and each publishedAt is the day that receipt
    // was cut. The smart-account kit's public deployer, which the 2026-09-19 sponsored run
    // also touched, is deliberately absent, because no receipt of ours records its full
    // address yet.
    accounts: [
      {
        role: 'Operator of the flagship testnet vault CAIL6ECR..., the x402 testnet fee payer, and since 2026-10-03 the hosted backend\'s testnet signer',
        address: 'GDZXSO4AOKPSHMQZMBNEEBQNYOIF7TWDPD7K2U5VAPKFN3QIAIELTAN6',
        network: 'stellar-testnet',
        custody: 'ours: backend environment key',
        usedFor:
          'pay() inside the vault policy (it can never call an owner entrypoint), broadcasting and paying the fee for every testnet x402 settlement, and the operator of the 2026-09-19 rehearsal vaults and of the 2026-10-03 rehearsal vaults CCFQEMTY... and CDE5P5QX..., which it deployed and seeded. Since 2026-10-03 it is also the testnet signer of the hosted backend, set on Render by the maintainer: it deploys, seeds and operates every vault /stellar?network=testnet creates, the SoW 2 D3 vault CCTYM23I... among them, which it deployed and seeded on 2026-10-04, and it can never sign that vault\'s owner calls, which only the owner\'s passkey can. One key in several roles on testnet, which mcp/scripts/stellar-key-roles.mjs reports as a warning.',
        publishedAt: '2026-08-15',
      },
      {
        role: 'Owner of the flagship testnet vault CAIL6ECR...',
        address: 'GBLHNAL57WLA5GKTIGPBHCJTQDNEZFX2CVH53EDUOGWIERNKECRENHQ5',
        network: 'stellar-testnet',
        custody: 'ours: local CLI keystore',
        usedFor:
          'The vault\'s deploy (upload and create), its funding, and every owner action on it: set_policy, set_allowed, set_frozen, owner_pay and, on 2026-09-19, a withdraw of 5 test USDC to our operator GDZXSO4A.... Permanent, because the contract has no set_owner. It also funded the 2026-09-19 rehearsal vault and, on 2026-10-03, the SoW 2 D2 vault CDEU2D4T... with 1 test USDC: a token transfer, not an owner action on either.',
        publishedAt: '2026-08-15',
      },
      {
        role: 'Deployer and fee payer of the 2026-09-19 passkey rehearsal',
        address: 'GDNRET2G5WNC25QQ43ODLGAZ42X74DQDGRHWHSLKC6FCVF7C6JYLHAJA',
        network: 'stellar-testnet',
        custody: 'ours: local CLI keystore',
        usedFor:
          'Paid the fee for the rehearsal smart account deploy and for every software-key owner call in the first 2026-09-19 run, over direct RPC. On 2026-10-01 it uploaded the v0.1.1 vault code and deployed our own OpenZeppelin verifier instances; on 2026-10-02 it extended the v0.1.1 code entry, and on 2026-10-03 it deployed the SoW 2 D2 vault CDEU2D4T.... It holds no vault role and cannot authorize an owner call; it only sources and pays for transactions.',
        publishedAt: '2026-09-19',
      },
      {
        role: 'OpenZeppelin Channels fee-bump account in the 2026-09-19 sponsored rehearsal',
        address: 'GCNJB6V5YIODDSSCWXZ2VOKMRPRVZ2V723RRQS6STXE6NWTGVOJY35CN',
        network: 'stellar-testnet',
        custody: 'third party: OpenZeppelin Channels',
        usedFor:
          'Fee-bumped the four owner-side transactions of the sponsored rehearsal run (ledgers 4764131, 4764136, 4764142 and 4764144), relayed through our endpoint with our API key, and the eight owner-side transactions of the 2026-10-03 rehearsal on our v0.7.2 build (ledgers 5001527 to 5001551). On 2026-10-04 it fee-bumped the deploy of the SoW 2 D3 smart account CBII2K5R... (ledger 5019008), the owner\'s own passkey enrolment relayed through our endpoint. We do not hold its key. Read off Horizon as the fee_account of those transactions and recorded in soroban/releases/testnet-passkey-owner-2026-09-19.json, testnet-passkey-rehearsal-v072-2026-10-03.json and testnet-passkey-d3-2026-10-04.json.',
        publishedAt: '2026-10-02',
      },
      {
        role: 'Owner of the SoW 2 D2 vault CDEU2D4T...',
        address: 'GDIZE6XJ36EDO4G2G674DCHMNRQLHOQN3JH7EZDBIQENOJABPSYL44EQ',
        network: 'stellar-testnet',
        custody: 'owner: generated inside a browser wallet, secret never on our systems',
        usedFor:
          'set_policy, set_frozen and withdraw on the D2 vault, each in a transaction this account sources, pays for and signs whole in Freighter. The key was generated inside Freighter by the user; the public Friendbot created its testnet account, and the account added its testnet USDC trustline itself in Freighter on 2026-10-03 (tx 870cf65d...). Published here on the day the vault was deployed and before its first owner action, the freeze 60a7dd67... later that day, followed by the withdraw b59f6ed8....',
        publishedAt: '2026-10-03',
      },
      {
        role: 'Operator (agent key) of the SoW 2 D2 vault CDEU2D4T...',
        address: 'GAFVKKMDZKMV7GTODASFCS222QEUGKTFXOH5XXGIJN2ZCYVRZCKQCWZ2',
        network: 'stellar-testnet',
        custody: 'ours: local CLI keystore',
        usedFor:
          'pay() inside the D2 vault policy and nothing else: it can never call an owner entrypoint. The public Friendbot created the account on 2026-10-03 (tx 02290d96..., test XLM only) so its explorer page resolves; it has never called pay() and is not used during the SoW 2 sprint.',
        publishedAt: '2026-10-03',
      },
      {
        role: 'Owner of the SoW 2 D3 vault CCTYM23I...: an OpenZeppelin smart account behind a device passkey',
        address: 'CBII2K5RHXA7QTBXXUG6O3EMR25NOVOL73KMVGWKWGH7PHO7QXDTHMUD',
        network: 'stellar-testnet',
        custody: 'owner: passkey smart account',
        usedFor:
          'set_policy, set_frozen and withdraw on the D3 vault, each authorized only by a WebAuthn signature from the passkey the owner created on 2026-10-04 in a browser on the production site: the account\'s one signer, on rule 0, under the WebAuthn verifier CABPDJH4.... It holds no XLM and pays no fee; a relayer or the vault operator pays, and the page names which. Published here on the day the vault was deployed and before its first owner action, the freeze 2d4cb917... later that day. Read on 2026-10-11 at testnet ledger 5143315: still one context rule holding one signer, so the second device the owner tried to add on 2026-10-04 never reached the ledger. At ledger 5143331 the account\'s own instance entry had outlived its rent and was archived (the vault\'s is not): a simulated read marks it for restoration, which the ledger performs inside the next transaction that touches it, at that transaction\'s fee payer\'s cost.',
        publishedAt: '2026-10-04',
      },
    ],
    caveats: [
      'Test money. This is the rehearsal rail: every number on this network is test USDC and none of it is worth anything. It used to add that nothing of value had moved on Stellar mainnet, which stopped being true on 2026-08-24 when the same vault was deployed to pubnet and a real USDC budget was spent through it. That network has its own section on this page, with its own caveats.',
      'No identity. ERC-8004 is EVM-only and no Soroban identity registry exists to point at, so a Stellar agent\'s passport is bridged from an EVM chain rather than anchored here. KYA cannot be verified on this chain.',
      'Not audited. The contract has been reviewed with the free tooling we could actually run, named, with output committed, plus an adversarial review that found and fixed real defects. That is not an audit and we will not call it one.',
      'No vault here has a second owner. The flagship vault and the SoW 2 D2 vault are each owned by a single key, not a multisig; the two 2026-09-19 rehearsal vaults (CBGTXWFB... and CCV2MMK4...) and the SoW 2 D3 vault are each owned by a smart account with a single WebAuthn signer and no recovery signer, which moves the failure from a lost key to a lost passkey without reducing it. Only the two 2026-10-03 rehearsal accounts, run with software keys, carry a second signer, each on its own rule. The D3 owner tried to add a second device on 2026-10-04 and it did not reach the ledger: read on 2026-10-11, its account still holds one context rule with one signer. In every case the owner is permanent, because the contract has `set_operator` and deliberately no `set_owner`, so losing it makes the balance unrecoverable. That is a deliberate trade against a capped balance, written up in soroban/README.md rather than discovered, and on the passkey side the mitigation that was NOT applied is adding a recovery signer to the smart account.',
      'The 2026-09-19 passkey runs are a rehearsal, not SOW 2 D3 evidence. Both runs were driven by our own script, and the P-256 key that signed every owner call in them was generated in that process rather than held by a platform authenticator on anyone\'s device: same verifier, same signature format, custody ours. No passkey-owned vault exists on pubnet. Two fee payers appear above and they are separate claims: the first run was paid by our dedicated testnet deployer GDNRET2G... over direct RPC; in the second, the four owner-side transactions at ledgers 4764131 to 4764144 were sourced by OpenZeppelin Channels channel accounts and fee-bumped by the Channels account GCNJB6V5... through our own relay, while the vault deploy at 4764133 and the agent payment at 4764146 were sourced and paid by our operator. Full record and caveats in soroban/releases/testnet-passkey-owner-2026-09-19.json.',
      'Until 2026-10-03 every owner action on this network was signed by a key we hold: the flagship vault\'s owner GBLHNAL5... is ours, in a local CLI keystore, and the passkey vaults\' owner calls, the 2026-10-03 rehearsal on our v0.7.2 build included, came from software keys in our script. Owner actions signed inside a wallet or on a device we do not control are what SOW 2 D2 and D3 added, and three are recorded above: the D2 owner\'s freeze and withdraw, signed in Freighter on 2026-10-03, and the D3 owner\'s freeze, signed with a device passkey on 2026-10-04. Read on 2026-10-11 at testnet ledger 5143290, neither vault\'s state has changed since: both are still frozen, holding 0.5 and 0.2 test USDC.',
      'On the `settled` scheme, where an agent pays from the vault and hands us the hash, the binding is the transaction rather than an authorization nonce. We can prove the payment happened and was not redeemed here before. We cannot prove it was made for that particular purchase rather than another of the same price, and we cannot prove the party presenting the hash is the party that made the payment: a landed transaction is public, so whoever presents it first is served. The scheme is restricted to contract payers for this reason, since an account can sign an authorization entry and get the stronger binding for free.',
      'One payment is one sale, and that took a fix. The two schemes keyed their replay guards in disjoint namespaces, so a purchase we had already broadcast, served and been paid for could be re-presented as a hash and sell the tool a second time. Found by an adversarial review, reproduced live against e1b0097a, and closed by burning both keys on every settlement plus refusing account payers on the hash path.',
      'A refused payment usually has no transaction to link. That is Soroban, not evasion: the contract answers during simulation and nothing is submitted, so most of our proofs of refusal are typed error codes rather than hashes.',
    ],
  },
  {
    chain: 'stellar',
    summary:
      'The same Soroban spend policy as the testnet rail, deployed to Stellar mainnet and funded with real USDC. An agent spent exactly its daily budget and not one unit more: four payments settled inside the policy, the fifth was refused with the contract\'s own DailyCapExceeded, and the human override paid through a freeze that had already stopped the agent. Small money on purpose, and the cap is the reason. Since 2026-08-27 the Soroban x402 rail also SELLS here: the first mainnet sale settled through our own facilitator, the buyer signing an authorization entry and paying no fee, and the sale counted only once we read the SEP-41 transfer event bound to its nonce.',
    contracts: [
      {
        name: 'AgentSpendPolicy (Soroban, pubnet)',
        address: 'CB5LYXFKKTKDDSCM6JO6C4GNRQUFBGSLYDET6Q56JNFJQSMBKH6KWSYP',
        note: 'Ours. The wasm hash is 155eb31c1867254eacbf1b7a4755164d15cc6b6f939644705ab6b8df61579239, byte for byte the hash the testnet vault carries, so mainnet runs the code that has been under test since 2026-08-15 rather than a rebuild of it. No upgrade entrypoint and no initialize: the constructor ran atomically at deploy and its arguments are permanent. Policy: 1 USDC per UTC day, 0.25 USDC per payment.',
      },
      {
        name: 'USDC (Stellar Asset Contract, pubnet)',
        address: 'CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75',
        note: 'Circle\'s mainnet USDC as a SEP-41 contract. The issuer was checked before the derivation, which is the step that matters here: Horizon lists dozens of assets called USDC because anyone may issue one, and this issuer\'s home_domain is circle.com. The SAC id was then derived from that asset plus the pubnet passphrase rather than pasted, and read back live for symbol, decimals and name.',
      },
    ],
    artifacts: [
      {
        kind: 'funding',
        label: 'The payee opens a USDC trustline',
        txHash: 'f10c27d98a07c386c975bfeb3168947acab5e13e63536bc14093eb700a97c662',
        onChain: 'stellar',
        blockNumber: 64103407,
        date: '2026-08-24',
        deliverable: 'self-funded',
        note: 'A Stellar prerequisite with no EVM analogue, and one that is easy to learn the hard way: paying an account that holds no USDC trustline fails with op_no_trust, which a buyer reads as our bug rather than as their missing setup. The vault itself needs none, because it holds the token in contract storage rather than through a trustline.',
      },
      {
        kind: 'deploy',
        label: 'The spend policy, uploaded to mainnet',
        txHash: '4230a328bf063cc005e8fea00c45a9d38af57968b8ee166cbb5a11fb92b51fba',
        onChain: 'stellar',
        blockNumber: 64103416,
        date: '2026-08-24',
        deliverable: 'self-funded',
        note: 'The code entry alone cost 12.2319214 XLM, which is almost the whole bill for this deploy: a Soroban wasm entry pays rent for its size and this one is 11,625 bytes. The binary is deliberately not committed, because Rust wasm is not bit-reproducible across machines by default. Pull it with `stellar contract fetch` and sha256 it against the hash above.',
      },
      {
        kind: 'deploy',
        label: 'Instantiated with a policy that can never be changed',
        txHash: '847dc7e99e73f6c0062e5aed29599f41226998053fe7b6c35e48e9cf64a6ee2d',
        onChain: 'stellar',
        blockNumber: 64103418,
        date: '2026-08-24',
        deliverable: 'self-funded',
        note: 'Instantiating on top of the uploaded hash cost 0.0992122 XLM. The constructor read decimals() off the token itself, which is how the deploy proves the address really implements SEP-41; it read 7, not the 6 every EVM USDC uses.',
      },
      {
        kind: 'funding',
        label: '1 USDC bought on Stellar\'s own order book',
        txHash: 'b3ad997d83f578edf7583ef8c59dc5ec5db4091955b603e77aca1b939f5e9b41',
        onChain: 'stellar',
        blockNumber: 64103437,
        date: '2026-08-24',
        deliverable: 'self-funded',
        note: 'A strict-receive path payment, XLM in and exactly 1.0000000 USDC out at 0.1949500 USDC per XLM. No bridge and no exchange. It is also where the USD figures in this repo come from: a price read off the same ledger the rail settles on, rather than from an API we cannot show you.',
      },
      {
        kind: 'funding',
        label: '1 USDC moved into the vault',
        txHash: 'e558baf97bb8dde87cc585245df430e72667e21bd2cb78fee62418cd04692344',
        onChain: 'stellar',
        blockNumber: 64103469,
        date: '2026-08-24',
        deliverable: 'self-funded',
        note: 'Submitted twice, and the reason is worth recording rather than hiding. The first attempt returned a submission timeout, which is not a failure: a Stellar transaction stays valid for its whole timeout window. Horizon was checked first and showed the hash absent with no fee charged, so the retry was a resubmission of the same envelope and not a second payment. It landed under the same hash.',
      },
      {
        kind: 'settlement',
        label: 'An under-limit agent payment, in real USDC',
        txHash: 'c4a884c306ee0cd76b7fb4fa245176618897687ad7fee724e2d43b72d20f3733',
        onChain: 'stellar',
        blockNumber: 64103478,
        date: '2026-08-24',
        deliverable: 'self-funded',
        note: 'The operator paid 0.20 USDC, inside both the 0.25 ceiling and the 1 USDC cap. Two events fired: the SAC transfer out of the vault, and the vault\'s own Paid event carrying by_owner:false, which is what marks this as the agent path rather than the human one.',
      },
      {
        kind: 'settlement',
        label: 'Three payments at exactly the ceiling, walking the cap to its edge',
        txHash: 'd2386d419a2d546627b4b7247bb152e70b314e5f84a9d76a60f752cc81f95c80',
        onChain: 'stellar',
        blockNumber: 64103495,
        date: '2026-08-24',
        deliverable: 'self-funded',
        note: '0.25 USDC, the largest single payment the policy auto-approves. Two more followed at ledgers 64103499 (f514ac178bd4aba60d53cc3980f5517bb1bd93d53d7f69d227a798632251aefb) and 64103501 (ebf3cb627c18ec226be9e2790054c4de43d0da2b524f27fb499ab0af6a477d80), taking spent_today to 0.95 of a 1 USDC cap. The cap is cumulative across payments, which is what made the next one refusable.',
      },
      {
        kind: 'settlement',
        label: 'A fifth agent payment, 0.01 USDC, just before the freeze',
        txHash: 'db886f90d2edf82f9e885a6147589732175f18cdb0dfe41be5afc35fa3740291',
        onChain: 'stellar',
        blockNumber: 64103518,
        date: '2026-08-24',
        deliverable: 'self-funded',
        note: 'pay(owner, 100000) by the operator, taking spent_today from 0.95 to 0.96 USDC. Missing from the first version of the release record and found on 2026-09-15 by reconciling the operator account on Horizon: without it the 1 USDC that went in and the payments recorded coming out did not add up to the zero balance and the full cap the record ends on. The same amount was then refused with Frozen once the freeze was on.',
      },
      {
        kind: 'owner-action',
        label: 'The kill switch, thrown on mainnet',
        txHash: 'c003e3fed6d39d820da51ea281b6d17fc910961bee88163ef8fb6fa084e059cf',
        onChain: 'stellar',
        blockNumber: 64103526,
        date: '2026-08-24',
        deliverable: 'self-funded',
        note: 'set_frozen(true), event FrozenSet. With the vault frozen the operator\'s next payment was refused with error 1, Frozen, and that refusal has no hash of its own for the reason every Soroban refusal here has none. Lifted again at ledger 64103532 by 8bccb734a624cb6165cdd74da5c2d196c3b67dd8a0ed92e3435df1ffd2ae9f9a, because the other half of a kill switch is that it turns back off: a freeze you cannot lift is a loss rather than a control.',
      },
      {
        kind: 'owner-action',
        label: 'The owner overrides a freeze and pays anyway',
        txHash: '58c118ee659b65875efe5e916f7bb332bc896b62537fa8dd030e2c225defa1cf',
        onChain: 'stellar',
        blockNumber: 64103531,
        date: '2026-08-24',
        deliverable: 'self-funded',
        note: 'owner_pay while the vault was frozen. It settles, because the human path is meant to work exactly when the agent path does not, and its Paid event carries by_owner:true. It was still CHARGED to the daily cap, but note what that does and does not mean: owner_pay increments the day accumulator and is NOT limited by it. `check_owner_pay` in policy.rs has no cap comparison. The override bypasses the budget as well as the gates; what it does not bypass is the accounting. An earlier version of this note said the budget still bound it, which was wrong. The freeze went on at ledger 64103526 (c003e3fed6d39d820da51ea281b6d17fc910961bee88163ef8fb6fa084e059cf) and came off at 64103532 (8bccb734a624cb6165cdd74da5c2d196c3b67dd8a0ed92e3435df1ffd2ae9f9a), because a freeze you cannot lift is a loss rather than a control.',
      },
      {
        kind: 'funding',
        label: 'A buyer wallet funded with 0.05 USDC for the first x402 sale',
        txHash: '2f47f4fe2f003e8cf65f13d9c8ce62eb2c56319bda2812d93564f5c083d3a12e',
        onChain: 'stellar',
        blockNumber: 64155317,
        date: '2026-08-27',
        deliverable: 'self-funded',
        note: 'The owner account (now 2-of-3 multisig, so the payment carries two signatures) moved 0.05 USDC to a burner that already held a USDC trustline. The buyer needs USDC and a trustline and nothing else: it signs authorization entries and never pays a network fee.',
      },
      {
        kind: 'settlement',
        label: 'First x402 sale on Stellar mainnet (verify_agent, 0.001 USDC)',
        txHash: 'f213371c1241968ee78170923d8c5a3bd9b32950e73bb9c563d800ab2c70ec9e',
        onChain: 'stellar',
        blockNumber: 64155370,
        date: '2026-08-27',
        deliverable: 'self-funded',
        note: 'The buyer signed a Soroban authorization entry for transfer on the USDC SAC and paid nothing; we assembled, BID 34035 stroops and were CHARGED 23479 (Horizon fee_charged, read 2026-09-15), and the sale counted only once the SEP-41 transfer event bound to the authorization\'s nonce was read back. The two fee numbers are not the same claim and an earlier version of this note reported the bid as what we paid: Stellar runs a fee auction and charges the clearing fee, so the envelope fee is a ceiling we offer and the charge is what the ledger took. Recorded honestly: the first two attempts never landed, because the transaction bid the 100-stroop minimum inclusion fee that testnet always accepts while pubnet\'s auction was clearing at 200 across every percentile. The fix bids the fee market\'s own p90 with headroom, and this settlement is the measurement.',
      },
      {
        kind: 'funding',
        label: 'The pubnet vault refilled after a read found it empty',
        txHash: 'c91aaa824b84ee33a8b328514fcb415554626d824e443a2c338e318c99e4042c',
        onChain: 'stellar',
        blockNumber: 64458213,
        date: '2026-09-16',
        deliverable: 'self-funded',
        note: '0.04 USDC transferred into the vault through the USDC SAC on 2026-09-16 by mcp/scripts/stellar-vault-fund.mjs. A third-party review read the contract that day and found balance 0: the dust it was funded with had been spent by the payments recorded above, so "holds real USDC" had stopped being true without anything failing. Read back from the contract after the transfer: balance 0.04, daily_cap 1 USDC, auto_approve_max 0.25 USDC, the policy unchanged since construction.',
      },
    ],
    // The three accounts public/.well-known/stellar.toml publishes, with the addresses copied
    // from soroban/releases/pubnet-v0.1.0.json (owner, operator) and stellar.toml (fee payer).
    accounts: [
      {
        role: 'Owner of the pubnet vault CB5LYXFK..., a 2-of-3 multisig since 2026-08-25',
        address: 'GARC7OFBBQCZJ5N3LCI7HTTYJ2MMPDAFDNGIHSQMZ7EPJ5EAWQJ5R6I5',
        network: 'stellar',
        custody: 'ours: local CLI keystore',
        usedFor:
          'The vault\'s deploy, its funding, and every owner action on it (set_frozen, owner_pay). Permanent, because the contract has no set_owner. Its three signers are listed in soroban/releases/pubnet-v0.1.0.json and are all held in one keystore, which SECURITY.md states as an open weakness.',
        publishedAt: '2026-08-24',
      },
      {
        role: 'Operator of the pubnet vault CB5LYXFK...',
        address: 'GDLAJM25YQRTIZOVZPVEM2GJ6L2I4OTZGY3HAWX3HGMPV7SM3QZONO4S',
        network: 'stellar',
        custody: 'ours: local CLI keystore',
        usedFor:
          'pay() inside the policy, 1 USDC per UTC day and 0.25 per payment, and nothing else. It also broadcast the first two pubnet x402 sales, on 2026-08-27 and 2026-08-28, before the fee payer below was split off.',
        publishedAt: '2026-08-24',
      },
      {
        role: 'x402 pubnet fee payer',
        address: 'GAFVDEN6BC52WWPRPINOVENMXW3FU4LCSVVVA5C67RLPG4GAK6BE4SXY',
        network: 'stellar',
        custody: 'ours: backend environment key',
        usedFor:
          'Assembling, broadcasting and paying the network fee for pubnet x402 settlements since 2026-09-15. XLM only: no USDC, no trustline and no role on any vault.',
        publishedAt: '2026-09-15',
      },
    ],
    caveats: [
      'Real money, but small money. The cap is 1 USDC per UTC day and the vault was funded with 1 USDC, then refilled with 0.04 USDC on 2026-09-16, which is all it holds: read at pubnet ledger 64890848 on 2026-10-11, balance 0.04 USDC, not frozen, nothing spent since the refill. Nothing here shows behaviour at a size anyone would mind losing, and that is the deliberate trade for an unaudited contract holding value.',
      'The two refusals have no transaction to link, and that is Soroban rather than evasion. A payment the contract refuses fails in SIMULATION, so nothing is submitted and no hash exists. The 0.50 USDC attempt returned AboveAutoApprove (error 4) and the over-cap attempt returned DailyCapExceeded (error 5). Anyone can reproduce both against the live contract in seconds, and it costs nothing precisely because they are refused.',
      'The over-cap refusal is worth reading closely. The vault held only 0.05 USDC at that moment, so an InsufficientBalance refusal was also available, and the contract returned DailyCapExceeded instead because the cap gate fires before the balance gate. The ORDER is the product: the agent is told its budget is spent, not that the account is short, and those call for different human responses.',
      'Not audited. Free tooling we can re-run, an adversarial review that found and fixed real defects, and a negative-control runner that deletes each guard in turn and requires the suite to go red. That is not an audit and we will not call it one.',
      'The operator is a single burner key in a local CLI keystore, not an HSM. The owner account has since been raised to 2-of-3 multisig (thresholds 2/2/2, read live 2026-08-28 and again 2026-10-11: three signers of weight 1), which an earlier version of this caveat predated; losing two of its three keys still makes the balance unrecoverable, which is the trade a capped vault is meant to make survivable.',
      'Payer and payee are both ours: the owner account funded the vault and received every payment, including the first x402 sale. Evidence the rail works, not evidence of demand.',
      'Three x402 sales have settled on pubnet, and every one is internal: 0.001 USDC each, from our own buyer burner GAHWB3OF... to the owner account GARC7OFB.... The one recorded here was settled from an operator machine on 2026-08-27. The production deployment settled the other two, on 2026-08-28 (546bfa8d..., ledger 64155975) and 2026-09-15 (43a97d67..., ledger 64432240), and the live settlement log on this page lists them; it sells on pubnet with its own fee payer, GAFVDEN6..., since 2026-09-15. Read off Horizon on 2026-10-11, no payment has reached the owner account since 2026-09-15.',
      'No identity. ERC-8004 is EVM-only and no Soroban identity registry exists to point at, so a Stellar agent\'s passport is bridged from an EVM chain rather than anchored here. KYA cannot be verified on this chain.',
    ],
  },
  {
    chain: 'arc',
    summary:
      'The phase-1 chain and the only one where all three registries of the ERC-8004 testnet family run together. Agent #849980 (Meridian) is ours again: A-Identity registered it on 2026-07-10 and KYA-attested it through the ValidationRegistry, and on 2026-11-17 moved it from 0xd305...ed36, the former operating wallet that A-Identity retired on 2026-11-11, to the founder\'s wallet 0xCB88...1bdf (tx 0x477d96e3). The move cleared its agent wallet, so the 2026-07-10 KYA proof is about a wallet the agent no longer declares, and the same day our oracle validator revoked the feedback it had written for it (tx 0x258a4521), the first reputation anchor it ever wrote, so no anchor of ours stands for it now. This entry was added 2026-08-30, when an inventory found the flagship agent absent from the ledger that exists to record such things.',
    agent: {
      tokenId: '849980',
      caip: 'eip155:5042002:8004/849980',
      owner: FOUNDER,
      tokenUri:
        'data:application/json,%7B%22name%22%3A%22Meridian%22%2C%22category%22%3A%22Research%20%2F%20Data%22%2C%22standard%22%3A%22ERC-8004%22%2C%22app%22%3A%22A-Identity%22%7D',
      agentWalletCleared: { on: '2026-11-17', txHash: '0x477d96e371cf21d688d294818deaa9a6ce532ac14e33918de216d0648755919b' },
    },
    contracts: [
      {
        name: 'IdentityRegistry',
        address: '0x8004A818BFB912233c491871b3d84c89A494BD9e',
        note: 'The Arc testnet family address, not the canonical mainnet one that Arbitrum, Base, Celo and Robinhood Chain share.',
      },
      { name: 'ReputationRegistry', address: '0x8004B663056A597Dffe9eCcC1965A193B7388713' },
      {
        name: 'ValidationRegistry',
        address: '0x8004Cb1BF31DAf7788923b405b754f57acEB4272',
        note: 'The registry KYA attests through. The canonical mainnet family has one too (0x8004Cc84..., read live on 2026-10-11 on Arc Mainnet, Base, Arbitrum One, Robinhood Chain, X Layer and Celo), but no mainnet descriptor of ours wires it yet, so on every mainnet we sell on, KYA stays off-chain.',
      },
    ],
    artifacts: [
      {
        kind: 'bridge',
        label: 'CCTP outbound: 0.2 USDC burned for a Stellar testnet account, recipient in the hook data',
        txHash: '0x09d6a77e86c1e80d09c59217fd90b2a798de0a304233f2ac00bd5259d2713b7d',
        onChain: 'arc',
        blockNumber: 61433933,
        note: 'depositForBurnWithHook on TokenMessengerV2 0x8FE6B999..., 2026-09-10, after an approve (tx 0x306a3730). mintRecipient and destinationCaller are both the Stellar CctpForwarder, the G... recipient is the hook payload, maxFee 0 because Iris quotes zero on this testnet pair. Minted on Stellar testnet as mint_and_forward tx 32a09568 (ledger 4607724).',
      },
      {
        kind: 'bridge',
        label: 'CCTP inbound: 0.15 USDC minted here from a Stellar testnet burn',
        txHash: '0x072be2ef20242f12496a03522b1ea3aa6b4cef0aa33fc9e52889e195b9d8ecd4',
        onChain: 'arc',
        blockNumber: 61434003,
        note: 'receiveMessage on MessageTransmitterV2 0xE737e5cE..., 2026-09-10, block 61434003, permissionless because the Stellar burn (tx b5766784, ledger 4607728) set destinationCaller to zero. Test money both ways; the same code path runs on mainnet only behind CCTP_STELLAR_ALLOW_MAINNET and a single-digit cap, and no mainnet transfer has been made.',
      },
      {
        kind: 'mint',
        label: 'Agent #849980 registered, the mint the public copy long mislabeled an anchor',
        txHash: '0x506b125f3a0481667e3a00dcb86f48cbcaa35c643af963365e9389b06a8f8e54',
        onChain: 'arc',
        blockNumber: 51174931,
        note: 'register(uri) on 2026-07-10, minting straight to the owner wallet of the time, 0xd305...ed36, then the operating wallet (retired 2026-11-11). Re-verified 2026-10-11: ownerOf(849980) read back that wallet and tokenURI carried the inline Meridian metadata. On 2026-11-17 A-Identity moved the agent to 0xCB88...1bdf, the owner recorded here since that day (see the caveats); tokenURI is unchanged, and the page re-reads both live.',
      },
      {
        kind: 'mint',
        label: 'Agent #849980 moved to the founder\'s wallet',
        txHash: '0x477d96e371cf21d688d294818deaa9a6ce532ac14e33918de216d0648755919b',
        onChain: 'arc',
        blockNumber: 72685096,
        date: '2026-11-17',
        note: 'transferFrom(0xd305...ed36, 0xCB88...1bdf, 849980) on the IdentityRegistry above, signed with the key of the former operating wallet A-Identity retired on 2026-11-11; ownerOf(849980) read back as the founder\'s wallet. The move cleared the agent wallet (getAgentWallet reads the zero address). Recorded as a mint-kind artifact, like the #4306 move on Arc Mainnet.',
      },
      {
        kind: 'attestation',
        label: 'KYA attested on-chain through the ValidationRegistry',
        txHash: '0x758ddbfad38daeb772a37deb07e65339f13aeb393899fc7e1d2689c95adf0dad',
        onChain: 'arc',
        blockNumber: 51174949,
        note: 'Wallet-control proof committed on-chain on 2026-07-10, 18 blocks after the registration: a ValidationResponse for agent 849980 with response 100, tag kya, and a responseUri recording a wallet-signature check of the agent wallet 0x4e26Ae66...3431. The validator address in that event is the operating wallet of the time, 0xd305...ed36 (retired 2026-11-11), which then also held the agent, so this was our own check written on-chain, not an independent validator\'s. It showed the agent controlled that wallet and nothing more; it is not an audit and the KYA docs say so. Since the 2026-11-17 move the agent declares no agent wallet, so this proof is about a wallet it no longer declares.',
      },
      {
        kind: 'attestation',
        label: 'The first reputation anchor our oracle validator wrote anywhere (revoked 2026-11-17)',
        txHash: '0x3f5429819347fb0f75e66ee1416fc2c9ad3dade8fb1bf8dac1b9d2606de92a8c',
        onChain: 'arc',
        blockNumber: 53004006,
        note: 'giveFeedback from the oracle validator (0xee602A16..., never the owner: ERC-8004 forbids self-attestation). Score 542 of 1000 on 2026-07-22, written on-chain as 54 on the standard\'s 0-100 scale under tag a-identity:reputation:v1, computed from real platform settlement history rather than the flat identity credit the mainnet wave carries. Revoked by the same validator on 2026-11-17 (the next entry), so it no longer stands.',
      },
      {
        kind: 'attestation',
        label: 'Agent #849980\'s reputation anchor revoked by our oracle validator',
        txHash: '0x258a45213695e716fdce2caff60bf32181f2207ef140477e6b3b809be011d6c0',
        onChain: 'arc',
        blockNumber: 72685118,
        date: '2026-11-17',
        note: 'revokeFeedback(849980, 1) from our oracle validator (0xee602A16...) on the ReputationRegistry above: it takes back feedback index 1, value 54 under tag a-identity:reputation:v1, the 2026-07-22 anchor in the previous entry, and readFeedback now returns isRevoked true for it. Sent 22 blocks after the agent moved to 0xCB88...1bdf (see the caveats), so the agent is ours again with no reputation anchor of ours standing for it.',
      },
    ],
    caveats: [
      'Testnet. Nothing on Arc moves real money, and the settlement history behind the 542 score is testnet activity on our own platform.',
      'The KYA attestation proves wallet control at attestation time, not code quality, custody practice, or anything else the word verified might be hoped to stretch to.',
      'The mint transaction was cited in public copy as an anchor tx for weeks. Same hash, wrong noun: it is the registration itself, and the copy now says so.',
      'On 2026-11-17 A-Identity moved agent #849980 from the former operating wallet 0xd305...ed36 to 0xCB88...1bdf, the founder\'s wallet, with transferFrom on the IdentityRegistry above (tx 0x477d96e3, block 72685096), signed with the retired wallet\'s key. This ledger recorded the move the same day, so the agent\'s owner field above names 0xCB88...1bdf. The move cleared the agent wallet: getAgentWallet(849980) reads the zero address, so the 2026-07-10 KYA wallet-control proof is about 0x4e26Ae66...3431, a wallet the agent no longer declares, and it does not make the agent KYA-verified today. tokenURI is unchanged.',
      'Old receipts here are not served by every host. On 2026-10-11 the primary testnet RPC, Blockdaemon and QuickNode all returned null from eth_getTransactionReceipt for every hash in this list (the primary answered by hash only for recent transactions); dRPC and the explorer returned all of them, and the primary still serves each one by block through eth_getBlockReceipts, which is why every artifact here carries its block.',
    ],
  },
  {
    chain: 'celo',
    summary:
      'Agent #9759 on the canonical ERC-8004 IdentityRegistry, registered 2026-08-09 by 0xF43F...742D, the wallet that received Celo x402 payments until 2026-11-11, when the founder moved both the agent and the pay-to to 0xCB88...1bdf, a wallet a person holds; A-Identity retired 0xF43F...742D that day, and it is not ours. Since 2026-11-19 its tokenURI is our Celo ERC-8004 registration file, celo-8004.json, rather than the agent card (setAgentURI from 0xCB88...1bdf, tx 0x887e2d6f). Payments here settle through the first-party facilitator Celo runs rather than a rail of ours, and this entry was added 2026-08-30, when an inventory found the registration recorded nowhere in the repo. The two settlement rows were added 2026-10-11, each from a receipt read that day.',
    agent: {
      tokenId: '9759',
      caip: 'eip155:42220:8004/9759',
      owner: FOUNDER,
      tokenUri: CELO_REGISTRATION,
    },
    contracts: [
      {
        name: 'IdentityRegistry',
        address: '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432',
        note: 'The canonical mainnet address Arc Mainnet, Arbitrum One, Base, X Layer and Robinhood Chain share. Deployed by the ERC-8004 authors, not by us.',
      },
      { name: 'ReputationRegistry', address: '0x8004BAa17C55a88189AE136b182e5fdA19dE9b63' },
    ],
    artifacts: [
      {
        kind: 'mint',
        label: 'Agent #9759 registered on the canonical registry',
        txHash: '0x0a821026621e5b35ff5602f81348b276b0d0f1b61a3892365658295fc5bcb22e',
        onChain: 'celo',
        blockNumber: 74379462,
        note: 'register on 2026-08-09 from 0xF43F...742D, the Celo payTo wallet of the time (retired 2026-11-11). The hash was recovered from the explorer on 2026-08-30, because nothing in the repo had recorded it; ownerOf(9759) and tokenURI(9759) were re-read live the same day and matched this entry as it then stood, and again on 2026-10-11. The tokenURI was then the agent card, until the owner repointed it on 2026-11-19 (the setAgentURI entry below, and the caveats).',
      },
      {
        kind: 'settlement',
        label: 'First x402 payment into the Celo payTo (0.001 USDC, the verify_agent price)',
        txHash: '0x0b161997be66bd4d83d50b7ae11efa89fa85e663651bfa8d5bc534c4ff304dbc',
        onChain: 'celo',
        blockNumber: 74380650,
        date: '2026-08-09',
        note: 'transferWithAuthorization on native USDC, broadcast by 0x0d74D5Ce..., a relayer that is not ours and has sent over 800,000 transactions: the buyer signed and paid no gas. The receipt carries one USDC Transfer, 0.001 from our buyer wallet 0x8c8d9cd1... to the payTo, so it is internal. Receipt and log read 2026-10-11.',
      },
      {
        kind: 'settlement',
        label: 'The newest settlement in the production log (verify_agent, 0.001 USDC)',
        txHash: '0xd51cb70d62d0e9392d7da5164c3f5aae9fee640477fb48b14465021ad2ab9f1e',
        onChain: 'celo',
        blockNumber: 74385753,
        date: '2026-08-09',
        note: 'The block closed at 14:41:51Z and the backend logged the row at 14:41:56Z. Same relayer, same buyer, one USDC Transfer of 0.001 to the payTo. Four more payments from that buyer landed in the next ten seconds without a log row; see the caveats. Receipt and log read 2026-10-11.',
      },
      {
        kind: 'mint',
        label: 'Agent #9759 moved to the founder\'s wallet',
        txHash: '0x99682995d9fd167c3c5a2f828ac2a8fafe6efb12221a67048872c3142a5342d2',
        onChain: 'celo',
        blockNumber: 82459491,
        date: '2026-11-11',
        note: 'transferFrom(0xF43F...742D, 0xCB88...1bdf, 9759) on the IdentityRegistry above, sent at 01:24:09 UTC by 0xF43F...742D, the owner and Celo payTo of the time (retired 2026-11-11): 63504 gas at 202.5 gwei, 0.01285956 CELO. The receipt carries the registry\'s MetadataSet for #9759 under the key agentWallet with an empty value, then the Transfer: getAgentWallet(9759) was 0xF43F...742D at block 82459490 and the zero address from this block, as it still was at block 83970965. A move, not a mint; recorded as a mint-kind artifact, like the 2026-11-17 moves on Arc testnet and Robinhood Chain testnet. Receipt and reads made 2026-11-28, when this row was added.',
      },
      {
        kind: 'mint',
        label: 'Agent #9759 pointed at our Celo registration file',
        txHash: '0x887e2d6f388ef27abd7b0db16e16e3ee9d9733c7ff759a6081d55150f976d6b6',
        onChain: 'celo',
        blockNumber: 83210072,
        date: '2026-11-19',
        note: 'setAgentURI(9759, the celo-8004.json registration file on our site) on the IdentityRegistry above, sent at 17:53:50 UTC by the owner, 0xCB88...1bdf. The receipt carries the registry\'s MetadataUpdate and URIUpdated events for #9759, the latter naming that wallet as the updater. Read live on 2026-11-24 and again on 2026-11-25 (block 83730654): tokenURI(9759) is that file and ownerOf(9759) is still 0xCB88...1bdf. A metadata change, not a transfer; recorded as a mint-kind artifact, like the #4306 move on Arc Mainnet.',
      },
      {
        kind: 'mint',
        label: 'Agent #9759\'s agent wallet set to the agent key of Self Agent ID #204',
        txHash: '0x09f1ae892f4a3a47f7849cef0582ca6ed052ab0f06dbb8427d4d1da988469cc8',
        onChain: 'celo',
        blockNumber: 83970966,
        date: '2026-11-28',
        note: 'setAgentWallet(9759, 0xF668...d4f5, deadline, signature) on the IdentityRegistry above, sent at 13:15:24 UTC by the owner, 0xCB88...1bdf: 67528 gas at 200.2 gwei, 0.0135191056 CELO. The signature is an EIP-712 AgentWalletSet message signed off chain by 0xF668...d4f5 itself, the proof of control of the new wallet that ERC-8004 asks for; it recovers to that address, and its deadline in the calldata was 13:17:30 UTC. The receipt carries one event, the registry\'s MetadataSet for #9759 under the key agentWallet, with 0xF668...d4f5 as the value. 0xF668...d4f5 is the agent key of Self Agent ID #204 on Self\'s registry (agentKeyToAgentId returns 204), an ID held by 0x9Ec3...f8CC, the co-founder\'s wallet. Read live on 2026-11-28 (block 83973284): getAgentWallet(9759) is 0xF668...d4f5 (at block 83970965, the block before, it was the zero address), and ownerOf(9759) and tokenURI(9759) are unchanged, 0xCB88...1bdf and celo-8004.json. A metadata change, not a transfer: no owner and no tokenURI changed. Recorded as a mint-kind artifact, like the setAgentURI entry above.',
      },
    ],
    caveats: [
      'Until 2026-11-11 the owner was the Celo payTo wallet 0xF43F...742D, not the wallet that owned every other EVM agent of ours: deliberate at registration time, but it made this identity and the payment recipient the same key. A-Identity retired the address on 2026-11-11; that day the agent moved to 0xCB88...1bdf, the wallet a person holds that also holds Arc Mainnet and Robinhood Chain agent #0, and this ledger recorded the move the same day, so the owner field above names 0xCB88...1bdf. Since the move the identity and the x402 pay-to are again one key, now one a person holds. The move cleared the agent wallet, and since 2026-11-28 it is another address (below).',
      'On 2026-11-19 the owner repointed #9759 from the agent card to celo-8004.json, our Celo ERC-8004 registration file and the document Aigora lists it from (tx 0x887e2d6f, block 83210072). This ledger kept the agent card as the tokenURI until 2026-11-25, after a review on 2026-11-24 found the proof page still calling the entry a match: its live check compared ownerOf only. The ledger now records the file the token resolves to, and the live check compares ownerOf and tokenURI both.',
      'Since 2026-11-28 the agent wallet of #9759 is 0xF668...d4f5 (setAgentWallet from the owner, tx 0x09f1ae89, block 83970966). It is the agent key of Self Agent ID #204, which the co-founder\'s wallet 0x9Ec3...f8CC holds in Self\'s linked mode, so our own lookup finds a human proof for #9759 through it: read live on 2026-11-28, the human_proof in verify_agent answered Self Agent ID #204, human-backed and fresh until 2027-11-18T18:21:34Z, found through this agent\'s ERC-8004 agent wallet. It is not where A-Identity is paid. ERC-8004 calls the agent wallet the address where the agent receives payments, but our Celo x402 pay-to is still 0xCB88...1bdf, the owner (/api/celo/status, read 2026-11-28), and nothing in A-Identity reads the agent wallet except that lookup. Read on 2026-11-28 (block 83973284), 0xF668...d4f5 held 0 CELO and 0 USDC and had never sent a transaction. The proof behind #204 lapses at 2027-11-18T18:21:34Z and cannot be refreshed in place: Self\'s troubleshooting docs, read 2026-11-28, say an ID with a byte of 0x80 or more, such as 128 to 255, must deregister and register again, which mints a new ID. The link ends if #9759 is transferred, because ERC-8004 clears the agent wallet on a transfer, as the 2026-11-11 move did (tx 0x99682995, block 82459491), if the owner unsets the agent wallet or sets another, or if #204 is deregistered, which its holder can do on its own (Self\'s selfDeregister deletes the agent key and burns the ID) and which a refresh would require (above).',
      'No reputation anchor exists for #9759 yet; the oracle validator has never written on this chain. getClients(9759) on the ReputationRegistry still returned an empty list on 2026-10-11.',
      'The x402 rail here is Celo\'s own first-party facilitator, not our EIP-3009 rail, so settlement receipts follow their format rather than ours.',
      'Every payment this rail took into the former payTo 0xF43F...742D (retired 2026-11-11) through 2026-10-11 was internal. Read from the explorer on 2026-10-11: it had received 501 USDC transferWithAuthorization payments, 0.975 USDC in all, every one from our buyer wallet 0x8c8d9cd1... and every one on 2026-08-09 between 13:16 and 14:42 UTC. Its only other USDC inflow was 1.806565 from a CELO swap it made itself, 1.2 of which it then sent to that same buyer wallet to fund the run. No outside wallet had sent it USDC by that read.',
      'The production log at /api/celo/proof holds 426 of those 501. The missing 75 (0.138 USDC) are interleaved with logged rows in the same burst, so they are payments that reached the chain without the backend writing them down, not an older window the log dropped. The log under-counts the chain; it does not add to it.',
    ],
  },
  {
    chain: 'algorand',
    summary:
      'The second non-EVM rail, and the fastest promotion in this ledger: the descriptor entered at beta and flipped to live the same day, 2026-08-30, on a real mainnet sale. The operating accounts were funded from a Stellar XLM treasury through an instant exchange, both accounts opted in to the USDC ASA (the trustline of this chain), and the first x402 sale settled through the GoPlausible facilitator with the buyer paying no network fee. No payment counted until our own indexer read of the transfer. The same day, the AgentSpendPolicy vault landed as its THIRD implementation (Solidity, Rust, now Algorand Python): an immutable application holding real USDC under a 1 USDC daily cap, walked through the same settle-refuse-freeze-override ladder the Stellar releases record. Since 2026-09-28 the rail has carried thousands of whole-dollar sales, every one paid by a wallet of ours while the payTo sent as much back out through the exchange that funded those wallets: the caveats give the count and the trace.',
    contracts: [
      {
        name: 'AgentSpendPolicy (application)',
        address: '3688854723',
        note:
          'Application id 3688854723, account PWYYPJP52LI2SC6FGB7NTWBR2STDS5NUVJBSAIEYNC2TRCHAWGGZ4FVXZ4. ' +
          'Compiled from algorand/contracts/agent-spend-policy/contract.py with puyapy 5.10.1; approval ' +
          'program sha256 665c8f7e8896adbdfbdb5e76405485913666a38c64fa0423beed3d2295393850, and the TEAL ' +
          'is committed next to the source so anyone can recompile and compare. Immutable the way the ' +
          'ARC-4 router makes natural: no update or delete handler exists, so both are rejected, and ' +
          'there is no owner-transfer entrypoint. Policy: 1 USDC per UTC day, 0.25 USDC per payment. ' +
          'Owner is the payTo account, operator is the buyer account - two distinct keys, as the policy ' +
          'model requires.',
      },
    ],
    artifacts: [
      {
        kind: 'bridge',
        label: 'The first funding leg leaves the Stellar treasury',
        txHash: '2c9357153d2b3e3dccb0258f648b2ca037e458d8bab934c6e638f3c5c1d7d2b9',
        onChain: 'stellar',
        note: '17.5 XLM to an instant-exchange deposit address, memo-tagged. NEAR Intents, the route Base used, lists no Algorand assets, so this crossing runs through SideShift; the trade-off is named rather than hidden: a custodial hop of a few dollars, refundable to the treasury, chosen over standing up a DEX integration for one funding event.',
      },
      {
        kind: 'bridge',
        label: 'ALGO arrives in the payTo account',
        txHash: 'TCIUMHTFNTSYEVFWSFXM3J54PUPGINNBNYS2OEVYZYXFLV3IFERA',
        onChain: 'algorand',
        note: 'About 35.1 ALGO (35.126444 on the indexer), far more than the half-ALGO the go-live needs, because the exchange minimum per crossing (16.7 XLM) decides the size, not us. The surplus is future minimum-balance steps and years of fees.',
      },
      {
        kind: 'funding',
        label: 'The payTo account opts in to the USDC ASA',
        txHash: '4SNAUL6MQRMFA5HX3BU3ZZOELRGI33NRBOXRQHZFJ4NL34Z3WOAQ',
        onChain: 'algorand',
        note: 'The Algorand prerequisite with no EVM analogue and a Stellar twin (the trustline): an account that has not opted in cannot receive the asset at all, at a 0.1 ALGO minimum-balance step. The rail\'s status route checks this live because forgetting it produces failures that read as our bug.',
      },
      {
        kind: 'funding',
        label: 'The buyer account is funded with 0.4 ALGO for its own reserve',
        txHash: '2FD4KUYKLRGYLKKJDAC536WWLDMJT3APK4MSUPL2HUKVSGLD5XTQ',
        onChain: 'algorand',
        note: 'Reserve and opt-in only. The buyer needs no ALGO to PAY: its transfer is signed with fee zero and the facilitator\'s fee payer covers the pooled group fee.',
      },
      {
        kind: 'funding',
        label: 'The buyer opts in to the USDC ASA',
        txHash: 'SYPITYXNJIDPYKBE2AFRDFBQL2NYHM73SFOULYYKABQBBSDVFKPA',
        onChain: 'algorand',
        note: 'Sequenced before the USDC crossing on purpose: an exchange cannot settle an ASA into an account that has not opted in, and learning that after sending would have meant a refund round-trip.',
      },
      {
        kind: 'bridge',
        label: 'The second funding leg leaves the Stellar treasury',
        txHash: 'eab46931587b7fadbaffa71fd96233954315bfd4a900dd7ba906de219d1912cf',
        onChain: 'stellar',
        note: 'Another 17.5 XLM, this one crossing into USDC on the algorand network for the buyer.',
      },
      {
        kind: 'bridge',
        label: 'About 3.09 USDC arrives in the buyer account',
        txHash: 'E7YTOLPN6TZZDPXLPK3HPRKBXWFABXHPZ2OUK6JMY7Y2UX7ZZY6Q',
        onChain: 'algorand',
        note: 'The war chest for real paid calls: at the 0.001 USDC verify_agent cost of the day, three thousand of them. The whole-dollar list that replaced it on 2026-09-26 makes it three.',
      },
      {
        kind: 'settlement',
        label: 'First x402 sale on Algorand mainnet (verify_agent, 0.001 USDC)',
        txHash: 'YNNA54CXZGWBGL5ILYBV4K5RI26KTALIGWGXX6MJOORDAEEUPCWQ',
        onChain: 'algorand',
        blockNumber: 64547231,
        note: 'The buyer signed a fee-zero ASA transfer inside a pooled-fee atomic group; the GoPlausible facilitator signed the fee payer and broadcast; and the sale counted only once our own indexer read returned the transfer with a confirmed round, matching asset, recipient, amount and sender. The x402 v2 exact scheme, exactly as the challenge advertised it. Three more sales followed the same day, one per remaining tool (reputation_score BRE5D5WJ..., risk_check XH7XM2D5..., agent_passport JXY7XJQA...), so every tool this rail sells has a mainnet receipt.',
      },
      {
        kind: 'deploy',
        label: 'The AgentSpendPolicy vault, deployed with a constructor and nothing else',
        txHash: 'NFDZMQYVEFXBNKHAWIGUODMYCRONPX655VOALPR6AAZHOMK5I5ZA',
        onChain: 'algorand',
        note: 'Application 3688854723, created and configured in one transaction: owner, operator, the USDC ASA, the 1 USDC daily cap and the 0.25 USDC ceiling are constructor arguments, and no update, delete or owner-transfer path exists to change the rules after the fact.',
      },
      {
        kind: 'funding',
        label: 'The app account funded with 0.3 ALGO for its minimum balance',
        txHash: '5O6XZBKAZLCCRH5UIMSRZ7A7L3PQZULTFPDB6FJU2UU7PFU364CA',
        onChain: 'algorand',
        note: 'An application that will hold an ASA needs its own account minimum: 0.1 ALGO base plus 0.1 for the asset opt-in. The chain\'s equivalent of a Stellar reserve, paid before anything else can happen.',
      },
      {
        kind: 'funding',
        label: 'The vault opts in to USDC through an inner transaction',
        txHash: 'ZV6L7CM4ZRXMTC2B7NRAQZP6S3VO2RLYUDNAWTOBCZ4OWYZDTI3A',
        onChain: 'algorand',
        note: 'A zero-amount transfer from the app to itself, submitted by the contract\'s own opt_in_asset method with fee zero, the outer call\'s pooled fee covering it.',
      },
      {
        kind: 'funding',
        label: 'The vault funded with 0.30 USDC of dust, on purpose',
        txHash: 'JQTL5AMJP7TZXULNY7J6WKDUUUW4GB3KSSVGQGCGJWSNL3XPYPPA',
        onChain: 'algorand',
        note: 'Dust for the same reason the Arbitrum vault was funded with 0.02: the caps are the product, not the balance, and an unaudited contract holds amounts nobody would mind losing.',
      },
      {
        kind: 'settlement',
        label: 'An in-policy vault payment, and two typed refusals beside it',
        txHash: 'TKMKZ56W75LCIMH7UVXU67L4DQ3ZL62IAWQ7XFSHKRFJXENPLCAA',
        onChain: 'algorand',
        note: '0.05 USDC paid by the operator through pay(), under both the ceiling and the cap. A 0.50 USDC attempt was refused with the contract\'s own ABOVE_AUTO_APPROVE, and a 0.01 attempt while frozen with FROZEN; like Soroban, an Algorand refusal fails in SIMULATION and never reaches the ledger, so the refusals have no hash. What makes them typed rather than asserted-about is the committed ARC-56 source map: the simulate failure names a program counter and the map resolves it to the label, reproducible by anyone against the live app for free.',
      },
      {
        kind: 'deploy',
        label: 'The kill switch, thrown on this mainnet too',
        txHash: 'JHLVHC6I6O7UYCMZPQXRKTRC2BOSBTCYD6L63FOZKBPIKZ7ZMRZQ',
        onChain: 'algorand',
        note: 'set_frozen(1) by the owner. The operator\'s next payment attempt refused with FROZEN, as recorded above.',
      },
      {
        kind: 'settlement',
        label: 'The owner overrides the freeze and pays anyway',
        txHash: '77GPTVNIJVZRSGYBLYH5WEOIOPSV3EYN7EIHAQMFAOA7UBSGIQQQ',
        onChain: 'algorand',
        note: '0.01 USDC through owner_pay while the vault was frozen: the human keeps a path the agent does not have, and the payment still counts against the day, so an agent paying after it has that much less of its cap left. That holds only in that order: owner_pay has no cap check, so an agent that goes first can spend its whole cap and the owner can still pay on top of it. spent_today read back 60000 base units, exactly 0.05 + 0.01.',
      },
      {
        kind: 'deploy',
        label: 'Unfrozen, back to normal operation',
        txHash: 'NNTJK4I6TR43JTXS7NSHVYQCFWTNN5DH5SW7LTPNGW4R3M34YHCA',
        onChain: 'algorand',
        note: 'set_frozen(0), and the policy view read back live: cap 1000000, ceiling 250000, spent today 60000, unfrozen, allowlist off.',
      },
      {
        kind: 'settlement',
        label: 'The first sale at the whole-dollar prices, paid by a one-time wallet of ours',
        txHash: '7G5ZTZPZLTPXQC7ZJVUL7FHYK2NOE5GMAEBZ3PQGOHTUNBN2XDHQ',
        onChain: 'algorand',
        blockNumber: 65471175,
        date: '2026-09-28',
        note: '5 USDC from YGZP3O6I..., two days after the list moved from sub-cent to whole dollars (1, 2, 5 and 10 USDC per tool, 4 per agent in a batch, 5 for pay_check). The payer is ours: a one-time wallet funded through SideShift that later closed its account into the payTo. The internal volume described in the caveats starts here.',
      },
      {
        kind: 'settlement',
        label: 'The latest sale as of 2026-10-11 (verify_agent, 1 USDC), paid by a one-time wallet of ours',
        txHash: 'IICMRXZ336JKVOBOUPDBDELKB6MXR3YBCFISVGE2VSKCT536G2WA',
        onChain: 'algorand',
        blockNumber: 65765721,
        date: '2026-10-07',
        note: 'From TPQS5HYX..., which received its USDC from SideShift at 18:42 UTC that day, made 69 payments (392 USDC) between 18:43 and 18:53, and closed into the payTo at 19:20 (below). The live settlement log carries the same row: verify_agent, confirmed by our own indexer read in this round.',
      },
      {
        kind: 'bridge',
        label: 'The payTo sends what that wallet paid, 392 USDC, back out to SideShift',
        txHash: '6OZWMFDZ3GE6ZYZJKEZEOB556MLDBAE3GHORDVURRQTEN6TXDQEQ',
        onChain: 'algorand',
        blockNumber: 65765764,
        date: '2026-10-07',
        note: 'Two minutes after TPQS5HYX... stopped paying, the payTo sent exactly what it had paid to a SideShift deposit address (OKFAIFYW...), which forwarded it to the SideShift wallet that funded every payer of this rail. This is the leg that makes the volume circular: 53 such outflows between 2026-09-28 and 2026-10-07, 16,769.139 USDC in all, every one forwarded to that wallet.',
      },
      {
        kind: 'funding',
        label: 'The paying wallet closes its account into the payTo',
        txHash: 'CM3XI237C3VWZDWOPL6JJG5DXTNSJ32IGVQ6UUNSH3WCDFPFBISQ',
        onChain: 'algorand',
        blockNumber: 65766315,
        date: '2026-10-07',
        note: 'TPQS5HYX... closes its last 0.447905 USDC out to the payTo, with its ALGO in the same group, and stops existing. A buyer outside our team would close to its own account, not to the seller it paid; all 52 one-time payer wallets of this rail closed into the payTo.',
      },
    ],
    caveats: [
      'Every payment this rail has received is ours. Traced on an Algorand indexer on 2026-10-11: 2844 USDC transfers into the payTo, 16,743.087 USDC, from the first sale (round 64547231) to the latest (round 65765721, 2026-10-07), paid by 53 accounts. One is the buyer account funded above. The other 52 are one-time wallets, each funded through SideShift and each closed into the payTo when it was done, while the payTo sent 16,769.139 USDC back out to SideShift in 53 transfers, 48 of them for exactly what one payer wallet had paid. The money went round rather than in, so none of it is demand, and the live log labels every one of its rows internal.',
      'The live settlement log behind this page keeps only its latest 2000 rows, so its count and total cover a window, not the rail: read 2026-10-11, 2000 sales and 11,791 USDC since 2026-09-29, against the 2844 and 16,743.087 above. The log publishes that window (keepsLatest, capped, since); the all-time record is the payTo account on any Algorand indexer.',
      'Settlement runs through an external facilitator (GoPlausible, the rail this ecosystem standardized on), not a broadcaster of ours. What stays ours is that the payment group is verified locally before the facilitator sees it and that nothing counts as settled until we read the transfer back from an indexer ourselves.',
      'The funding crossed chains through a custodial instant exchange, because no non-custodial route we use elsewhere lists Algorand. A few dollars rode that trust for a few minutes, and the transaction pair on each side is linked above so the crossing is checkable.',
      'No identity. No ERC-8004 registry or agent-identity ARC was found on Algorand as of 2026-08-30, so KYA cannot be anchored and an agent\'s passport is bridged from an EVM chain rather than anchored here.',
      'The first sale and the three that followed it, one per tool, were settled from an operator machine against the same code path production runs, before production logging began, so the production log never held them. Production has sold here since: GET /api/x402/algorand/status reported the rail configured on 2026-10-11.',
    ],
  },
]

/** A judge-facing grouping. A rail can span more than one network, because splitting
 *  mainnet and testnet across two URLs would halve the evidence on each. */
export type ProofRail = { slug: string; title: string; lede: string; chains: string[] }

export const PROOF_RAILS: ProofRail[] = [
  {
    slug: 'arc',
    title: 'Circle Arc',
    lede:
      "Mainnet and testnet. On Arc Mainnet, the day it opened (2026-09-16), agent #0 on the canonical registry became ours, a spend vault took real USDC, and paid calls settled through both our own EIP-3009 facilitator and Circle Gateway nanopayments, all funded by a CCTP burn on Base that Circle minted here. On Arc testnet, the phase-1 chain, all three ERC-8004 registries run together: agent #849980 (Meridian) was KYA-attested through the ValidationRegistry and carried the first reputation anchor our oracle ever wrote. It is ours again since 2026-11-17, when it moved from a retired address to the founder's wallet; the move cleared its agent wallet, and our oracle revoked that anchor the same day.",
    chains: ['arc-mainnet', 'arc'],
  },
  {
    slug: 'stellar',
    title: 'Stellar',
    lede:
      'A Soroban spend policy that refuses an over-limit payment with a typed error, deployed on MAINNET as well as testnet and holding real USDC: an agent spent exactly its 1 USDC daily budget there and the next payment was refused by the contract. The x402 facilitator we wrote for this chain now sells on BOTH networks: the first mainnet sale settled 2026-08-27 through our own broadcaster, at the fee market\'s own rate. OpenZeppelin Channels got to a Stellar facilitator first and is kept as a fallback; what is ours is that no payment counts until we have read the transfer ourselves. On testnet, owners whose keys we never held have since acted on vaults of their own: a key generated inside Freighter froze its vault and withdrew on 2026-10-03, and a device passkey froze another on 2026-10-04.',
    chains: ['stellar', 'stellar-testnet'],
  },
  {
    slug: 'algorand',
    title: 'Algorand',
    lede:
      'The second non-EVM rail, live the same day it shipped: x402 v2 in native Circle USDC, the buyer signing a fee-zero transfer inside a pooled-fee atomic group, the GoPlausible facilitator broadcasting, and no sale counted until our own indexer read of the transfer. First mainnet sale 2026-08-30, funded end to end from a Stellar XLM treasury, and every hop of that funding is linked here. Every payment the rail has received, 2844 through 2026-10-07, came from wallets of ours, and this page labels them internal.',
    chains: ['algorand'],
  },
  {
    slug: 'base',
    title: 'Base',
    lede:
      'Agent #73232, which A-Identity registered here and no longer holds (it is still held by a retired address, so it is listed as a former agent, not ours), and paid calls that, until that rail paused here on 2026-11-11, settled in native Circle USDC through the facilitator we run ourselves. A second rail through Circle Gateway nanopayments sells the same tools here to Circle Agent Marketplace buyers, gasless on both sides, and stays labeled unproven until a Gateway-credited call is read back. The operating wallets were funded from Stellar pubnet USDC through a NEAR Intents swap, and that funding trail is part of the record.',
    chains: ['base'],
  },
  {
    slug: 'robinhood',
    title: 'Robinhood Chain',
    lede:
      'Agent #0 on the mainnet registry, paid calls settling in USDG through the x402 facilitator we run ourselves, and the full canonical ERC-8004 set rehearsed on testnet.',
    chains: ['rhchain', 'rhchain-testnet'],
  },
  {
    slug: 'arbitrum',
    title: 'Arbitrum One',
    lede:
      'Agent #1259, which A-Identity registered here and no longer holds (it is still held by a retired address, so it is listed as a former agent, not ours), and paid calls that, until that rail paused here on 2026-11-11, settled in native Circle USDC through the facilitator we run ourselves. Other facilitators already serve this chain, which is the point: Arbitrum One is where our rail can be checked against a well-served baseline once it runs again.',
    chains: ['arbitrum'],
  },
  {
    slug: 'celo',
    title: 'Celo',
    lede:
      "Agent #9759 on the canonical ERC-8004 registry, registered from the wallet that received Celo x402 payments until 2026-11-11; both the agent and the pay-to moved that day to a wallet a person holds. The payment rail here is not ours: settlement runs through the first-party facilitator Celo operates, so receipts follow their format rather than ours. Every payment it took through 2026-10-11 came from our own buyer wallet. The identity provenance and two settlement receipts are on this page; the live settlement log has its own surface at /celo-proof.",
    chains: ['celo'],
  },
]

/**
 * The second Stellar statement of work, as a dated section of the proof page.
 *
 * Kept beside the ledger rather than inside it because it is a STATUS, not a history: a
 * deliverable is pending until its evidence exists, and its row says so instead of being
 * absent. A missing row reads as "never promised"; a pending one reads as what it is.
 *
 * Rules the test enforces: a deliverable marked live names at least one artifact, every
 * artifact it names exists in a Stellar entry with the matching `deliverable` and a date,
 * and every link is a path on this site. Explorer links are never typed here; the proof
 * report derives them from the artifacts.
 */
export type Sow2DeliverableId = 'D1' | 'D2' | 'D3'
export type Sow2Status = 'live' | 'pending' | 'not-delivered'

export type Sow2Deliverable = {
  id: Sow2DeliverableId
  title: string
  status: Sow2Status
  /** The UTC day the deliverable went live, null while it has not. */
  date: string | null
  caption: string
  /** Paths on this site only (they start with a slash). */
  links: { label: string; url: string }[]
  /** Tx hashes of the artifacts that evidence it, resolved against PROVENANCE. */
  artifacts: string[]
}

export type Sow2Evidence = {
  sprintStart: string
  deliverables: Sow2Deliverable[]
  trustModel: string
  /** Shown in the open on the page, never folded. */
  caveats: string[]
}

/** The rail whose proof report carries the SOW 2 section. */
export const SOW2_RAIL = 'stellar'

export const STELLAR_SOW2: Sow2Evidence = {
  sprintStart: '2026-09-15',
  deliverables: [
    {
      id: 'D1',
      title: 'Wallet connection and a live, read-only vault panel',
      status: 'live',
      date: '2026-10-03',
      caption:
        'Live at /app/vault/stellar since 2026-10-03: a Stellar Wallets Kit connection and a panel that reads any AgentSpendPolicy vault by contract address with no wallet, every value stamped with its ledger. Checked the same day against the raw ledger storage of CAIL6ECR... and the D2 vault CDEU2D4T... (testnet ledger 5001932): every policy field and both balances matched.',
      links: [{ label: 'Open the live vault panel', url: '/app/vault/stellar' }],
      artifacts: [],
    },
    {
      id: 'D2',
      title: 'Owner actions from a browser wallet, on testnet',
      status: 'live',
      date: '2026-10-03',
      caption:
        'Live since 2026-10-03. The D2 vault CDEU2D4T... runs the fixed v0.1.1 code; its owner GDIZE6XJ..., a key generated inside Freighter, was published in the accounts table below on the day of the deploy, before any owner action. The same day the owner froze the vault (ledger 5006288) and then withdrew 0.5 test USDC to its own account (ledger 5006299), both from the live panel, each a transaction the owner account sources, pays for and signs whole in Freighter. Neither carries a signature or an authorization from any system of ours.',
      links: [{ label: 'Open the D2 vault in the live panel', url: '/app/vault/stellar?network=stellar:testnet&contract=CDEU2D4TFDA5XMFI7QMCOGR2O6HWLV2QMOHYVEQDC4Z6REG73HNF2MKT' }],
      artifacts: [
        '09d041ab3c0dbae95b902b0c22be8f6587f43542798701db98a09df948119e02',
        '5106db1d74522efa9b5b89d7db9d672ebd204b1ed74a78b4ab45e668e55d21ea',
        'ebd666aacdbcbee7ebcf1723c4c29b86f4449134b7d0be86495edd213c5ba69d',
        'c57f0bf6ba1dad27d23a42612cd11a396fc0af08957b2353ff80a36fe64768c0',
        '4c715d7b34d59a2479098ded4f8b542d094de96a12974fcbd80ab3e9014c2221',
        '60a7dd67cf5c999a74129a7201289402b51373d481e79b1e979273ff4abb4c6e',
        'b59f6ed844c511d6e4fce4f8385235da6a009dcc0ca6dcb424891b10f9eb61c4',
      ],
    },
    {
      id: 'D3',
      title: 'An owner action signed by a device passkey, on testnet',
      status: 'live',
      date: '2026-10-04',
      caption:
        'Live since 2026-10-04. The owner created a passkey on /stellar?network=testnet in a browser; it is the one signer of the smart account CBII2K5R..., under our verifier instance of OpenZeppelin\'s audited v0.7.2 code, and that account owns the vault CCTYM23I... on the fixed v0.1.1 code. Both were deployed and published in the accounts table below that day, before any owner action. The same day the owner froze the vault with the passkey (ledger 5019748): the only authorization on that transaction is a WebAuthn (secp256r1) signature from the device, on the account\'s rule 0, and OpenZeppelin Channels paid the fee, not the passkey. The decoded authorization is linked below. The 2026-09-19 runs further down, and the 2026-10-03 run that took the whole owner path once on our own v0.7.2 build through our relay (a second passkey on its own rule included), are rehearsals with software keys and are not this deliverable.',
      links: [
        { label: 'The passkey vault page, on testnet', url: '/stellar?network=testnet' },
        { label: 'Open the D3 vault in the live panel', url: '/app/vault/stellar?network=stellar:testnet&contract=CCTYM23I6UCKKFWHBUWU2GFUSDY6WJEJ3FYSS7WI33DTI5P5HARB72EH' },
        { label: 'Decoded authorization of the passkey owner action', url: '/api/stellar/tx/2d4cb917c415c68b2c9eb14079d6634f9b9f65432c7558a6e5d152231f2d6fe6?network=stellar:testnet' },
      ],
      artifacts: [
        '8c6894a8bc0ee1aa8168a49f1de0c4dbdc7f7bf3e86b731277754b81d8242005',
        '33642444e71dbda544e61e728019ac728d10a38f9ebfce65ed955bf29fb06a4b',
        '5af017bda75de876508400dc9e973467608a151d49d402d9cb0df662fac3ff9b',
        'fa1080f6787f82bf3ca2b9c41828cd2ee16ee20bb78ee65818cdad5801f82c38',
        '62dc830950ba3322019c928fa35a47a509bac886a52c4a316cb31666236bbf10',
        '2d4cb917c415c68b2c9eb14079d6634f9b9f65432c7558a6e5d152231f2d6fe6',
      ],
    },
  ],
  trustModel:
    'Owner authority (set_policy, set_frozen, withdraw, owner_pay) is never ours on the SOW 2 D2 and D3 vaults: the contract checks owner.require_auth() against the owner address fixed at deploy, there is no set_owner, and we never hold that wallet key or that passkey. Our backend may build the unsigned owner call and relay what the owner signed; it can withhold that, but it cannot alter what was signed or produce the signature. Operator authority (pay, inside the policy: the daily cap, the auto-approve ceiling, the allowlist, the freeze and the session expiry) IS ours on every vault where our backend is the operator, and the policy is what bounds it. The older vaults are a different case and are labeled as such: the owners of CAIL6ECR... on testnet and CB5LYXFK... on pubnet are keys we hold, and the 2026-09-19 passkey rehearsal was signed by a software key in our own script.',
  caveats: [
    'The 2026-09-19 passkey runs on testnet are a rehearsal, not SOW 2 D3 evidence. Every owner call in them was signed by a software P-256 key generated inside our own script, and the first run\'s fees were paid by our own deployer key. The 2026-10-03 run on our own v0.7.2 build is the same kind of rehearsal: software keys in our script, labeled as such, recorded in soroban/releases/testnet-passkey-rehearsal-v072-2026-10-03.json.',
    'Every owner action recorded on this page before SOW 2 was signed by a key we hold. Those artifacts prove the contract enforces its policy; they do not prove an owner outside our systems, which is the point of D2 and D3.',
    'One account the 2026-09-19 sponsored run touched is not in the accounts table: the smart-account kit\'s public deployer. No receipt of ours records its full address, and this table publishes only addresses a receipt does.',
    'Testnet resets periodically. A D2 or D3 vault is evidence that the flow works on the ledger at the time shown, not a permanent record; the hashes and dates here are what survive a reset.',
    'This section reads from the live backend. A page saved without it, or rendered before the backend answered, shows no evidence rather than stale evidence.',
  ],
}

export function provenanceFor(chainId: string): ChainProvenance | undefined {
  return PROVENANCE.find((p) => p.chain === chainId)
}

export function railBySlug(slug: string): ProofRail | undefined {
  return PROOF_RAILS.find((r) => r.slug === slug)
}

/**
 * Explorer link for an artifact, derived from the chain it actually landed on.
 *
 * Null for an artifact on a chain the registry does not model. No link beats a link that
 * resolves to nothing: a reader who clicks and gets an empty page learns that we are wrong
 * about our own transaction, which is worse than being told there is nowhere to click.
 */
export function artifactUrl(a: ChainArtifact): string | null {
  if (!a.onChain) return null
  const chain = getChainById(a.onChain)
  return chain ? txUrl(chain, a.txHash) : null
}

/** Explorer link for a contract on a provenance entry's own chain. On Algorand a contract is
 *  an application, whose bare-integer id `addressUrl` would route to /asset/, so a numeric
 *  id there is linked as the application it is. Accounts pass through unchanged. */
export function contractUrl(chainId: string, address: string): string | null {
  const chain = getChainById(chainId)
  if (!chain) return null
  if (chain.ecosystem === 'algorand' && /^[0-9]+$/.test(address)) return applicationUrl(chain, address)
  return addressUrl(chain, address)
}

/**
 * The ledger's record that a transfer cleared the ERC-8004 agent wallet of the agent with this token id on the
 * chain with this EVM chain id, or null. A wallet-control (KYA) proof made before such a move is about a wallet
 * the agent no longer declares, so a stored "verified" reads as "unverified" wherever this answers.
 */
export function agentWalletClearedFor(evmChainId: number | null | undefined, tokenId: string | null | undefined): { on: string; txHash: string } | null {
  if (evmChainId == null || tokenId == null) return null
  for (const p of PROVENANCE) {
    if (!p.agent?.agentWalletCleared || p.agent.tokenId !== String(tokenId)) continue
    if (getChainById(p.chain)?.evmChainId === evmChainId) return p.agent.agentWalletCleared
  }
  return null
}
