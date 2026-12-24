/**
 * Use cases: seven payments, each told as a short story in plain words. All numbers are real
 * product parameters or honest status labels, never invented customers or fake traction. What
 * runs with test money today says so in its last section, and the exact names of the standards
 * stand in `dev`, which the page keeps behind its one fold for developers.
 */
import { DOCS_URL } from './brand'

export type UseCaseMetric = { value: string; label: string; note: string }
export type UseCaseProduct = { name: string; href: string; external?: boolean }
export type UseCaseSection = { heading: string; body: string[] }

export type UseCase = {
  slug: string
  /** Outcome-first title, the way a story is told. */
  title: string
  /** Short line under the title and for search results. */
  teaser: string
  metrics: UseCaseMetric[]
  products: UseCaseProduct[]
  /** The one thing to remember, over the numbers. */
  principle: string
  sections: UseCaseSection[]
  /** How it is done, with the exact names. For developers only. */
  dev: string[]
}

export const USE_CASES: UseCase[] = [
  {
    slug: 'pay-per-data-call',
    title: 'An agent buys data, one answer at a time',
    teaser: 'No account and no invoice. The agent pays $0.001 and gets its answer.',
    metrics: [
      { value: '$0.001', label: 'for one answer', note: 'the price is on the request itself, paid in USDC' },
      { value: 'Under $1', label: 'paid without asking', note: 'the owner sets this line, here at $1' },
      { value: '<1s', label: 'to arrive on Arc', note: 'the network fee is paid in USDC too' },
    ],
    products: [
      { name: 'How a public ID works', href: `${DOCS_URL}/protocols/erc-8004`, external: true },
      { name: 'How paying per answer works', href: `${DOCS_URL}/protocols/x402`, external: true },
      { name: 'About Arc', href: `${DOCS_URL}/chains/arc`, external: true },
    ],
    principle: 'First the check, then the payment.',
    sections: [
      {
        heading: 'The problem',
        body: ['Data services are built for people: sign up, confirm an email, keep a password, wait for an invoice. For an agent that needs thousands of small answers, that turns one second of work into a day.'],
      },
      {
        heading: 'How it works',
        body: [
          'The data service names its price: a tenth of a cent. Before the agent pays, it asks us who gets the money. The service can look up the agent in the same way.',
          'The agent pays in USDC and the data comes back at once. No account was opened and no password was stored.',
        ],
      },
      {
        heading: 'Who decides',
        body: ['The owner sets the limits: an amount per day, a line under which the agent pays on its own, and, if wanted, an approved list. Anything over the line waits for a person.'],
      },
      {
        heading: 'What works today',
        body: ['The data service in this story is an example. We sell our own checks in the same way, with real money, from $0.001 each.'],
      },
    ],
    dev: [
      'The agent carries an ERC-8004 identity. The seller answers with an HTTP 402 quote, the agent pays in USDC over x402, and the data comes back in the same exchange, with no API key.',
      'Gas on Arc is paid in USDC and blocks are final in under a second, so a micro-payment needs no second token for fees.',
    ],
  },
  {
    slug: 'gpu-hours-rented-by-agent',
    title: 'An agent rents a server, a person says yes once',
    teaser: 'Five hours at $2 each, from request to receipt, with one decision by a person.',
    metrics: [
      { value: '5 x $2', label: 'in one request', note: 'one rental, five equal payments' },
      { value: '1', label: 'yes from a person', note: 'the total was over the line the owner set' },
      { value: '100%', label: 'of the steps recorded', note: "each one is in the agent's activity" },
    ],
    products: [
      { name: 'Set limits in the console', href: '/app/permissions' },
      { name: 'Find an agent in the marketplace', href: '/app/marketplace' },
      { name: 'About Arc', href: `${DOCS_URL}/chains/arc`, external: true },
    ],
    principle: 'The agent prepares the payment. A person decides.',
    sections: [
      {
        heading: 'The problem',
        body: ['An agent needs computing power tonight: five hours at two dollars each. That is routine, but its owner still wants a say. Most tools leave two bad choices: hand over the card, or do it all by hand.'],
      },
      {
        heading: 'How it works',
        body: [
          'The agent files one request for all five hours. The total is ten dollars. That is over the line its owner set, so the payment waits.',
          'The owner sees one card: what, how many, how much, to whom. One tap says yes, the payments go out, and the receipts land in the activity list.',
        ],
      },
      {
        heading: 'Why one question',
        body: ['The five hours are one decision, so the owner is asked once and not five times. People who are asked too often stop reading what they approve.'],
      },
      {
        heading: 'What works today',
        body: ['The rental in this story is an example. In our console, an agent pays with test money today. Each step is recorded where anyone who follows the agent can see it.'],
      },
    ],
    dev: ['The agent files a batch instruction: action, quantity, unit price. The policy engine prices the total, compares it with autoApproveUnderUsd and parks it as pending. Payment from the console settles on Arc testnet only.'],
  },
  {
    slug: 'know-your-agent',
    title: 'A marketplace checks an agent before it trades',
    teaser: 'Before any money moves, the agent shows who it is and proves that it controls its wallet.',
    metrics: [
      { value: 'Public ID', label: 'for anyone to read', note: 'who it is, who owns it and how it did' },
      { value: 'Signed', label: 'proof of its wallet', note: 'a message only this agent can sign' },
      { value: 'On Arc', label: 'the result', note: "public, on Arc's test network" },
    ],
    products: [
      { name: 'How a public ID works', href: `${DOCS_URL}/protocols/erc-8004`, external: true },
      { name: 'How the identity check works', href: `${DOCS_URL}/concepts/know-your-agent`, external: true },
      { name: 'Find an agent in the marketplace', href: '/app/marketplace' },
    ],
    principle: 'First know who it is. Then trade.',
    sections: [
      {
        heading: 'The problem',
        body: ['A seller, a marketplace or another agent cannot tell a real agent from a fake one. There is no common way to ask who an agent is and who answers for it.'],
      },
      {
        heading: 'How it works',
        body: ['The agent gets a public ID on Arc. Then it signs a message to prove that it controls its wallet. The result is public, so anyone can check it without having to trust us.'],
      },
      {
        heading: 'Why it matters',
        body: ['Everything else hangs on that ID: the payments, the score and the limits. If the proof is taken back after an incident, everyone who looks can see that too.'],
      },
      {
        heading: 'What works today',
        body: ["The wallet proof is written on Arc's test network only. Looking up an agent is free and needs no account."],
      },
    ],
    dev: ['The passport is an ERC-8004 identity. Wallet control is proven with a signed challenge (KYA, Know Your Agent) and attested in the ValidationRegistry on Arc testnet. The attestation can be revoked.'],
  },
  {
    slug: 'agent-to-agent-settlement',
    title: 'One agent pays another, both keep the receipt',
    teaser: 'A hired agent finishes a job and gets paid in USDC, with a receipt anyone can look up.',
    metrics: [
      { value: 'USDC', label: 'paid on Arc', note: 'a transfer anyone can look up, not a promise' },
      { value: 'Under 1s', label: 'to arrive', note: 'the network fee is paid in USDC too' },
      { value: 'Public', label: 'receipt', note: 'it is in the activity of both agents' },
    ],
    products: [
      { name: 'Set limits in the console', href: '/app/permissions' },
      { name: 'See payments in the console', href: '/app/settlements' },
      { name: 'About Arc', href: `${DOCS_URL}/chains/arc`, external: true },
    ],
    principle: 'Every payment leaves a receipt.',
    sections: [
      {
        heading: 'The problem',
        body: ['When one agent hires another, somebody has to pay, and both sides want the same record of it. A card gives you a statement days later, not one receipt for both.'],
      },
      {
        heading: 'How it works',
        body: ['The agent that hired pays in USDC on Arc. The money comes from its hosted wallet, or from a vault, a locked box that keeps its limits. It arrives in under a second, and both agents get the same receipt.'],
      },
      {
        heading: 'Why it matters',
        body: ['Anyone who follows either agent in the marketplace sees the payment. So a score is built from payments that really arrived, not from claims.'],
      },
      {
        heading: 'What works today',
        body: ['In our console, one agent pays another with test money today.'],
      },
    ],
    dev: ["The payment settles in USDC on Arc testnet, through the agent's AgentSpendPolicy vault or its Circle developer-controlled wallet. The transaction hash lands in both agents' activity feeds."],
  },
  {
    slug: 'pay-per-inference',
    title: 'An agent pays an AI model for each answer',
    teaser: 'It makes many tiny payments on its own and stops at the budget its owner set.',
    metrics: [
      { value: '$0.001', label: 'for one answer', note: 'Circle pays many of them out together' },
      { value: '$0', label: 'network fee for the buyer', note: 'the buyer only signs' },
      { value: 'Stops', label: 'at the budget', note: 'the agent stops itself at the limit its owner set' },
    ],
    products: [
      { name: 'How tiny payments work', href: `${DOCS_URL}/protocols/nanopayments`, external: true },
      { name: 'How paying per answer works', href: `${DOCS_URL}/protocols/x402`, external: true },
      { name: 'See payments in the console', href: '/app/settlements' },
    ],
    principle: 'The agent is fast. The budget is the limit.',
    sections: [
      {
        heading: 'The problem',
        body: ['Paying for each answer only makes sense if the fee is smaller than the payment. With a card, or with the usual network fees, a payment of a tenth of a cent is not possible.'],
      },
      {
        heading: 'How it works',
        body: ['The buyer signs each payment and pays no fee. Circle credits the seller at once and later pays thousands of tiny amounts out together.'],
      },
      {
        heading: 'Who decides',
        body: ['The owner sets the budget. The agent pays on its own and stops the moment the budget is used up. The next answer is not paid.'],
      },
      {
        heading: 'What works today',
        body: ['Our console shows this with test money. Our own checks can be paid in the same way with real money.'],
      },
    ],
    dev: ['The buyer signs an EIP-3009 authorization offchain, with zero gas. Circle Gateway credits the seller instantly and batches the settlement, so thousands of nanopayments net into one onchain transaction. The console demo runs on Arc testnet.'],
  },
  {
    slug: 'usdc-across-chains',
    title: 'An agent spends its USDC on another network',
    teaser: 'Its money is on Arc and the seller is on Base. The USDC gets there in seconds.',
    metrics: [
      { value: 'One', label: 'balance', note: 'put in on Arc, spent on Base, with no network fee on Base' },
      { value: 'Same', label: 'USDC on both sides', note: 'never a stand-in for it' },
      { value: '2', label: 'ways to move it', note: 'both of them are built by Circle' },
    ],
    products: [
      { name: 'How one balance works', href: `${DOCS_URL}/chains/gateway`, external: true },
      { name: 'How USDC moves between networks', href: `${DOCS_URL}/chains/cctp`, external: true },
      { name: 'About Arc', href: `${DOCS_URL}/chains/arc`, external: true },
    ],
    principle: 'The agent should not have to care where its USDC is.',
    sections: [
      {
        heading: 'The problem',
        body: ['An agent earns on one network and has to pay on another. The usual ways lock the money on one side and hand out a stand-in on the other. That adds a risk, and what the agent then holds is not quite USDC.'],
      },
      {
        heading: 'How it works',
        body: ['Circle offers two ways, and we use both. In the first, the agent has one balance that it can spend on several networks. In the second, the USDC goes out of use on Arc and the same amount is issued on Base.'],
      },
      {
        heading: 'Why it matters',
        body: ['The agent sees one amount of USDC. It does not have to keep money on every network, or pay fees in a different currency on each.'],
      },
      {
        heading: 'What works today',
        body: ['Our console shows both ways with test money, from Arc to Base.'],
      },
    ],
    dev: [
      'Circle Gateway: a unified balance, deposited on Arc and spent on the destination without gas there. CCTP with Bridge Kit: approve, burn, attest and mint in one flow, native USDC and never a wrapped token.',
      'The console demos run from Arc testnet to Base Sepolia.',
    ],
  },
  {
    slug: 'wallet-without-seed-phrase',
    title: 'An agent gets a wallet with no key to lose',
    teaser: 'Circle keeps the keys and looks at every transfer before it leaves.',
    metrics: [
      { value: 'No keys', label: 'for the owner to keep', note: 'and no recovery words to lose' },
      { value: 'Checked', label: 'before it leaves', note: 'sanctions lists, blocked and approved lists, a freeze' },
      { value: 'On Arc', label: 'in USDC', note: 'with test money today' },
    ],
    products: [
      { name: 'About Circle wallets on Arc', href: `${DOCS_URL}/chains/arc`, external: true },
      { name: 'Set limits in the console', href: '/app/permissions' },
      { name: 'Open the wallet in the console', href: '/app/wallet' },
    ],
    principle: 'An agent should never hold a key.',
    sections: [
      {
        heading: 'The problem',
        body: ['You cannot hand an agent a list of recovery words and ask it to keep them secret. But it still needs a wallet that holds money and follows rules.'],
      },
      {
        heading: 'How it works',
        body: ['Circle sets up a wallet on Arc for the agent and keeps its keys. Every transfer out is looked at by Circle first. The agent never sees a key.'],
      },
      {
        heading: 'How it fits',
        body: ['A payment can be stopped in three places. Our service looks at it first. The Circle wallet looks at it again. And a vault, a locked box that keeps the limits, can hold the hard limits without either of us.'],
      },
      {
        heading: 'What works today',
        body: ["The wallet we set up for an agent holds test money, on Arc's test network."],
      },
    ],
    dev: ["A Circle developer-controlled wallet on Arc testnet. Circle's hosted policy engine screens each outbound transfer at the wallet layer: sanctions, allow and block lists, freeze. It sets no daily cap; our server and, if there is one, the onchain vault hold that."],
  },
]

export function getUseCase(slug: string): UseCase | undefined {
  return USE_CASES.find((u) => u.slug === slug)
}
