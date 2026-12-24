/**
 * What happens to one payment, station by station. The names in `parts` are the pieces that do
 * the work and the standards they follow; ARCHITECTURE.md carries the full account of each.
 */
export type Station = {
  id: string
  name: string
  asks: string
  happens: string
  kept: string
  stops: string
  standard: string
  ref: string
  parts: readonly { name: string; meta: string; text: string }[]
}

export const STATIONS: readonly Station[] = [
  {
    id: 'identity',
    name: 'Identity',
    asks: 'Who is this agent, and can its keys be proven?',
    happens: 'We read who the agent is from a public registry, live. Then whether it proved that it controls its wallet, and how it has behaved so far.',
    kept: 'The ID and its owner are on a public chain, not in our database. The wallet proof is written on chain on Arc testnet only.',
    stops: 'A wallet proof that was taken back, or a score the agent built by paying itself. If we know nothing about it, the payment waits for a person.',
    standard: 'ERC-8004',
    ref: 'ERC-8004 registry on Arc testnet: 0x8004A8...BD9e',
    parts: [
      { name: 'IdentityRegistry', meta: 'ownerOf, tokenURI', text: 'A live on-chain read. Real token, real owner, no database.' },
      { name: 'ValidationRegistry', meta: 'KYA, revocable', text: 'Know Your Agent: wallet control attested on-chain, and revocable on incident.' },
      { name: 'Reputation', meta: '0 to 1000, Sybil check', text: 'Deterministic score, decayed by recency, with a check for agents that pay themselves.' },
    ],
  },
  {
    id: 'limits',
    name: 'Limits',
    asks: 'How much may this agent move, and who can stop it?',
    happens: 'The payment is held against the limits you set: a daily cap, a line above which a person approves, a list of allowed payees.',
    kept: 'Your limits, on our server and, if you use a vault, in its contract on chain. Each decision lands in the agent\'s activity.',
    stops: 'Any one of three layers can say no on its own. The contract still refuses when our server is wrong or switched off. You can freeze it at any time.',
    standard: 'AgentSpendPolicy',
    ref: 'AgentSpendPolicy: one vault per agent',
    parts: [
      { name: 'Server policy', meta: 'pre-check', text: 'Every instruction is checked before anything is signed.' },
      { name: 'On-chain vault', meta: 'caps, freeze', text: 'Spend caps, allowlists and freeze enforced by a contract.' },
      { name: 'Circle Agent Wallet', meta: 'hosted', text: 'Hosted wallet-layer screening as a third independent gate.' },
    ],
  },
  {
    id: 'payment',
    name: 'Payment',
    asks: 'How does the money actually move?',
    happens: 'The seller answers a call with a price. The buyer signs, pays in stablecoins, and only then gets what it asked for.',
    kept: 'Which tool was called, the price, and the transaction behind it.',
    stops: 'A price the buyer does not sign, or a payment that does not verify: the call is not served. A job in escrow can be disputed and refunded.',
    standard: 'x402',
    ref: 'x402 on Arc Mainnet: eip155:5042',
    parts: [
      { name: 'x402', meta: 'HTTP 402', text: 'Pay-per-call over the 402 standard, settled in stablecoins.' },
      { name: 'Nanopayments', meta: 'gasless', text: 'Sub-cent, gasless, batched through Circle Gateway.' },
      { name: 'ERC-8183 escrow', meta: 'dispute, Arc testnet only', text: 'Job escrow with dispute and refund for agent work.' },
    ],
  },
  {
    id: 'settlement',
    name: 'Settlement',
    asks: 'Where does it land, and how does it cross chains?',
    happens: 'USDC reaches the payee on Arc in under a second. If it has to cross to another chain, it is burned on one side and minted on the other.',
    kept: 'The transaction on chain. We read the receipt back before we write the word settled.',
    stops: 'No receipt, no "settled". A transaction the chain turned back is recorded as reverted, and one we cannot find is never sent twice.',
    standard: 'USDC',
    ref: 'USDC on Arc, CCTP to other chains',
    parts: [
      { name: 'USDC on Arc', meta: 'sub-second', text: 'Native settlement with sub-second finality, gas in USDC.' },
      { name: 'Circle Gateway', meta: 'unified', text: 'A chain-abstracted balance behind a single unified view.' },
      { name: 'CCTP', meta: 'burn and mint', text: 'Canonical cross-chain USDC by burn-and-mint, no bridges.' },
    ],
  },
]
