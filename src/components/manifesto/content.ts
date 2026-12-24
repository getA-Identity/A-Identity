/**
 * The words of the page "Who we are", kept apart from the components that lay them out.
 *
 * Every idea is here twice. What a visitor reads is plain: it says what happens. The exact wording,
 * with the standard and the part of the product behind it, stands in `exact`, `MECHANISMS` and
 * the table, and the page shows those behind its one fold for developers. Change both together.
 *
 * Two rules shaped the landscape rows. Every cell states only what was read from the
 * source it cites, on the date given in SOURCES; a cell that says "not stated" means the
 * source we read does not say, which is different from the approach having no answer. And
 * the section is a map of approaches, not a scoreboard: no row carries a number about
 * anyone's revenue or share, including ours.
 */

/** The day the words of the page were last changed. */
export const REVISED = '2026-12-24'
/** The day every source under the landscape was read. Rewording the page does not move it. */
export const SOURCES_READ = '2026-10-22'

export type Pillar = {
  question: string
  /** What answers the question, two or three words. */
  answer: string
  line: string
}

export const PILLARS: readonly Pillar[] = [
  {
    question: 'Who is it?',
    answer: 'A public ID',
    line: 'We look it up in a public list when you ask. A name typed into a form is not enough.',
  },
  {
    question: 'Who does it act for?',
    answer: "A person's word",
    line: 'A person says what the agent may do. The agent cannot give itself more.',
  },
  {
    question: 'How far may it go?',
    answer: 'Your limits',
    line: 'An amount per day, an approved list and a stop button, kept where the money is.',
  },
  {
    question: 'What is left to show?',
    answer: 'A receipt',
    line: 'Who paid, who got the money and when. It is still there when the payment is long over.',
  },
]

export const GATE = {
  label: 'The check',
  allow: 'The payment can go ahead.',
  warn: 'A person takes a look first.',
  deny: 'Nothing is signed, and you read why.',
  loop: 'Every receipt counts the next time we are asked.',
} as const

/** `product` is what a visitor reads under the law, `exact` the same fact in its technical words. */
export type Principle = { law: string; why: string; product: string; exact: string }

