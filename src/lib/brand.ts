/**
 * Single source of truth for brand-level constants used across the shell.
 * Kept LLM-parsable and centralized so every surface (landing, auth, app,
 * agent manifest) reuses the same identity.
 */

export const APP_NAME = 'A-Identity'

/**
 * Base URL of the Mintlify docs site. Overridable via VITE_DOCS_URL so each
 * environment points somewhere real:
 *   - dev: http://localhost:3000 (set in .env.development; run `npm run docs`)
 *   - prod: the deployed docs domain (set VITE_DOCS_URL at build time)
 * The fallback is the LIVE Mintlify docs site, so links resolve even if the env
 * var is unset. Prod (Vercel) sets VITE_DOCS_URL to the same value.
 */
const DOCS_ENV = (import.meta.env.VITE_DOCS_URL as string | undefined)?.trim()
/**
 * The company's meeting calendar (Google Calendar booking page), one constant for the closing CTA
 * and the contact page. Always a link: a Google booking page does not render inside an iframe.
 */
export const MEETING_URL = 'https://calendar.app.google/V4ZWdcrRSn3aTfro7'

export const DOCS_URL = DOCS_ENV ? DOCS_ENV.replace(/\/$/, '') : 'https://a-identity.mintlify.site'

/** The page for AI programs in the docs. The menu and the footer both lead here. */
export const AI_READERS_URL = `${DOCS_URL}/developers/agent-manifest`

export type NavLink = {
  label: string
  href: string
  external?: boolean
  /** Opens the feedback dialog over the page. Under 768 px only: above that the round button floats. */
  feedback?: boolean
}

/** What the round button in the corner says on a wide window, said in the lists on a phone. */
const SEND_FEEDBACK: NavLink = { label: 'Send feedback', href: '/contact?topic=feedback', feedback: true }

/**
 * The bar holds what a visitor needs first and nothing else: understand it, try it, ask about it,
 * see that it is real. Everything else, the docs too, is one press away in the menu, on every
 * page and at every width.
 */
export const NAV_MAIN: readonly NavLink[] = [
  { label: 'How it works', href: '/how-it-works' },
  { label: 'Check', href: '/check' },
  { label: 'Questions', href: '/faq' },
  { label: 'Proof', href: '/proof' },
]

/** The large links of the menu, each with the half-sentence that says why to press it. */
export const MENU_MAIN: readonly (NavLink & { desc: string })[] = [
  { label: 'How it works', href: '/how-it-works', desc: 'One question before every payment' },
  { label: 'Check a receiver', href: '/check', desc: 'Free, no account' },
  { label: 'Questions', href: '/faq', desc: 'Short answers first' },
  { label: 'Proof', href: '/proof', desc: 'Every payment, with its receipt' },
  { label: 'Contact', href: '/contact', desc: 'Write, or book a call' },
]

export type NavMenuGroup = { label: string; items: NavLink[] }

/** The smaller links of the menu. A page that is worth keeping is worth finding here. */
export const MENU_MORE: readonly NavMenuGroup[] = [
  {
    label: 'Product',
    items: [
      { label: 'Look up an agent', href: '/explorer' },
      { label: 'Connect your agent', href: '/intro' },
      { label: 'How it is built', href: '/architecture' },
      { label: 'Stories', href: '/use-cases/know-your-agent' },
    ],
  },
  {
    label: 'Networks',
    items: [
      { label: 'Arc', href: '/arc' },
      { label: 'Stellar', href: '/stellar' },
      { label: 'Celo', href: '/check/celo' },
      { label: 'Base', href: '/proof/base' },
      { label: 'Algorand', href: '/check/algorand' },
      { label: 'All networks', href: '/proof' },
    ],
  },
  {
    label: 'Developers',
    items: [
      { label: 'Docs', href: DOCS_URL, external: true },
      { label: 'Quickstart', href: `${DOCS_URL}/developers/quickstart`, external: true },
      { label: 'Our package', href: `${DOCS_URL}/developers/sdk`, external: true },
      { label: 'For AI readers', href: AI_READERS_URL, external: true },
    ],
  },
  {
    label: 'Company',
    items: [
      { label: 'Who we are', href: '/manifesto' },
      { label: 'Roadmap', href: '/roadmap' },
      { label: 'Blog', href: '/blog' },
      { label: 'Brand', href: '/brand' },
      { label: 'Privacy and terms', href: '/privacy' },
      SEND_FEEDBACK,
    ],
  },
]

export type FooterLink = NavLink
export type FooterColumn = { title: string; links: FooterLink[] }

/**
 * Footer navigation, and the whole of it: what is listed here is what the footer
 * renders, so a destination is added in one place rather than merged in at render.
 *
 * Trimmed deliberately. The footer used to repeat the entire top nav, eighteen links
 * over three columns, which is how a footer stops being read. What went: the docs
 * deep links a reader reaches from Docs itself. What stayed: every page that only exists
 * here, and the proof index, because an honest-status claim that is hard to find is not
 * much of a claim.
 *
 * Every label says what you do there, in words a buyer knows. The names of the standards
 * (ERC-8004, x402, MCP) are the docs' business.
 */
