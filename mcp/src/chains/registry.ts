/**
 * The chain registry - the single source of truth for every chain this backend
 * knows about. Adding a chain = adding one descriptor here (plus, for a new VM,
 * an adapter under ./<ecosystem>/). Nothing else hardcodes a chain id, RPC, or
 * address. See ./README.md.
 *
 * Status is honest: only `live` chains are wired end to end. `planned` chains carry
 * their public metadata (CAIP-2, chain id, canonical USDC, CCTP domain) so onboarding
 * is a data edit, but they are NOT integrated until their contracts are deployed and
 * the status is flipped to `beta`/`live`.
 */
import type { ChainDescriptor } from './types.js'
import { evmChainIdFromCaip2, isValidCaip2 } from './caip.js'

/**
 * The Arachnid deterministic CREATE2 factory. Verified present with a live eth_getCode call
 * on EVERY EVM chain in this registry on 2026-07-29 (arc, base, arbitrum, avalanche, xlayer,
 * rhchain, rhchain-testnet), which is what makes the chains README's same-address promise
 * actually achievable rather than merely intended.
 *
 * CreateX (0xba5Ed099...) is NOT present on Robinhood Chain, either network, so CREATE3
 * (address independent of constructor args) would need CreateX deployed there first.
 *
 * The canonical ERC-8004 registries were deployed by their authors through a DIFFERENT
 * deterministic deployer, the Safe Singleton Factory (0x914d7Fec6aaC8cd542e72Bca78B3
 * 0650d45643d7), which is ALSO present on both Robinhood chains (eth_getCode verified
 * 2026-08-11). That is what makes the 0x8004... registry addresses reproducible there:
 * scripts/rh-testnet-deploy-8004.mjs replays the canonical creation calldata through it.
 */
const CREATE2_FACTORY = '0x4e59b44847B379578588920cA78FbF26c0B4956C'

/**
 * The canonical Multicall3 (mds1/multicall), for batched reads only. Named per chain, and only
 * where a live eth_getCode found it: Celo and Celo Sepolia on 2026-11-18 (3808 bytes on each,
 * one code hash). The one read it serves is the Self Agent ID holder scan in self-agent-id.ts.
 */
const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11'