export const PRINCIPLES: readonly Principle[] = [
  {
    law: 'An agent must prove who it is.',
    why: 'A name that anyone can type proves nothing.',
    product: 'We read its public ID at the moment you ask. An identity check proves that it controls the wallet it pays from.',
    exact:
      'An ERC-8004 passport read live from the registry, plus KYA, which proves the agent controls the wallet it pays from.',
  },
  {
    law: 'It must be clear who it acts for.',
    why: 'Acting for somebody is a task you were given, not a guess.',
    product: 'In a vault, a locked box that keeps your limits, the owner sets the rules and the agent can only pay inside them. Only the owner can pay past them, and the receipt says so.',
    exact:
      'The vault separates an owner role from an operator role. The owner sets and signs the policy; the operator key may only pay inside it, and a payment past the caps reverts on-chain. Only the owner can pay past them, and the receipt says so.',
  },
  {
    law: 'Every permission has a limit.',
    why: 'Permission without a limit is a key left in the door.',
    product: 'An amount per day, an amount that needs no approval, an approved list and a stop button. Our service, the vault and the wallet check of Circle each look at them.',
    exact:
      'Daily caps, an auto-approve line, payee allowlists and freeze, enforced in the server pre-check, the on-chain vault and the Circle wallet screening.',
  },
  {
    law: 'A person stays in control.',
    why: 'What you hand over, you can pause, narrow or take back at any time.',
    product:
      'The owner can stop the agent, pay past a limit, take the money out and change the limits. With real money on Stellar, and in every vault set up on our Arc page, the owner signs from their own wallet. The vaults we set up ourselves on Arc, Robinhood Chain and Arbitrum One are retired and not ours any more: on 2026-11-11 we retired the wallet that owns them.',
    exact:
      'The owner freezes, overrides, withdraws and resets limits. On Stellar pubnet the console prepares those calls for the owner to sign from their own wallet, so the server never holds that key; an Arc Mainnet vault deployed from /app/vault/arc is owned by the wallet that deployed it; the EVM mainnet vaults we deployed ourselves are owned by the former operating wallet, an address A-Identity retired on 2026-11-11, so those vaults are retired and not ours any more, and the proof pages say so.',
  },
  {
    law: 'Every payment has a name on it.',
    why: 'Afterwards you can say who did it, for whom and on whose word.',
    product: 'The receipt shows who paid and who got the money. Payments from our own wallets are labelled as ours, so a test never looks like a customer.',
    exact:
      'Each settlement is a transaction hash with a payer and a payee. The provenance ledger labels our own payers internal, so a demo never reads as demand.',
  },
  {
    law: 'The answer depends on the payment.',
    why: 'A cent to somebody you know is not a thousand dollars to a stranger.',
    product: "We look at the amount, the receiver and your rule. You get OK to pay, Be careful or Don't pay, with the reasons.",
    exact:
      'The pre-action check answers ALLOW, WARN or DENY against the amount, the payee and the policy, with the reasons attached.',
  },
  {
    law: 'Being fast is no excuse.',
    why: 'The record has to be as quick as the payment, or the payment should wait.',
    product: 'We call nothing paid until its receipt shows the money arriving. What we cannot prove, we call not proven.',
    exact:
      'Nothing is marked settled without a receipt carrying a matching transfer log. A payment we cannot prove is reported unproven.',
  },
  {
    law: 'A good name goes with the agent.',
    why: 'A record that is locked inside one company helps nobody else.',
    product: 'The score runs from 0 to 1000. It comes from payments, a public ID, how jobs ended, keeping to the limits, and time. The same facts give the same score, whoever works it out.',
    exact:
      'A deterministic 0 to 1000 score computed from on-chain settlements, validation and tenure. Same inputs, same number, for anyone who recomputes it.',
  },
  {
    law: 'The rules stay open.',
    why: 'No single company should own the right to act.',
    product: 'We use open standards for the ID, for the payment and for the way an agent connects. A new network joins without rebuilding the product.',
    exact:
      'ERC-8004 for identity, x402 for payment, MCP for connection. A chain joins by declaring one registry entry, not by a rewrite.',
  },
  {
    law: 'It has to be simple.',
    why: 'A check that is hard to use gets switched off.',
    product: 'One rule: check first, then pay. One question brings back the answer and the reasons.',
    exact: 'One rule for a buyer: verify first, then pay. One pre-check call returns the verdict and the reasons.',
  },
]

/** The five parts of the product the page speaks about, with the standard behind each. */
export type Mechanism = { principle: string; mechanism: string; gloss: string; standard: string }

export const MECHANISMS: readonly Mechanism[] = [
  {
    principle: 'Identity',
    mechanism: 'Passport',
    gloss: 'the ERC-8004 identity plus KYA',
    standard:
      'The ERC-8004 Identity registry, read live on every EVM chain in our registry that carries one, and the Validation registry only where we have wired it, two testnets today; elsewhere a KYA result is verified off-chain and recorded, not anchored. KYA is a revocable wallet-control attestation, not an audit of behavior.',
  },
  {
    principle: 'Authority',
    mechanism: 'Mandate',
    gloss: 'the spend policy a human sets',
    standard:
      'The AgentSpendPolicy vault, Solidity on EVM chains and Soroban on Stellar. Owner and operator are separate roles: an operator payment past the caps reverts on-chain, only the owner can pay past them, and the receipt records which key paid.',
  },
  {
    principle: 'Decision',
    mechanism: 'Gateway',
    gloss: 'the pre-action check',
    standard:
      'pre_action_check over MCP answers ALLOW, WARN or DENY with reasons. The same verdict is sold per call over x402 as a paid trust check.',
  },
  {
    principle: 'Evidence',
    mechanism: 'Receipt',
    gloss: 'settlement records and the provenance ledger',
    standard:
      'A settlement counts only when its receipt carries the matching transfer log. The ledger behind the proof pages lists every artifact per rail, with explorer links derived rather than typed.',
  },
  {
    principle: 'Network trust',
    mechanism: 'Trust graph',
    gloss: 'the deterministic 0 to 1000 reputation',
    standard:
      'A pure function of settlements, validation, tenure, behavior and discipline, with a 90-day half-life on volume. Published in full, so anyone can recompute it.',
  },
]

export type LandscapeRow = {
  name: string
  /** Who stands behind it, short, for the reader who does not open the table. */
  short: string
  who: string
  identity: string
  limits: string
  access: string
  status: string
  /** Indices into SOURCES, one-based, shown as footnote marks. */
  refs: readonly number[]
  ours?: boolean
}

