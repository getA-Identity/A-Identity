import { createElement, type ReactNode } from 'react'
import { CHAINS, type Chain } from '../../lib/chains'
import { short } from '../../lib/format'
import { day, n, plural, sentence } from './format'

/**
 * The service's answers in words for a person.
 *
 * A reason comes from our service as a sentence with a code. The sentence is written for the
 * engineer who wires the check in, so each code has its plain version here, in one place. A code
 * that is not in the list shows the service's own sentence: a reason is never dropped and never
 * guessed at. The exact codes and sentences stand in the part for developers.
 */

// ---- names of networks ----

const RH = 'Robinhood Chain'

/** "Arc", "Celo", "Robinhood Chain": the name without the words for the kind of money on it. */
export const networkName = (c: Chain) => c.name.replace(/^Circle /, '').replace(/ Sepolia\b/, '').replace(/\s*\(?(Mainnet|Testnet)\)?$/i, '')

/** The name and what kind of money it carries, for a place where both kinds can turn up. */
export const networkWithMoney = (c: Chain) => `${networkName(c)}, ${c.testnet ? 'test money' : 'real money'}`

/** The network a machine name such as eip155:42161 stands for, or that name when we do not know it. */
export function networkOf(caip2: string): string {
  const c = CHAINS.find((x) => x.caip2 === caip2)
  return c ? (c.testnet ? `${networkName(c)} (test money)` : networkName(c)) : caip2
}

const list = (names: readonly string[]) => (names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)

/** The same words, with the name "Robinhood Chain" marked as the name it is. */
export function named(t: ReactNode): ReactNode {
  if (typeof t !== 'string' || !t.includes(RH)) return t
  return t.split(RH).flatMap((part, i) => (i === 0 ? [part] : [createElement('span', { key: i, 'data-names': '' }, RH), part]))
}

// ---- the check of an address, an agent, a link or a coin (/check, /check/robinhood) ----

/** What a plain sentence needs to know about the answer it belongs to. */
export type CheckFacts = {
  chain: { name: string }
  kind: 'token' | 'address' | 'agent' | 'x402'
  canonical: { symbol: string; address: string }
  token?: { name: string | null; symbol: string | null; tier: string | null; documented?: { issuer: string } | null; imitates?: { symbol: string; address: string } | null } | null
  account: { agentsHeld: number | null } | null
  agent: { tokenId: string; owner: string | null; tokenUri: string | null } | null
  challenge: { networks: string[]; onThisChain: { asset: string | null } | null; offersOnThisChain?: number } | null
}

const isLink = (r: CheckFacts) => r.kind === 'x402'
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** "at example.com", when the agent's own file lies on a site. */
function fileAt(r: CheckFacts): string {
  try {
    const u = new URL(r.agent?.tokenUri ?? '')
    return u.host ? ` at ${u.host}` : ''
  } catch {
    return ''
  }
}

function notTheRealOne(r: CheckFacts): string | null {
  const t = r.token
  const real = t?.imitates ?? r.canonical
  if (!t || !t.tier) return null
  const where = same(real.address, r.canonical.address) ? 'The address of the real one stands below.' : `The real ${real.symbol} is at ${real.address}.`
  if (t.tier === 'impersonation') return `This is not ${real.symbol}. It copies the name and the short name of the real one. Whatever you pay in it is not ${real.symbol}. ${where}`
  if (t.tier === 'same_symbol') return `It also calls itself ${t.symbol ?? real.symbol}${t.name ? `, but its full name is "${t.name}"` : ''}. It is not the real ${real.symbol}. ${where}`
  if (t.tier === 'similar') return `${t.name ? `"${t.name}"` : (t.symbol ?? 'This')} is a different coin that only has ${real.symbol} in its name. It is not ${real.symbol}. ${where}`
  return null
}

