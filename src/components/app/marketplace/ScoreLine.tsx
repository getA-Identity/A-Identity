import { Rail } from '../../site/Rail'
import { cn } from '../../../lib/utils'
import { RollingToken } from '../settlements/RollingToken'

/**
 * An agent's reputation as a short length of rail, with the token standing at the score. The rail
 * is a thousand long, so the tokens of a row can be compared at a glance. An agent without a
 * score has no token, and the words say so.
 */
export function ScoreLine({ score, className }: { score: number | null; className?: string }) {
  return (
    <div className={cn('text-small', className)}>
      <p className="flex items-baseline justify-between gap-3">
        <span className="text-foreground/75">Reputation</span>
        <span className="tabular-nums text-foreground/75">
          {score == null ? 'None yet' : <><b className="font-semibold text-foreground">{score}</b> of 1000</>}
        </span>
      </p>
      <div className="relative mt-1.5 h-8" aria-hidden="true">
        {score != null && <RollingToken at={score / 1000} size={32} />}
      </div>
      <Rail height={10} className="rounded" />
    </div>
  )
}