export const CHAINS: ChainDescriptor[] = [
  // Order is the DISPLAY order everywhere downstream (console, landing, manifest,
  // llms buckets), set deliberately on 2026-08-30: Arc, Stellar and Algorand lead as
  // the product's three flagship rails, then Base, Robinhood Chain, Arbitrum One,
  // X Layer and Celo, with planned Avalanche last. Testnet mirrors sit next to their
  // mainnet twin. NEAR Testnet (2026-11-12) has no twin, so it sits after the last pair
  // and ahead of the planned entry. Statuses stay the honest part: live = a real payment
  // recorded, beta = wired, planned = descriptor only.
  //
  // The Arc pair. Arc mainnet opened publicly on 2026-09-16, and it enters as its OWN
  // descriptor rather than by promoting `arc`, for the same two reasons the Stellar split
  // gives below: `arc` is referenced by provenance artifacts, settlement rows and 21
  // modules through ARC_CHAIN, so renaming it is a migration rather than a data edit; and
  // `ARC_SIGNER_KEY` already means a TESTNET key, so handing that name to mainnet would turn
  // an existing testnet key into a mainnet signing key the next time anyone pulled. The
  // mainnet descriptor therefore names its own env vars. Every address below comes from
  // docs.arc.io/arc/references/contract-addresses (Mainnet tabs) and was read back live on
  // rpc.mainnet.arc.io the same day; nothing is carried over from the testnet entry on the
  // assumption that the two match, because on Arc they mostly do not.
  {
    caip2: 'eip155:5042',
    id: 'arc-mainnet',
    // Arc's own name for the network. Deliberately not 'Circle Arc': that string is a
    // prefix of the testnet's 'Circle Arc (Testnet)', and the public-copy guards match
    // chain names by substring, so the two would be indistinguishable in any bucket check.
    name: 'Arc Mainnet',
    // Distinct from the testnet chip while both are listed; the testnet keeps the plain
    // 'Arc' it has carried on every surface since launch.
    shortName: 'Arc Mainnet',
    color: '#2775CA',
    role: 'Circle\'s stablecoin-native L1 on mainnet: agent #0 on the canonical ERC-8004 registry, a spend vault that held real USDC until 2026-11-11, and x402 settling through our own EIP-3009 facilitator and Circle Gateway nanopayments.',
    ecosystem: 'evm',
    testnet: false,
    // LIVE since 2026-09-16, the day the network opened, on the bar every other chain met:
    // agent #0 minted (tx 0x1d9f5711) AND money moving (first EIP-3009 settlement 0xd44287c8,
    // a Gateway nanopayment credit, and a vault payment under its caps). All of it
    // self-funded and labeled so in provenance. It entered as `planned` that morning.
    status: 'live',
    evmChainId: 5042,
    cctpDomain: 26,
    nativeCurrency: { name: 'USD Coin', symbol: 'USDC', decimals: 18 },
    usdcDecimals: 6, // native USDC is 18 decimals; the ERC-20 interface is 6 (same balance)
    // All four answered eth_chainId 0x13b2 without credentials on 2026-09-16. The
    // "private mainnet phase" wording docs.arc.io carried then is gone: read 2026-10-11, its
    // RPC page says the Circle primary accepts anonymous requests with open CORS, and it now
    // lists wss://rpc.mainnet.arc.io, which answered eth_chainId 0x13b2 the same day. No
    // wsUrl is set yet: that is a descriptor change that regenerates src/lib/chains.ts, so it
    // gets its own commit. ARC_MAINNET_RPC_URL still takes a credentialed endpoint. History
    // differs by host: on 2026-10-11 the Circle primary, dRPC and QuickNode returned all 19
    // Arc Mainnet receipts the provenance ledger cites, and Blockdaemon returned none, serving
    // older blocks without their transactions.
    rpcUrls: [
      'https://rpc.mainnet.arc.io',
      'https://rpc.blockdaemon.mainnet.arc.io',
      'https://rpc.drpc.mainnet.arc.io',
      'https://rpc.quicknode.mainnet.arc.io',
    ],
    // A Blockscout instance. On 2026-09-16 the page shell answered 200 and its public API
    // 403; by 2026-09-25 its pages opened to anyone in a browser without signing in, and only
    // the JSON API still turned non-browser clients away with a bot challenge, as it still
    // did on 2026-10-11 and on 2026-11-04 (403 on /api/v2/addresses and on getcontractcreation).
    // Derived links are for people; a script reads the same facts from the RPCs above, except
    // Blockdaemon for anything but recent blocks, and the sweep finds a deploy hash from them.
    explorer: 'https://explorer.arc.io',
    contracts: {
      // The canonical MAINNET ERC-8004 pair (the Base / Arbitrum One / X Layer / Celo
      // family), NOT the testnet-era 0x8004A818 set, which has no code on Arc mainnet.
      // Verified 2026-09-16 the way Base taught us to: both are 130-byte EIP-1967 proxies,
      // and a 130-byte proxy proves nothing on its own. Each proxy's implementation slot
      // was read on Arc mainnet and on Base; both point at 0x7274e874...9c02 (identity,
      // 14474 bytes) and 0x16e0fa7f...da34 (reputation, 10491 bytes), and the
      // implementation code hashes match across the two chains. name()/symbol() answered
      // AgentIdentity/AGENT. This comment used to say no ValidationRegistry exists in this
      // family; that was wrong. docs.arc.io lists one at 0x8004Cc8439f36fd5F9F049D9fF86523Df6dAAB58,
      // and read live 2026-10-11 it is a 130-byte proxy with code here since before the
      // network opened, pointing at the same implementation (0xdb31f5d9..., getVersion 2.0.0)
      // as the proxy at that address on Base, with getIdentityRegistry() returning the
      // identity registry below. It is not wired yet, so no validationRegistry is set and KYA
      // is not anchored on-chain here.
      identityRegistry: '0x8004a169fb4a3325136eb29fa0ceb6d2e539a432',
      reputationRegistry: '0x8004BAa17C55a88189AE136b182e5fdA19dE9b63',
      usdc: '0x3600000000000000000000000000000000000000',
      memo: '0x5294E9927c3306DcBaDb03fe70b92e01cCede505', // predeployed Memo, same address as testnet (1228 bytes of code read back)
      multicall3From: '0x522fAf9A91c41c443c66765030741e4AaCe147D0', // predeployed Multicall3From, same address as testnet
      create2Factory: CREATE2_FACTORY,
      cctp: {
        tokenMessenger: '0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d',
        messageTransmitter: '0x81D40F21F12A8F0E3252Bccb954D722d4c464B64',
        verified:
          'developers.circle.com/cctp/references/contract-addresses, read 2026-09-16: the V2 mainnet TokenMessengerV2 and MessageTransmitterV2 rows for Arc (domain 26), matching the docs.arc.io Mainnet tab. Both read back 2175 bytes of code on rpc.mainnet.arc.io the same day. Circle deploys both at the same address on every EVM mainnet it lists; not the testnet pair.',
      },
    },
    confirmations: 1, // deterministic sub-second finality
    stablecoins: ['USDC', 'EURC', 'USYC'],
    settlementTokens: [
      {
        symbol: 'USDC',
        address: '0x3600000000000000000000000000000000000000',
        decimals: 6,
        authorization: 'eip3009',
        domainVersionCandidates: ['2'],
        settlementFeeUsd: 0.03,
        feeBasis:
          'The first real settlement on 2026-09-16 (tx 0xd44287c8, block 21157204) measured 87165 gas at an effective 169.75 gwei, and because Arc\'s gas token IS USDC that is an exact 0.0148 USDC with no price feed involved. The base fee moved from about 35 to about 187 gwei over launch day, so the fee is 2x the measurement: it stops covering cost if the effective gas price passes about 340 gwei, at which point we re-measure and edit this line. The x402-3009 rail also refuses any single settlement projected above 0.05 USDC of gas.',
        verified:
          'The USDC ERC-20 interface over Arc\'s native gas balance, the address docs.arc.io lists for Mainnet (the same address as testnet, a predeploy). Read live 2026-09-16 on rpc.mainnet.arc.io: name() "USDC", symbol() "USDC", version() "2", decimals() 6, DOMAIN_SEPARATOR 0x940506929bba468048a19b567f4f0d534714bc06604b5c3017e5d16785ccdf84, which those fields plus chainId 5042 reproduce exactly. EIP-3009 confirmed by a read-only authorizationState call. Canonical Circle USDC, so it shares the contracts.usdc slot. The ERC-20 face is 6 decimals while the native balance is 18; this entry is the 6.',
      },
    ],
    gateway: {
      facilitator: 'https://gateway-api.circle.com',
      wallet: '0x77777777Dcc4d5A8B6E418Fd04D8997ef11000eE',
      verified:
        'Read live 2026-09-16 from GET https://gateway-api.circle.com/v1/x402/supported: the kind for eip155:5042 is scheme "exact", x402Version 2, extra.name "GatewayWalletBatched", extra.version "1", extra.verifyingContract this address, extra.assets [USDC 0x3600000000000000000000000000000000000000, 6 decimals], minValiditySeconds 604800. docs.arc.io lists the same GatewayWallet for Arc mainnet (GatewayMinter 0x2222222d...C205), and both read back code on rpc.mainnet.arc.io. Circle\'s own Gateway supported-blockchains page did not list Arc mainnet yet that day; the live endpoint is what the rail re-reads before selling, and it refuses if the advertised wallet or asset differs.',
    },
    signerEnvVar: 'ARC_MAINNET_SIGNER_KEY',
    rpcEnvVar: 'ARC_MAINNET_RPC_URL',
    identity: {
      standard: 'ERC-8004',
      erc8004Native: true,
      note:
        'Canonical ERC-8004 identity + reputation registries are live here, deployed by their authors ' +
        '(implementation code matched against Base on 2026-09-16); agent #0, the registry\'s first mint, ' +
        'is ours (tx 0x1d9f5711). The family\'s ValidationRegistry is deployed here too (read live ' +
        '2026-10-11) but not wired yet, so KYA is not anchored on-chain here.',
    },
    payment: {
      x402: true,
      note:
        'x402 settling in USDC on two rails: our own EIP-3009 facilitator (the buyer signs, we broadcast and pay ' +
        'gas that is itself USDC; first settlement 0xd44287c8 on 2026-09-16) and Circle Gateway nanopayments ' +
        '(GatewayWalletBatched; first credit the same day, batched on-chain by Gateway).',
    },
  },
  {
    caip2: 'eip155:5042002',
    id: 'arc',
    name: 'Circle Arc (Testnet)',
    shortName: 'Arc',
    color: '#2775CA',
    role: 'Primary payment rail: gas in USDC, sub-second finality, App Kit unified balance.',
    ecosystem: 'evm',
    testnet: true,
    status: 'live',
    evmChainId: 5042002,
    cctpDomain: 26,
    nativeCurrency: { name: 'USD Coin', symbol: 'USDC', decimals: 18 },
    usdcDecimals: 6, // native USDC is 18 decimals; the ERC-20 interface is 6 (same balance)
    // Arc moved its hosts from arc.network / arcscan.app to arc.io around the mainnet
    // launch. Re-pointed 2026-09-16 after all four new hosts answered eth_chainId 0x4cef52
    // and returned the same revert-data shape as the old ones. The old RPC hosts still
    // answered that day and testnet.arcscan.app 301s to the new explorer with the path
    // intact, so explorer links already published in provenance keep resolving.
    rpcUrls: [
      'https://rpc.testnet.arc.io',
      'https://rpc.blockdaemon.testnet.arc.io',
      'https://rpc.drpc.testnet.arc.io',
      'https://rpc.quicknode.testnet.arc.io',
    ],
    wsUrl: 'wss://rpc.testnet.arc.io',
    explorer: 'https://explorer.testnet.arc.io',
    faucet: 'https://faucet.circle.com',
    contracts: {
      identityRegistry: '0x8004A818BFB912233c491871b3d84c89A494BD9e',
      reputationRegistry: '0x8004B663056A597Dffe9eCcC1965A193B7388713',
      validationRegistry: '0x8004Cb1BF31DAf7788923b405b754f57acEB4272',
      agenticCommerce: '0x0747EEf0706327138c69792bF28Cd525089e4583',
      usdc: '0x3600000000000000000000000000000000000000',
      memo: '0x5294E9927c3306DcBaDb03fe70b92e01cCede505', // Arc predeployed Memo precompile (transaction memos)
      multicall3From: '0x522fAf9A91c41c443c66765030741e4AaCe147D0', // Arc predeployed Multicall3From (batched transactions)
      create2Factory: CREATE2_FACTORY,
      cctp: {
        tokenMessenger: '0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA',
        messageTransmitter: '0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275',
        verified:
          'developers.circle.com/cctp/references/contract-addresses, read 2026-09-10: the V2 TESTNET rows for Arc Testnet (domain 26). Both addresses read back 2175 bytes of code on the Arc testnet RPC the same day. Same addresses on every EVM testnet Circle lists.',
      },
    },
    confirmations: 1, // deterministic sub-second finality
    stablecoins: ['USDC', 'EURC', 'USYC'],
    gateway: {
      facilitator: 'https://gateway-api-testnet.circle.com',
      wallet: '0x0077777d7EBA4688BDeF3E311b846F25870A19B9',
      verified:
        'Read live 2026-09-10 from GET https://gateway-api-testnet.circle.com/v1/x402/supported: the kind for eip155:5042002 is scheme "exact", x402Version 2, extra.name "GatewayWalletBatched", extra.version "1", extra.verifyingContract this address, extra.assets [USDC 0x3600000000000000000000000000000000000000, 6 decimals]. The same address is the GatewayWallet that gateway.ts deposits into. Testnet: nothing settled here is worth anything, and the demo rail in nanopay.ts says so.',
    },
    signerEnvVar: 'ARC_SIGNER_KEY',
    rpcEnvVar: 'ARC_RPC_URL',
    identity: { standard: 'ERC-8004', erc8004Native: true },
    payment: { x402: true, note: 'Gas in USDC, App Kit (Gateway) unified balance, nanopayments.' },
  },
  // The Stellar pair, split the same way celo/celo-sepolia and rhchain/rhchain-testnet
  // are: one descriptor per network, because a single entry cannot carry two SAC
  // addresses, two signers and two sets of provenance. Split while both were still
  // `planned`, deliberately: once a settlement row or a provenance artifact points at an
  // id, renaming that id is a migration rather than a data edit.
  //
  // The env var names do NOT follow the bare-name-means-mainnet convention the EVM chains
  // use. `STELLAR_SIGNER_SECRET` already existed and already meant testnet, so handing
  // that name to pubnet would have turned an existing testnet key into a mainnet signing
  // key the next time anyone pulled, with no error and no prompt. Both networks therefore
  // name themselves. "pubnet" and "testnet" are also Stellar's own words for them.
  //
  // Both were protocol 27 when first verified, by direct RPC probe on 2026-08-15 against
  // each network's own getVersionInfo (soroban/releases/protocol-verification-2026-08-15.json).
  // Neither has stayed there: read live again on 2026-10-01 with getLatestLedger, testnet
  // answered protocol 29 at ledger 4972479 and pubnet answered protocol 29 at ledger
  // 64720040. A protocol number in a comment is a dated observation, never a constant;
  // code that depends on one reads it live.
  {
    caip2: 'stellar:pubnet',
    id: 'stellar',
    name: 'Stellar',
    shortName: 'Stellar',
    color: '#7D00FF',
    role: 'Fast, low-cost settlement: native Circle USDC, Soroban contracts, and an x402 rail where the buyer signs and pays no transaction fee.',
    ecosystem: 'stellar',
    testnet: false,
    // Listed live by a maintainer's call, 2026-08-27 (commit 050073d), and the caveat
    // that used to temper the label closed on 2026-08-27 (UTC): the Soroban x402 rail now
    // SELLS on pubnet. First sale tx f213371c... (ledger 64155370), 0.001 USDC through
    // our own facilitator, the buyer signing a Soroban authorization entry and paying
    // no fee, our fee payer bidding the network's own market rate (the 100-stroop
    // minimum that testnet always accepts loses pubnet's inclusion auction, which is
    // why the first two attempts sat invisible until they expired). The vault story
    // stands: deployed on pubnet, real USDC moved under the on-ledger policy
    // (2026-08-24, contract CB5LYXFK..., see soroban/releases/pubnet-v0.1.0.json).
    // 'live' has never meant no caveats; the remaining one is identity, because
    // ERC-8004 is EVM-only and nothing bridges it here.
    status: 'live',
    evmChainId: null,
    cctpDomain: 27,
    nativeCurrency: { name: 'Lumen', symbol: 'XLM', decimals: 7 },
    usdcDecimals: 7, // Stellar assets use 7 decimals, not the 6 every EVM USDC uses
    // Primary first, then two independent public fallbacks, all three probed live on
    // 2026-09-15 with getLatestLedger (ledger 64431596, protocol 27, answers within one
    // ledger of each other). The Stellar client fails over READS across this list and never
    // a sendTransaction: a resubmitted envelope answers DUPLICATE on the second host, which
    // the rail would read as a decided refusal of a payment that is in fact in flight.
    rpcUrls: [
      'https://mainnet.sorobanrpc.com',
      'https://soroban-rpc.mainnet.stellar.gateway.fm',
      'https://rpc.ankr.com/stellar_soroban',
    ],
    horizonUrls: ['https://horizon.stellar.org'],
    explorer: 'https://stellar.expert/explorer/public',
    contracts: {
      // The AgentSpendPolicy vault, deployed 2026-08-24. wasm sha256
      // 155eb31c1867254eacbf1b7a4755164d15cc6b6f939644705ab6b8df61579239, which is byte
      // for byte the hash the testnet vault carries: same source, same pinned toolchain,
      // same target. Its deploy pair and the payments made under its policy are recorded
      // in soroban/releases/pubnet-v0.1.0.json.
      spendVault: 'CB5LYXFKKTKDDSCM6JO6C4GNRQUFBGSLYDET6Q56JNFJQSMBKH6KWSYP',
      // The code entry behind it, live on pubnet until ledger 66177015 (read 2026-09-15).
      // A new per-agent vault instantiates against this hash for about 0.1 XLM instead of
      // re-uploading the 11,625-byte wasm for about 12 XLM.
      spendVaultWasmHash: '155eb31c1867254eacbf1b7a4755164d15cc6b6f939644705ab6b8df61579239',
      // Every AgentSpendPolicy build we published for pubnet. The owner-call gate accepts a
      // vault outside the registry slots only when its live executable is one of these AND
      // its live owner is the caller's own wallet. v0.1.1 is appended by ops when its
      // release receipt lands, not before.
      knownVaultWasmHashes: [{ hash: '155eb31c1867254eacbf1b7a4755164d15cc6b6f939644705ab6b8df61579239', version: 'v0.1.0' }],
      // walletOwnedVault (SOW 2 D2) and devicePasskeyVault (SOW 2 D3) are deliberately
      // absent: both are testnet deliverables, and a slot is filled only after a deploy
      // receipt exists under soroban/releases/.
      // TrionLabs Stellar 8004, third party, read-only for us. Identity, Reputation and
      // Validation instance entries all read back present on 2026-09-15 and total_agents
      // simulated to 68. A register_with_uri simulation on 2026-09-09 reported the instance
      // and code entries ARCHIVED with a 36.6 XLM restore in the footprint, which is why our
      // own mainnet registration is not done: mcp/scripts/stellar-8004-check.mjs re-reads
      // that state rather than this comment.
      stellar8004: {
        identity: 'CBGPDCJIHQ32G42BE7F2CIT3YW6XRN5ED6GQJHCRZSNAYH6TGMCL6X35',
        reputation: 'CBOIAIMMWAXI57OATLX6BWVDQLCC4YU55HV6MZXFRP6CBSGAMXSTEPPA',
        validation: 'CBT6WWEVEPT2UFGFGVJJ7ELYGLQAGRYSVGDTGMCJTRWXOH27MWUO7UJG',
        verified:
          'Ids from trionlabs/stellar-8004 webapp/packages/sdk/src/core/config.ts (2026-09-08), each instance entry read back with getLedgerEntries on 2026-09-15, and the Identity registry answered total_agents 68 by simulation the same day. Upgradeable behind a 3-day timelock and owned by Trion, so anything read here is labeled third-party and live, never ours and never immutable.',
      },
      //
      // No `usdc` either, and that is not an oversight. On Stellar USDC is a SEP-41
      // Stellar Asset Contract, whose id is DERIVED per network from the classic asset
      // plus the network passphrase. Every consumer of `contracts.usdc` in this codebase
      // is an EVM path that would treat a C... StrKey as a 0x address. When the rail
      // lands, the SAC belongs in `settlementTokens` with the derivation recorded, the
      // same way USDG does on Robinhood Chain.
      // OpenZeppelin's smart account contracts on PUBNET as smart-account-kit deployed them,
      // third party, and the reason a passkey can own a vault with real money behind it. The
      // code is OpenZeppelin's from main@1e513890, not a release tag, deployed by the kit's
      // maintainers; the verifier bytes equal our own v0.7.2 build, and the account differs
      // from v0.7.2 only by doc strings and the order of two functions
      // (soroban/third-party/openzeppelin-smart-account/SOURCES.md). Testnet now runs our own
      // v0.7.2 build instead; pubnet keeps this deployment.
      smartAccount: {
        wasmHash: '1b5f4534a76322da2ad7c745f6900857a6802b0ca79850c35a03561df997785a',
        webauthnVerifier: 'CB7HENHJ7NF34I5FFXQK7D5I3WWQRGB5O5XO77D3NXMT7LM7LOKRQ5YR',
        ed25519Verifier: 'CBOOZV2BK5OETGL4Q4KGEBESPRLJFN7DOFWDT7OZGLD7EQEZUVOWUEMC',
        verified:
          'Taken from smart-account-kit https://github.com/stellar/smart-account-kit/blob/main/docs/deployments-protocol-27-2026-07-09.md (the Mainnet table, deploy account GAAH4OT3..., uploads charged 90.68 XLM) and then READ BACK OFF PUBNET on 2026-09-24 rather than trusted: the WebAuthn verifier CB7HENHJ... and the Ed25519 verifier CBOOZV2B... each answer verify, canonicalize_key and batch_canonicalize_key, and the code entry for wasm hash 1b5f4534... is live on pubnet and exposes execute, __check_auth, __constructor, add_signer and add_policy. Third-party contracts owned by OpenZeppelin: the contracts were audited by OpenZeppelin Security at release candidate v0.7.0, while the smart-account-kit SDK that deploys and drives them declares itself unaudited. Either way anything read from them is labeled third-party and live, never ours.',
      },
      cctp: {
        tokenMessenger: 'CAE2G5Z77UP7GYPYGFOWFGW7C7J6I4YP2AFGSADRKQY62SYUFLPNFTXL',
        messageTransmitter: 'CACMENFFJPJMSDAJQLX4R7K3SFZIW2LJSE3R2UMLGSWHFHS353FVXAZV',
        forwarder: 'CBZL2IH7F6BIDAA3WBNXYKIXSATJGMSW7K5P5MJ6STX5RXN47TZJDF5T',
        verified:
          'developers.circle.com/cctp/references/stellar-contracts, read 2026-09-10: the MAINNET rows for domain 27 (TokenMessengerMinter, MessageTransmitter, CctpForwarder). Stellar mainnet CCTP is live since 2026-05-18 per the release notes. No transfer of ours has crossed here yet; the testnet pair below has.',
      },
    },
    confirmations: 1, // deterministic finality once a ledger closes
    stablecoins: ['USDC', 'EURC'],
    settlementTokens: [
      {
        symbol: 'USDC',
        address: 'CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75',
        classicAsset: 'USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
        decimals: 7,
        authorization: 'soroban-auth',
        // No domainVersionCandidates here either, for the reason the testnet entry gives:
        // Soroban fixes the authorization preimage at the protocol level, so a version
        // candidate would assert the existence of something that does not exist.
        verified:
          'Not pasted, and the ISSUER was verified before the derivation, which matters more ' +
          'on pubnet than on testnet: Horizon lists dozens of assets with the code USDC because ' +
          'anyone may issue one. The issuer account GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN ' +
          'was read live and its home_domain is circle.com, which is the SEP-1 binding between ' +
          'an issuer and a company. The SAC id was then DERIVED with `stellar contract id asset ' +
          '--asset USDC:GA5ZSEJ... --network-passphrase \'Public Global Stellar Network ; September 2015\'` ' +
          'rather than pasted, which is why it differs from testnet\'s CBIELTK6... even though the asset ' +
          'code is the same, and the derived contract was read back live: symbol() USDC, ' +
          'decimals() 7, name() the full canonical asset string naming that same issuer. Kept OUT ' +
          'of contracts.usdc because every consumer of that slot is an EVM path that would read a ' +
          'C... StrKey as a 0x address.',
      },
    ],
    signerEnvVar: 'STELLAR_PUBNET_SIGNER_SECRET',
    rpcEnvVar: 'STELLAR_PUBNET_RPC_URL',
    identity: {
      standard: 'Soroban registry + SEP-10',
      erc8004Native: false,
      note:
        'No native ERC-8004: that standard is EVM-only and nothing bridges it here. A Soroban ' +
        'agent registry DOES exist on pubnet, TrionLabs Stellar-8004 (MIT), Identity ' +
        'CBGPDCJIHQ32G42BE7F2CIT3YW6XRN5ED6GQJHCRZSNAYH6TGMCL6X35, read live 2026-08-26: ' +
        'name "Agent Registry", symbol AGENT, version 0.1.0, total_agents 68. It is NOT a bridge. ' +
        'Since 2026-09-15 we READ it, read-only and labeled third-party (contracts.stellar8004), ' +
        'and we still do not treat it as our identity anchor. Its exported interface contains no function binding an ' +
        'agent to a foreign-chain identity, no CAIP-10 and no chain id; the only places a ' +
        'cross-chain reference could live are the free-form agent_uri and set_metadata, which are ' +
        'assertions by whoever holds the key and are checked by nothing. It mints its own ids in ' +
        'its own space starting at 0 (owner_of(0) resolves), so an id there and an ERC-8004 token ' +
        'id are different identities that happen to be integers. Two further differences worth ' +
        'knowing before wiring anything: it is UPGRADEABLE behind a 51,840-ledger timelock, which ' +
        'ours deliberately is not, and stellar.expert reports its source as unverified.',
    },
    payment: {
      x402: true,
      note:
        'x402 in USDC over the SEP-41 SAC. The buyer signs a Soroban authorization entry rather ' +
        'than a whole transaction, so whoever assembles it pays the network fee. Note the exact ' +
        'claim: the buyer pays no FEE. It still needs XLM to exist at all, 1 for the account ' +
        'reserve and 0.5 more per trustline, which is a Stellar property no rail can remove. ' +
        'An operator who funds an agent with USDC alone will find the account was never created.',
    },
  },
  {
    caip2: 'stellar:testnet',
    id: 'stellar-testnet',
    name: 'Stellar Testnet',
    shortName: 'Stellar test',
    color: '#7D00FF',
    role: 'Stellar rehearsal rail: the same Soroban vault and the same x402 code path as pubnet, in test money.',
    ecosystem: 'stellar',
    testnet: true,
    // beta, not live. In this repo live means wired end to end AND carrying real traffic;
    // this rail settles real transactions in test money, which is the whole point of the
    // word beta. The pubnet entry stays planned until money that matters moves on it.
    status: 'beta',
    evmChainId: null,
    // Circle documents CCTP domain 27 for Stellar. Kept on both entries because the
    // domain identifies the chain, not the network, but note that a Stellar CCTP
    // recipient MUST be routed through Circle's CctpForwarder: the message format has no
    // room for a StrKey type marker, so a direct mint to a G... account is unrecoverable.
    cctpDomain: 27,
    nativeCurrency: { name: 'Lumen', symbol: 'XLM', decimals: 7 },
    usdcDecimals: 7,
    // SDF's testnet RPC first, one independent public fallback second, both probed live on
    // 2026-09-15 (ledger 4680843, protocol 28). Reads fail over across the list; a
    // sendTransaction never does, for the reason the pubnet entry gives.
    rpcUrls: ['https://soroban-testnet.stellar.org', 'https://soroban-rpc.testnet.stellar.gateway.fm'],
    horizonUrls: ['https://horizon-testnet.stellar.org'],
    explorer: 'https://stellar.expert/explorer/testnet',
    faucet: 'https://friendbot.stellar.org',
    contracts: {
      // The AgentSpendPolicy vault, deployed 2026-08-15. wasm sha256
      // 155eb31c1867254eacbf1b7a4755164d15cc6b6f939644705ab6b8df61579239, recorded next to
      // its deploy transaction in soroban/releases/testnet-v0.1.0.json. Under the vault's
      // own policy an under-limit payment settled (3da74634...) and an over-limit one was
      // refused on chain with the contract's typed DailyCapExceeded (12df418f...).
      spendVault: 'CAIL6ECRAB5FUURQ54R7OTZPXRRCDO2S353YT6N6UZUWIBDG2ZOEB4UI',
      // The v0.1.1 code entry (the A3-02 fix), uploaded 2026-10-01 in tx
      // 09d041ab3c0dbae95b902b0c22be8f6587f43542798701db98a09df948119e02 at ledger 4974389.
      // New vaults instantiate against it: the SOW 2 vaults, per-agent vaults and passkey
      // vaults. The flagship vault above stays on v0.1.0, because a vault cannot change its
      // code. Testnet resets would take the code entry with them, which is why the adapter
      // reads its TTL before deploying.
      //
      // Since 2026-12-11 new vaults instantiate against v0.1.2 instead: the same v0.1.1
      // contract source rebuilt on soroban-sdk =30.0.0 (stellar CLI 30.0.1, rustc 1.96.0, macOS
      // arm64), sha256 6bb24241..., 11,414 bytes. Uploaded in tx
      // 9e3185b338bf3264fd908fe9af94bb43c88c19c799e63ea590c0bfbe60a61882 (ledger 6184011) and
      // extended to ledger 8774854 in tx
      // c7eaecdff7fef71bc703ca9e7a2cf0e1c1504d7bb39462ba56ea25704fb9493e, both by the testnet
      // operator GDZXSO4A... (soroban/releases/stellar-testnet-v0.1.2-2026-12-11.json).
      // Every vault deployed before that keeps the code it was deployed with.
      spendVaultWasmHash: '6bb24241f440ad75a42f65a4bda1b71fa9d6609d0f62e5b065637d3637a023c8',
      // Every AgentSpendPolicy build we published for testnet: v0.1.0 (the same hash as
      // pubnet), v0.1.1 and v0.1.2, the last two on testnet only.
      knownVaultWasmHashes: [
        { hash: '155eb31c1867254eacbf1b7a4755164d15cc6b6f939644705ab6b8df61579239', version: 'v0.1.0' },
        { hash: '353e4264f51e6173b9a2a60603239914cbb1456956e912374caf4d9b358db7c0', version: 'v0.1.1' },
        { hash: '6bb24241f440ad75a42f65a4bda1b71fa9d6609d0f62e5b065637d3637a023c8', version: 'v0.1.2' },
      ],
      // The SOW 2 D2 vault: v0.1.1, deployed 2026-10-03 in tx
      // c57f0bf6ba1dad27d23a42612cd11a396fc0af08957b2353ff80a36fe64768c0 (ledger 5001000) with
      // salt 1ee85721... (soroban/releases/stellar-testnet-v0.1.1-2026-10-03.json). Its OWNER,
      // GDIZE6XJ36EDO4G2G674DCHMNRQLHOQN3JH7EZDBIQENOJABPSYL44EQ, is a key the user generated inside
      // Freighter, and Friendbot (not an account of ours) created that account; its operator is
      // our sow2-d2-operator key. The existing flagship vault above keeps its CLI-keystore owner.
      walletOwnedVault: 'CDEU2D4TFDA5XMFI7QMCOGR2O6HWLV2QMOHYVEQDC4Z6REG73HNF2MKT',
      // The SOW 2 D3 vault: v0.1.1, deployed 2026-10-04 in tx
      // fa1080f6787f82bf3ca2b9c41828cd2ee16ee20bb78ee65818cdad5801f82c38 (ledger 5019022) by the
      // hosted testnet signer, which is its operator. Its OWNER is the OpenZeppelin smart account
      // CBII2K5RHXA7QTBXXUG6O3EMR25NOVOL73KMVGWKWGH7PHO7QXDTHMUD (tx 5af017bd..., ledger 5019008,
      // fee-bumped by OpenZeppelin Channels), whose one signer is a passkey the owner created in a
      // browser on the production site, under the WebAuthn verifier below. Read back off the
      // ledger before publication: soroban/releases/testnet-passkey-d3-2026-10-04.json.
      devicePasskeyVault: 'CCTYM23I6UCKKFWHBUWU2GFUSDY6WJEJ3FYSS7WI33DTI5P5HARB72EH',
      // TrionLabs Stellar 8004 on testnet, third party, read-only for us. Our own
      // registration is agent 25 here (tx 6070127842948b6aa26103e270f8e38b670f8c92916edbc691f3cd5f10754b07,
      // 2026-09-08), owner GBMF7MDH...ZZ3, and find_owner(25) read back that owner on
      // 2026-09-15 with total_agents 26.
      stellar8004: {
        identity: 'CDE3K4COIAGWNNJQQLL26SYI3KBJF5FUDHXG5FA6GYDJCG7T5V7FIWZH',
        reputation: 'CBZEAGIEI3HXMDRLF44KLQJQQOH6LCYWWSGJVSYQYQO2HQ6DDGZ7HT55',
        validation: 'CC5USZRO26MOIAVNYTTJDS63C2OBBLREOAOET4CPF2EZWO3YFKLMO3SL',
        verified:
          'Ids from trionlabs/stellar-8004 config.ts (2026-09-08); the Identity interface was fetched from the live testnet contract with `stellar contract info interface`, each instance entry read back with getLedgerEntries on 2026-09-15, and find_owner(25) simulated to our registration key the same day. Testnet resets periodically, so an id here is a rehearsal, never a record.',
      },
      // The passkey-owned vault, deployed 2026-09-19 (tx ccac0b30612a216deea7d84035cac3e3acbb5884c827f60065ed33ff61729fd2,
      // ledger 4760409) against the same code entry as spendVault. Its OWNER is the OpenZeppelin
      // smart account CC5RNXNHKKPAHFP5YEOTZDFOQDQVC6AQKX3EH3W6QKFKGVBAXPVM3RWA (deploy tx
      // dcd3c4227b0a773bf3d825a8fb0c5d37196b9cb7366377bf8a2c76162d3d914c), whose only signer is a
      // WebAuthn-shaped P-256 credential; the operator is the same account STELLAR_TESTNET_SIGNER_SECRET
      // decodes to. set_policy (994b5cb9...) and set_allowed (e371b1b3...) on it were signed with
      // that credential through the smart account's `execute`, and a pay() to an unlisted payee was
      // refused on chain with PayeeNotAllowed (22b33018..., FAILED). Read the word passkey here
      // narrowly: the credential was a SOFTWARE P-256 key generated inside
      // mcp/scripts/stellar-passkey-proof.mjs, not a device authenticator, so /api/stellar/vaults
      // labels this row role 'rehearsal' and it is not SOW 2 D3 evidence (that is
      // devicePasskeyVault, deployed 2026-10-04). Testnet resets periodically, so this is a rehearsal,
      // never a record; the same script reproduces it.
      passkeyVault: 'CBGTXWFBYAOZBR6EN3UK4PTLUAY6BRV2C36D3DPOTE5JSOLQXANS6J6U',
      // OpenZeppelin's smart account contracts on TESTNET, built by us from the audited release
      // line rather than taken from smart-account-kit, so the SoW 2 D3 bar 'a third-party audit
      // at a named version' is checkable against a hash: OpenZeppelin/stellar-contracts tag
      // v0.7.2 (a9c42169...), whose packages/accounts source equals the 'Stellar Contracts RC
      // v0.7.0 Audit' (OpenZeppelin Security, 2026-04-06) fix commit. Rust 1.91.1 + stellar CLI
      // 27.0.0; soroban/third-party/openzeppelin-smart-account/build.sh rebuilds every hash. The
      // code and its audit are OpenZeppelin's. The three code entries were already on testnet
      // when we went to upload them (the same bytes), so the upload was skipped and we extended
      // them; the two verifier INSTANCES are ours, deployed by passkey-deployer with salts
      // derived from the source commit. With doc strings removed the account spec is identical
      // to the kit's 1b5f4534, so smart-account-kit 0.8.0 drives it unchanged. A passkey wallet
      // is instantiated against this hash and the relay refuses any deploy whose executable is
      // different, so the 2026-09-19 rehearsal account (wasm 1b5f4534) no longer passes the
      // relay's checks here, which is intended. Pubnet keeps the kit's own deployment.
      smartAccount: {
        wasmHash: 'a12747ff6c139dc14fc2fd30d200d6bbb5da7b5d59812c047ce1f9cad226b289',
        webauthnVerifier: 'CABPDJH4OPZ6GPOFIFH3QKTUADUDRFD2HPYLRBXRLK4ZBVDHPIESVJPD',
        ed25519Verifier: 'CCKPFIAAUZ2CCOPDABGJPJYG54EI23FO4PA4J253X2JXHMU4R5QCVBI2',
        // smart-account-kit's own testnet instances, which this entry recorded until
        // 2026-10-01 and which the 2026-09-19 rehearsal signed through. Kept only so those
        // transactions still decode; a new wallet is never accepted against them.
        formerWebauthnVerifiers: ['CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F'],
        formerEd25519Verifiers: ['CAAVTMCBXEIBPR64EAASKFXERVPYFZA2JYP5A3BG6PESWEFUJX5IHKN4'],
        verified:
          'Built 2026-10-01 from OpenZeppelin/stellar-contracts v0.7.2 (a9c42169) with Rust 1.91.1 and stellar CLI 27.0.0 (soroban/third-party/openzeppelin-smart-account/receipt-build-2026-10-01.json). The account and verifier code entries were already live on testnet with the same hashes; we extended them (tx 711894901b..., e9a4d5a627...). Our WebAuthn verifier instance was deployed in tx 8c6894a8bc... (ledger 4974910) and our Ed25519 verifier in tx 33642444e7... (ledger 4974913), and stellar contract fetch read all three back with matching sha256 on 2026-10-01. Code and audit OpenZeppelin, verifier instances ours.',
      },
      // XLM's own SAC, derived with `stellar contract id asset --asset native --network
      // testnet` on 2026-09-20 rather than copied from a docs page. Not a settlement token:
      // we never sell in XLM. It is the far side of the Soroswap quote below and the asset
      // a Soroban fee is denominated in, so it is a read, never a price we charge.
      nativeSac: 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC',
      // Soroswap's testnet router. Third party, and the only Soroswap id recorded anywhere
      // in this repository: the factory CDP3HMUH... and the USDC/XLM pair CCBX3NZT... were
      // both read back OUT of this router (get_factory, router_pair_for) on 2026-09-20 and
      // are derived at call time rather than stored, so they cannot drift from it.
      soroswap: {
        router: 'CCJUD55AG6W5HAI5LRVNKAE5WDP5XGZBUDS5WNTIVDU7O264UZZE7BRD',
        verified:
          'Read live on 2026-09-20 with the Stellar CLI 27.1.0 against testnet: `contract info interface` lists router_get_amounts_out, get_factory and router_pair_for; get_factory() answered CDP3HMUH6SMS3S7NPGNDJLULCOXXEPSHY4JKUKMBNQMATHDHWXRRJTBY; router_pair_for(USDC SAC, native SAC) answered CCBX3NZTCQLQFSPG7HBOKL4P2RVPOPVFHDNRTOSCCJWBTPL2GHEH7RQS; and router_get_amounts_out(10000000, [USDC, XLM]) answered ["10000000","94345893"], which is the quote path we use. Soroswap is not ours and this is testnet, where a pool price is whatever a faucet-funded liquidity provider left behind rather than a market rate.',
      },
      cctp: {
        tokenMessenger: 'CDNG7HXAPBWICI2E3AUBP3YZWZELJLYSB6F5CC7WLDTLTHVM74SLRTHP',
        messageTransmitter: 'CBJ6MTCKKZG73PMDZCJMSFRD7DQEMI4FKDH7CGDSV4W6FHCRBCQAVVJY',
        forwarder: 'CA66Q2WFBND6V4UEB7RD4SAXSVIWMD6RA4X3U32ELVFGXV5PJK4T4VSZ',
        verified:
          'developers.circle.com/cctp/references/stellar-contracts, read 2026-09-10: the TESTNET rows for domain 27 (TokenMessengerMinter, MessageTransmitter, CctpForwarder). A Stellar recipient MUST be routed through the CctpForwarder with its StrKey in the hook data; a direct mint to a G... account is unrecoverable.',
      },
    },
    confirmations: 1,
    stablecoins: ['USDC'],
    settlementTokens: [
      {
        symbol: 'USDC',
        address: 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA',
        classicAsset: 'USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5',
        decimals: 7,
        authorization: 'soroban-auth',
        // No domainVersionCandidates, and that absence is asserted by registry.test.ts
        // rather than merely omitted. An EIP-3009 token needs one because its EIP-712
        // domain is per-token and has to be proven against the live separator; Soroban
        // fixes the authorization preimage at the protocol level, so a version candidate
        // here would assert the existence of something that does not exist.
        verified:
          'Not pasted. Derived on 2026-08-15 with `stellar contract id asset --asset ' +
          'USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5 --network testnet`, ' +
          'which is how a SAC id is meant to be obtained: it is a deterministic function of ' +
          'the classic asset plus the network passphrase, so the same asset maps to a ' +
          'different contract on pubnet. The derivation matched the constant @x402/stellar ' +
          'exports, and the contract was then read live for decimals() 7 and symbol() USDC. ' +
          'Three independent agreements before a single unit moved through it. Kept OUT of ' +
          'contracts.usdc because every consumer of that slot is an EVM path that would read ' +
          'a C... StrKey as a 0x address.',
      },
    ],
    signerEnvVar: 'STELLAR_TESTNET_SIGNER_SECRET',
    rpcEnvVar: 'STELLAR_TESTNET_RPC_URL',
    identity: {
      standard: 'Soroban registry + SEP-10',
      erc8004Native: false,
      note:
        'Same as pubnet: no ERC-8004 here, so KYA cannot be anchored and the passport is bridged ' +
        'rather than native. Stellar-8004 has its own testnet deployment, a different contract by ' +
        'a different deployer, Identity CDE3K4COIAGWNNJQQLL26SYI3KBJF5FUDHXG5FA6GYDJCG7T5V7FIWZH, ' +
        'where A-Identity is agent 25 since 2026-09-08. Same caveat as pubnet: we read it, ' +
        'labeled third-party, and it binds no foreign identity.',
    },
    payment: {
      x402: true,
      note: 'Where every x402 change is rehearsed before pubnet sees it. Testnet resets periodically, so a contract here is a rehearsal, never a record.',
    },
  },
  // ── Algorand ─────────────────────────────────────────────────────────────────────────
  // The second non-EVM ecosystem. CAIP-2 references are the REGISTERED 32-char truncated
  // base64 genesis-hash prefixes from the chain-agnostic namespace registry, not the full
  // padded base64 the GoPlausible facilitator uses as its network string: '=' and '/' are
  // not legal CAIP-2 reference characters, so the rail maps between the two forms and the
  // registry stays standards-clean.
  {
    caip2: 'algorand:wGHE2Pwdvd7S12BL5FaOP20EGYesN73k',
    id: 'algorand',
    name: 'Algorand',
    shortName: 'Algorand',
    // The brand mark is monochrome black; a grey chip color is chosen for legibility on
    // both themes, the same call X Layer's black mark already made.
    color: '#8C929C',
    role: 'Agentic-commerce settlement: native Circle USDC, deterministic ~2.8s finality, and an x402 rail where the buyer signs a fee-zero transfer and the group fee is pooled.',
    ecosystem: 'algorand',
    testnet: false,
    // live as of 2026-08-30: the bar this entry was told to meet was "a real mainnet
    // payment recorded", and it was, the same day the rail shipped. First sale tx
    // YNNA54CXZGWBGL5ILYBV4K5RI26KTALIGWGXX6MJOORDAEEUPCWQ (round 64547231): 0.001 USDC
    // for verify_agent, the buyer signing a fee-zero transfer, the GoPlausible
    // facilitator broadcasting the pooled-fee group, and the sale counted only after our
    // own indexer read of the transfer. Both sides of that payment are ours, and the
    // provenance entry says so; live has never meant no caveats.
    status: 'live',
    evmChainId: null,
    // Circle's CCTP supported-domains table has no Algorand entry (checked 2026-08-30):
    // USDC here is Circle-issued natively but moves in and out via Circle Mint and
    // exchanges, not CCTP. Any unified-balance story must exclude this chain.
    cctpDomain: null,
    nativeCurrency: { name: 'Algo', symbol: 'ALGO', decimals: 6 },
    usdcDecimals: 6,
    rpcUrls: ['https://mainnet-api.4160.nodely.dev'],
    explorer: 'https://allo.info',
    contracts: {
      // No `usdc` here on purpose, for the Stellar reason in a new costume: on Algorand
      // USDC is an ASA addressed by a uint64 id, not a contract address, and every
      // consumer of `contracts.usdc` is an EVM path that would read it as 0x hex. The
      // ASA id lives in settlementTokens[].address as a decimal string instead.
      //
      // The AgentSpendPolicy vault, deployed 2026-08-30 as the policy's THIRD
      // implementation (Solidity, Rust/Soroban, now Algorand Python). Application id
      // 3688854723, account PWYYPJP52LI2SC6FGB7NTWBR2STDS5NUVJBSAIEYNC2TRCHAWGGZ4FVXZ4,
      // approval sha256 665c8f7e...; source and TEAL committed under
      // algorand/contracts/agent-spend-policy/, evidence in the provenance entry.
      // Recorded by app ID because that is how the AVM addresses an application.
      spendVault: '3688854723',
    },
    confirmations: 1, // a transaction included in a block is final; no reorgs by design
    stablecoins: ['USDC'],
    settlementTokens: [
      {
        symbol: 'USDC',
        address: '31566704',
        decimals: 6,
        authorization: 'algorand-group',
        // No domainVersionCandidates: like soroban-auth, the authorization is the
        // chain's, not the token's - a fee-zero signed transfer inside a pooled-fee
        // atomic group - so there is no per-token signing domain to prove.
        verified:
          'Read live 2026-08-30 from the public indexer (/v2/assets/31566704): name USDC, ' +
          'unit-name USDC, decimals 6, creator 2UEQTE5QDNXPI7M3TU44G6SYKLFWLPQO7EBZM7K7MHMQQMFI4QJPLHQFHM, ' +
          'and cross-checked against Circle\'s own USDC-on-Algorand page documenting ASA 31566704. ' +
          'Kept OUT of contracts.usdc because an ASA id is a uint64, not an address, and every ' +
          'consumer of that slot expects 0x hex.',
      },
    ],
    signerEnvVar: 'ALGORAND_MAINNET_SIGNER_MNEMONIC',
    rpcEnvVar: 'ALGORAND_MAINNET_RPC_URL',
    identity: {
      standard: 'did:algo',
      erc8004Native: false,
      note:
        'No ERC-8004 registry was found on Algorand as of 2026-08-30, and no ARC defines an ' +
        'agent identity registry; the Foundation maintains the did:algo DID method and the ' +
        'ecosystem identity work (GoPlausible DIDs, NFDomains) targets people and services, ' +
        'not agent registration. An agent\'s passport is therefore bridged from an EVM chain ' +
        'rather than anchored here, KYA included, and this note changes only when a registry ' +
        'we can verify exists.',
    },
    payment: {
      x402: true,
      note:
        'x402 v2 "exact" scheme in USDC. The buyer signs an ASA transfer with fee ZERO and a ' +
        'fee-paying transaction joins it in one atomic group, so the buyer needs no ALGO for ' +
        'fees. The exact claim ends there: receiving USDC at all requires the account to be ' +
        'opted in to the ASA (0.1 ALGO minimum-balance step), which is Algorand\'s trustline ' +
        'equivalent and no rail can remove it. Settlement runs through the GoPlausible ' +
        'facilitator (the Foundation-backed rail this ecosystem standardized on), and no ' +
        'payment counts as settled until we have read the transfer back from the indexer ' +
        'ourselves.',
    },
  },
  {
    caip2: 'algorand:SGO1GKSzyE7IEPItTxCByw9x8FmnrCDe',
    id: 'algorand-testnet',
    name: 'Algorand Testnet',
    shortName: 'Algorand test',
    color: '#8C929C',
    role: 'Algorand rehearsal rail: the same x402 code path as mainnet, in test money.',
    ecosystem: 'algorand',
    testnet: true,
    status: 'beta',
    evmChainId: null,
    cctpDomain: null,
    nativeCurrency: { name: 'Algo', symbol: 'ALGO', decimals: 6 },
    usdcDecimals: 6,
    rpcUrls: ['https://testnet-api.4160.nodely.dev'],
    explorer: 'https://lora.algokit.io/testnet',
    faucet: 'https://lora.algokit.io/testnet/fund',
    contracts: {},
    confirmations: 1,
    stablecoins: ['USDC'],
    settlementTokens: [
      {
        symbol: 'USDC',
        address: '10458941',
        decimals: 6,
        authorization: 'algorand-group',
        verified:
          'Read live 2026-08-30 from the public testnet indexer (/v2/assets/10458941): name ' +
          'USDC, unit-name USDC, decimals 6, creator VETIGP3I6RCUVLVYNDW5UA2OJMXB5WP6L6HJ3RWO2R37GP4AVETICXC55I, ' +
          'matching the testnet ASA Circle documents for its faucet. Same rule as mainnet: an ' +
          'ASA id is a uint64, so it stays out of contracts.usdc.',
      },
    ],
    signerEnvVar: 'ALGORAND_TESTNET_SIGNER_MNEMONIC',
    rpcEnvVar: 'ALGORAND_TESTNET_RPC_URL',
    identity: {
      standard: 'did:algo',
      erc8004Native: false,
      note:
        'Same as mainnet: no agent registry found here, no KYA anchoring, passport bridged ' +
        'from an EVM chain. Testnet exists for the payment rail rehearsal, not identity.',
    },
    payment: {
      x402: true,
      note: 'Where the Algorand x402 path is rehearsed before mainnet sees it, against the facilitator\'s own testnet network.',
    },
  },
  {
    caip2: 'eip155:8453',
    id: 'base',
    name: 'Base',
    shortName: 'Base',
    color: '#0052FF',
    role: 'Coinbase-ecosystem EVM rail: canonical ERC-8004 registries live, agent #73232 registered by A-Identity (still held by a retired address, so not ours any more), and x402 selling through Circle Gateway nanopayments; our own EIP-3009 facilitator has been paused here since 2026-11-11.',
    ecosystem: 'evm',
    testnet: false,
    status: 'live',
    evmChainId: 8453,
    cctpDomain: 6,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    usdcDecimals: 6,
    // publicnode second: the default host rate-limited a handful of read-only calls
    // during the 2026-08-28 verification pass, and the fallback transport is built
    // over the whole list.
    rpcUrls: ['https://mainnet.base.org', 'https://base-rpc.publicnode.com'],
    explorer: 'https://basescan.org',
    contracts: {
      // The canonical ERC-8004 pair, deployed by the ERC-8004 authors as EIP-1967
      // proxies. Verified 2026-08-28 the hard way this chain demands (see the identity
      // note's trap): each proxy's implementation SLOT was read on Base and on Arbitrum
      // One, both point at the same implementation addresses (0x7274e874...9c02 for
      // identity, 0x16e0fa7f...da34 for reputation), and the implementation code is
      // byte-identical on both chains (14474 and 10491 bytes, matching hashes).
      // Registration here is permissionless; we deployed none of it.
      identityRegistry: '0x8004a169fb4a3325136eb29fa0ceb6d2e539a432',
      reputationRegistry: '0x8004BAa17C55a88189AE136b182e5fdA19dE9b63',
      usdc: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', // native Circle USDC on Base
      create2Factory: CREATE2_FACTORY,
      cctp: {
        tokenMessenger: '0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d',
        messageTransmitter: '0x81D40F21F12A8F0E3252Bccb954D722d4c464B64',
        verified:
          'developers.circle.com/cctp/references/contract-addresses, read 2026-09-10: the V2 mainnet TokenMessengerV2 and MessageTransmitterV2 rows for this chain. Circle deploys both at the same address on every EVM mainnet it lists.',
      },
    },
    confirmations: 3,
    stablecoins: ['USDC', 'USDT', 'PYUSD'],
    settlementTokens: [
      {
        symbol: 'USDC',
        address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
        decimals: 6,
        authorization: 'eip3009',
        domainVersionCandidates: ['2'],
        settlementFeeUsd: 0.005,
        feeBasis:
          'A real settlement measured 102828 gas at an effective 0.006 gwei on 2026-08-27 UTC (tx 0xb59ae67c, block 50540810), costing 0.000000617 ETH L2 plus a 0.00000000094 ETH L1 data fee, roughly $0.0025. The fee is 2x that, the same headroom logic as Arbitrum One: Base\'s base fee sits near a floor rather than moving, so buying more headroom against it buys nothing. It stops covering cost if ETH roughly doubles AND gas doubles, at which point we re-measure and edit this line.',
        // Our EIP-3009 facilitator has sold nothing here since this day: the key that paid its
        // gas was retired, and the new gas-only key holds no ETH on Base yet. Circle Gateway
        // (below) still sells here, so the chain still takes USDC. Delete the line the day
        // X402_3009_NETWORKS lists Base again.
        pausedSince: '2026-11-11',
        verified:
          'Native Circle USDC on Base mainnet, the same address the descriptor already carried for contracts.usdc. Read live 2026-08-28: name() "USD Coin", symbol() "USDC", version() "2", decimals() 6, DOMAIN_SEPARATOR 0x02fa7265e7c5d81118673727957699e4d68f74cd74b7db77da710fe8a2c7834f, which those four fields reproduce exactly. EIP-3009 confirmed by a read-only authorizationState call. Canonical Circle USDC, so it legitimately shares the contracts.usdc slot.',
      },
    ],
    gateway: {
      facilitator: 'https://gateway-api.circle.com',
      wallet: '0x77777777Dcc4d5A8B6E418Fd04D8997ef11000eE',
      verified:
        'Read live 2026-09-10 from GET https://gateway-api.circle.com/v1/x402/supported: the kind for eip155:8453 is scheme "exact", x402Version 2, extra.name "GatewayWalletBatched", extra.version "1", extra.verifyingContract this address, extra.assets [USDC 0x833589fcd6edb6e08f4c7c32d4f71b54bda02913, 6 decimals], minValiditySeconds 604800. The same wallet address serves every Gateway mainnet chain. Nanopayments has been on mainnet since 2026-04-29 (Circle release notes); Base is in the Gateway supported-blockchains table with Nanopayments = Yes. The rail re-reads this endpoint before selling and refuses if the advertised wallet or asset differs.',
    },
    signerEnvVar: 'BASE_SIGNER_KEY',
    rpcEnvVar: 'BASE_RPC_URL',
    identity: {
      standard: 'ERC-8004',
      erc8004Native: true,
      note:
        'Canonical ERC-8004 identity + reputation registries are live here, deployed by ' +
        'their authors; agent #73232 was registered by A-Identity (minted 2026-08-27 UTC, tx 0xb428bf8e) ' +
        'and is still held by an address A-Identity retired on 2026-11-11, ' +
        'so it is not ours any more (ownerOf/tokenURI read back live). TRAP BEFORE PASTING ADDRESSES: Arc\'s three registry ' +
        'addresses all have code on Base mainnet, 130 bytes each, which is minimal-proxy ' +
        'sized and delegates to a NON-canonical implementation. Same address, different ' +
        'contract. An eth_getCode check therefore answers yes here and means nothing; the ' +
        'canonical pair above was verified by reading each proxy\'s EIP-1967 implementation ' +
        'slot and matching the implementation code byte for byte against Arbitrum One ' +
        '(2026-08-28), not by observing that something is deployed.',
    },
    payment: {
      x402: true,
      note:
        'x402 settled in native Circle USDC through our own first-party EIP-3009 ' +
        'facilitator: the buyer signs, we broadcast and pay the gas. The signing domain is ' +
        'proven against the live DOMAIN_SEPARATOR, and the first settlement landed ' +
        '2026-08-27 UTC (tx 0xb59ae67c) with the receipt carrying the matching Transfer log. ' +
        'That rail has been paused here since 2026-11-11, until the new gas-only key holds ETH on Base; ' +
        'Circle Gateway nanopayments still sell here.',
    },
  },
  {
    caip2: 'eip155:4663',
    id: 'rhchain',
    name: 'Robinhood Chain',
    shortName: 'Robinhood Chain',
    color: '#0F9D30',
    role: 'Robinhood\'s own L2 for tokenized real-world assets: canonical ERC-8004 identity + reputation live, agent #0 minted, and paid trust calls settling in USDG through our own first-party x402 facilitator.',
    ecosystem: 'evm',
    // LIVE since 2026-08-13: identity is minted here AND money moves here. Four real
    // settlements that day, one per sellable tool, each proven by a receipt plus a
    // matching USDG Transfer log (first: 0xbb41c7aa..., block 35439881); two more followed,
    // six in all when the payTo inflows were re-read on 2026-10-11. The buyer paid no gas;
    // we broadcast. That is the same bar X Layer and Celo had to clear.
    status: 'live',
    testnet: false,
    evmChainId: 4663,
    cctpDomain: null,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    usdcDecimals: 6,
    // The documented public endpoint. Robinhood describes it as rate limited and meant for
    // wallet connectivity and quick tests, so production traffic needs the env override
    // (an Alchemy or QuickNode key).
    rpcUrls: ['https://rpc.mainnet.chain.robinhood.com'],
    explorer: 'https://robinhoodchain.blockscout.com',
    contracts: {
      // The canonical MAINNET ERC-8004 family, the same addresses as X Layer (identity)
      // and Celo (identity + reputation). Nobody had to deploy these for us: verified
      // live 2026-08-12 with eth_getCode (both are ERC1967 proxies) plus a REAL read on
      // each - name()/symbol() answered AgentIdentity/AGENT, getClients(1) returned a
      // clean empty. This comment used to say no ValidationRegistry exists in this mainnet
      // family; that was wrong. Read live 2026-10-11, the family's ValidationRegistry
      // address (0x8004Cc84...) is a 130-byte proxy here whose getIdentityRegistry()
      // returns the identity registry below, though its implementation differs from the
      // one behind the same address on Base. It is not wired, so none is asserted and KYA
      // is not anchored on-chain here.
      // Still NO usdc on purpose: no canonical stablecoin is documented for this chain.
      identityRegistry: '0x8004a169fb4a3325136eb29fa0ceb6d2e539a432',
      reputationRegistry: '0x8004BAa17C55a88189AE136b182e5fdA19dE9b63',
      create2Factory: CREATE2_FACTORY,
    },
    confirmations: 3,
    stablecoins: ['USDG'],
    settlementTokens: [
      {
        symbol: 'USDG',
        address: '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168',
        decimals: 6,
        authorization: 'eip3009',
        // USDG exposes neither version() nor eip712Domain() (both revert), so the domain
        // version cannot be read from the chain. '1' is the candidate that reproduces the
        // live DOMAIN_SEPARATOR; it is proven at runtime, never trusted from here.
        domainVersionCandidates: ['1'],
        settlementFeeUsd: 0.02,
        feeBasis:
          'A real settlement measured 102495 gas at an effective 0.044746 gwei on 2026-08-13 (tx 0xbb41c7aa), costing 0.0000046 ETH, roughly $0.009. The fee carries headroom for gas and ETH price moves; we have no price feed we verify and will not invent one.',
        verified:
          'Paxos Global Dollar at the address Paxos documents for chain 4663 (docs.paxos.com/guides/stablecoin/usdg/mainnet); Robinhood is a Global Dollar Network founding member and uses USDG in its Earn product. Read live 2026-08-12: name() "Global Dollar", decimals() 6, supply ~353M, DOMAIN_SEPARATOR 0x7a3d7400b27830f4f91c2c16a082486d67c1befecaec2f53b33f1f35d5b62036. EIP-3009 confirmed by selector probe: transferWithAuthorization (0xe3ee160e) reverts with a signature-validation error while an unknown selector reverts 0x800ab12c. EIP-2612 permit is present too. NOT placed in contracts.usdc: it is not Circle USDC, and that slot is what every generic USDC path reads.',
      },
    ],
    signerEnvVar: 'RHCHAIN_SIGNER_KEY',
    rpcEnvVar: 'RHCHAIN_RPC_URL',
    identity: {
      standard: 'ERC-8004',
      erc8004Native: true,
      note: 'Identity + Reputation registries LIVE (same canonical addresses as X Layer/Celo); agent #0, the registry\'s first mint, is ours (2026-08-12). A ValidationRegistry proxy is deployed here too (read live 2026-10-11) but not wired, so KYA is not anchored on-chain here.',
    },
    payment: {
      x402: true,
      note: 'x402 settling in USDG (Paxos Global Dollar) through our own first-party EIP-3009 facilitator: the buyer signs, we broadcast and pay the gas. We run our own so one code path and one receipt standard cover every EVM chain it sells on (since 2026-11-11, here and Arc Mainnet); other facilitators serve this chain too.',
    },
  },
  {
    caip2: 'eip155:46630',
    id: 'rhchain-testnet',
    name: 'Robinhood Chain Testnet',
    shortName: 'Robinhood Chain Testnet',
    // Robinhood's brand green is #00C805, which is too light to read as chip text on its own
    // tint in a light theme. This is a darkened variant of it, not a different brand.
    color: '#0F9D30',
    role: 'Robinhood Chain rehearsal rail: the canonical ERC-8004 registry set is live here, and agent #0 is ours on testnet as it is on mainnet.',
    ecosystem: 'evm',
    testnet: true,
    status: 'beta',
    evmChainId: 46630,
    // Not documented for this chain. Verify with Circle before wiring any CCTP path.
    cctpDomain: null,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    usdcDecimals: 6,
    rpcUrls: ['https://rpc.testnet.chain.robinhood.com'],
    explorer: 'https://explorer.testnet.chain.robinhood.com',
    faucet: 'https://faucets.chain.link/robinhood-testnet',
    contracts: {
      // The canonical ERC-8004 set, SAME addresses as Arc/Celo Sepolia. Identity and
      // reputation (proxies + impls) were already on this chain; the missing
      // ValidationRegistry implementation was deployed 2026-08-11 by replaying the
      // canonical Safe-Singleton-Factory calldata (mcp/scripts/rh-testnet-deploy-8004.mjs).
      // Verified with eth_getCode plus REAL reads on each proxy: name()/symbol()
      // answered AgentIdentity/AGENT, getClients(1) and getAgentValidations(1)
      // returned clean empties. Still NO usdc on purpose: no canonical stablecoin is
      // documented for Robinhood Chain, and inventing one would poison a payment path.
      identityRegistry: '0x8004A818BFB912233c491871b3d84c89A494BD9e',
      reputationRegistry: '0x8004B663056A597Dffe9eCcC1965A193B7388713',
      validationRegistry: '0x8004Cb1BF31DAf7788923b405b754f57acEB4272',
      create2Factory: CREATE2_FACTORY,
    },
    confirmations: 3, // same Orbit stack as Arbitrum, so the same soft-finality assumption
    stablecoins: ['USDC.e'],
    settlementTokens: [
      {
        symbol: 'USDC.e',
        address: '0x71c6e1c209A4e3d4bd9911B2d53c98023A56C32F',
        decimals: 6,
        authorization: 'eip3009',
        domainVersionCandidates: ['2'],
        verified:
          'The canonical-bridge representation of Circle\'s Ethereum Sepolia USDC, derived live from this chain\'s own L2 gateway router (calculateL2TokenAddress) rather than typed in. Read live 2026-08-12: a Circle FiatTokenV2 reporting name() "USDC", symbol() "USDC.e", version() "2", decimals() 6, DOMAIN_SEPARATOR 0x192d8b03ad93f320f0da829eee0e1caf8b61842c2a226fe9977c0f209e09f712, which the four fields reproduce exactly. Kept OUT of contracts.usdc because it is a bridged twin, not canonical Circle USDC, and that slot is what every generic USDC path reads.',
      },
    ],
    signerEnvVar: 'RHCHAIN_TESTNET_SIGNER_KEY',
    rpcEnvVar: 'RHCHAIN_TESTNET_RPC_URL',
    identity: {
      standard: 'ERC-8004',
      erc8004Native: true,
      note: 'Identity + Reputation + Validation registries LIVE at the canonical cross-chain addresses.',
    },
    payment: {
      x402: true,
      note: 'Rehearsal of the mainnet USDG rail on the same EIP-3009 code path, settling in bridged USDC.e. No canonical USDC exists here, so contracts.usdc stays empty.',
    },
  },
  {
    caip2: 'eip155:42161',
    id: 'arbitrum',
    name: 'Arbitrum One',
    shortName: 'Arbitrum',
    color: '#28A0F0',
    role: 'DeFi gateway: large protocol ecosystem, ERC-8004 agent #1259 registered by A-Identity (still held by a retired address, so not ours any more), and x402 in native Circle USDC through our own EIP-3009 facilitator, paused here since 2026-11-11.',
    ecosystem: 'evm',
    testnet: false,
    // LIVE since 2026-08-13, and it cleared the same bar as the others rather than a
    // softer one: agent #1259 was minted here AND money moved here (first settlement
    // 0x69abb8a9, block 494160024, a real USDC transfer proven by its receipt). It was
    // beta for a few hours in between, when identity was real and no rail settled yet.
    // Since 2026-11-11 no rail of ours sells here (EIP-3009 paused); it stays live on that
    // record, as X Layer did after its delisting.
    status: 'live',
    evmChainId: 42161,
    cctpDomain: 3,
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    usdcDecimals: 6,
    rpcUrls: ['https://arb1.arbitrum.io/rpc'],
    explorer: 'https://arbiscan.io',
    contracts: {
      // The canonical ERC-8004 pair, verified live 2026-08-13 with eth_getCode on three
      // independent RPCs plus a real read (name() "AgentIdentity", symbol() "AGENT",
      // getClients(1) empty). Same addresses as X Layer, Celo and Robinhood Chain: the
      // deterministic deployment is the whole point, so one agent id means one thing.
      // We deployed none of it; registration here is permissionless.
      identityRegistry: '0x8004a169fb4a3325136eb29fa0ceb6d2e539a432',
      reputationRegistry: '0x8004BAa17C55a88189AE136b182e5fdA19dE9b63',
      usdc: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831', // native Circle USDC on Arbitrum One
      create2Factory: CREATE2_FACTORY,
      cctp: {
        tokenMessenger: '0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d',
        messageTransmitter: '0x81D40F21F12A8F0E3252Bccb954D722d4c464B64',
        verified:
          'developers.circle.com/cctp/references/contract-addresses, read 2026-09-10: the V2 mainnet TokenMessengerV2 and MessageTransmitterV2 rows for this chain. Circle deploys both at the same address on every EVM mainnet it lists.',
      },
    },
    confirmations: 3,
    stablecoins: ['USDC', 'USDT'],
    settlementTokens: [
      {
        symbol: 'USDC',
        address: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
        decimals: 6,
        authorization: 'eip3009',
        domainVersionCandidates: ['2'],
        settlementFeeUsd: 0.005,
        feeBasis:
          'A real settlement measured 103569 gas at an effective 0.02 gwei on 2026-08-13 (tx 0x69abb8a9), costing 0.00000207 ETH, roughly $0.004. The fee is 1.28x that, and the headroom is deliberately thinner than Robinhood Chain\'s because this chain\'s base fee has sat at its 0.02 gwei floor rather than moving: buying 2x headroom against a pinned floor buys nothing. It stops covering cost if ETH roughly doubles or gas passes about 133000, at which point we re-measure and edit this line.',
        // Our EIP-3009 facilitator has sold nothing here since this day: the key that paid its
        // gas was retired, and the new gas-only key holds no ETH on Arbitrum One yet. It is
        // the only rail of ours here (no Circle Gateway), so nothing of ours sells here now.
        // Delete the line the day X402_3009_NETWORKS lists Arbitrum One again.
        pausedSince: '2026-11-11',
        verified:
          'Native Circle USDC on Arbitrum One, the same address the descriptor already carried for contracts.usdc. Read live 2026-08-13: name() "USD Coin", symbol() "USDC", version() "2", decimals() 6, DOMAIN_SEPARATOR 0x08d11903f8419e68b1b8721bcbe2e9fc68569122a77ef18c216f10b3b5112c78, which those four fields reproduce exactly. EIP-3009 confirmed by a read-only authorizationState call. Unlike Robinhood Chain this IS canonical Circle USDC, so it is the one settlement token that legitimately shares the contracts.usdc slot.',
      },
    ],
    documentedTokens: [
      {
        symbol: 'USDG',
        name: 'Global Dollar',
        address: '0x004B506865409877C9fA29bfb1ebA929984B9bbC',
        decimals: 6,
        issuer: 'Paxos',
        domainVersionCandidates: ['1'],
        verified:
          'Paxos documents this address for Arbitrum Mainnet (docs.paxos.com/guides/stablecoin/usdg/mainnet). Read live 2026-10-01: name() "Global Dollar", symbol() "USDG", decimals() 6, totalSupply about 13.99M, DOMAIN_SEPARATOR 0x7391a9981c0db2d0877a1675128126c7c69badfeb3a80f6d1e194720ce92aefa, authorizationState answers (EIP-3009), version() reverts as it does on Robinhood Chain. Not a settlement token: our rail here settles in native USDC.',
      },
    ],
    signerEnvVar: 'ARB_SIGNER_KEY',
    rpcEnvVar: 'ARB_RPC_URL',
    identity: {
      standard: 'ERC-8004',
      erc8004Native: true,
      // Verified 2026-08-13 with eth_getCode on three independent RPCs: the canonical
      // identity and reputation registries ARE already live here, deployed by the ERC-8004
      // authors. What is missing is ours, not theirs, so the note says which.
      note: 'Canonical ERC-8004 identity + reputation registries are live here (deployed by their authors, not by us); agent #1259 was registered by A-Identity and is still held by an address A-Identity retired on 2026-11-11, so it is not ours any more. The family\'s ValidationRegistry is deployed here too (read live 2026-10-11) but not wired, so KYA is not anchored on-chain here.',
    },
    payment: {
      x402: true,
      note: 'x402 settled in native Circle USDC through our own first-party EIP-3009 facilitator: the buyer signs, we broadcast and pay the gas. The fee is lower here than on Robinhood Chain because the gas measurably is. Paused here since 2026-11-11, until the new gas-only key holds ETH on Arbitrum One.',
    },
  },
  {
    caip2: 'eip155:196',
    id: 'xlayer',
    name: 'OKX X Layer',
    shortName: 'X Layer',
    // OKX's brand is black/white, which is unreadable as chip text in one of the two
    // themes, so this is a neutral mid-grey rather than a brand claim.
    color: '#8A8F98',
    role: 'OKX.AI marketplace rail: identity reads live from OKX ERC-8004; the Trust Oracle settled x402 calls here in USD₮0 until OKX.AI delisted it on 2026-09-26.',
    ecosystem: 'evm',
    testnet: false,
    status: 'live',
    evmChainId: 196,
    // developers.circle.com/cctp/concepts/supported-chains-and-domains, read 2026-09-10:
    // X Layer is domain 37 (CCTP V2 since 2026-08-04 per the release notes). The USDC
    // address for payments is still unverified here, so the cctp block below is what a
    // bridge INTO this chain needs (mint recipient side) and nothing more is claimed.
    cctpDomain: 37,
    nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
    usdcDecimals: 6,
    rpcUrls: ['https://rpc.xlayer.tech'],
    explorer: 'https://www.oklink.com/xlayer',
    contracts: {
      // OKX.AI's live ERC-8004 IdentityRegistry (verified: our ASP identities #6271/#8913
      // resolve via ownerOf; tokenURI serves the OKX CDN agent card). No usdc is asserted:
      // the ASP's 120 x402 settlements (2026-07-17 to 2026-07-24) were in USD₮0 through
      // OKX's own x402 layer, not a rail of ours, and every one was paid by the wallet that
      // owns #6271 (receipts re-read 2026-10-11).
      identityRegistry: '0x8004a169fb4a3325136eb29fa0ceb6d2e539a432',
      create2Factory: CREATE2_FACTORY,
      cctp: {
        tokenMessenger: '0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d',
        messageTransmitter: '0x81D40F21F12A8F0E3252Bccb954D722d4c464B64',
        verified:
          'developers.circle.com/cctp/references/contract-addresses, read 2026-09-10: the V2 mainnet TokenMessengerV2 and MessageTransmitterV2 rows for this chain. Circle deploys both at the same address on every EVM mainnet it lists.',
      },
    },
    confirmations: 5,
    stablecoins: ['USDC', 'USDT'],
    signerEnvVar: 'XLAYER_SIGNER_KEY',
    rpcEnvVar: 'XLAYER_RPC_URL',
    identity: { standard: 'ERC-8004', erc8004Native: true, note: 'OKX.AI identity registry LIVE (read-side wired); agents #6271 and #8913 are ours. A ValidationRegistry proxy is deployed here too (read live 2026-10-11) but not wired.' },
    payment: { x402: true, note: 'x402 in USD₮0 through OKX\'s x402 layer: 120 settlements from 2026-07-17 to 2026-07-24, all paid by our own wallet. OKX.AI delisted the listing on 2026-09-26 and the ASP answered in free mode on 2026-10-11, so nothing is selling here now.' },
  },
  {
    caip2: 'eip155:42220',
    id: 'celo',
    name: 'Celo',
    shortName: 'Celo',
    color: '#FCFF52',
    role: 'Stablecoin-native EVM L2: ERC-8004 identity live, x402 USDC settlement via the first-party Celo facilitator, gas payable in stablecoins.',
    ecosystem: 'evm',
    testnet: false,
    status: 'live',
    evmChainId: 42220,
    cctpDomain: null, // Celo is not a CCTP domain; USDC arrives natively (Circle mint below)
    nativeCurrency: { name: 'Celo', symbol: 'CELO', decimals: 18 },
    usdcDecimals: 6,
    rpcUrls: ['https://forno.celo.org'],
    explorer: 'https://celoscan.io',
    contracts: {
      // ERC-8004 pair verified live 2026-08-09: eth_getCode on both (EIP-1967 proxies
      // sharing one implementation with the Celo Sepolia pair below) plus a REAL read on
      // each - ownerOf(1) resolved an owner on the IdentityRegistry, and
      // getClients(1)/getSummary(1, clients) returned real feedback (count 14, avg 88)
      // from the ReputationRegistry. The IdentityRegistry is the SAME CREATE2 address as
      // X Layer's entry above. This comment used to say there is no ValidationRegistry on
      // Celo; that was wrong. Read live 2026-10-11, the family's ValidationRegistry address
      // (0x8004Cc84...) is a proxy here whose getIdentityRegistry() returns the identity
      // registry below. It is not wired, so no address is asserted for it and KYA is not
      // anchored on-chain here - the identity note below says so.
      identityRegistry: '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432',
      reputationRegistry: '0x8004BAa17C55a88189AE136b182e5fdA19dE9b63',
      usdc: '0xcebA9300f2b948710d2653dD7B07f33A8B32118C', // native Circle USDC on Celo (EIP-712 domain name "USDC", version "2" - read live)
      create2Factory: CREATE2_FACTORY,
      // Self Protocol's Agent ID registry (ERC-8004 proof-of-human extension), THIRD PARTY
      // and an upgradeable proxy owned by Self. Verified live 2026-09-09: eth_getCode
      // present, maxAgentsPerHuman() = 10, requireHumanProof() = true, and real reads on
      // agent 1 (hasHumanProof true, isProofFresh true, agentIdToAgentKey -> agentKeyToAgentId
      // round trip, sameHuman(1,1) true, sameHuman(1,2) false). Read-only for us.
      selfAgentRegistry: '0xaC3DF9ABf80d0F5c020C06B04Cced27763355944',
      // eth_getCode 2026-11-18: 3808 bytes. One aggregate3 eth_call read ownerOf(1..260) on
      // the Self registry above in about 300 ms, which is how a linked-mode holder is found.
      multicall3: MULTICALL3,
    },
    confirmations: 3,
    // cUSD was rebranded USDm (same contract, 0x765DE816845861e75A25fCA122bb6898B8B1282a).
    stablecoins: ['USDC', 'USDT', 'USDm'],
    signerEnvVar: 'CELO_SIGNER_KEY',
    rpcEnvVar: 'CELO_RPC_URL',
    identity: {
      standard: 'ERC-8004',
      erc8004Native: true,
      note: 'Identity + Reputation registries LIVE (read-side wired). A ValidationRegistry proxy is deployed here too (read live 2026-10-11) but not wired, so KYA is not anchored on-chain there. Self Agent ID (third-party proof-of-human registry) is readable here: whether a verified human vouches for an agent, and whether two agents share one.',
    },
    payment: { x402: true, note: 'x402 over USDC via the first-party Celo facilitator (EIP-3009, buyer pays no gas); CIP-64 fee abstraction lets gas be paid in stablecoins.' },
  },
  {
    caip2: 'eip155:11142220',
    id: 'celo-sepolia',
    name: 'Celo Sepolia (Testnet)',
    shortName: 'Celo Sepolia',
    color: '#FCFF52',
    role: 'Celo testnet rail (Alfajores is deprecated): same ERC-8004 registry pair as Arc, x402 USDC via the Sepolia facilitator.',
    ecosystem: 'evm',
    testnet: true,
    status: 'beta',
    evmChainId: 11142220,
    cctpDomain: null,
    nativeCurrency: { name: 'Celo', symbol: 'CELO', decimals: 18 },
    usdcDecimals: 6,
    rpcUrls: ['https://forno.celo-sepolia.celo-testnet.org'],
    explorer: 'https://celo-sepolia.blockscout.com',
    faucet: 'https://faucet.celo.org/celo-sepolia',
    contracts: {
      // Verified live 2026-08-09 with eth_getCode on every address here: the ERC-8004
      // pair (the same identity/reputation ADDRESSES as the Arc descriptor, resolving to
      // the same EIP-1967 implementations as Celo mainnet's pair), testnet USDC, and the
      // CREATE2 factory. The testnet family's ValidationRegistry (0x8004Cb1B..., the Arc
      // testnet address) also has code here, read live 2026-10-11 with getIdentityRegistry()
      // returning the identity registry below; it is not wired, mirroring mainnet.
      identityRegistry: '0x8004A818BFB912233c491871b3d84c89A494BD9e',
      reputationRegistry: '0x8004B663056A597Dffe9eCcC1965A193B7388713',
      usdc: '0x01C5C0122039549AD1493B8220cABEdD739BC44E',
      create2Factory: CREATE2_FACTORY,
      // Self Agent ID registry on Celo Sepolia (mock passports). Verified live 2026-09-09
      // with the same reads as mainnet; here sameHuman(1,2) is true because mock documents
      // share a nullifier, which is exactly why testnet reads are labeled testnet.
      selfAgentRegistry: '0x043DaCac8b0771DD5b444bCC88f2f8BBDBEdd379',
      // eth_getCode 2026-11-18: 3808 bytes, with the same keccak256 as the code on Celo mainnet.
      multicall3: MULTICALL3,
    },
    confirmations: 3,
    stablecoins: ['USDC'],
    signerEnvVar: 'CELO_SEPOLIA_SIGNER_KEY',
    rpcEnvVar: 'CELO_SEPOLIA_RPC_URL',
    identity: {
      standard: 'ERC-8004',
      erc8004Native: true,
      note: 'Identity + Reputation registries LIVE (same addresses as Arc). A ValidationRegistry proxy is deployed here too (read live 2026-10-11) but not wired, mirroring mainnet. Self Agent ID proof-of-human registry readable (testnet, mock passports).',
    },
    payment: { x402: true, note: 'x402 over testnet USDC via the Celo Sepolia facilitator (api.x402.sepolia.celo.org).' },
  },
  // ── NEAR ─────────────────────────────────────────────────────────────────────────────
  // The third non-EVM ecosystem, entered 2026-11-12 as a TESTNET ONLY descriptor, for the
  // NEAR hackathon work. There is deliberately no NEAR mainnet entry beside it: nothing of
  // ours runs on NEAR mainnet, and a `planned` twin would be a name with nothing behind it.
  // `beta` rather than `planned` on the registry's own definition: the network is wired and
  // readable here, and nothing settles on it through the hosted backend. Two readers use the
  // hosts below: chains/near/client.ts (JSON-RPC views, behind the liveCheck of /proof/:rail,
  // which runs only for a chain with a provenance entry, and NEAR has none), and, since
  // 2026-11-12, the NEAR verdict engine copied from near/sdk (chains/near/engine.ts builds its
  // hosts from this entry), which answers GET /api/near/check and the trust tools for a NEAR
  // testnet account. Both only read. One writer can use them: the NEAR x402 rail's relayer
  // (near-x402/relay.ts), only with a relayer key, which the hosted backend does not set. The
  // role says so. Every value was read live on 2026-11-12.
  {
    // The id NEAR's own wallet-selector builds (`near:${networkId}`). The ChainAgnostic
    // namespaces registry has no NEAR profile yet, so this is the de-facto form, not a CASA one.
    caip2: 'near:testnet',
    id: 'near-testnet',
    name: 'NEAR Testnet',
    shortName: 'NEAR test',
    // NEAR's docs site sets #1fb858 as its primary for BOTH its light and dark themes (near/docs,
    // docs.json colors.primary, read 2026-11-12). NEAR's mark itself is monochrome, which would
    // fail the chip rule in one theme, the same reason Algorand and X Layer carry a non-mark color.
    color: '#1FB858',
    // Our two contracts here are recorded in near/deployments/testnet.json: the verdict registry
    // (deploy tx 5F38SuVm..., block 277401995) and the demo vault (contracts.spendVaultExample
    // below). The verdict engine reads the registry's get_verdict in a check, and a vault's
    // counters when one is named. The hosted backend writes nothing on this network: its NEAR
    // x402 rail stays off without a relayer key (GET /api/near/x402/check: 503 rail_off,
    // 2026-11-28). That rail settled one 0.01 USDC payment on 2026-11-12 from a local run (tx
    // 72D6D4Qc..., block 277425039: x402.settlement in near/deployments/testnet.json).
    role: 'NEAR testnet, where the hosted backend only reads: A-Identity\'s NEAR verdict engine reads accounts, contract views and Circle\'s testnet USDC here, pinned to one block, for GET /api/near/check and the trust tools. Two contracts of ours were deployed here on 2026-11-12, the NEAR verdict registry registry.a-identity.testnet and the demo spend vault vault.aid-demo-owner.testnet. Our x402 rail for this network is off on the hosted backend (no relayer key), so nothing settles here through the hosted service; it settled one 0.01 USDC payment on 2026-11-12 from a local run.',
    ecosystem: 'near',
    testnet: true,
    status: 'beta',
    evmChainId: null,
    // Circle's CCTP supported-blockchains page names no NEAR (read 2026-11-12).
    cctpDomain: null,
    nativeCurrency: { name: 'NEAR', symbol: 'NEAR', decimals: 24 }, // 1 NEAR = 10^24 yoctoNEAR
    usdcDecimals: 6,
    // Primary, fallback, then FastNEAR's archival host. All three answered `status` with
    // chain_id testnet and protocol_version 88 at the same height (277291084) on 2026-11-12.
    // The archival host is last on purpose: an ordinary read starts at the regular hosts, and
    // a read older than a pruned node's window (an unknown or garbage-collected block, which
    // the reader treats as "could not answer") falls through to the host that keeps history.
    rpcUrls: ['https://rpc.testnet.fastnear.com', 'https://near-testnet.drpc.org', 'https://archival-rpc.testnet.fastnear.com'],
    // The NEAR verdict engine's archival reads (its 72 hour and 30 day probes): FastNEAR's
    // archival host, then near.org's, which docs.near.org lists as severely rate limited and is
    // therefore the last resort. Both answered `status` with chain_id testnet and
    // protocol_version 88 on 2026-11-12. The same two, in the same order, as the SDK's own list
    // (near/sdk/src/collect/networks.ts).
    archivalRpcUrls: ['https://archival-rpc.testnet.fastnear.com', 'https://archival-rpc.testnet.near.org'],
    // The two indexers the NEAR verdict engine reads an account's oldest transactions from,
    // FastNEAR first and NearBlocks (v3) as the fallback. Both answered for
    // aid-demo-merchant.testnet on 2026-11-12. A host here enters every verdict snapshot's
    // indexer records, so chains/near/engine.test.ts holds it equal to the SDK's own.
    indexerUrls: { fastnearTx: 'https://tx.test.fastnear.com', nearblocks: 'https://api-testnet.nearblocks.io' },
    // NearBlocks routes a transaction at /txns/<hash> (not /tx/) and an account at
    // /address/<account>; explorer.ts encodes both. Its pages refuse scripted requests
    // (HTTP 403 challenge), so no link checker can confirm them: docs.near.org's own links
    // are the evidence for the routes.
    explorer: 'https://testnet.nearblocks.io',
    // The testnet faucet docs.near.org names (getting-started/faucet, read 2026-11-12).
    faucet: 'https://near-faucet.io',
    // Filled from the deploy receipt, never before. vault.aid-demo-owner.testnet was created,
    // deployed and initialized in one batch on 2026-11-12 (tx 9b7Zna2t2jaVso4WqSpxM6HYcVGMjAMX7FPzcpb8dMJ,
    // block 277402011, code_hash 4FKHJrJm1iyphfbCcAaxGGdhS5vUEjH5BpnZScNjFgny), with no access key
    // added; near/deployments/testnet.json and near/evidence/ hold the record the judge checks.
    contracts: { spendVaultExample: 'vault.aid-demo-owner.testnet' },
    // A read at `final` finality cannot be reverted on NEAR, so one is enough.
    confirmations: 1,
    stablecoins: ['USDC'],
    // Documented, not a SettlementToken: payment.x402 is false because our NEAR x402 rail is off
    // on the hosted backend. That rail settles in this token when a relayer key is set, and it
    // settled one payment in it from a local run on 2026-11-12 (the documentedTokens exception
    // in types.ts). NEVER `usdc.testnet`, which is a different account and not Circle's.
    documentedTokens: [
      {
        symbol: 'USDC',
        name: 'USDC',
        address: '3e2210e1184b45b64c8a434c0a7e7b23cc04ea7eb7a6c3c32520d03d4afcb8af',
        decimals: 6,
        issuer: 'Circle',
        verified:
          'Circle documents this NEP-141 account as NEAR Testnet USDC (developers.circle.com/stablecoins/usdc-contract-addresses, ' +
          'NEAR Testnet row, read 2026-11-12). Read live the same day: ft_metadata on rpc.testnet.fastnear.com and near-testnet.drpc.org ' +
          'at block 277291098 answered spec ft-1.0.0, name USDC, symbol USDC, decimals 6.',
      },
    ],
    rpcEnvVar: 'NEAR_TESTNET_RPC_URL',
    identity: {
      standard: 'NEAR account id',
      erc8004Native: false,
      note:
        'NEAR has no canonical ERC-8004 deployment we anchor on: Arras\'s NEAR port of the identity and ' +
        'reputation registries (identity-registry.erc-8004.testnet and reputation-registry.erc-8004.testnet) ' +
        'is only a signal the verdict engine reads, so an agent\'s passport is bridged from an EVM chain and ' +
        'KYA is not anchored here. A NEAR account id is a name or an implicit key-derived id, not an agent registry.',
    },
    payment: {
      x402: false,
      note: 'Our near:testnet x402 rail (GET /api/near/x402/check) is off on the hosted backend; it settled one 0.01 USDC payment in Circle\'s testnet USDC on 2026-11-12 from a local run (near/deployments/testnet.json).',
    },
  },
  {
    caip2: 'eip155:43114',
    id: 'avalanche',
    name: 'Avalanche C-Chain',
    shortName: 'Avalanche',
    color: '#E84142',
    role: 'Fast-finality EVM: native Circle USDC, low latency for burst settlement.',
    ecosystem: 'evm',
    testnet: false,
    status: 'planned',
    evmChainId: 43114,
    cctpDomain: 1,
    nativeCurrency: { name: 'Avalanche', symbol: 'AVAX', decimals: 18 },
    usdcDecimals: 6,
    rpcUrls: ['https://api.avax.network/ext/bc/C/rpc'],
    explorer: 'https://snowtrace.io',
    contracts: {
      usdc: '0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E', // native Circle USDC on Avalanche C-Chain
      create2Factory: CREATE2_FACTORY,
    },
    confirmations: 1, // Avalanche has fast finality
    stablecoins: ['USDC', 'USDT'],
    signerEnvVar: 'AVAX_SIGNER_KEY',
    rpcEnvVar: 'AVAX_RPC_URL',
    identity: {
      standard: 'ERC-8004',
      erc8004Native: true,
      // Verified 2026-08-13 with eth_getCode on three independent RPCs: the canonical
      // identity and reputation registries ARE already live here, deployed by the ERC-8004
      // authors. What is missing is ours, not theirs, so the note says which.
      note: 'Canonical ERC-8004 identity + reputation registries are live here; we hold no agent on them yet and no rail of ours is wired.',
    },
    payment: { x402: true, note: 'x402 over USDC on Avalanche.' },
  },
]

