import '../../styles/proof.css'
import { type ReactNode } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { DisplayHeading } from '../ui/display'
import { SectionShell } from '../ui/section'
import { Tag } from '../site/Tag'
import { cn } from '../../lib/utils'
import { splitFirst } from './words'

/**
 * The small pieces every proof page is made of: a section with its heading on the left and the
 * evidence on the right, a link to a transaction, a fact with its name, and the ink block that
 * says what the evidence does not show.
 */

const TONE = { ok: 'live', warn: 'careful', danger: 'stop', muted: 'plain' } as const

/** A state in words. The colour only repeats what the word says. */
export function Chip({ tone, children }: { tone: keyof typeof TONE; children: ReactNode }) {
  return <Tag tone={TONE[tone]}>{children}</Tag>
}

export const linkClass =
  'font-medium text-accent underline decoration-1 underline-offset-4 hover:no-underline focus-visible:outline-hidden focus-visible:rounded focus-visible:ring-2 focus-visible:ring-ring dark:text-[#b79cff]'

/** For a link that stands alone in a row: as tall as a finger, without moving the row. */
export const tapRow = '-my-3 py-3'

/** Something on another site, usually a block explorer. A hash or an address is set in mono. */
export function OutLink({ href, children, mono = true, className }: { href: string; children: ReactNode; mono?: boolean; className?: string }) {
  const text = typeof children === 'string' ? children : null
  const cut = text ? (mono ? Math.max(0, text.length - 3) : text.lastIndexOf(' ') + 1) : 0
  const head = text ? text.slice(0, cut) : null
  const tail = text ? text.slice(cut) : children
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cn(linkClass, mono && 'font-mono text-[0.92em]', className)}>
      <span className={mono ? 'break-all' : undefined}>
        {head}
        {/* The arrow never lands on a line of its own: it takes the last letters with it. */}
        <span className="whitespace-nowrap">
          {tail}
          <ArrowUpRight size={15} aria-hidden="true" className="ml-0.5 inline-block shrink-0 align-[-2px]" />
        </span>
      </span>
    </a>
  )
}

/** One stop of a proof page: the heading stays on the left, what backs it stands on the right. */
export function Stop({ id, title, text, children, className }: { id?: string; title: ReactNode; text?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <SectionShell id={id} className={className}>
      <div className="grid gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,0.72fr)_minmax(0,1.28fr)]">
        <div>
          <DisplayHeading>{title}</DisplayHeading>
          {text && <div className="mt-4 max-w-[44ch] text-[17px] leading-relaxed text-foreground/75">{text}</div>}
        </div>
        <div className="min-w-0">{children}</div>
      </div>
    </SectionShell>
  )
}

/** A name and its value, one line of a list. */
export function Fact({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-x-6 gap-y-0.5 border-b border-foreground/15 py-3 last:border-0 sm:grid-cols-[11rem_minmax(0,1fr)]">
      <dt className="text-[15px] text-foreground/70">{label}</dt>
      <dd className="min-w-0 text-[15px] text-foreground/90 [overflow-wrap:anywhere]">{children}</dd>
    </div>
  )
}

/** One of the numbers a proof page opens with. The words are the caller's, whole. */
export function TrioBlock({ tone, value, children, foot }: { tone: 'ink' | 'card'; value: ReactNode | null; children: ReactNode; foot?: ReactNode }) {
  return (
    <div className={cn('flex min-w-0 flex-col rounded-t-[22px] px-4 pb-5 pt-5 sm:px-5', tone === 'ink' ? 'bg-ink text-cream dark:bg-block' : 'bg-card text-foreground')}>
      <span className="block text-[clamp(1.875rem,1.4rem+1.5vw,2.5rem)] font-semibold leading-none tracking-[-0.04em]">
        {value === null ? <span aria-label="Loading" className="block h-[0.8em] w-[2.2ch] animate-pulse rounded-lg bg-current opacity-15 motion-reduce:animate-none" /> : value}
      </span>
      <span className={cn('mt-2.5 block text-[15px] leading-snug [text-wrap:pretty]', tone === 'ink' ? 'text-cream/85' : 'text-foreground/75')}>{children}</span>
      {foot && <span className="mt-auto flex items-center gap-2 pt-5">{foot}</span>}
    </div>
  )
}

/**
 * The ink block. It carries the dark theme inside it, so every shared piece (a fold, a link, a
 * tag) reads on ink in both themes without a second set of colours.
 */
export function InkBlock({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('dark rounded-[32px] bg-block px-6 py-8 text-foreground sm:px-10 sm:py-11 lg:px-12', className)}>{children}</div>
}

/**
 * One thing that is not true or not shown. The first sentence is the claim and is always in the
 * open; whatever follows it opens underneath. Nothing is shortened.
 */
export function Limit({ text }: { text: string }) {
  const [first, rest] = splitFirst(text)
  if (!rest) return <p className="border-b border-foreground/15 py-4 pr-12 text-[17px] font-medium leading-snug">{first}</p>
  return (
    <details className="fold group border-b border-foreground/15">
      <summary className="flex min-h-14 cursor-pointer list-none items-start gap-4 rounded-lg py-4 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1 text-[17px] font-medium leading-snug [overflow-wrap:anywhere]">{first}</span>
        <span aria-hidden="true" className="relative grid h-6 w-6 shrink-0 place-items-center">
          <span className="absolute h-[2px] w-3.5 rounded bg-current" />
          <span className="absolute h-3.5 w-[2px] rounded bg-current transition-transform duration-300 ease-[var(--ease-enter)] group-open:rotate-90 motion-reduce:transition-none" />
        </span>
      </summary>
      <p className="max-w-[66ch] pb-6 pr-10 text-[16px] leading-relaxed text-foreground/80 [overflow-wrap:anywhere]">{rest}</p>
    </details>
  )
}
