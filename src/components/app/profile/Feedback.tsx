import type { Dispatch, SetStateAction } from 'react'
import { Button } from '../../ui/button'
import { DisplayHeading } from '../../ui/display'
import { Panel } from '../../ui/panel'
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
  fbAvg: number | null
  fbCount: number
  breakdown: MarketAgent['feedbackBreakdown']
}) {
  return (
    <div className="grid items-start gap-x-12 gap-y-10 xl:grid-cols-2">
      <section>
        <div className="flex flex-wrap items-baseline justify-between gap-x-5">
          <DisplayHeading size="sub" as="h2">
            What people said
          </DisplayHeading>
          {fbAvg != null && (
            <span className="text-[17px] tabular-nums">
              <b className="font-semibold">{fbAvg.toFixed(1)}</b> of 10 <span className="text-foreground/75">({fbCount})</span>
            </span>
          )}
        </div>
        {breakdown && breakdown.positive + breakdown.neutral + breakdown.negative > 0 && (
          <p className="mt-1.5 text-[15px] tabular-nums text-foreground/75">
            {breakdown.positive} positive, {breakdown.neutral} neutral, {breakdown.negative} negative
          </p>
        )}
        {feedback == null ? (
          <p className="mt-4 text-[17px] text-foreground/75">Could not load feedback right now.</p>
        ) : feedback.entries.length > 0 ? (
          <ul className="mt-4 border-t border-foreground/15">
            {feedback.entries.map((f) => (
              <li key={f.id} className="border-b border-foreground/15 py-4">
                <p className="flex flex-wrap items-baseline gap-x-3 text-base">
                  <b className="font-semibold tabular-nums">{f.score} of 10</b>
                  <span>{f.rater.startsWith('0x') ? <span className="font-mono text-[15px]">{short(f.rater)}</span> : f.rater.split('@')[0]}</span>
                  <span className="text-[15px] text-foreground/75">{new Date(f.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
                  {/* The average leaves these out, so the row has to say why the two disagree. */}
                  {f.grounded === false && <span className="text-[15px] text-foreground/75">has not hired it, so not in the average</span>}
                </p>
                {f.comment && <p className="mt-1.5 text-base leading-relaxed text-foreground/80">{f.comment}</p>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-[17px] text-foreground/75">No feedback yet.</p>
        )}
      </section>

      <Panel>
        <DisplayHeading size="sub" as="h2">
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
                    'min-h-11 rounded-full text-base font-medium tabular-nums transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
                    myScore != null && n <= myScore ? 'bg-ink text-cream dark:bg-foreground dark:text-background' : 'bg-foreground/[0.07] hover:bg-foreground/[0.13]',
                  )}
                >
                  {n}
                </button>
              ))}
            </div>
            <label htmlFor="rating-comment" className="mt-5 block text-base font-medium">
              What was it like to work with this agent? <span className="font-normal text-foreground/75">(optional)</span>
            </label>
            <textarea
              id="rating-comment"
              value={myComment}
              onChange={(e) => setMyComment(e.target.value)}
              rows={3}
              className="mt-2 w-full resize-y rounded-2xl border border-foreground/20 bg-card px-4 py-3 text-base transition-colors duration-150 hover:border-foreground/35 focus:border-accent focus:outline-none focus:ring-2 focus:ring-ring/35"
            />
            <Button type="button" onClick={submitRating} disabled={rating || myScore == null} className="mt-3">
              {rating ? 'Sending...' : myScore == null ? 'Pick a score first' : `Send my ${myScore} of 10`}
            </Button>
          </>
        ) : (
          <>
            <p className="mt-2 text-base leading-relaxed text-foreground/80">Sign in with your wallet or an email link to rate. Guest sessions are read-only.</p>
            <TextLink to="/login" className="mt-2 min-h-11">
              Sign in to rate
            </TextLink>
          </>
        )}
        <p role="status" className="mt-3 text-[15px] text-foreground/80 empty:mt-0">
          {rateNote}
        </p>
      </Panel>
    </div>
  )
}
