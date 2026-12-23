import { ArrowUpRight } from 'lucide-react'
import { addressUrl, type PasskeyNetwork } from '../../lib/stellar/passkey'
import { cn } from '../../lib/utils'
import { CopyButton } from '../site/CopyButton'
import { Tag } from '../site/Tag'
import { buttonVariants } from '../ui/button'

/**
 * The small pieces every step on /stellar shares: a status chip, a transaction link, a full
 * hash that copies, and an address that links to the right explorer for the network in view.
 * Semantic tokens only, so both themes read them.
 */

export type Tone = 'ok' | 'warn' | 'danger' | 'muted' | 'accent'

const TAG = { ok: 'live', warn: 'careful', danger: 'stop', muted: 'plain', accent: 'accent' } as const

export function Chip({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return <Tag tone={TAG[tone]}>{children}</Tag>
}

const LINK = 'rounded-md font-medium text-accent underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring dark:text-[#b79cff]'

export function TxLink({ hash, url, label = 'transaction' }: { hash: string; url: string; label?: string }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className={cn('inline-flex max-w-full items-center gap-1.5 text-[15px]', LINK)}>
      <span className="truncate">
        {label} <span className="font-mono text-sm">{hash.slice(0, 10)}</span>
      </span>
      <ArrowUpRight size={15} aria-hidden="true" className="shrink-0" />
    </a>
  )
}

/** A whole hash, wrapped rather than truncated, with a copy button and its explorer link. */
export function FullHash({ hash, url, label = 'Transaction' }: { hash: string; url: string; label?: string }) {
  return (
    <div className="min-w-0">
      <div className={LABEL}>{label}</div>
      <div className="flex items-start gap-2">
        <code className="mt-2.5 min-w-0 flex-1 break-all font-mono text-[15px] leading-snug text-foreground">{hash}</code>
        <CopyButton value={hash} what={`the ${label.toLowerCase()} hash`} className="shrink-0" />
      </div>
      <a href={url} target="_blank" rel="noopener noreferrer" className={cn('inline-flex min-h-11 items-center gap-1.5 text-[15px]', LINK)}>
        Open on stellar.expert <ArrowUpRight size={15} aria-hidden="true" />
      </a>
    </div>
  )
}

/** One address, readable on a phone: never wider than its card, always linked. */
export function AddressLink({ net, value, label, note }: { net: PasskeyNetwork; value: string; label: string; note?: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className={LABEL}>
        {label}
        {note ? <span className="ml-2 font-normal text-foreground/75">{note}</span> : null}
      </div>
      <a href={addressUrl(net, value)} target="_blank" rel="noopener noreferrer" className={cn('mt-1 block break-all font-mono text-[15px] leading-snug', LINK)}>
        {value}
      </a>
    </div>
  )
}

/** The site's own buttons, as strings, for the many plain <button>s of the tool. A long label may wrap. */
export const BTN = cn(buttonVariants({ size: 'lg' }), 'whitespace-normal px-4 text-center sm:px-7')
export const BTN_QUIET = cn(buttonVariants({ variant: 'secondary' }), 'whitespace-normal text-center')
export const INPUT =
  'mt-1.5 min-h-12 w-full rounded-2xl border border-foreground/20 bg-background px-4 py-2.5 text-base text-foreground outline-none transition-colors duration-150 placeholder:text-foreground/60 hover:border-foreground/35 focus:border-accent focus:ring-2 focus:ring-ring/35 disabled:cursor-not-allowed disabled:opacity-60'
export const LABEL = 'block text-[15px] font-medium text-foreground'
/** A block inside a step: the page's own ground on the card, no line around it. */
export const WELL = 'rounded-[20px] bg-background p-4 sm:p-5'
