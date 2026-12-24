import { type ReactNode } from 'react'
import { cn } from '../../../lib/utils'
import { Rail } from '../../site/Rail'
import { Skeleton } from '../../ui/skeleton'

/**
 * An agent's passport: who it is on the left, its picture in the gate's ring on the right, both
 * standing on one rail, and under the rail what is written down about it.
 *
 * The owner sees it on Agent ID and everyone else on the agent's public page, so it is one
 * component: the same agent has to look the same from both sides. It only draws what it is given.
 */
export default function Passport({
  name,
  id,
  tags,
  about,
  picture,
  facts,
  children,
  tour,
}: {
  name: ReactNode
  /** The agent's number, in mono, with whatever copies it. */
  id: ReactNode
  tags: ReactNode
  /** One line about the state in the tags. */
  about: ReactNode
  picture: ReactNode
  /** Null while a value is still being read. */
  facts: readonly (readonly [string, ReactNode | null])[]
  children?: ReactNode
  tour?: string
}) {
  return (
    <section data-tour={tour} aria-label="Agent passport" className="tone tone-ink overflow-hidden rounded-panel">
      <div className="grid gap-x-[var(--gap)] px-6 pt-7 sm:px-8 sm:pt-8 md:grid-cols-12">
        <div className="min-w-0 self-center pb-6 md:col-span-7 md:pb-10 xl:col-span-8">
          <h2 className="text-section font-semibold [overflow-wrap:anywhere]">{name}</h2>
          <div className="mt-3 font-mono text-small text-foreground/80">{id}</div>
          <div className="mt-5 flex flex-wrap items-center gap-2">{tags}</div>
          <p className="mt-3 max-w-[52ch] text-body text-foreground/80">{about}</p>
          {children}
        </div>
        <div className="mx-auto w-[220px] self-end sm:w-[260px] md:col-span-5 md:mr-0 md:w-full md:max-w-[312px] xl:col-span-4">{picture}</div>
      </div>
      <Rail height={16} className="relative z-[1]" />
      <dl className={cn('grid grid-cols-2 gap-x-6 gap-y-5 px-6 pb-7 pt-6 sm:grid-cols-3 sm:px-8 sm:pb-8 sm:pt-7', facts.length === 5 ? 'xl:grid-cols-5' : 'xl:grid-cols-6')}>
        {facts.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-small text-foreground/80">{label}</dt>
            <dd className="mt-0.5 text-body font-medium leading-snug tabular-nums">{value ?? <Skeleton className="h-6 w-24" />}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
