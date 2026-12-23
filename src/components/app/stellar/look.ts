/**
 * The class names the two vault screens share, in one place, so a note about real money looks the
 * same wherever it is said.
 *
 * A note is a tint with no line around it. The words in it say what it is; the colour only helps.
 */
// The box runs the full width and its words do not: a line of 150 characters is not read.
const NOTE_BASE = 'rounded-[18px] [overflow-wrap:anywhere] py-3 pl-4 pr-[max(16px,calc(100%-88ch))] text-[15px] leading-relaxed'

export const NOTE = {
  plain: `${NOTE_BASE} bg-foreground/[0.05] text-foreground/85`,
  good: `${NOTE_BASE} bg-ok/10 text-foreground`,
  careful: `${NOTE_BASE} bg-warn/10 text-foreground`,
  stop: `${NOTE_BASE} bg-danger/10 text-foreground`,
} as const

/** A box inside a block: a form that is being reviewed, one of several requests. */
export const WELL = 'rounded-[20px] bg-foreground/[0.04] p-5 sm:p-6'

export const LABEL = 'block text-[15px] font-medium text-foreground/80'

/** The same field as ui/input, for the inputs and selects of these screens. */
export const INPUT =
  'mt-1.5 min-h-12 w-full rounded-2xl border border-foreground/20 bg-card px-4 py-2.5 text-base text-foreground transition-colors duration-150 placeholder:text-foreground/60 hover:border-foreground/35 focus:border-accent focus:outline-none focus:ring-2 focus:ring-ring/35 disabled:opacity-60'

/** A field that holds an address: set in mono, and small enough to show most of one. */
export const INPUT_MONO = `${INPUT} font-mono text-[14px]`

export const LINK = 'font-medium text-accent underline underline-offset-4 hover:no-underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring rounded-sm dark:text-[#b79cff]'

/** The line that opens an action, for the native <details> of these screens. */
export const SUMMARY =
  'flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 rounded-lg text-[19px] font-semibold tracking-[-0.018em] text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden'

/** A block of the page and its title, where the screen needs the <section> itself. */
export const BLOCK = 'rounded-[24px] bg-card p-5 sm:p-7'
export const BLOCK_TITLE = 'text-[22px] font-semibold tracking-[-0.022em] text-foreground'
export const BLOCK_ABOUT = 'mt-1.5 max-w-[70ch] text-[16px] leading-relaxed text-foreground/75'

/** A tick that has to be ticked on purpose: the whole line answers to the finger. */
export const TICK = 'flex cursor-pointer items-start gap-3 text-[16px] leading-relaxed'
export const TICK_BOX = 'mt-[3px] h-5 w-5 shrink-0 accent-accent'

/** A line of plain words inside a block. */
export const SAY = 'max-w-[70ch] text-[16px] leading-relaxed text-foreground/80'

/** One wallet in the list of wallets that can be connected. */
export const WALLET_ROW =
  'flex min-h-14 w-full items-center gap-3 rounded-2xl bg-foreground/[0.05] px-4 text-left text-[17px] font-medium text-foreground transition-colors duration-150 hover:bg-foreground/[0.09] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50'

/** Spent as a share of the limit, from whole units, so no rounding can show a full day as open. */
export function shareOf(spent: bigint, limit: bigint): number {
  if (limit <= 0n || spent <= 0n) return 0
  return spent >= limit ? 1 : Number((spent * 1000n) / limit) / 1000
}

/** When the agent's key ends, as a figure: a length of time counts down, and any other word says what the key is. */
export function keyFigure(ends: string): { label: string; value: string } {
  if (/^in /.test(ends)) return { label: "until the agent's key ends", value: ends.slice(3) }
  return { label: /^(Expired|Revoked)/.test(ends) ? "the agent's key" : "when the agent's key ends", value: ends }
}
