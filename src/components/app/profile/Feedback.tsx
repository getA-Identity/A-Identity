import type { Dispatch, SetStateAction } from 'react'
import { Button } from '../../ui/button'
import { DisplayHeading } from '../../ui/display'
import { Panel } from '../../ui/panel'
import { Skeleton } from '../../ui/skeleton'
import TextLink from '../TextLink'
import { short } from '../../../lib/format'
import { cn } from '../../../lib/utils'
import type { FeedbackData, MarketAgent } from './types'

/**
 * What people said, and the place to say it. A verified session gives a whole score from 1 to 10;
 * a guest reads why they cannot. The draft lives in AgentProfile.
 */
export default function Feedback({
  verified,
  myScore,
  myComment,
  rating,
  rateNote,
  setMyScore,
  setMyComment,
  submitRating,
  feedback,
  read,
  fbAvg,
  fbCount,
  breakdown,
}: {
  verified: boolean
  myScore: number | null
  myComment: string
  rating: boolean
  rateNote: string | null
  setMyScore: Dispatch<SetStateAction<number | null>>
  setMyComment: Dispatch<SetStateAction<string>>
  submitRating: () => void
  feedback: FeedbackData | null
  /** The read has ended, one way or the other. */
  read: boolean
  fbAvg: number | null
  fbCount: number
  breakdown: MarketAgent['feedbackBreakdown']
}) {
  return (
    <div className="grid gap-[var(--gap)] xl:grid-cols-2">
      <Panel className="rise">
        <div className="flex flex-wrap items-baseline justify-between gap-x-5">
          <DisplayHeading size="title" as="h2">
            What people said
          </DisplayHeading>
          {fbAvg != null && (
            <span className="text-body tabular-nums">
              <b className="font-semibold">{fbAvg.toFixed(1)}</b> of 10 <span className="text-foreground/75">({fbCount})</span>
            </span>
          )}
        </div>
        {/* With no client among the raters the entries below say it all: a count of them would read as praise. */}
        {breakdown && fbCount > 0 && breakdown.positive + breakdown.neutral + breakdown.negative > 0 && (
          <p className="mt-1.5 text-small tabular-nums text-foreground/75">
            {breakdown.positive} positive, {breakdown.neutral} neutral, {breakdown.negative} negative
          </p>
        )}
        {feedback == null && !read ? (
          <Skeleton className="mt-4 h-7 w-full max-w-[320px]" />
        ) : feedback == null ? (
          <p className="mt-4 text-body text-foreground/75">Could not load feedback right now.</p>
        ) : feedback.entries.length > 0 ? (
          <ul className="mt-4 border-t border-border">
            {feedback.entries.map((f) => (
              <li key={f.id} className="border-b border-border py-4 last:border-b-0 last:pb-0">
                <p className="flex flex-wrap items-baseline gap-x-3 text-body">
                  <b className="font-semibold tabular-nums">{f.score} of 10</b>
                  <span>{f.rater.startsWith('0x') ? <span className="font-mono text-small">{short(f.rater)}</span> : f.rater.split('@')[0]}</span>
                  <span className="text-small text-foreground/75">{new Date(f.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
                  {/* The average leaves these out, so the row has to say why the two disagree. */}
                  {f.grounded === false && <span className="text-small text-foreground/75">has not hired it, so not in the average</span>}
                </p>
                {f.comment && <p className="mt-1.5 text-body text-foreground/80">{f.comment}</p>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-body text-foreground/75">No feedback yet.</p>
        )}
      </Panel>

      <Panel tone="lilac" className="rise [--i:1]">
        <DisplayHeading size="title" as="h2">
          Rate this agent
        </DisplayHeading>
        {verified ? (
          <>
            <div className="mt-4 grid grid-cols-5 gap-2 sm:grid-cols-10" role="radiogroup" aria-label="Score from 1 to 10">
              {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={myScore === n}
                  onClick={() => setMyScore(n)}
                  className={cn(
                    'min-h-11 rounded-full text-body font-medium tabular-nums transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
                    myScore != null && n <= myScore ? 'bg-foreground text-background' : 'bg-foreground/[0.07] hover:bg-foreground/[0.13]',
                  )}
                >
                  {n}
                </button>
              ))}
            </div>
            <label htmlFor="rating-comment" className="mt-5 block text-body font-medium">
              What was it like to work with this agent? <span className="font-normal text-foreground/75">(optional)</span>
            </label>
            <textarea
              id="rating-comment"
              value={myComment}
              onChange={(e) => setMyComment(e.target.value)}
              rows={3}
              className="mt-2 w-full resize-y rounded-card border border-foreground/20 bg-card px-4 py-3 text-body transition-colors duration-150 hover:border-foreground/35 focus:border-accent focus:outline-hidden focus:ring-2 focus:ring-ring/35"
            />
            <Button type="button" onClick={submitRating} disabled={rating || myScore == null} className="mt-3">
              {rating ? 'Sending...' : myScore == null ? 'Pick a score first' : `Send my ${myScore} of 10`}
            </Button>
          </>
        ) : (
          <>
            <p className="mt-2 text-body text-foreground/80">Sign in with your wallet or an email link to rate. Guest sessions are read-only.</p>
            <TextLink to="/login" className="mt-2 min-h-11">
              Sign in to rate
            </TextLink>
          </>
        )}
        <p role="status" className="mt-3 text-small text-foreground/80 empty:mt-0">
          {rateNote}
        </p>
      </Panel>
    </div>
  )
}