export type LandscapeGroup = {
  label: string
  /** The group in plain words: a name, and what everybody in it works on. */
  plain: { label: string; what: string }
  rows: readonly LandscapeRow[]
}

export const LANDSCAPE: readonly LandscapeGroup[] = [
  {
    label: 'Card networks',
    plain: { label: 'Card networks', what: 'How a shop recognises an agent that pays by card.' },
    rows: [
      {
        name: 'Visa Trusted Agent Protocol',
        short: 'Visa',
        who: 'Visa, developed with Cloudflare; part of Visa Intelligent Commerce.',
        identity:
          'Signed HTTP requests: RFC 9421 HTTP Message Signatures, aligned with Web Bot Auth, verified by the merchant against the public key of a Visa-approved agent.',
        limits: 'Not stated in the protocol pages we read.',
        access:
          'Specification and samples public on GitHub; agents are Visa-approved, and the initial specifications apply to the Visa network.',
        status:
          'Announced 2025-10-14. Live transactions with participating European merchants reported 2026-07-02.',
        refs: [1, 2, 3],
      },
      {
        name: 'Mastercard Agent Pay',
        short: 'Mastercard',
        who: 'Mastercard.',
        identity: 'Card credential: Agentic Tokens, built on card tokenization.',
        limits: 'A controls layer inside the Agent Pay Trust Framework, beside identity, intent, execution and intelligence.',
        access: 'Network program with named launch partners; the program requires agents to be registered and verified.',
        status:
          'Announced 2025-04-29. The intelligence layer of the framework followed on 2026-09-30, starting with a probability score that a transaction was agent-initiated, in US testing.',
        refs: [4, 5],
      },
    ],
  },
  {
    label: 'Platform protocols',
    plain: { label: 'Platforms', what: 'How an agent shows what its customer allowed it to buy.' },
    rows: [
      {
        name: 'Agent Payments Protocol (AP2)',
        short: 'Google',
        who: 'Google, donated to the FIDO Alliance.',
        identity:
          'Signed verifiable digital credentials called mandates, chained into an audit trail. Checkout and Payment mandates, each with an open and a closed stage.',
        limits: 'Budget constraints in the open Payment Mandate.',
        access: 'Open, Apache 2.0 on GitHub.',
        status: 'v0.2 released on GitHub and the protocol donated to the FIDO Alliance, both announced 2026-04-28.',
        refs: [6, 7],
      },
      {
        name: 'Agentic Commerce Protocol (ACP)',
        short: 'Stripe and OpenAI',
        who: 'Stripe and OpenAI.',
        identity:
          'Platform account plus a Shared Payment Token that Stripe issues after the buyer pays; the agent never handles the card credential.',
        limits: 'The scope of the token: one merchant, one cart total.',
        access: 'Open standard, Apache 2.0.',
        status: 'Launched 2025-09-29 with Instant Checkout in ChatGPT for US Etsy sellers.',
        refs: [8, 9],
      },
      {
        name: 'Verifiable Intent',
        short: 'Mastercard and Google',
        who: 'Mastercard and Google.',
        identity: 'A tamper-resistant record of what the user authorized, compatible with AP2.',
        limits: 'Records the authorization; the limit lives in the protocol it rides on.',
        access: 'Being donated to the FIDO Alliance alongside AP2.',
        status:
          'Named in the AP2 donation post of 2026-04-28, and by Mastercard in the Ant International, Mastercard and Visa Know-Your-Agent interoperability release of 2026-09-10.',
        refs: [6, 10],
      },
    ],
  },
  {
    label: 'Open rails',
    plain: { label: 'Open ways to pay', what: 'How an agent pays a small amount for one thing at a time.' },
    rows: [
      {
        name: 'x402',
        short: 'Coinbase and the Linux Foundation',
        who: 'Incubated at Coinbase; now the x402 Foundation under the Linux Foundation, whose premier members include AWS, American Express, Cloudflare, Coinbase, Google, Mastercard, Shopify, the Solana Foundation, Stripe and Visa.',
        identity: 'A wallet signature on a payment authorization that answers an HTTP 402.',
        limits: 'None in the protocol beyond the amount signed for one call.',
        access: 'Open, vendor-neutral governance; forty member organizations at launch.',
        status: 'Foundation launched 2026-04-02.',
        refs: [11],
      },
      {
        name: 'Circle Gateway Nanopayments and Arc',
        short: 'Circle',
        who: 'Circle.',
        identity:
          'A wallet signature: the buyer signs an EIP-3009 authorization against a non-custodial Gateway deposit. Works with x402 and plain HTTP 402.',
        limits: 'The deposit of the buyer; payments execute only from user-signed authorizations.',
        access: 'Open to developers.',
        status: 'Nanopayments on mainnet since 2026-04-29 across 11 chains. Arc Mainnet opened 2026-09-16.',
        refs: [12, 13],
      },
      {
        name: 'Cloudflare Web Bot Auth and pay per crawl',
        short: 'Cloudflare',
        who: 'Cloudflare.',
        identity:
          'Ed25519 keys published in a well-known directory; each request signed with HTTP Message Signatures and verified after registration with Cloudflare.',
        limits: 'The publisher sets one flat per-request price; Cloudflare is merchant of record.',
        access: 'Built on IETF individual drafts; verification requires Cloudflare registration.',
        status: 'Pay per crawl in private beta since 2025-07-01. Web Bot Auth documentation updated 2026-10-08.',
        refs: [14, 15],
      },
      {
        name: 'Stellar: x402 and MPP',
        short: 'Stellar',
        who: 'Documented by Stellar; the MPP SDKs are maintained by Stripe and Tempo Labs.',
        identity:
          'The signer of a Soroban authorization entry (x402, through a facilitator) or an MPP credential bound to a challenge.',
        limits: 'A prepaid session deposit in MPP; the signed amount in x402.',
        access: 'Open.',
        status: 'Both documented on developers.stellar.org, read 2026-10-22.',
        refs: [16, 17],
      },
      {
        name: 'Algorand: x402 through the GoPlausible facilitator',
        short: 'GoPlausible on Algorand',
        who: 'GoPlausible. Announced on the Algorand Foundation blog, not operated by the Foundation.',
        identity: 'The signer of an atomic transaction group carrying a USDC transfer.',
        limits: 'None in the protocol; the facilitator sponsors fees.',
        access: 'Public and keyless.',
        status: 'Live on Algorand mainnet, 2026-07-24.',
        refs: [18],
      },
    ],
  },
  {
    label: 'Registries and credentials',
    plain: { label: 'Public IDs', what: 'How an agent carries proof of who it is.' },
    rows: [
      {
        name: 'ERC-8004 Trustless Agents',
        short: 'The Ethereum community',
        who: 'An Ethereum ERC by De Rossi, Crapis, Ellis and Reppel; registries deployed per chain as singletons.',
        identity:
          'On-chain registry: an ERC-721 agent id resolving to a registration file, with reputation and validation registries beside it.',
        limits: 'None; it is an identity standard, not a payment one.',
        access: 'Open. The EIP is in Draft status.',
        status:
          'EIP created 2025-08-13, still Draft on 2026-10-22. The community index lists the registries on Ethereum mainnet and fifteen other mainnets; we read the canonical ones live on the EVM chains in our registry.',
        refs: [19, 20],
      },
      {
        name: 'KYA-OS',
        short: 'Vouched',
        who: 'Donated by Vouched to the Decentralized Identity Foundation.',
        identity: 'Decentralized identifiers and verifiable credentials, with delegation as scoped, tamper-evident credentials.',
        limits: 'Scope inside the delegation credential.',
        access: 'Open, community governance under DIF.',
        status: 'Donated March 2026; task force and prototype stage as of 2026-04-22.',
        refs: [21],
      },
      {
        name: 'KYAPay Token',
        short: 'Skyfire',
        who: 'Skyfire Systems, as an individual IETF Internet-Draft.',
        identity:
          'JWT tokens naming the human principal, the agent platform and the agent, optionally bound to the key of the agent.',
        limits: 'An amount and a request cap carried inside the token.',
        access: 'Individual draft, not endorsed by the IETF.',
        status: 'draft-skyfire-oauth-kyapay-token-02, 2026-10-01.',
        refs: [22],
      },
    ],
  },
]

