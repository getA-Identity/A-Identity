import { OBJECTS, type ObjectName } from '../site/objects'
import { type Tone } from '../site/Band'

/**
 * Which picture a post gets, and on which ground.
 *
 * A cover is a still scene made of our own parts: one of the six objects, the owl, the token,
 * the ring and the rail. Each part keeps the one meaning it has everywhere else on the site, so
 * a cover can be read and not only told apart. Its ground is the ground of the whole post: the
 * stage of the article and its last floor stand on the same colour.
 *
 * The grounds rotate down the wall so that no two neighbours are alike, in both languages. A
 * post keeps its cover on every page and on every visit.
 */
export type CoverTone = Extract<Tone, 'ink' | 'violet' | 'lilac' | 'sand'>

export type SceneName =
  /** One of the six objects. They are lit on ink, so these are always on ink. */
  | ObjectName
  /** A token in the ring: a payment being looked at. */
  | 'window'
  /** Two tokens in one ring: two payers, one owner. */
  | 'pair'
  /** Tokens from very small to large: amounts. */
  | 'sizes'
  /** One big token: the money itself. */
  | 'one'
  /** Three small tokens and one large one: many balances, one sum. */
  | 'gather'
  /** Three rails, a token on each: many at the same time. */
  | 'lanes'
  /** A token on its way to the ring. */
  | 'arriving'
  /** The owl looking down at a token. */
  | 'look'
  /** The owl in the ring: who somebody is. */
  | 'face'
  /** The owl in the ring and a token before it: who you are, and what you owe. */
  | 'meet'
  /** A token and an empty ring of the same size: two of a kind, and only one is money. */
  | 'two'
  /** Equal tokens in a row: everyone has one. */
  | 'row'

export type Cover = { scene: SceneName; tone: CoverTone }

const c = (scene: SceneName, tone: CoverTone): Cover => ({ scene, tone })

const COVERS: Record<string, Cover> = {
  'arc-mainnet-day-one': c('agent', 'ink'),
  'x402-on-algorand-gasless-agent-payments': c('arriving', 'violet'),
  'a-budget-an-agent-cannot-exceed': c('switch', 'ink'),
  'gasless-nanopayments-for-agents': c('sizes', 'sand'),
  'agents-trading-with-themselves': c('pair', 'lilac'),
  'erc-8004-and-x402-together': c('meet', 'violet'),
  'what-120-real-agent-payments-look-like': c('record', 'ink'),
  'two-kinds-of-agent-budget': c('two', 'sand'),
  'verify-an-agent-before-you-pay-it': c('look', 'lilac'),
  'agentic-economy-when-agents-get-wallets': c('row', 'violet'),
  'gas-in-usdc-why-arc': c('one', 'ink'),
  'unified-balance-one-usdc-every-chain': c('gather', 'sand'),
  'base-where-agents-meet-money': c('plug', 'ink'),
  'x402-on-base-pay-per-request': c('window', 'violet'),
  'bridging-agent-identity-to-stellar': c('reason', 'ink'),
  'watching-monad-parallel-evm': c('lanes', 'lilac'),
  'know-your-agent-identity-before-money': c('face', 'sand'),
}

/** For a post nobody has drawn a cover for yet: always the same one for the same address. */
const ANY: readonly Cover[] = [c('window', 'sand'), c('agent', 'ink'), c('look', 'violet'), c('one', 'lilac')]
const sum = (s: string) => [...s].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7)

export const coverOf = (post: { slug: string }): Cover => COVERS[post.slug] ?? ANY[sum(post.slug) % ANY.length]

export const isObject = (s: SceneName): s is ObjectName => s in OBJECTS

/** Scenes that already hold a token, so the page's own token stays out of their way. */
export const holdsToken = (scene: SceneName) => !['safe', 'switch', 'record', 'plug', 'face'].includes(scene)