/** One plain sentence for each code. Null means: this case has no plain version, show the service's own. */
const CHECK_REASONS: Record<string, (r: CheckFacts) => string | null> = {
  CANONICAL_TOKEN: (r) => `This is the real ${r.canonical.symbol} on ${r.chain.name}: it is at the address its issuer publishes.`,
  DOCUMENTED_TOKEN: (r) =>
    r.token?.symbol && r.token.documented
      ? `This is ${r.token.symbol}, at the address ${r.token.documented.issuer} publishes for ${r.chain.name}. Our own checks there are paid in ${r.canonical.symbol}, so a seller who asks for ${r.token.symbol} asks for a different dollar than ours.`
      : null,
  DOMAIN_PROVEN: (r) => (isLink(r) ? `The payment details in this link match the real ${r.canonical.symbol}.` : 'The payment details of this coin match the real one, so a payment made in it can arrive.'),
  DOMAIN_UNVERIFIED: (r) =>
    isLink(r)
      ? `We could not confirm the payment details of the real ${r.canonical.symbol} just now, so we cannot compare this link with them.`
      : 'We could not confirm the payment details of this coin just now. Do not sign a payment for it until we can.',
  NOT_CANONICAL_TOKEN: notTheRealOne,
  OTHER_TOKEN: (r) => `${r.token?.name ? `"${r.token.name}"` : 'This'} is a coin, but it is not ${r.canonical.symbol}, the dollar this page checks on ${r.chain.name}.`,
  AGENT_OWNER: (r) => (r.account?.agentsHeld ? `${isLink(r) ? 'The receiver' : 'This address'} holds ${plural(r.account.agentsHeld, 'agent', 'agents')} on the public list of agents on ${r.chain.name}.` : null),
  IDENTITY_NOT_A_REVIEW: () => 'The list shows who holds an agent. It does not say how good its service is.',
  PAYEE_UNREGISTERED: (r) => `${isLink(r) ? 'The receiver' : 'This address'} is not on the public list of agents on ${r.chain.name}.`,
  REGISTRY_UNREADABLE: (r) => `We could not read the public list of agents on ${r.chain.name} just now, so we do not know if the receiver is on it.`,
  UNUSED_ADDRESS: (r) => `It was never used on ${r.chain.name}: it has sent nothing, and it holds no ${r.canonical.symbol} and nothing to pay network fees with. A mistyped address looks exactly like this.`,
  CONTRACT_ACCOUNT: () => 'This address belongs to a program, not to a wallet.',
  ZERO_ADDRESS: (r) => `${isLink(r) ? 'The link pays an address' : 'This is an address'} that belongs to nobody. Anything sent there is gone for good.`,
  AGENT_NOT_FOUND: (r) => (r.agent ? `There is no agent #${r.agent.tokenId} on the public list on ${r.chain.name}. Whoever shows you this number is not registered here.` : null),
  REGISTERED_AGENT: (r) => (r.agent?.owner ? `Agent #${r.agent.tokenId} is on the public list of agents on ${r.chain.name}. It is held by ${short(r.agent.owner, 4)}.` : null),
  CARD_CLAIMS_ID: (r) => `The agent's own file${fileAt(r)} names this number too, so the two agree.`,
  CARD_DOES_NOT_CLAIM: (r) => `The agent's own file${fileAt(r)} names other agents, but not this one. Whoever holds this number may have borrowed somebody else's file.`,
  CARD_UNCONFIRMED: (r) =>
    r.agent?.tokenUri ? 'We could not compare the number with the agent\'s own file: we could not read the file, or it names no agent.' : 'The agent has no file about itself that we can read.',
  CHALLENGE_CANONICAL_ASSET: (r) => `The link asks for the real ${r.canonical.symbol} on ${r.chain.name}.`,
  CHALLENGE_WRONG_ASSET: (r) => {
    const asset = r.challenge?.onThisChain?.asset
    return asset && /^0x[0-9a-f]{40}$/i.test(asset)
      ? `The link asks for another coin (${short(asset, 4)}), not for the real ${r.canonical.symbol}. The address of the real one stands below.`
      : 'The link does not say which coin it wants, so there is no way to tell what it would take.'
  },
  DOMAIN_MISMATCH: (r) => `The payment details in this link are not those of the real ${r.canonical.symbol}. Do not sign it.`,
  CHALLENGE_OTHER_CHAIN: (r) =>
    `The link asks for money on ${list((r.challenge?.networks ?? []).map(networkOf)) || 'a network it does not name'}, not on ${r.chain.name}, so there is nothing to check here.`,
  CHALLENGE_NO_DOMAIN: (r) => `The link asks for ${r.canonical.symbol} but leaves out a part of the payment details, so a wallet would have to guess it.`,
  CHALLENGE_SEVERAL_OFFERS: (r) => `The link offers ${r.challenge?.offersOnThisChain ?? 'several'} ways to pay on ${r.chain.name}. This answer is about the riskiest one.`,
  CHALLENGE_TOO_MANY_OFFERS: (r) =>
    `The link offers ${r.challenge?.offersOnThisChain ?? 'many'} ways to pay on ${r.chain.name}, more than we read. We looked for flagged receivers in all of them, and this answer is about the riskiest of those we checked.`,
  PAYEE_IS_TOKEN_CONTRACT: () => 'The link pays the address of a coin, not a wallet. Money sent there is usually stuck.',
}

