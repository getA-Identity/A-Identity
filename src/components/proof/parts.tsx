import '../../styles/proof.css'
import { useEffect, useRef, type ReactNode } from 'react'
import { ArrowLeft, ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Band, Split, type Tone } from '../site/Band'
import { Fold, Folds } from '../site/Fold'
import { Tag } from '../site/Tag'
import { cn } from '../../lib/utils'
import { networkName, plainOf } from './words'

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
export const tapRow = '-my-3 inline-flex min-h-11 items-center'

/** Something on another site, usually a network's public record. An address is set in mono. `label` is what a screen reader hears where the word alone says too little. */
export function OutLink({ href, children, mono = true, className, label }: { href: string; children: ReactNode; mono?: boolean; className?: string; label?: string }) {
  const text = typeof children === 'string' ? children : null
  const cut = text ? (mono ? Math.max(0, text.length - 3) : text.lastIndexOf(' ') + 1) : 0
  const head = text ? text.slice(0, cut) : null
  const tail = text ? text.slice(cut) : children
  return (
    <a href={href} aria-label={label} target="_blank" rel="noopener noreferrer" className={cn('group/out', linkClass, mono && 'font-mono text-small', className)}>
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

/** A network by the name people use. The mark tells our word scanner that it is a name. */
export function Net({ name }: { name: string }) {
  return <span data-names>{networkName(name)}</span>
}

/**
 * The one part of a page for developers: how it is built, the records word for word, the raw
 * lists. It is closed for everybody else. An address that leads to something inside it, such as
 * one that was sent out in a report, opens it.
 */
export function ForDevelopers({ id = 'developers', tone = 'white', aside, before, children }: { id?: string; tone?: Tone; aside?: ReactNode; /** A line for everybody that stands over this one, in the same list. */ before?: ReactNode; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const led = useRef('')
  useEffect(() => {
    const open = () => {
      const hash = decodeURIComponent(window.location.hash.slice(1))
      const target = hash && hash !== led.current ? document.getElementById(hash) : null
      const inside = target && box.current && (hash === id || box.current.contains(target))
      if (!inside) return
      // Once for each address: the page reads its numbers again every minute and must not jump back here.
      led.current = hash
      for (let el: Element | null = hash === id ? box.current!.querySelector('details') : target; el && el !== box.current; el = el.parentElement) if (el instanceof HTMLDetailsElement) el.open = true
      if (hash !== id) target.scrollIntoView()
    }
    const again = () => {
      led.current = ''
      open()
    }
    open()
    window.addEventListener('hashchange', again)
    return () => window.removeEventListener('hashchange', again)
  })
  return (
    <Band id={id} tone={tone} size="tight">
      <Folds>
        {before}
        <div ref={box} data-dev>
          <Fold title={<h2>For developers</h2>} aside={aside} className="[&>div]:max-w-none [&>div]:pr-0">
            {children}
          </Fold>
        </div>
      </Folds>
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

/** A sentence with the names of networks marked as names, for our word scanner. */
const named = (text: string) => text.split(/(Robinhood Chain)/).map((part, i) => (i % 2 ? <span key={i} data-names>{part}</span> : part))

/**
 * One thing that is not true or not shown. The first sentence is the claim and is always in the
 * open; whatever follows it opens underneath. A record of our service is said in plain words
 * where we have them (words.ts), and stands word for word in the part for developers.
 */
export function Limit({ text }: { text: string }) {
  const { say: first, more: rest } = plainOf(text)
  if (!rest)
    return (
      <p className="rise flex min-h-[84px] items-center border-b border-border py-3 pr-12 text-body font-medium leading-snug [overflow-wrap:anywhere]">
        {named(first)}
      </p>
    )
  return (
    <div className="rise">
      <Fold size="sm" className="[&>summary]:min-h-[84px]" title={<span className="[overflow-wrap:anywhere]">{named(first)}</span>}>
        <span className="[overflow-wrap:anywhere]">{named(rest)}</span>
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
            value === o.id ? 'text-background' : 'text-foreground/90 hover:text-foreground',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
