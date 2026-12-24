import { Link } from 'react-router-dom'
import { Check } from 'lucide-react'
import { RailSteps } from '../../site/RailSteps'
import { Button } from '../../ui/button'
import { DisplayHeading } from '../../ui/display'
import { Panel } from '../../ui/panel'
import { Skeleton } from '../../ui/skeleton'
import TextLink from '../TextLink'

/**
 * From an empty account to a paying agent, as steps down a rail with the token at the next one.
 *
 * Each step's state is read from the account. The list stays until every step is done, not only
 * while the account is empty: between "registered" and "paid" is exactly where people stall.
 * Then it shrinks to one line.
 */
export type Step = {
  label: string
  detail: string
  /** Null when the read behind it did not come back: then it is neither done nor to do. */
  done: boolean | null
  to: string
  /** Shown instead of the link when an earlier step has to happen first. */
  blockedBy?: string
}

export default function SetupChecklist({ steps }: { steps: Step[] }) {
  const doneCount = steps.filter((s) => s.done).length
  const next = steps.find((s) => s.done === false && !s.blockedBy)

  return (
    <Panel className="rise h-full">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <DisplayHeading size="title" as="h2">
          Get your agent running
        </DisplayHeading>
        <span className="text-small tabular-nums text-foreground/75">
          {doneCount} of {steps.length} done
        </span>
      </div>
      <RailSteps
        name="setup"
        size="sm"
        className="mt-6"
        steps={steps.map((s, i) => ({
          id: `setup-${i + 1}`,
          title: s.label,
          state: s.done ? 'done' : s === next ? 'now' : 'next',
          aside: s.done || s === next ? undefined : s.done === null ? 'Could not be read' : s.blockedBy ? s.blockedBy : <TextLink to={s.to}>Go</TextLink>,
          children: s.done ? undefined : (
            <>
              <p className="max-w-[52ch]">{s.detail}</p>
              {s === next && (
                <Button asChild className="mt-3">
                  <Link to={s.to}>{s.label}</Link>
                </Button>
              )}
            </>
          ),
        }))}
      />
    </Panel>
  )
}

/** The room of the list while the account is being read. */
export function SetupLoading() {
  return (
    <Panel className="h-full min-h-[560px]" role="status" aria-label="Reading the setup">
      <Skeleton className="h-8 w-64 max-w-full" />
      <div className="mt-8 grid gap-10">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="flex items-center gap-5">
            <Skeleton className="h-6 w-6 shrink-0 rounded-full" />
            <Skeleton className="h-6 w-full max-w-[220px]" />
          </div>
        ))}
      </div>
    </Panel>
  )
}

/** All of it done: one line, and the three things it left behind, each a way to its screen. */
export function SetupDone({ facts }: { facts: { label: string; to: string }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-panel bg-card px-6 py-4 text-small sm:px-8">
      <span className="inline-flex items-center gap-2.5 text-body font-medium">
        <span aria-hidden="true" className="grid h-6 w-6 place-items-center rounded-full bg-foreground text-background">
          <Check size={14} strokeWidth={3} />
        </span>
        Setup is done.
      </span>
      {facts.map((f) => (
        <Link key={f.to} to={f.to} className="inline-flex min-h-11 items-center rounded-lg text-foreground/80 underline decoration-foreground/25 underline-offset-[6px] hover:decoration-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
          {f.label}
        </Link>
      ))}
    </div>
  )
}
