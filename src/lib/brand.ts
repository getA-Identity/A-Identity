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

export type NavLink = { label: string; href: string; external?: boolean }

/**
 * The bar holds what a visitor needs first and nothing else: try it, ask about it, see that it
 * is real. Everything else is one press away in the menu, on every page and at every width.
 */
export const NAV_MAIN: readonly NavLink[] = [
  { label: 'Check', href: '/check' },
  { label: 'Questions', href: '/faq' },
  { label: 'Proof', href: '/proof' },
  { label: 'Docs', href: DOCS_URL, external: true },
]

/** The large links of the menu, each with the half-sentence that says why to press it. */
export const MENU_MAIN: readonly (NavLink & { desc: string })[] = [
  { label: 'Check a payee', href: '/check', desc: 'Free, no account' },
  { label: 'Questions', href: '/faq', desc: 'Short answers first' },
  { label: 'Proof', href: '/proof', desc: 'Every claim, with its transaction' },
  { label: 'Blog', href: '/blog', desc: 'Notes from the build' },
  { label: 'Contact', href: '/contact', desc: 'Write, or book a call' },
]

export type NavMenuGroup = { label: string; items: NavLink[] }

/** The smaller links of the menu. A page that is worth keeping is worth finding here. */
export const MENU_MORE: readonly NavMenuGroup[] = [
  {
    label: 'Product',
    items: [
      { label: 'Explorer', href: '/explorer' },
      { label: 'For agents', href: '/intro' },
      { label: 'Architecture', href: '/architecture' },
      { label: 'Use cases', href: '/use-cases/know-your-agent' },
    ],
  },
  {
    label: 'Networks',
    items: [
      { label: 'Arc', href: '/arc' },
      { label: 'Stellar', href: '/stellar' },
      { label: 'Celo', href: '/check/celo' },
      { label: 'Algorand', href: '/check/algorand' },
    ],
  },
  {
    label: 'Developers',
    items: [
      { label: 'Docs', href: DOCS_URL, external: true },
      { label: 'Quickstart', href: `${DOCS_URL}/developers/quickstart`, external: true },
      { label: 'SDK', href: `${DOCS_URL}/developers/sdk`, external: true },
      { label: 'Agent manifest', href: `${DOCS_URL}/developers/agent-manifest`, external: true },
    ],
  },
  {
    label: 'Company',
    items: [
      { label: 'Manifesto', href: '/manifesto' },
      { label: 'Roadmap', href: '/roadmap' },
      { label: 'Brand', href: '/brand' },
      { label: 'Privacy and terms', href: '/privacy' },
    ],
  },
]

export type FooterLink = { label: string; href: string; external?: boolean }
export type FooterColumn = { title: string; links: FooterLink[] }

/**
 * Footer navigation, and the whole of it: what is listed here is what the footer
 * renders, so a destination is added in one place rather than merged in at render.
 *
 * Trimmed deliberately. The footer used to repeat the entire top nav, eighteen links
 * over three columns, which is how a footer stops being read. What went: the docs
 * deep links a reader reaches from Docs itself (Reputation, Agent Manifest),
 * each of which is still one hover away in the navbar dropdowns. What stayed: every
 * page that only exists here, and the live-proof index, because an honest-status claim
 * that is hard to find is not much of a claim.
 *
 * Protocol points into the docs site (external); Developers and Company are mostly
 * pages on this site.
 */
export const FOOTER_COLUMNS: readonly FooterColumn[] = [
  {
    title: 'Protocol',
    links: [
      { label: 'Verify (ERC-8004)', href: `${DOCS_URL}/protocols/erc-8004`, external: true },
      { label: 'Pay (x402)', href: `${DOCS_URL}/protocols/x402`, external: true },
      { label: 'Connect (MCP)', href: `${DOCS_URL}/protocols/mcp`, external: true },
    ],
  },
  {
    title: 'Developers',
    links: [
      { label: 'Docs', href: DOCS_URL, external: true },
      { label: 'SDK', href: `${DOCS_URL}/developers/sdk`, external: true },
      { label: 'Trust Explorer', href: '/explorer' },
      { label: 'Check', href: '/check' },
      { label: 'For agents', href: '/intro' },
      // One link, not two. The footer used to carry a separate entry per proof surface,
      // which meant the evidence for eight chains was reachable only if you already knew
      // which two to click. /proof is the index over all of them, and it links onward to
      // the surfaces that live elsewhere (the X Layer record, the Celo log).
      { label: 'Live proof', href: '/proof' },
    ],
  },
  {
    title: 'Company',
    links: [
      { label: 'Manifesto', href: '/manifesto' },
      { label: 'Roadmap', href: '/roadmap' },
      { label: 'Blog', href: '/blog' },
      { label: 'FAQ', href: '/faq' },
      { label: 'Brand', href: '/brand' },
      { label: 'Contact', href: '/contact' },
      { label: 'Privacy and terms', href: '/privacy' },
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

/** Shared cubic-bezier easing used by the entry + sheet animations. */
export const EASE_OUT_EXPO = [0.22, 1, 0.36, 1] as [number, number, number, number]