// ── lookups (derive everything from the registry) ────────────────────────────────

/**
 * Every chain id, in registry order. The ONE list a schema, union or enum may enumerate.
 *
 * It exists because three of them had already drifted: `resolve_agent`'s zod enum offered
 * a chain that is not in the registry and rejected six that are, and `data.ts`'s
 * `ChainName` union did the same. Anything that needs "the set of chains" imports this,
 * and `chains/surface-truth.test.ts` fails the build if a copy reappears.
 *
 * Flipping a chain's STATUS is deliberately not automated: it should touch this file and
 * exactly two test expectation lists (registry.test.ts and frontend-sync.test.ts), so a
 * human confirms the promotion. Any THIRD file that needs editing is restating the
 * registry and belongs behind one of the drift tests instead.
 */
export const CHAIN_IDS = CHAINS.map((c) => c.id) as [string, ...string[]]

/**
 * Chains that carry a known ERC-8004 IdentityRegistry, i.e. the ones identity reads
 * actually dial. Extracted from the inline filter that used to live in erc8004.ts so a
 * test can assert the provider covers exactly this set instead of trusting a comment.
 */
export function identityChains(): ChainDescriptor[] {
  return CHAINS.filter((c) => c.ecosystem === 'evm' && c.evmChainId !== null && c.contracts.identityRegistry)
}