/** The flagged addresses are old wallets of ours. Said so, or it reads like an accusation of a stranger. */
function plainFlagged(r: CheckFacts, text: string): string | null {
  const m = /(0x[0-9a-f]{4}\.\.\.[0-9a-f]{4}) is .+ A-Identity retired this address on (\d{4}-\d{2}-\d{2})/i.exec(text)
  if (!m) return null
  const who = r.kind === 'agent' ? `This agent is held by ${m[1]}, an` : isLink(r) ? `The link pays ${m[1]}, an` : 'This is an'
  return `${who} old wallet of ours. We stopped using it on ${m[2]}, and it is not ours any more. Do not pay it.`
}

export const plainReason = (r: CheckFacts, x: { code: string; text: string }): string =>
  (x.code === 'KNOWN_COMPROMISED' ? plainFlagged(r, x.text) : CHECK_REASONS[x.code]?.(r)) ?? x.text

/** The service's one line over the reasons. Only the one that carries a word of the trade is said again. */
export function plainHeadline(text: string): string {
  // The page's own title already says "Could not check", so the service's word for it is not said twice.
  if (/^Could not verify\.?$/.test(text)) return ''
  const other = /^Not the (\S+) .+ settles in$/.exec(text)
  return other ? `Another coin that is also called ${other[1]}` : text
}

/** What the service says about a link or a number it could not check. */
export function plainTrouble(text: string): string {
  const to = /^That link redirects to (\S+), and/.exec(text)
  if (to) return `That link leads on to ${to[1]}. Open it, copy the address you end up at, and paste that one.`
  if (/^That link redirects/.test(text)) return 'That link leads on to another one. Paste the one it leads to.'
  // A page of a shop comes back as one of these two: an ordinary answer, or a page too large to be a request.
  if (/^That link answered (\d+,|with more than)/.test(text)) return 'That link does not ask for a payment in a way we can read. A web shop that takes cards cannot be checked here yet. If the seller gave you a wallet address or a payment link, paste that.'
  if (/^The link (could not be|did not answer)/.test(text) || /^\S+ does not resolve\.$/.test(text)) return 'We could not open that link. If the seller gave you a wallet address or a payment link, paste that.'
  if (/carries no x402 challenge/.test(text)) return 'That link asks for a payment, but not in a way we can read. Paste the address it wants you to pay.'
  if (/^That agent id is on chain/.test(text)) return 'That agent is on a network this page does not read. Choose its network above, or send us the number.'
  const seller = /^No Algorand x402 seller is listed for (\S+)\. /.exec(text)
  if (seller) return `We found no Algorand seller at ${seller[1]}. Paste the address it asks you to pay instead.`
  return text
}

// ---- the check of an Algorand address (/check/algorand) ----

export type AlgorandFacts = {
  facts: { seller: { settlements: number; firstSeen: string | null; domain: string | null; blocked: { reason: string; since: string } | null } | null }
}

/** Only the two that name the payment service need other words: the rest is plain as it comes. */
const ALGORAND_REASONS: Record<string, (r: AlgorandFacts) => string | null> = {
  blocked: (r) => {
    const b = r.facts.seller?.blocked
    if (!b) return null
    const since = b.since ? day(b.since) : null
    const why = /facilitator/i.test(b.reason) ? '' : `: ${b.reason}`
    return sentence(`The payment service that Algorand sellers use has blocked it${since ? ` since ${since}` : ''}${why}`)
  },
  x402_seller: (r) => {
    const s = r.facts.seller
    if (!s) return null
    const since = s.firstSeen ? day(s.firstSeen) : null
    return `A seller the payment service knows${s.domain ? ` (${s.domain})` : ''}: ${n(s.settlements)} payments${since ? ` since ${since}` : ''}.`
  },
}

