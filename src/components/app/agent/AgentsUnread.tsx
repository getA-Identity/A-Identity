import { Button } from '../../ui/button'
import { EmptyState } from '../../site/EmptyState'

/**
 * The list of agents did not come back. That is not the same as having none, and a person whose
 * agent is out there paying has to see the difference at once, so this never offers to register one.
 */
export default function AgentsUnread({ onRetry, busy, className }: { onRetry: () => void; /** It is being asked again right now. */ busy?: boolean; className?: string }) {
  return (
    <EmptyState
      role="alert"
      title="Your agents could not be read."
      className={className}
      action={
        <Button type="button" onClick={onRetry} disabled={busy}>
          {busy ? 'Reading...' : 'Try again'}
        </Button>
      }
    >
      Our server gave no clear answer. This does not mean that you have none. Try again in a moment.
    </EmptyState>
  )
}
