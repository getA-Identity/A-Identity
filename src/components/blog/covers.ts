import type { ObjectName } from '../site/objects'

/**
 * Which picture a post gets, and on which colour.
 *
 * A cover is a still scene made of our own parts: one of the six objects, the owl, the token,
 * the ring and the rail. Each part keeps the one meaning it has everywhere else on the site, so
 * a cover can be read and not only told apart. The topic decides which scenes fit, the slug
 * decides which of them this post gets, and nothing is random: a post has the same cover on
 * every page, in both languages and on every visit.
 */
export type CoverTone = 'ink' | 'sand' | 'card' | 'accent'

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

export type Cover = { scene: SceneName; tone: CoverTone }

const c = (scene: SceneName, tone: CoverTone): Cover => ({ scene, tone })

/** The scenes that fit a topic. The first is the plainest one. */
const BY_TOPIC: Record<string, readonly Cover[]> = {
  Arc: [c('agent', 'ink'), c('one', 'sand'), c('gather', 'card')],
  Base: [c('arriving', 'sand'), c('sizes', 'accent')],
  Stellar: [c('switch', 'ink'), c('arriving', 'sand')],
  Algorand: [c('window', 'sand')],
  Monad: [c('lanes', 'ink')],
  Payments: [c('sizes', 'accent'), c('arriving', 'sand')],
  Risk: [c('pair', 'card')],
  Standards: [c('plug', 'ink')],
  Data: [c('record', 'ink')],
  Guardrails: [c('switch', 'ink'), c('arriving', 'sand')],
  Trust: [c('look', 'accent')],
  'Agentic Economy': [c('agent', 'ink')],
  Identity: [c('face', 'card')],
}

/** For a topic nobody has drawn yet. */
const ANY: readonly Cover[] = [c('window', 'sand'), c('agent', 'ink'), c('look', 'accent'), c('record', 'ink'), c('one', 'card')]

/** Posts whose title asks for one certain scene of their topic, or whose neighbour already has it. */
const PICKED: Record<string, Cover> = {
  'arc-mainnet-day-one': c('agent', 'ink'),
  'a-budget-an-agent-cannot-exceed': c('switch', 'ink'),
  'two-kinds-of-agent-budget': c('arriving', 'sand'),
  'gas-in-usdc-why-arc': c('one', 'sand'),
  'unified-balance-one-usdc-every-chain': c('gather', 'card'),
  'base-where-agents-meet-money': c('sizes', 'accent'),
  'x402-on-base-pay-per-request': c('window', 'sand'),
  'bridging-agent-identity-to-stellar': c('arriving', 'sand'),
}

const sum = (s: string) => [...s].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7)

export function coverOf(post: { slug: string; chain: string }): Cover {
  const fits = BY_TOPIC[post.chain] ?? ANY
  return PICKED[post.slug] ?? fits[sum(post.slug) % fits.length]
}

/** Scenes that already hold a token, so the page's own token stays out of their way. */
export const holdsToken = (scene: SceneName) => !['safe', 'switch', 'record', 'plug', 'face'].includes(scene)

export const TONE: Record<CoverTone, string> = {
  ink: 'bg-ink text-cream',
  sand: 'bg-sand text-ink',
  card: 'bg-card text-foreground',
  accent: 'bg-accent text-white',
}
