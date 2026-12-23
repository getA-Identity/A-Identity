import { useId, type ReactNode } from 'react'
import { CircleAlert, CircleCheck, CircleEllipsis, ExternalLink } from 'lucide-react'
import { CHAIN_BY_ID } from '../../../lib/chains'
import { cn } from '../../../lib/utils'
import { Fold } from '../../site/Fold'
import { Notice } from '../../site/Notice'
import { Tag } from '../../site/Tag'
import { Input } from '../../ui/input'
import { Panel } from '../../ui/panel'

/** The network the demonstrations run on, by the registry's own name. */
const WHERE = `${CHAIN_BY_ID.arc.shortName} testnet`

/**
 * One demonstration: what it shows in one sentence, one row with a button, and what came back.
 * The long version opens at the foot. Every demonstration looks the same, so a reader learns
 * the shape once.
 */
export function DemoPanel({ title, says, where = WHERE, more, moreTitle = 'How it works', children }: { title: string; says: ReactNode; /** The network, or null when nothing is sent. */ where?: string | null; more?: ReactNode; moreTitle?: string; children?: ReactNode }) {
  return (
    <Panel padding="none" className={cn('px-5 pt-5 sm:px-7 sm:pt-7', !more && 'pb-5 sm:pb-7')}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="text-[21px] font-semibold leading-snug tracking-[-0.02em]">{title}</h2>
        {where && <Tag>{where}</Tag>}
      </div>
      <p className="mt-2 max-w-[60ch] text-[17px] leading-relaxed text-foreground/80">{says}</p>
      {children}
      {more ? (
        <Fold size="sm" title={moreTitle} className="mt-6 border-b-0 border-t border-foreground/15">
          {more}
        </Fold>
      ) : null}
    </Panel>
  )
}

/** The row with the fields and the button of a demonstration. */
export function DemoRow({ children }: { children: ReactNode }) {
  return <div className="mt-5 flex flex-wrap items-end gap-2.5">{children}</div>
}

/** An amount of USDC. */
export function DemoAmount({ label, value, onChange, min = '0', step }: { label: string; value: string; onChange: (v: string) => void; min?: string; step: string }) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} className="text-[15px] font-medium">{label}</label>
      <div className="relative mt-1.5 w-40">
        <Input id={id} type="number" min={min} step={step} value={value} onChange={(e) => onChange(e.target.value)} className="pr-16 tabular-nums" />
        <span aria-hidden="true" className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-[15px] text-foreground/70">USDC</span>
      </div>
    </div>
  )
}

export function DemoError({ children }: { children: ReactNode }) {
  return <Notice tone="careful" role="alert" className="mt-5">{children}</Notice>
}

/** Nothing was sent: the server holds no key for it, so it only made the call it would send. */
export function DemoPrepared({ children }: { children: ReactNode }) {
  return <Notice role="status" title="Prepared, not sent." className="mt-5">{children}</Notice>
}

/** What came back, line by line. */
export function DemoLines({ children }: { children: ReactNode }) {
  return <ul aria-live="polite" className="mt-6 divide-y divide-foreground/15 border-t border-foreground/15">{children}</ul>
}

const MARK = {
  done: { Icon: CircleCheck, cls: 'text-ok', said: 'Done: ' },
  wait: { Icon: CircleEllipsis, cls: 'text-foreground/70', said: 'Not finished: ' },
  fail: { Icon: CircleAlert, cls: 'text-danger', said: 'Failed: ' },
} as const

export function DemoLine({ state = 'done', children, aside, href, link }: { state?: keyof typeof MARK; children: ReactNode; /** A short fact at the end of the line: a fee, a batch id. */ aside?: ReactNode; href?: string; link?: string }) {
  const { Icon, cls, said } = MARK[state]
  return (
    <li className="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-0.5 py-2.5 text-[15px]">
      <span className="flex min-w-0 flex-1 basis-[220px] items-start gap-2.5 leading-snug">
        <Icon size={18} aria-hidden="true" className={cn('mt-px shrink-0', cls)} />
        <span className="min-w-0">
          <span className="sr-only">{said}</span>
          {children}
        </span>
      </span>
      {aside && <span className="font-mono text-sm text-foreground/75">{aside}</span>}
      {href && (
        <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-1.5 font-medium text-accent underline-offset-4 hover:underline dark:text-[#b79cff]">
          {link ?? 'See the transaction'} <ExternalLink size={14} aria-hidden="true" />
        </a>
      )}
    </li>
  )
}

/**
 * The answer of a demonstration. An error body carries no `executed`, and reading one as a
 * result would leave the panel silent, so it is thrown for the caller to say in words.
 */
export async function readDemo<T extends { executed: boolean }>(res: Response): Promise<T> {
  const body = (await res.json()) as T
  if (typeof body?.executed !== 'boolean') throw new Error('no result')
  return body
}
