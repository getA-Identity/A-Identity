import '../../styles/proof.css'
import { type ReactNode } from 'react'
import { ArrowLeft, ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Band, Split, type Tone } from '../site/Band'
import { Fold } from '../site/Fold'
import { Tag } from '../site/Tag'
import { cn } from '../../lib/utils'
import { splitFirst } from './words'

/**
 * The small pieces every proof page is made of: a floor with its heading on the left and the
 * evidence on the right, a link to a transaction, a fact with its name, a limit, and the switch
 * between everybody's payments and other people's. None of them knows a colour: they take it from
 * the ground they stand on.
 */

const TONE = { ok: 'live', warn: 'careful', danger: 'stop', muted: 'plain' } as const

/** A state in words. The colour only repeats what the word says. */
export function Chip({ tone, children }: { tone: keyof typeof TONE; children: ReactNode }) {
  return <Tag tone={TONE[tone]}>{children}</Tag>
}

export const linkClass =
  'font-medium text-accent underline decoration-1 underline-offset-4 hover:no-underline focus-visible:outline-hidden focus-visible:rounded focus-visible:ring-2 focus-visible:ring-ring'

/** For a link that stands alone in a row: as tall as a finger, without moving the row. */
export const tapRow = '-my-3 py-3'

/** Something on another site, usually a block explorer. A hash or an address is set in mono. */
export function OutLink({ href, children, mono = true, className }: { href: string; children: ReactNode; mono?: boolean; className?: string }) {
  const text = typeof children === 'string' ? children : null
  const cut = text ? (mono ? Math.max(0, text.length - 3) : text.lastIndexOf(' ') + 1) : 0
  const head = text ? text.slice(0, cut) : null
  const tail = text ? text.slice(cut) : children
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cn('group/out', linkClass, mono && 'font-mono text-small', className)}>
      <span className={mono ? 'break-all' : undefined}>
        {head}
        {/* The arrow never lands on a line of its own: it takes the last letters with it. */}
        <span className="whitespace-nowrap">
          {tail}
          <ArrowUpRight size={16} aria-hidden="true" className="ml-0.5 inline-block shrink-0 align-[-2px] transition-transform duration-200 ease-[var(--ease-enter)] group-hover/out:-translate-y-0.5 group-hover/out:translate-x-0.5 motion-reduce:transition-none" />
        </span>
      </span>
    </a>
  )
}

/** The way back over the title of a network's page. */
export function EveryNetwork() {
  return (
    <Link to="/proof" className="group -ml-2 inline-flex min-h-11 items-center gap-2 rounded-full px-2 text-small text-foreground/80 transition-colors duration-150 hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
      <ArrowLeft size={17} aria-hidden="true" className="transition-transform duration-200 ease-[var(--ease-enter)] group-hover:-translate-x-1 motion-reduce:transition-none" />
      Every network
    </Link>
  )
}

/** One floor of a proof page: the heading on columns 1 to 4, what backs it on columns 5 to 12. */
export function Stop({ id, tone = 'cream', title, text, aside, children }: { id?: string; tone?: Tone; title: string; text?: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <Band id={id} tone={tone}>
      <Split
        title={title}
        aside={
          (text || aside) && (
            <>
              {text && <div className="-mt-2 max-w-[36ch] space-y-4 text-body text-foreground/75">{text}</div>}
              {aside && <div className="mt-6">{aside}</div>}
            </>
          )
        }
      >
        {children}
      </Split>
    </Band>
  )
}

/** A name and its value, one line of a list. */
export function Fact({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-x-6 gap-y-0.5 border-b border-border py-3 last:border-0 sm:grid-cols-[11rem_minmax(0,1fr)]">
      <dt className="text-small text-foreground/75">{label}</dt>
      <dd className="min-w-0 text-small text-foreground [overflow-wrap:anywhere]">{children}</dd>
    </div>
  )
}

/** What stands where a list will be: it is being read, or it did not answer, or it is empty. */
export function Waiting({ children }: { children: ReactNode }) {
  return <p className="border-y border-border py-6 text-body text-foreground/75">{children}</p>
}

/**
 * One thing that is not true or not shown. The first sentence is the claim and is always in the
 * open; whatever follows it opens underneath. Nothing is shortened.
 */
export function Limit({ text }: { text: string }) {
  const [first, rest] = splitFirst(text)
  if (!rest)
    return (
      <p className="rise flex min-h-[84px] items-center border-b border-border py-3 pr-12 text-body font-medium leading-snug [overflow-wrap:anywhere]">
        {first}
      </p>
    )
  return (
    <div className="rise">
      <Fold size="sm" className="[&>summary]:min-h-[84px]" title={<span className="[overflow-wrap:anywhere]">{first}</span>}>
        <span className="[overflow-wrap:anywhere]">{rest}</span>
      </Fold>
    </div>
  )
}

/**
 * The switch between two views of the same payments. The dark half slides to the one you press,
 * so the two read as one thing with two places and not as two buttons.
 */
export function Toggle<T extends string>({ label, value, options, onChange, className }: { label: string; value: T; options: readonly [{ id: T; label: string }, { id: T; label: string }]; onChange: (id: T) => void; className?: string }) {
  return (
    <div role="group" aria-label={label} className={cn('relative inline-grid grid-cols-2 rounded-full bg-foreground/[0.09] p-1', className)}>
      <span aria-hidden="true" className={cn('absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-full bg-foreground transition-transform duration-[420ms] ease-[var(--ease-enter)] motion-reduce:transition-none', value === options[1].id && 'translate-x-full')} />
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={cn(
            'relative min-h-11 whitespace-nowrap rounded-full px-5 text-small font-medium transition-colors duration-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
            value === o.id ? 'text-background' : 'text-foreground/80 hover:text-foreground',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
