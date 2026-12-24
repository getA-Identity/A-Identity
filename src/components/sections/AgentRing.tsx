import { CHAIN_BY_ID, type ChainId } from '../../lib/chains'

/**
 * The agents A-Identity holds today, with the words the site uses for each. This file is only the
 * list; site/AgentCards.tsx turns it into the cards on the home page and on /proof.
 *
 * Two agents A-Identity registered (Base #73232 and Arbitrum One #1259) are still held by the
 * former operating wallet, an address A-Identity retired on 2026-11-11 because someone else holds
 * its key, so they are not ours any more and have no card; the proof pages list them as former
 * agents. Arc testnet #849980 and Robinhood Chain testnet #0 were held by it too until
 * 2026-11-17, when they moved to the founder's wallet, so they are ours again and are in the list.
 *
 * The list is a hand-typed mirror of public/.well-known/agent-card.json `registrations` plus
 * mcp/src/chains/provenance.ts, with owners as ownerOf read live between 2026-11-10 and
 * 2026-11-17, after the moves of those days took five agents to a wallet a person holds; nothing
 * here is invented. chains/retired.test.ts holds the list to both of them.
 */

export type OnchainAgent = {
  chain: ChainId
  tokenId: string
  owner: string
  /** The receipt of the registration, and its day (UTC). */
  tx: string
  registered: string
  /** The front of the card: what this agent is for, in one line. */
  note: string
  /** The back of the card: what it does, in two short sentences at most. */
  does: string
  /** The whole story in plain words, under the row. No date and no warning may be missing here. */
  mission: string
  /** What only a developer needs: the exact names for what the story says in plain words. */
  technical: string
  /**
   * The score our oracle validator wrote for this agent. With `revoked` the validator took it back
   * (revokeFeedback), so the card says so and links that receipt, and never shows it as a score.
   */
  anchor?: { score: number; tx: string; revoked?: { on: string; tx: string } }
}

// The founder's own wallet, which a person holds: the rescue of 2026-11-10/11 moved Robinhood Chain #0, Celo #9759
// and Arc Mainnet #0 here from addresses A-Identity has since retired, because someone else holds their keys, and
// Arc testnet #849980 and Robinhood Chain testnet #0 followed from the former operating wallet on 2026-11-17.
const OWNER_FOUNDER = '0xCB8824ffAF30687E36374C08eC52298b62871bdf'

