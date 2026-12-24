/**
 * Every question the site answers, in one place.
 *
 * Written for somebody who thinks about putting the check into their own product (2026-12-24):
 * the first group is what a product lead asks before anything else, the last one is the only
 * place where the exact technical names stand. Every answer starts with the answer itself.
 * The home page's own five live in LandingFaq (they carry links and markup), and /faq shows
 * them as its second group, so nothing they answer is asked again here. How many there are is read off LANDING_FAQ.length and never restated here,
 * because a restated count has already gone stale once.
 *
 * This file is the single source for /faq and for the count the home page shows.
 */

type Item = {
  q: string
  /** The opening sentence(s). */
  a: string
  /** Optional list the answer enumerates. */
  bullets?: string[]
  /** Optional closing sentence after the list. */
  after?: string
  /** Where to go on from this answer. Not part of the answer itself. */
  more?: { to: string; label: string }
}
/** `dev` marks the one group written for developers, in their words. */
type Group = { category: string; items: Item[]; dev?: true }

const GROUPS: Group[] = [
  {
    category: 'Before you put it in your product',
    items: [
      {
        q: `What do you say about a receiver you have never seen?`,
        a: `Be careful. If we know nothing about a receiver, we never say OK to pay. That is not a bad mark: it only means that nobody has left a record yet. Your rule decides whether a person looks first.`,
      },
      {
        q: `What do you look at?`,
        a: `At what can be known about the receiver before the money moves:`,
        bullets: [
          `Is it on a public list of agents, and who holds that entry`,
          `Has it proved that the wallet is its own`,
          `Which jobs and payments we have seen from it, and for how long`,
          `Is the same person on both sides of the payment`,
          `Is it the real digital dollar, or one that only uses the name`,
        ],
        after: `Not every check reads all of this. The free check on Arbitrum One and Robinhood Chain reads the public list and the coin, not the past payments. So a listed agent can look right there without any history. Every answer says what it found.`,
      },
      {
        q: `Can you check a shop, a supplier or a bank account?`,
        a: `Not today. We check a wallet address, an agent's public number and a payment link, on Arbitrum One, Robinhood Chain, Algorand and Celo. What you can paste depends on the network. We do not check bank accounts, card shops or company names.`,
        more: { to: '/check', label: 'Try it with an address' },
      },
      {
        q: `We already have limits. What does this add?`,
        a: `Your limits say how much. We say who. A payment can be inside every limit, approved by everybody, and still go to the wrong receiver. The check is one more question just before the payment, and your limits stay as they are.`,
      },
      {
        q: `How long does an answer take?`,
        a: `Between half a second and three and a half seconds when we measured it on 24 December 2026. We asked the free check 20 times, on Arbitrum One and Robinhood Chain, with a pause between them. Half of the answers came within 1.6 seconds. That is a measurement, not a promise.`,
      },
      {
        q: `Can the answer be wrong, and can we pay anyway?`,
        a: `Yes to both. An answer is information, not a guarantee. A bad receiver can come back with a new address, and then all we can say is that it is new. Every answer comes with its reasons, and your rule decides what happens.`,
      },
      {
        q: `How much work is it to add?`,
        a: `One question before each payment, and one rule for each of the three answers. A developer adds our package or asks our service directly. You do not move your money, change your wallet or replace your limits.`,
        more: { to: '/how-it-works', label: 'See how it works' },
      },
      {
        q: `What do you see, and what do you keep?`,
        a: `We see what you send us: the address, number or link, and the amount if you add it. We never ask for a password, recovery words or a key. A free check is not stored in our database. For a paid check we keep which check it was, the amount, the paying wallet and the payment, and we show recent ones in public.`,
        more: { to: '/privacy', label: 'Read what we keep' },
      },
      // /pricing lands here, at /faq#what-does-it-cost. A new wording is a new address, so the
      // redirects in vercel.json and App.tsx have to follow it (short-addresses.test.ts).
      {
        q: `What does it cost?`,
        a: `Looking up an agent on this site is free, and so are the quick checks on Arbitrum One, Robinhood Chain and Algorand. A check that costs money, such as the one on Celo, shows its price before you pay. For a company: write to us, and we agree on it together.`,
        more: { to: '/contact', label: 'Talk to us' },
      },
    ],
  },
  {
    category: 'What it is',
    items: [
      {
        q: `What is A-Identity?`,
        a: `Before an agent pays, we check who gets the money. You get one of three answers, with the reason, and your rule decides what happens. We never hold your money or your keys.`,
        after: `An agent can also get its own public ID and its own spending limits here.`,
      },
      {
        q: `Who is it for?`,
        a: `For companies whose product lets an AI agent send money to somebody the customer may never have dealt with. For example a wallet for agents, a marketplace, a payment service, a shopping agent or a company spending tool.`,
      },
      {
        q: `What are the three answers?`,
        a: `Each one says what we found and why:`,
        bullets: [
          `OK to pay: we found nothing against it.`,
          `Be careful: a person should look first.`,
          `Don't pay: there is a clear reason to stop.`,
        ],
        after: `If we cannot read enough, we say so. No answer is never an OK.`,
      },
      {
        q: `Does OK to pay mean that nothing can go wrong?`,
        a: `No. It means that we found nothing against the receiver. We do not know whether the work will be good or the goods will arrive. Compare the amount and the address with what was agreed, and then decide.`,
      },
      {
        q: `Is A-Identity a wallet?`,
        a: `No. A wallet moves money. We look at who gets it, just before it moves. You keep the wallet you have.`,
      },
    ],
  },
  {
    category: 'Your rules and limits',
    items: [
      {
        q: `Who sets the limits?`,
        a: `The owner of the agent, or their company. With our limits you can set:`,
        bullets: [`How much the agent may spend in a day`, `From which amount a person has to approve`, `Who may be paid at all`, `A stop for every payment`],
      },
      {
        q: `When should a person decide?`,
        a: `That is your rule. These are good moments:`,
        bullets: [`The amount is high`, `The receiver is new`, `The payment is unusual for this agent`, `A setting is about to change`, `It would be hard to undo`],
      },
      {
        q: `Do the rules cover more than single payments?`,
        a: `Yes, when your product asks about them. The rules can also look at standing payments, purchases, transfers and changes to settings, so an agent does not get past them by taking another way.`,
      },
    ],
  },
  {
    category: 'Money and records',
    items: [
      {
        q: `Which money is used?`,
        a: `Mostly USDC, digital dollars issued by Circle. On Robinhood Chain it is USDG, another digital dollar.`,
      },
      {
        q: `Has somebody outside checked the vault?`,
        a: `No, it has not been audited by an outside company. So the vaults we run ourselves hold small amounts, on purpose. The money in a vault you set up is yours, and you can take it out. Put in only what your agent needs.`,
      },
      {
        q: `What is in the record of a decision?`,
        a: `Enough to explain it later:`,
        bullets: [`Which agent asked`, `What it wanted to do`, `The answer, and why`, `When`, `Which version of your rules was used`],
        after: `Keys and passwords are never in it.`,
      },
    ],
  },
  {
    category: 'Where we are today',
    items: [
      {
        q: `Which parts still run on test money?`,
        a: `The wallets we set up for agents, holding a payment until the work is done, and the record that an agent controls its wallet. Everything else that costs money is real: checks have been paid with real money on Arc since 2026-09-16, and an owner can set up a vault there with real money.`,
        after: `Each page says what is live, what is test money, what is an example and what is planned.`,
      },
      {
        q: `Why is the public count so small?`,
        a: `Because few decisions about spending rules have been made so far. We show the true number, however small, and our own test runs are counted apart.`,
      },
      {
        q: `Do you earn money with the payments you show?`,
        a: `Not in an amount that matters. Most of them are our own, and many are fractions of a cent. We show them because they prove that paying works from start to end. They do not prove that many people buy.`,
        more: { to: '/proof', label: 'See the payments' },
      },
    ],
  },
  {
    category: 'For developers',
    dev: true,
    items: [
      {
        q: `How do developers connect it?`,
        a: `There are three ways:`,
        bullets: [
          `The package @a-identity/trust-guard: one line before the payment. It buys one paid check per call.`,
          `The MCP server, for agents that use tools through MCP.`,
          `The HTTP API. The free check is GET /api/arbitrum/check?q= or /api/robinhood/check?q=.`,
        ],
        more: { to: '/intro', label: 'Set it up' },
      },
      {
        q: `What does the package do with each answer?`,
        a: `guard() returns on ALLOW and throws on WARN and DENY. To go on after WARN, pass denyOn: ['DENY'] and read the reasons it returns. DENY always throws. An answer that is not a clear verdict, such as an error page or an empty body, throws as well.`,
      },
      {
        q: `How is a single check paid?`,
        a: `Over x402, mostly in USDC, starting at $0.001 per call. The service answers with the price first, the agent signs, and the check runs. There is no subscription and no account.`,
      },
      {
        q: `Which technical names will I meet?`,
        a: `Four of them:`,
        bullets: [
          `ERC-8004: the open standard for public lists of agents, their scores and their checks.`,
          `KYA, Know Your Agent: a record that an agent controls the wallet it names.`,
          `x402: a way to charge for a single request.`,
          `MCP: how AI apps connect to tools.`,
        ],
      },
      {
        q: `Is KYA the same as KYC?`,
        a: `No. KYC verifies a person or a company. KYA is about an agent, its owner and what it may do.`,
      },
      {
        q: `Is the MCP server read only?`,
        a: `No. Reading needs no key and no account. A tool that changes something, such as setting a policy or hiring an agent, needs a verified session.`,
      },
      {
        q: `What role does Arc play?`,
        a: `Arc is the network we build for first. The network fee is in USDC, and a payment is final in under a second. KYA records and escrow still run on Arc testnet.`,
      },
      {
        q: `Can new payment providers be added?`,
        a: `Yes. A wallet or payment service is connected through an adapter, and the rules stay as they are.`,
      },
      {
        q: `Do you use zero knowledge proofs?`,
        a: `Not today. It is planned: an agent could then prove that it is approved without showing everything behind it.`,
      },
    ],
  },
]

/** The closing block on /faq: what should be clear before money moves. */
export const PRINCIPLE = {
  title: `Six questions before money moves.`,
  intro: `We look into the first three. The last three are yours to decide.`,
  questions: [
    `Who gets the money?`,
    `Did they prove it is them?`,
    `What have they done before?`,
    `Is the amount within your limit?`,
    `Who decides when it is unclear?`,
    `Can you show later why you paid?`,
  ],
}

/** Flat list in reading order, for counts and for the FAQPage schema. */
export const FAQ_ITEMS = GROUPS.flatMap((g) => g.items)

/** The address of a question or a category on /faq: /faq#what-does-it-cost. */
export function faqSlug(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

/** The answer as one plain string, for structured data. */
export function plainAnswer(item: Item): string {
  return [item.a, item.bullets?.map((b) => b.replace(/\.$/, '')).join('; ').concat('.'), item.after].filter(Boolean).join(' ')
}

export type { Item, Group }
export { GROUPS }
