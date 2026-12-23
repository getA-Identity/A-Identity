import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { type OwlPose, OwlOnDisc, OwlSwitch } from '../../site/Owl'
import { Button } from '../../ui/button'
import Freshness from '../Freshness'

/**
 * Is everything all right? The overview answers that before it shows a single number: the
 * page's title is the answer, and the owl beside it stands the way the answer sounds.
 *
 * Every part of it comes from state we already hold. A figure we have not read is left out, never
 * shown as zero, because "nothing settled" and "we do not know yet" are different claims.
 */
export type AgentState = 'loading' | 'unreachable' | 'none' | 'setup' | 'frozen' | 'waiting' | 'unread' | 'ready'

/** No green, amber or red owl here: those are answers about a payee, and this is about your day. */
const POSE: Record<AgentState, OwlPose> = {
  loading: 'down',
  unreachable: 'resting',
  none: 'neutral',
  setup: 'neutral',
  frozen: 'resting',
  waiting: 'thinking',
  unread: 'resting',
  ready: 'neutral',
}
const POSES: readonly OwlPose[] = ['neutral', 'thinking', 'resting', 'down']

export function statusTitle(state: AgentState, agentName: string, pending: number): ReactNode {
  switch (state) {
    case 'loading':
      return 'Looking at your agent.'
    case 'unreachable':
      return 'No answer from our server.'
    case 'none':
      return 'You have no agent yet.'
    case 'setup':
      return `${agentName} is not ready to pay yet.`
    case 'frozen':
      return 'Everything is paused.'
    case 'waiting':
      return pending === 1 ? 'One payment is waiting for you.' : `${pending} payments are waiting for you.`
    case 'unread':
      return 'No answer from the payment list.'
    case 'ready':
      return 'All quiet. Nothing needs you.'
  }
}

/** The owl, standing on the rail under the title. AppPage's `actions` slot. */
export function StatusOwl({ state }: { state: AgentState }) {
  return (
    <OwlOnDisc className="-mb-[27px] w-[104px] sm:-mb-[31px] sm:w-[150px]">
      <OwlSwitch pose={POSE[state]} poses={POSES} eager className="w-full" />
    </OwlOnDisc>
  )
}

/** Under the title: what we can prove about right now, how old it is, and the one thing to press. */
export function StatusLine({
  clauses,
  agentName,
  lastActedAt,
  readAt,
  action,
}: {
  clauses: string[]
  agentName: string
  /** ISO time of the agent's most recent recorded activity, if it has any. */
  lastActedAt?: string | null
  /** When we last read this from the backend. */
  readAt: number | null
  action?: { label: string; to: string }
}) {
  return (
    <>
      {clauses.length > 0 && <span className="block">{clauses.join(' ')}</span>}
      {(lastActedAt || readAt != null) && (
        <span className="mt-1 block text-[15px] text-foreground/70">
          {lastActedAt && <Freshness at={new Date(lastActedAt).getTime()} prefix={`${agentName} last acted`} />}
          {lastActedAt && readAt != null && ', '}
          <Freshness at={readAt} prefix="read" />
        </span>
      )}
      {action && (
        <span className="mt-5 block">
          <Button asChild size="lg">
            <Link to={action.to}>{action.label}</Link>
          </Button>
        </span>
      )}
    </>
  )
}
