import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { type OwlPose, OwlOnDisc, OwlSwitch } from '../../site/Owl'
import { Button } from '../../ui/button'
import { Skeleton } from '../../ui/skeleton'
import Freshness from '../Freshness'

/**
 * Is everything all right? The overview answers that before it shows a single number: the
 * page's title is the answer, and the owl beside it stands the way the answer sounds.
 *
 * Every part of it comes from state we already hold. A figure we have not read is left out, never
 * shown as zero, because "nothing settled" and "we do not know yet" are different claims.
 */
export type AgentState = 'loading' | 'unreachable' | 'none' | 'setup' | 'frozen' | 'waiting' | 'unconfirmed' | 'tosend' | 'unread' | 'ready'

/** No green, amber or red owl here: those are answers about a payee, and this is about your day. */
const POSE: Record<AgentState, OwlPose> = {
  loading: 'down',
  unreachable: 'resting',
  none: 'neutral',
  setup: 'neutral',
  frozen: 'resting',
  waiting: 'thinking',
  unconfirmed: 'thinking',
  tosend: 'down',
  unread: 'resting',
  ready: 'neutral',
}
const POSES: readonly OwlPose[] = ['neutral', 'thinking', 'resting', 'down']

/** `n` is how many payments the state is about. */
export function statusTitle(state: AgentState, agentName: string, n: number): ReactNode {
  switch (state) {
    case 'loading':
      return 'Looking at your agent.'
    case 'unreachable':
      return 'Your agents could not be read.'
    case 'none':
      return 'You have no agent yet.'
    case 'setup':
      return `${agentName} is not ready to pay yet.`
    case 'frozen':
      return 'Everything is paused.'
    case 'waiting':
      return n === 1 ? 'One payment is waiting for you.' : `${n} payments are waiting for you.`
    case 'unconfirmed':
      return n === 1 ? 'One payment is sent, not confirmed.' : `${n} payments are sent, not confirmed.`
    case 'tosend':
      return n === 1 ? 'One payment is ready to send.' : `${n} payments are ready to send.`
    case 'unread':
      return 'No answer from the payment list.'
    case 'ready':
      return 'All quiet. Nothing needs you.'
  }
}

/** The owl, standing on the rail at the right end of the head. AppPage's `prop` slot. */
export function StatusOwl({ state }: { state: AgentState }) {
  return (
    <OwlOnDisc className="-mb-[3px] w-[132px] sm:w-[180px] lg:-mr-[34px] lg:w-[250px]">
      <OwlSwitch pose={POSE[state]} poses={POSES} eager className="w-full" />
    </OwlOnDisc>
  )
}

/**
 * Under the title: what we can prove about right now, how old it is, and the one thing to press.
 * While it is being read, the same room is held open, so nothing under it moves when it comes.
 */
export function StatusLine({
  clauses,
  agentName,
  lastActedAt,
  readAt,
  action,
  loading = false,
}: {
  clauses: ReactNode[]
  agentName: string
  /** ISO time of the agent's most recent recorded activity, if it has any. */
  lastActedAt?: string | null
  /** When we last read this from the backend. */
  readAt: number | null
  /** A way to a screen, or something to do right here. */
  action?: { label: string; to: string } | { label: string; onPress: () => void }
  loading?: boolean
}) {
  if (loading)
    return (
      <div role="status" aria-label="Reading your agent">
        <Skeleton className="h-[27px] w-full max-w-[540px]" />
        <Skeleton className="mt-1 h-[27px] w-3/4 sm:hidden" />
        <Skeleton className="mt-2 h-5 w-56" />
        <Skeleton className="mt-5 h-[52px] w-[210px] rounded-full" />
      </div>
    )
  return (
    <>
      {clauses.length > 0 && (
        <p>
          {clauses.map((c, i) => (
            <span key={i}>
              {i > 0 && ' '}
              {c}
            </span>
          ))}
        </p>
      )}
      {(lastActedAt || readAt != null) && (
        <p className="mt-1.5 text-small text-foreground/75">
          {lastActedAt && <Freshness at={new Date(lastActedAt).getTime()} prefix={`${agentName} last acted`} className="whitespace-normal [overflow-wrap:anywhere]" />}
          {lastActedAt && readAt != null && ', '}
          <Freshness at={readAt} prefix="read" />
        </p>
      )}
      {action &&
        ('to' in action ? (
          <Button asChild size="lg" className="mt-5">
            <Link to={action.to}>{action.label}</Link>
          </Button>
        ) : (
          <Button type="button" size="lg" onClick={action.onPress} className="mt-5">
            {action.label}
          </Button>
        ))}
    </>
  )
}