export const OUR_AGENTS: OnchainAgent[] = [
  {
    chain: 'arc-mainnet',
    tokenId: '0',
    owner: OWNER_FOUNDER,
    tx: '0x1d9f57113cee71e6a0aa73d0905d02f88a08877489c05828e604db2a48412844',
    registered: '2026-09-16',
    note: 'Stands behind our paid checks on Arc.',
    does: 'Our paid checks on Arc run under this ID. It is the first number the list there gave out.',
    mission:
      "Our paid checks on Arc run under this ID. They have been paid in USDC since the day Arc opened for real money, 2026-09-16, through Circle and through our own payment service. Number 0 is the first one the public list on Arc ever gave out. It moved to our founder's wallet on 2026-11-11.",
    technical: 'Arc Mainnet, eip155:5042. Paid over x402 through Circle Gateway nanopayments and our own EIP-3009 facilitator.',
    anchor: { score: 60, tx: '0xbc70c4ce2ded14e17809d6cdcb2d365f85b4fe22e77957890bf1dac3bf1ecee9' },
  },
  {
    chain: 'arc',
    tokenId: '849980',
    owner: OWNER_FOUNDER,
    tx: '0x506b125f3a0481667e3a00dcb86f48cbcaa35c643af963365e9389b06a8f8e54',
    registered: '2026-07-10',
    note: 'Meridian, our showcase research agent.',
    does: 'A research agent we made as a showcase. Its name is Meridian.',
    mission:
      "Meridian, the research agent we made as a showcase, was registered on 2026-07-10. It moved to our founder's wallet on 2026-11-17 from an address we gave up. The move cleared the wallet the agent had named as its own, so its identity check of 2026-07-10 is about a wallet it no longer names. The same day we took back the first score we ever gave, 542 of 1000 from 2026-07-22. No score of ours stands in public for it now. The score you see when you look it up is worked out live from our own record.",
    technical: 'Arc testnet, eip155:5042002. The identity check is the KYA attestation in the ValidationRegistry; the score was revoked with revokeFeedback.',
    anchor: {
      score: 542,
      tx: '0x3f5429819347fb0f75e66ee1416fc2c9ad3dade8fb1bf8dac1b9d2606de92a8c',
      revoked: { on: '2026-11-17', tx: '0x258a45213695e716fdce2caff60bf32181f2207ef140477e6b3b809be011d6c0' },
    },
  },
  {
    chain: 'rhchain',
    tokenId: '0',
    owner: OWNER_FOUNDER,
    tx: '0x602ce85ad044836b39918311a3031dcd689e4be0d23aed9ed0ac9227d46ec79e',
    // The time of block 34617892, which holds the receipt: 14:57:38 UTC.
    registered: '2026-08-12',
    note: 'Stands behind our paid checks here.',
    does: 'Our paid checks here run under this ID. It is the first number the list there gave out.',
    mission:
      'Our paid checks on this network run under this ID. They are paid in USDG, a digital dollar, through our own payment service. It is the first number the public list there ever gave out.',
    technical: 'Robinhood Chain mainnet, eip155:4663. Paid over x402 through our own facilitator.',
    anchor: { score: 60, tx: '0xe11d5d0f46a9b08b8fe6c623ad0f35e898a3c2db67937377083253fe6b260979' },
  },
  {
    chain: 'celo',
    tokenId: '9759',
    owner: OWNER_FOUNDER,
    tx: '0x0a821026621e5b35ff5602f81348b276b0d0f1b61a3892365658295fc5bcb22e',
    registered: '2026-08-09',
    note: 'Stands behind our paid checks on Celo.',
    does: 'Our paid checks on Celo run under this ID, through the payment service Celo runs.',
    mission:
      'Our paid checks on Celo run under this ID. They are paid in USDC through the payment service Celo itself runs, and the wallet that receives those payments also holds the ID. It moved on 2026-11-11 from 0xF43F...742D, an address we gave up that day. That address is not ours and we do not vouch for it: never pay it and never send it money.',
    technical: 'Celo, eip155:42220. Paid over x402 through the first-party facilitator Celo runs.',
  },
  {
    chain: 'rhchain-testnet',
    tokenId: '0',
    owner: OWNER_FOUNDER,
    tx: '0x20918ec68186bd4aaee7c36d33d0383f1bc6a2bc921e72e3b812d034da5212fd',
    registered: '2026-08-11',
    note: 'Where we practised before we used real money.',
    does: 'Here we practised the whole setup with test money before we used real money.',
    mission:
      "The rehearsal: we practised the whole setup here with test money first. Besides Arc's test network this is the only place where we connect all three public lists: who an agent is, how it is rated and who checked it. It moved to our founder's wallet on 2026-11-17 from an address we gave up.",
    technical: 'Robinhood Chain testnet, eip155:46630. The three lists are the ERC-8004 identity, reputation and validation registries.',
  },
]

export const keyOf = (a: OnchainAgent) => `${a.chain}-${a.tokenId}`

/** The network's own public record of an address or a receipt. */
export function recordOf(a: OnchainAgent, kind: 'address' | 'tx', value: string): string {
  return `${CHAIN_BY_ID[a.chain].explorer}/${kind}/${value}`
}

/** The page of the ID itself on that record. Celo's record has its own form for it. */
export function idPageOf(a: OnchainAgent): string {
  const { explorer, registries } = CHAIN_BY_ID[a.chain]
  return a.chain === 'celo' ? `${explorer}/nft/${registries.identity}/${a.tokenId}` : `${explorer}/token/${registries.identity}/instance/${a.tokenId}`
}