/** Our own row, built from the live chain counts so the numbers cannot go stale. */
export function ourRow(counts: { live: number; beta: number }): LandscapeRow {
  return {
    name: 'A-Identity',
    short: 'A-Identity',
    who: 'A-Identity, open source. Composes ERC-8004, x402 and MCP rather than replacing them.',
    identity:
      'An ERC-8004 passport plus KYA, read live on-chain and scored into a deterministic 0 to 1000 reputation.',
    limits:
      'In an AgentSpendPolicy vault with separate owner and operator roles, which reverts an agent payment past the caps. A server pre-check and the Circle wallet screening sit around it.',
    access: 'Open. No key for reads, no sign-in for the explorer or the proof pages.',
    status: `${counts.live} chains live and ${counts.beta} in beta, per the chain registry. Nearly every mainnet payment so far is our own and labeled internal; the few checks paid by wallets off our internal lists are labeled external. On Stellar pubnet the vault owner signs from their own wallet, and so does the owner of an Arc Mainnet vault deployed from /app/vault/arc; the EVM mainnet vaults we deployed ourselves are owned by the former operating wallet, an address A-Identity retired on 2026-11-11, so those vaults are retired and not ours any more, as the proof pages say.`,
    refs: [],
    ours: true,
  }
}

export type Source = { org: string; title: string; date?: string; href: string }

