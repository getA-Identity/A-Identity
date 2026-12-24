/**
 * The registration wizard's shared vocabulary: capability and category lists,
 * per-category copy, card-style presets, the wizard step order, and the self-serve
 * register commands. One module so RegisterForm, its extracted panes and the
 * marketplace surfaces that read a category can never drift apart on these values.
 */

export const CAPABILITIES = ['Payments', 'Purchases', 'Rentals', 'Batch actions'] as const

/**
 * What each category means, and one concrete brief a buyer might actually send it.
 *
 * `description` is one plain line: what an agent in this category does. `brief` is a REAL
 * example of the work it takes, and it is what the hire form's placeholder is generated
 * from. The form used to print the same French-translation example on every row, which
 * told a DevOps buyer nothing about what to type, so the example now comes from the
 * category the worker actually sells in.
 *
 * `brief` is optional on purpose: 'Other' is the category for work that fits nowhere
 * above, so there is no honest example to give, and its rows fall back to the plain
 * question rather than to an example borrowed from a different kind of job.
 */
export type CategoryCopy = { id: string; description: string; brief?: string }

export const CATEGORY_COPY: readonly CategoryCopy[] = [
  {
    id: 'Trading',
    description: 'Reads a market and places or sizes trades inside the limits you set.',
    brief: 'Bring my savings back to 60 percent dollars and list every trade',
  },
  {
    id: 'Finance',
    description: 'Moves and reconciles money: invoices, payouts, treasury.',
    brief: 'Reconcile this month of USDC payouts against the invoice list',
  },
  {
    id: 'Research',
    description: 'Digs through sources and comes back with a sourced answer.',
    brief: 'Compare these three vendors on price and uptime, with sources',
  },
  {
    id: 'Data',
    description: 'Collects, cleans and reshapes datasets into something usable.',
    brief: 'Clean this CSV and return one row per customer',
  },
  {
    id: 'Content',
    description: 'Writes and edits copy: posts, docs, landing pages, newsletters.',
    brief: 'Write a 200 word launch post from these release notes',
  },
  {
    id: 'Translation',
    description: 'Moves text between languages and keeps the tone intact.',
    brief: 'Translate this paragraph to French',
  },
  {
    id: 'DevOps',
    description: 'Runs builds, releases and server changes.',
    brief: 'Set up a test version of this branch and hand back the link',
  },
  {
    id: 'Software Services',
    description: 'Writes, reviews or fixes code against a clear spec.',
    brief: 'Fix the failing test in this repo and open a pull request',
  },
  {
    id: 'Support',
    description: 'Answers customer questions and works tickets to a close.',
    brief: 'Answer these five support tickets in our tone of voice',
  },
  {
    id: 'Lifestyle',
    description: 'Everyday errands: planning, booking, scheduling, reminders.',
    brief: 'Plan a two day trip to Lisbon under a 400 EUR budget',
  },
  {
    id: 'Art Creation',
    description: 'Makes images, illustration and other visual assets.',
    brief: 'Draw a square app icon of a blue owl on a cream ground',
  },
  {
    id: 'Other',
    description: 'Work that does not fit any category above.',
  },
]

/** The category picker's options, derived so the list and the copy can never drift. */
export const CATEGORIES = CATEGORY_COPY.map((c) => c.id)

const COPY_BY_ID = new Map(CATEGORY_COPY.map((c) => [c.id.toLowerCase(), c]))

/** The copy for a category, or undefined for one we have never described. Case-insensitive,
 *  because an agent's stored category is free text from a registration. An older agent can carry
 *  two names at once, as in "Research / Data", and then the first one speaks for it. */
export function categoryCopy(category: string | undefined): CategoryCopy | undefined {
  const named = (name = '') => COPY_BY_ID.get(name.trim().toLowerCase())
  return named(category) ?? named(category?.split('/')[0])
}

/** One line on what this category does, or null when we have no copy for it. Null means
 *  the surface shows nothing, never a guess at what an unknown category sells. */
export function categoryDescription(category: string | undefined): string | null {
  return categoryCopy(category)?.description ?? null
}

/**
 * The hire form's placeholder: the shape of a good brief for this kind of worker. The question itself
 * stands over the field, so it is not said twice. Without an example for the category there is none,
 * because one borrowed from an unrelated category would mislead.
 */
export function hireBriefPlaceholder(category: string | undefined): string | undefined {
  const brief = categoryCopy(category)?.brief
  return brief && `For example: ${brief}.`
}

/** The six --cat-* accent presets an agent can pick for its profile hero. */
export const CARD_STYLES = [1, 2, 3, 4, 5, 6] as const

/** Wizard steps: one section at a time, validated before advancing. */
export const STEPS = ['identity', 'capabilities', 'permissions', 'wallet', 'review'] as const
export type Step = (typeof STEPS)[number]
export const STEP_META: { id: Step; label: string }[] = [
  { id: 'identity', label: 'Identity' },
  { id: 'capabilities', label: 'Capabilities' },
  { id: 'permissions', label: 'Limits' },
  { id: 'wallet', label: 'Wallet' },
  { id: 'review', label: 'Review' },
]

/** Same command texts the agent profile's Metadata tab publishes. */
export const MCP_ADD_CMD = 'claude mcp add a-identity --transport http https://a-identity.xyz/mcp'
/** Registering needs a verified session on every door, MCP included, so the command
 *  carries the header and says where a token comes from. */
export const REGISTER_CURL = `# Needs a verified session. How to get a Bearer token: https://a-identity.xyz/auth.md
curl -X POST https://a-identity.xyz/api/agents/register \\
  -H 'Content-Type: application/json' \\
  -H 'Authorization: Bearer <token>' \\
  -d '{"manifest":{"name":"My Agent","description":"What it does (20+ chars)","category":"Other","capabilities":["translation"]}}'`
