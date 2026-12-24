/**
 * The class names the two vault screens share, in one place, so a note about real money looks the
 * same wherever it is said.
 *
 * A note is a tint with no line around it. The words in it say what it is; the colour only helps.
 */
import { stellarChainFor } from '../../../lib/stellar/vault-read'
import type { VaultRole } from '../../../lib/stellar/vault-read'

/** Which money a Stellar network carries, for a sentence. An unknown network keeps its own name. */
export function moneyWord(network: string | null | undefined): string {
  const c = stellarChainFor(network)
  return c ? (c.testnet ? 'test money' : 'real money') : (network ?? 'an unknown network')
}

/** A Stellar network as a place a wallet can be on. */
export function netPlace(network: string | null | undefined): string {
  const c = stellarChainFor(network)
  return c ? (c.testnet ? 'the Stellar test network' : 'the real Stellar network') : (network ?? 'a network we do not know')
}

/**
 * What each of our listed vaults is, said for someone who never saw the project's own papers. The
 * server's sentence (v.roleLabel) stays on the page too, in the part for developers.
 */
export const ROLE: Record<VaultRole, { name: string; about: string }> = {
  flagship: { name: 'Our main vault', about: 'The vault we list first on this network.' },
  'wallet-owned': { name: 'Vault owned with a wallet', about: 'Its owner signs every change in a browser wallet and pays the network fee.' },
  'device-passkey': { name: 'Vault owned with a passkey', about: 'Its owner signs with a fingerprint, a face or a device code (a passkey), not with a wallet.' },
  rehearsal: { name: 'Rehearsal vault', about: "A rehearsal. The owner's steps were signed by a program of ours, not by a person's device, so it is no proof of a passkey vault." },
}

// The box runs the full width and its words do not: a line of 150 characters is not read.
const NOTE_BASE = 'rounded-card [overflow-wrap:anywhere] py-3 pl-4 pr-[max(16px,calc(100%-88ch))] text-small'

export const NOTE = {
  plain: `${NOTE_BASE} bg-foreground/[0.05] text-foreground/85`,
  good: `${NOTE_BASE} bg-ok/10 text-foreground`,
  careful: `${NOTE_BASE} bg-warn/10 text-foreground`,
  stop: `${NOTE_BASE} bg-danger/10 text-foreground`,
} as const

/** A box inside a block: a form that is being reviewed, one of several requests. */
export const WELL = 'rounded-card bg-foreground/[0.04] p-5 sm:p-6'

export const LABEL = 'block text-small font-medium text-foreground/80'

/** The same field as ui/input, for the inputs and selects of these screens. */
export const INPUT =
  'mt-1.5 min-h-[52px] w-full rounded-card border border-foreground/20 bg-card px-4 py-2.5 text-body text-foreground transition-colors duration-150 placeholder:text-foreground/60 hover:border-foreground/35 focus:border-accent focus:outline-hidden focus:ring-2 focus:ring-ring/35 disabled:opacity-60'

/** A field that holds an address: set in mono, and small enough to show most of one. */
export const INPUT_MONO = `${INPUT} font-mono text-small`

export const LINK = 'font-medium text-accent underline underline-offset-4 hover:no-underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring rounded-sm'

/** The line that opens an action, for the native <details> of these screens. */
export const SUMMARY =
  'flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-4 rounded-lg text-sub font-semibold text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden'

/** A block of the page and its title, where the screen needs the <section> itself. */
export const BLOCK = 'rounded-panel bg-card p-6 sm:p-8'
export const BLOCK_TITLE = 'text-title font-semibold text-foreground'
export const BLOCK_ABOUT = 'mt-1.5 max-w-[70ch] text-body text-foreground/75'

/** A tick that has to be ticked on purpose: the whole line answers to the finger. */
export const TICK = 'flex cursor-pointer items-start gap-3 text-body'
export const TICK_BOX = 'mt-[3px] h-5 w-5 shrink-0 accent-accent'

/** A line of plain words inside a block. */
export const SAY = 'max-w-[70ch] text-body text-foreground/80'

/** One wallet in the list of wallets that can be connected. */
export const WALLET_ROW =
  'flex min-h-14 w-full items-center gap-3 rounded-card bg-foreground/[0.05] px-4 text-left text-body font-medium text-foreground transition-colors duration-150 hover:bg-foreground/[0.09] focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50'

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