/** Numbered in the order the rows cite them. Every entry was read on SOURCES_READ. */
export const SOURCES: readonly Source[] = [
  {
    org: 'Visa',
    title: 'Visa Introduces Trusted Agent Protocol: An Ecosystem-Led Framework for AI Commerce',
    date: '2025-10-14',
    href: 'https://usa.visa.com/about-visa/newsroom/press-releases.releaseId.21716.html',
  },
  {
    org: 'Visa',
    title: 'Visa and Banks Across Europe Reach the Next Phase of Agentic Commerce',
    date: '2026-07-02',
    href: 'https://www.visa.co.uk/about-visa/newsroom/press-releases.3457328.html',
  },
  {
    org: 'Visa Developer',
    title: 'Trusted Agent Protocol overview',
    href: 'https://developer.visa.com/capabilities/trusted-agent-protocol/overview',
  },
  {
    org: 'Mastercard Newsroom',
    title: 'Mastercard unveils Agent Pay, pioneering agentic payments technology to power commerce in the age of AI',
    date: '2025-04-29',
    href: 'https://newsroom.mastercard.com/news/press/2025/april/mastercard-unveils-agent-pay-pioneering-agentic-payments-technology-to-power-commerce-in-the-age-of-ai',
  },
  {
    org: 'Mastercard Investor Relations',
    title: 'Mastercard Advances Agentic Commerce With New Trust and Intelligence Services',
    date: '2026-09-30',
    href: 'https://investor.mastercard.com/investor-news/investor-news-details/2026/Mastercard-Advances-Agentic-Commerce-With-New-Trust-and-Intelligence-Services/default.aspx',
  },
  {
    org: 'Google',
    title: 'We are donating Agent Payments Protocol to the FIDO Alliance',
    date: '2026-04-28',
    href: 'https://blog.google/products-and-platforms/platforms/google-pay/agent-payments-protocol-fido-alliance/',
  },
  {
    org: 'AP2 project',
    title: 'Agent Payments Protocol specification site',
    href: 'https://ap2-protocol.org/',
  },
  {
    org: 'Stripe',
    title: 'Stripe powers Instant Checkout in ChatGPT and releases Agentic Commerce Protocol',
    date: '2025-09-29',
    href: 'https://stripe.com/newsroom/news/stripe-openai-instant-checkout',
  },
  {
    org: 'Stripe and OpenAI',
    title: 'Agentic Commerce Protocol specification site',
    href: 'https://www.agenticcommerce.dev/',
  },
  {
    org: 'Ant International, Mastercard and Visa via Business Wire',
    title: 'Ant International, Mastercard and Visa Initiate Collaboration on Know-Your-Agent Interoperability to Scale Agentic Commerce',
    date: '2026-09-10',
    href: 'https://www.businesswirechina.com/en/news/63939.html',
  },
  {
    org: 'Coinbase Developer Platform',
    title: 'The x402 Foundation',
    href: 'https://docs.cdp.coinbase.com/x402/support/x402-foundation',
  },
  {
    org: 'Circle',
    title: 'Nanopayments powered by Circle Gateway Is Now Live on Mainnet',
    date: '2026-04-29',
    href: 'https://www.circle.com/blog/nanopayments-powered-by-circle-gateway-is-now-live-on-mainnet',
  },
  {
    org: 'Circle',
    title: 'Circle Launches Arc Mainnet',
    date: '2026-09-16',
    href: 'https://www.circle.com/pressroom/circle-launches-arc-mainnet-an-economic-operating-system-for-the-internet',
  },
  {
    org: 'Cloudflare',
    title: 'Introducing pay per crawl',
    date: '2025-07-01',
    href: 'https://blog.cloudflare.com/introducing-pay-per-crawl/',
  },
  {
    org: 'Cloudflare Docs',
    title: 'Web Bot Auth',
    date: 'updated 2026-10-08',
    href: 'https://developers.cloudflare.com/bots/concepts/bot/verified-bots/web-bot-auth/',
  },
  {
    org: 'Stellar Docs',
    title: 'Agentic Payments',
    href: 'https://developers.stellar.org/docs/build/agentic-payments',
  },
  {
    org: 'Machine Payments Protocol',
    title: 'MPP specification site',
    href: 'https://mpp.dev/',
  },
  {
    org: 'Algorand Foundation',
    title: 'Introducing the GoPlausible x402 Facilitator',
    date: '2026-07-24',
    href: 'https://algorand.co/blog/introducing-the-goplausible-x402-facilitator-payments-and-intelligence-for-agentic-commerce-on-algorand',
  },
  {
    org: 'Ethereum Improvement Proposals',
    title: 'ERC-8004: Trustless Agents',
    href: 'https://eips.ethereum.org/EIPS/eip-8004',
  },
  {
    org: 'Community index',
    title: 'awesome-erc8004, deployments list',
    href: 'https://github.com/sudeepb02/awesome-erc8004',
  },
  {
    org: 'Decentralized Identity Foundation',
    title: 'DIF and Vouched Advance Agentic Identity with KYA-OS',
    date: '2026-04-22',
    href: 'https://blog.identity.foundation/kya-os/',
  },
  {
    org: 'IETF Datatracker',
    title: 'KYAPay Token, draft-skyfire-oauth-kyapay-token-02',
    date: '2026-10-01',
    href: 'https://datatracker.ietf.org/doc/draft-skyfire-oauth-kyapay-token/',
  },
]