export const plainAlgorandReason = (r: AlgorandFacts, x: { code?: string; text: string }): string => (x.code && ALGORAND_REASONS[x.code]?.(r)) || x.text

// ---- the paid check of an agent, which sends sentences without codes ----

const AGAINST = 'payments its owner refused, or attempts to get around a limit'
const NOT_CLEAN =
  'That does not mean it is bad, and it does not mean it is clean: somebody with a bad record can come back under a new address. Let a person approve the payment, unless your own rule says you pay receivers like this.'

const PAID_REASONS: readonly [RegExp, (m: RegExpExecArray) => string][] = [
  [/^KYA has been REVOKED/, () => 'Its identity check was taken back. This agent is flagged after an incident: a stolen key or repeated disputes.'],
  [/^Reputation appears Sybil/, () => 'Its record looks made up: most of its jobs were ordered by its own owner, not by independent customers.'],
  [/^No verifiable on-chain identity/, () => 'We found no public ID for this agent.'],
  [/^Reputation (\d+) is below the safe threshold \((\d+)\)(.*)$/, (m) => `Its score is ${m[1]}, under our line of ${m[2]}${m[3] ? ', and our record holds something against it' : ''}.`],
  [/^High-value transaction \(\$(.+?)\) to a low-reputation agent \((\d+) < (\d+)\)(.*)$/, (m) => `$${m[1]} is a large payment for an agent with a score of ${m[2]}, under ${m[3]}${m[4] ? ', and our record holds something against it' : ''}.`],
  [/^An on-chain identity was found for this payee, but we hold no record/, () => `We do not know this receiver yet. It has a public ID, but we hold no record of it, so we do not know how it has behaved. ${NOT_CLEAN}`],
  [/^No on-chain identity \(ERC-8004\) was found for this payee/, () => `We do not know this receiver yet. We found no public ID and we hold no record of it. ${NOT_CLEAN}`],
  [/^No on-chain identity \(ERC-8004\) was found for this agent\. We hold/, () => 'We found no public ID for this agent. We do hold a record of it, and a missing ID alone does not mean it is bad.'],
  [/^Identity resolved but KYA/, () => 'It has a public ID, but it has not proved that it controls its wallet.'],
  [/^KYA \(wallet-control\) is not attested/, () => 'It has not proved that it controls its wallet.'],
  [/^Moderate reputation \((\d+)\)/, (m) => `Its score is ${m[1]}: not enough for us to vouch for it.`],
  [/^Possible Sybil signals/, () => 'Some of its jobs may come from its own owner, or it has very few different customers.'],
  [/^New agent \((\d+)d tenure\)/, (m) => `It is new: ${plural(Number(m[1]), 'day', 'days')} on record, so there is little history.`],
  [/^High-value payment \(\$(.+?)\) to a payee/, (m) => `$${m[1]} is a large payment to a receiver we hold no record of.`],
  [/^Large transaction amount \(\$(.+?)\)/, (m) => `$${m[1]} is a large payment.`],
  [/^Verified on-chain identity, attested KYA/, () => 'It has a public ID, it proved that it controls its wallet, and its score is strong.'],
  [/^Our record of this agent holds evidence against it/, (m) => `Our record holds something against this agent: ${AGAINST}.${/over \$(\d+)/.test(m.input) ? ` A payment over $${/over \$(\d+)/.exec(m.input)?.[1]} to it would be refused.` : ''}`],
  [/^Our record holds (\d+) jobs? a client refunded or disputed/, (m) => `${plural(Number(m[1]), 'job was', 'jobs were')} refunded or disputed by a customer. A dispute costs the customer nothing while we put up the money, so it lowers the score and is not counted as proof.`],
]

/** The plain version of a paid reason, or the service's own sentence when we have none. */
export function plainPaidReason(text: string): string {
  for (const [re, say] of PAID_REASONS) {
    const m = re.exec(text)
    if (m) return say(m)
  }
  return sentence(text.replace(/its reputation is/g, 'its score is').replace(/holds no evidence against it/g, 'holds nothing proven against it'))
}

/** The state of an agent's identity check, as a word for a person. */
export function identityCheck(status: string): string {
  const s = status.toLowerCase()
  return s === 'verified' ? 'passed' : s === 'revoked' ? 'taken back' : s === 'unverified' ? 'not done yet' : s.replace(/_/g, ' ')
}
