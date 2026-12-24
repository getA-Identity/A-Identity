/**
 * What happens to one payment, station by station, in plain words. `parts` holds the pieces that
 * do the work and the standards they follow: the page shows them only behind its fold for
 * developers. ARCHITECTURE.md carries the full account of each.
 */
export type Station = {
  id: string
  name: string
  asks: string
  happens: string
  kept: string
  stops: string
  ref: string
  parts: readonly { name: string; meta: string; text: string }[]
}

export const STATIONS: readonly Station[] = [
  {
    id: 'identity',
    name: 'Identity',
    asks: 'Who is it, and is the wallet really its own?',
    happens: 'We look the agent up in a public list, live. Then we see whether it proved that it controls its wallet, and how it has behaved so far.',
    kept: "The ID and its owner stand in a public list, not in our database. The wallet proof is on Arc's test network only.",
    stops: 'A wallet proof that was taken back, or a score the agent built by paying itself. If we know nothing about it, the answer is Be careful.',
    ref: 'ERC-8004 registry on Arc testnet: 0x8004A8...BD9e',
    parts: [
      { name: 'IdentityRegistry', meta: 'ownerOf, tokenURI', text: 'A live on-chain read. Real token, real owner, no database.' },
      { name: 'ValidationRegistry', meta: 'KYA, revocable', text: 'Know Your Agent: wallet control attested on-chain, and revocable on incident. Arc testnet only.' },
      { name: 'Reputation', meta: '0 to 1000, Sybil check', text: 'Deterministic score, decayed by recency, with a check for agents that pay themselves.' },
    ],
  },
  {
    id: 'limits',
    name: 'Limits',
    asks: 'How much may this agent spend, and who can stop it?',
    happens: 'The payment is compared with the limits you set: an amount per day, an amount above which a person has to approve, and an approved list.',
    kept: "Your limits. They are with us and, if you use one, in a vault, a locked box that keeps your limits. Each decision is in the agent's activity.",
    stops: 'Our service, the vault and the hosted wallet can each say no. The vault still refuses when our service is wrong or switched off. You can freeze it at any time.',
    ref: 'AgentSpendPolicy: one vault per agent',
    parts: [
      { name: 'Server policy', meta: 'pre-check', text: 'Every instruction is checked before anything is signed.' },
      { name: 'On-chain vault', meta: 'caps, freeze', text: 'Spend caps, allowlists and freeze enforced by a contract. Reviewed by us, no external audit.' },
      { name: 'Circle Agent Wallet', meta: 'hosted, Arc testnet', text: 'Hosted wallet-layer screening as a third independent gate.' },
    ],
  },
  {
    id: 'payment',
    name: 'Payment',
    asks: 'How does the money move?',
    happens: 'The seller names its price. The buyer signs, pays in digital dollars, and only then gets what it asked for.',
    kept: 'What was bought, the price, and the receipt.',
    stops: 'A price the buyer does not sign, or a payment that does not check out: nothing is delivered. Money held for a job can be disputed and paid back, with test money today.',
    ref: 'x402 on Arc Mainnet: eip155:5042',
    parts: [
      { name: 'x402', meta: 'HTTP 402', text: 'Pay-per-call over the 402 standard, settled in stablecoins.' },
      { name: 'Nanopayments', meta: 'gasless', text: 'Sub-cent, gasless, batched through Circle Gateway.' },
      { name: 'ERC-8183 escrow', meta: 'dispute, Arc testnet only', text: 'Job escrow with dispute and refund for agent work.' },
    ],
  },
  {
    id: 'settlement',
    name: 'Receipt',
    asks: 'Did the money arrive, and can you show it?',
    happens: 'On Arc, USDC reaches the receiver in under a second. It can also go to another network as the same USDC, with test money today.',
    kept: 'A receipt that anyone can look up. We read it back ourselves before we write the word paid.',
    stops: 'No receipt, no "paid". A payment the network turned back is recorded as turned back, and one we cannot find is never sent twice.',
    ref: 'USDC on Arc, CCTP to other chains',
    parts: [
      { name: 'USDC on Arc', meta: 'sub-second', text: 'Native settlement with sub-second finality, gas in USDC.' },
      { name: 'Circle Gateway', meta: 'unified', text: 'A chain-abstracted balance behind a single unified view.' },
      { name: 'CCTP', meta: 'burn and mint', text: 'Canonical cross-chain USDC by burn-and-mint, no bridges.' },
    ],
  },
]
