/**
 * Small pieces the vault screens repeat: a copy button, a toned label, a labelled value, a titled
 * block of values, an address, a link out. Kept together because none of them earns a file.
 */
import { useState, type ReactNode } from 'react'
import { ArrowUpRight, Check, Copy, Plus } from 'lucide-react'
import { cn } from '../../../lib/utils'
import { Panel } from '../../ui/panel'
import { LINK } from './look'

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  const copy = () => {
    void navigator.clipboard?.writeText(text).then(
      () => {
        setCopied(true)
        setTimeout(() => setCopied(false), 1500)
      },
      () => undefined,
    )
  }
  return (
    <button
      type="button"
      onClick={copy}
      aria-label={copied ? 'Copied' : `${label}: ${text}`}
      // Taller than it looks: the finger gets 44 px and the line it sits in stays a line.
      className="-my-2 -ml-2.5 inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[14px] font-medium text-foreground/75 transition-colors duration-150 hover:bg-foreground/[0.07] hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
    >
      {copied ? <Check size={14} aria-hidden="true" className="text-ok" /> : <Copy size={14} aria-hidden="true" />}
      {copied ? 'Copied' : label}
    </button>
  )
}

export type Tone = 'ok' | 'warn' | 'danger' | 'accent' | 'muted'

const TONE: Record<Tone, string> = {
  ok: 'bg-ok/10 text-ok',
  warn: 'bg-warn/12 text-warn',
  danger: 'bg-danger/10 text-danger',
  accent: 'bg-accent/10 text-accent dark:bg-[#a884ff]/15 dark:text-[#b79cff]',
  muted: 'bg-foreground/[0.07] text-foreground/80',
}

/** A word on a tint. The word carries it. */
export function Chip({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 align-middle text-[13px] font-medium leading-tight', TONE[tone], className)}>
      {children}
    </span>
  )
}

/** Labelled values as the rows of a list: the label on the left, what was read on the right. */
export function Rows({ children, className }: { children: ReactNode; className?: string }) {
  return <dl className={cn('divide-y divide-foreground/10', className)}>{children}</dl>
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-x-8 gap-y-1 py-4 first:pt-0 last:pb-0 md:grid-cols-[220px_minmax(0,1fr)]">
      <dt className="text-[15px] leading-relaxed text-foreground/70">{label}</dt>
      <dd className="min-w-0 break-words text-[16px] leading-relaxed text-foreground">{children}</dd>
    </div>
  )
}

/** A titled block of values. */
export function Group({ title, stamp, children }: { title: string; stamp?: ReactNode; children: ReactNode }) {
  return (
    <Panel role="region" aria-label={title}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h3 className="text-[22px] font-semibold tracking-[-0.022em] text-foreground">{title}</h3>
        {stamp}
      </div>
      <div className="mt-5">{children}</div>
    </Panel>
  )
}

/** A monospace address that wraps instead of pushing the page sideways on a phone. */
export function Mono({ children }: { children: ReactNode }) {
  return <span className="font-mono text-[13.5px] text-foreground/90 [overflow-wrap:anywhere]">{children}</span>
}

/** A link to an explorer or a guide, in a new tab. It is pressable a little above and below its line. */
export function Out({ href, children, className, title }: { href: string; children: ReactNode; className?: string; title?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" title={title} className={cn(LINK, 'relative inline-flex items-center gap-1 no-underline after:absolute after:inset-x-0 after:-inset-y-2.5 hover:underline', className)}>
      {children} <ArrowUpRight size={14} aria-hidden="true" className="shrink-0" />
    </a>
  )
}

/** The plus that turns into a minus, for a native <details class="group">. */
export function OpenMark() {
  return (
    <span aria-hidden="true" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-foreground/[0.07]">
      <Plus size={16} className="transition-transform duration-200 group-open:rotate-45 motion-reduce:transition-none" />
    </span>
  )
}