export const FOOTER_COLUMNS: readonly FooterColumn[] = [
  {
    title: 'Product',
    links: [
      { label: 'How it works', href: '/how-it-works' },
      { label: 'Check a receiver', href: '/check' },
      { label: 'Look up an agent', href: '/explorer' },
      // One link, not two. The footer used to carry a separate entry per proof surface,
      // which meant the evidence for eight chains was reachable only if you already knew
      // which two to click. /proof is the index over all of them, and it links onward to
      // the surfaces that live elsewhere (the X Layer record, the Celo log).
      { label: 'Proof', href: '/proof' },
      // What answers right now, asked live when the page opens. It only exists here.
      { label: 'Status', href: '/status' },
      { label: 'Questions', href: '/faq' },
    ],
  },
  {
    title: 'Developers',
    links: [
      { label: 'Docs', href: DOCS_URL, external: true },
      { label: 'Connect your agent', href: '/intro' },
      { label: 'Our package', href: `${DOCS_URL}/developers/sdk`, external: true },
      { label: 'How it is built', href: '/architecture' },
      // The list of what stands between the Stellar vault and real money, item by item. A
      // reviewer's page, so it stands with the developers' links and not in the menu.
      { label: 'Stellar readiness', href: '/stellar/readiness' },
    ],
  },
  {
    title: 'Company',
    links: [
      { label: 'Who we are', href: '/manifesto' },
      { label: 'Roadmap', href: '/roadmap' },
      { label: 'Blog', href: '/blog' },
      { label: 'Brand', href: '/brand' },
      { label: 'Contact', href: '/contact' },
      SEND_FEEDBACK,
      { label: 'Privacy and terms', href: '/privacy' },
      // The full terms have a page of their own; /privacy carries the short version and leads there.
      { label: 'Terms', href: '/terms' },
    ],
  },
]

/**
 * Public places to find us. One source, because a social link that lives in three files
 * is a social link that is wrong in two of them.
 *
 * The Discord invite is a PERMANENT one (no expiry, unlimited uses). Discord's default invite dies after 7 days,
 * which is exactly how a landing page ends up with a dead Join button nobody notices.
 *
 * An empty string means "not published yet", and every surface that renders these skips
 * the empty ones rather than shipping a link to nowhere.
 */
export const SOCIALS = {
  // Permanent invite: no expiry, unlimited uses, verified against Discord's invite API.
  // If this ever needs replacing, keep it permanent, a landing-page link with an expiry
  // date is a Join button with a scheduled death that nobody notices for a month.
  x: 'https://x.com/ai_dentity',
  linkedin: 'https://www.linkedin.com/company/a-identity/',
  youtube: 'https://www.youtube.com/@A-identity-u9e9z',
  discord: 'https://discord.gg/ak4rC3p7Tz',
  github: 'https://github.com/getA-Identity/A-Identity',
} as const

/**
 * "Ask an AI about us" links.
 *
 * The question carries the URL on purpose: every one of these assistants can fetch a page,
 * so handing it the site is the difference between an answer built from our own words and
 * one improvised from whatever the model half-remembers. It also fits what the footer
 * already claims a line above, that the page is written to be machine-readable.
 *
 * Prefill support is NOT uniform, and the difference is worth knowing before adding one:
 *   chatgpt / claude / perplexity / grok  fill the box from the URL (grok also auto-sends)
 *   gemini                               has no native prefill; the parameter is ignored
 *                                        and the visitor lands on an empty Gemini
 * Gemini is kept because landing on it is still useful and the link starts working the day
 * Google adds support, but that is the one that does less than it looks like it does.
 */
export const ASK_AI_PROMPT = 'What is A-Identity (https://a-identity.xyz) and what problem does it solve?'

const q = encodeURIComponent(ASK_AI_PROMPT)

/** `label` is the visible name in the footer's one-line row, and the accessible name
 *  wherever a surface renders the brand mark instead (see the for-agents section). */
export const ASK_AI_LINKS = [
  { key: 'chatgpt', label: 'ChatGPT', href: `https://chatgpt.com/?prompt=${q}` },
  { key: 'claude', label: 'Claude', href: `https://claude.ai/new?q=${q}` },
  { key: 'perplexity', label: 'Perplexity', href: `https://www.perplexity.ai/search/new?q=${q}` },
  { key: 'gemini', label: 'Gemini', href: `https://gemini.google.com/app?q=${q}` },
  { key: 'grok', label: 'Grok', href: `https://grok.com/?q=${q}` },
] as const

/** Contact addresses surfaced on the contact page and manifest. */
export const CONTACT = {
  agents: 'agents@a-identity.xyz',
  hello: 'hello@a-identity.xyz',
  ceo: 'ceo@a-identity.xyz',
} as const
