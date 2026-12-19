/**
 * Single source of truth for brand-level constants used across the shell.
 * Kept LLM-parsable and centralized so every surface (landing, auth, app,
 * agent manifest) reuses the same identity.
 */

export const APP_NAME = 'A-Identity'
export const APP_TAGLINE = 'The passport and wallet for the agentic economy'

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
 * The founders' booking page. One constant because it appears in the hero, the closing CTA
 * and the contact page, and a booking link that differs between them is an embarrassment.
 */
export const CAL_URL = 'https://cal.com/meric-cintosun-knbum1/secret'

/**
 * The company's own meeting calendar (Google Calendar booking page), which the /connect and
 * /feedback page and its investor-call button use. CAL_URL stays where it is embedded, because a
 * Google booking page does not render inside an iframe.
 */
export const MEETING_URL = 'https://calendar.app.google/V4ZWdcrRSn3aTfro7'

export const DOCS_URL = DOCS_ENV ? DOCS_ENV.replace(/\/$/, '') : 'https://a-identity.mintlify.site'

/** The three open protocols A-Identity connects, each with its own color. */
export const PROTOCOLS = [
  { label: 'ERC-8004', color: '#7342E2', href: `${DOCS_URL}/protocols/erc-8004` },
  { label: 'x402', color: '#2775CA', href: `${DOCS_URL}/protocols/x402` },
  { label: 'MCP', color: '#1AAB7A', href: `${DOCS_URL}/protocols/mcp` },
] as const

export type NavLink = { label: string; href: string; external?: boolean }

/** What anyone can try with no account. Plain links, first in the desktop bar and in the sheet. */
export const NAV_DIRECT: readonly NavLink[] = [
  { label: 'Explorer', href: '/explorer' },
  { label: 'Check', href: '/check' },
]

// The landing stays lean; the deeper material lives off it, reachable here. Order matters
// (left to right): try the product, read how it works, then the developer surfaces.
export const NAV_LINKS: readonly NavLink[] = [
  ...NAV_DIRECT,
  { label: 'Developers', href: `${DOCS_URL}/developers/quickstart`, external: true },
  { label: 'Blog', href: '/blog' },
  { label: 'Docs', href: DOCS_URL, external: true },
]

export type NavMenuItem = { label: string; href: string; desc: string; external?: boolean }
export type NavMenuGroup = { label: string; items: NavMenuItem[] }

/**
 * Desktop dropdown groups. The most important footer destinations, promoted
 * into the top nav: each item carries a one-line description so a dropdown
 * panel reads as a map, not a list of words. NAV_LINKS above stays the flat
 * fallback (mobile sheet).
 */
export const NAV_MENU: readonly NavMenuGroup[] = [
  {
    label: 'Protocol',
    items: [
      { label: 'ERC-8004 Identity', href: `${DOCS_URL}/protocols/erc-8004`, desc: 'The on-chain agent passport', external: true },
      { label: 'x402 Payments', href: `${DOCS_URL}/protocols/x402`, desc: 'Pay-per-call over HTTP 402', external: true },
      { label: 'MCP', href: `${DOCS_URL}/protocols/mcp`, desc: 'The tool layer agents call', external: true },
      { label: 'Reputation', href: `${DOCS_URL}/concepts/reputation`, desc: 'A deterministic 0-1000 score', external: true },
    ],
  },
  {
    label: 'Developers',
    items: [
      { label: 'Quickstart', href: `${DOCS_URL}/developers/quickstart`, desc: 'Register and verify in minutes', external: true },
      { label: 'SDK', href: `${DOCS_URL}/developers/sdk`, desc: 'Hire and settle in ~10 lines', external: true },
      { label: 'CLI', href: `${DOCS_URL}/developers/cli`, desc: 'The console from your terminal', external: true },
      { label: 'Agent Manifest', href: `${DOCS_URL}/developers/agent-manifest`, desc: 'Machine-readable discovery', external: true },
      { label: 'Docs', href: DOCS_URL, desc: 'Everything, in one place', external: true },
      { label: 'Live Proof', href: '/proof', desc: 'Every chain, every claim, one page' },
    ],
  },
  {
    label: 'Company',
    items: [
      { label: 'Manifesto', href: '/manifesto', desc: 'Why agents need a passport' },
      { label: 'Roadmap', href: '/roadmap', desc: 'What shipped, and what is next' },
      { label: 'Blog', href: '/blog', desc: 'Notes from the build' },
      { label: 'FAQ', href: '/faq', desc: 'The questions we actually get' },
      { label: 'Brand', href: '/brand', desc: 'The owl, the marks, the rules' },
      { label: 'Contact', href: '/contact', desc: 'Talk to the founders' },
      { label: 'Connect', href: '/connect', desc: 'Verify an agent, book a call, or write to us' },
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
 * deep links a reader reaches from Docs itself (CLI, Reputation, Agent Manifest),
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
      // the surfaces that live elsewhere (the ASP settlement proof, the Celo log).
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
      { label: 'Network stats', href: '/stats' },
      { label: 'Contact', href: '/contact' },
      { label: 'Connect', href: '/connect' },
      { label: 'Privacy and terms', href: '/privacy' },
    ],
  },
]

/**
 * Public places to find us. One source, because a social link that lives in three files
 * is a social link that is wrong in two of them.
 *
 * The Discord invite is a PERMANENT one (no expiry, unlimited uses), created with
 * `npm run invite --prefix tools/discord`. Discord's default invite dies after 7 days,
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

export const BACKGROUND_VIDEO =
  'https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260518_003132_8b7edcb6-c64d-4a52-a9ca-879942e122ad.mp4'

/** Shared cubic-bezier easing used by the entry + sheet animations. */
export const EASE_OUT_EXPO = [0.22, 1, 0.36, 1] as [number, number, number, number]