const BY_CAIP2 = new Map(CHAINS.map((c) => [c.caip2, c]))
const BY_ID = new Map(CHAINS.map((c) => [c.id, c]))

/** Look up a chain by CAIP-2 id. Returns undefined if unknown. */
export function getChain(caip2: string): ChainDescriptor | undefined {
  return BY_CAIP2.get(caip2)
}

/** Look up a chain by CAIP-2 id, throwing if unknown (use for chains you KNOW exist,
 *  e.g. the live Arc chain the app is built on). */
export function requireChain(caip2: string): ChainDescriptor {
  const chain = BY_CAIP2.get(caip2)
  if (!chain) throw new Error(`Unknown chain: ${caip2}`)
  return chain
}

/** Look up a chain by its short slug (e.g. 'arc'). */
export function getChainById(id: string): ChainDescriptor | undefined {
  return BY_ID.get(id)
}

/** Look up an EVM chain by its numeric EIP-155 chain id. */
export function getChainByEvmId(evmChainId: number): ChainDescriptor | undefined {
  return CHAINS.find((c) => c.evmChainId === evmChainId)
}

/** All EVM chains. */
export function evmChains(): ChainDescriptor[] {
  return CHAINS.filter((c) => c.ecosystem === 'evm')
}

/** All chains that are wired end to end (status live or beta). */
export function liveChains(): ChainDescriptor[] {
  return CHAINS.filter((c) => c.status === 'live' || c.status === 'beta')
}

/** The canonical live Arc chain the app is currently built on: still the TESTNET. The
 *  modules bound to it (vault, treasury, airdrop, paymaster, Circle wallets, nanopay)
 *  move to mainnet rail by rail, each on its own evidence, never by repointing this. */
export const ARC_CHAIN = requireChain('eip155:5042002')

// Fail fast at import time if a descriptor is malformed - cheaper to catch here than
// at request time. (Pure validation, no I/O.)
for (const c of CHAINS) {
  if (!isValidCaip2(c.caip2)) throw new Error(`Invalid CAIP-2 in registry: ${c.caip2}`)
  if (c.ecosystem === 'evm' && evmChainIdFromCaip2(c.caip2) !== c.evmChainId) {
    throw new Error(`CAIP-2 / evmChainId mismatch for ${c.id}: ${c.caip2} vs ${c.evmChainId}`)
  }
}