export type Refusal = { title: string; enforced: string; exact: string }

export const REFUSALS: readonly Refusal[] = [
  {
    title: 'We do not take your keys.',
    enforced:
      'A key stays with its owner, or somebody has to add it on purpose. If a key is missing, the product says so and does nothing. Where our own server owns a vault, the public record names our wallet as its owner.',
    exact:
      'No autonomous key custody. Keys are user-held or gated behind a credential the operator sets; a missing credential is a labeled no-op, never a mock that looks real. Where a vault is owner-signed, Stellar pubnet today, the server never sees that key; where it is not, the ledger names the server wallet as owner.',
  },
  {
    title: 'No agent goes past the limits a person set.',
    enforced:
      'Our service says no first. The vault says no as well, whatever our service said. The only key that can pay past the limits belongs to the owner, and the record shows it. Then comes the wallet check of Circle.',
    exact:
      'No agent moves value beyond the caps a human set. The server pre-check refuses first. The vault reverts an agent payment past the caps whatever the server said, and the only key that can pay past them belongs to the owner, on the record. The Circle wallet screening is the third gate.',
  },
  {
    title: 'We never say paid without a receipt.',
    enforced:
      'A payment counts once its receipt shows the money arriving. Until then we call it not proven, and nothing on this site calls it paid.',
    exact:
      'No claim of settlement without a receipt. A payment counts only once its receipt carries the matching transfer log. Until then it is reported as unproven, and nothing on the site calls it settled.',
  },
  {
    title: 'No number that you could not check yourself.',
    enforced:
      'Every count is read from the public payment records when it is asked for. Our own payments are labelled as ours, and a zero is shown as a zero.',
    exact:
      'No number on the site that cannot be reproduced from a live read. Counters are read from the settlement logs on every request, our own payers are labeled internal, and a zero is published as a zero rather than dressed up.',
  },
]
