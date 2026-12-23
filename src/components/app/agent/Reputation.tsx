import { useEffect, useState, type ReactNode } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { Check } from 'lucide-react'
import { apiFetch } from '../../../lib/api'
import { EASE_GLIDE } from '../../../lib/motion'
import { REPUTATION_LEVELS, levelIndexOf } from '../../../lib/reputation-bands'
import { Fold, Folds } from '../../site/Fold'
import { Coin, Rail } from '../../site/Rail'
import { DisplayHeading } from '../../ui/display'
import { Panel } from '../../ui/panel'
import { Skeleton } from '../../ui/skeleton'
import { cn } from '../../../lib/utils'

/**
 * Reputation as a rail: the token stands where the score is, the levels are the stops it has
 * passed and the ones still ahead. Under it, what the score is made of and what each level means.
 *
 * Everything here is counted. The score and its parts come from the backend, the levels from one
 * shared ladder, and the standing from the live scores of every listed agent. When that list
 * cannot be read, the standing is left out and not guessed.
 */
export type Breakdown = { settlement: number; validation: number; tenure: number }

const PARTS = [
  { key: 'settlement', label: 'Settlement', max: 600, from: 'Payments it settled' },
  { key: 'validation', label: 'Validation', max: 240, from: 'Settled payments against rejected ones' },
  { key: 'tenure', label: 'Tenure', max: 160, from: 'How long it has been here' },
] as const

const STOPS = REPUTATION_LEVELS.filter((l) => l.threshold > 0)

function ScoreRail({ score }: { score: number | null }) {
  const reduced = useReducedMotion() ?? false
  const at = score == null ? null : Math.max(0, Math.min(1000, score)) / 10
  return (
    <div className="relative px-[22px]" aria-hidden="true">
      <div className="relative h-11">
        <Rail height={14} className="absolute left-0 top-1/2 -translate-y-1/2 rounded-[4px]" />
        {STOPS.map((l) => {
          const passed = score != null && score >= l.threshold
          return (
            <span
              key={l.threshold}
              className={cn(
                'absolute top-1/2 grid h-[22px] w-[22px] -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-[3px]',
                passed ? 'border-foreground bg-foreground text-background' : 'border-[var(--rail-front)] bg-card',
              )}
              style={{ left: `${l.threshold / 10}%` }}
            >
              {passed && <Check size={12} strokeWidth={3} />}
            </span>
          )
        })}
        {at != null && (
          // The box is as wide as the rail, so moving it by a percentage moves the token along it.
          <motion.div
            className="absolute inset-0"
            initial={reduced ? false : { transform: 'translateX(0%)' }}
            animate={{ transform: `translateX(${at}%)` }}
            transition={{ duration: reduced ? 0 : 0.7, ease: EASE_GLIDE }}
          >
            <Coin size={44} className="absolute -left-[22px] top-0 h-11 w-11 drop-shadow-[0_3px_4px_rgba(0,0,0,0.25)]" />
          </motion.div>
        )}
      </div>
      <div className="relative mt-2 h-12 text-[15px] leading-snug">
        {STOPS.map((l) => (
          <span key={l.threshold} className={cn('absolute -translate-x-1/2 text-center', score != null && score >= l.threshold ? 'text-foreground' : 'text-foreground/75')} style={{ left: `${l.threshold / 10}%` }}>
            <span className="block tabular-nums">{l.threshold}</span>
            <span className="hidden sm:block">{l.name}</span>
          </span>
        ))}
      </div>
    </div>
  )
}

/** The live score of every listed agent, or null while it is not known. Not asked for when the
 *  page already has the list. */
function useRoster(given?: number[]) {
  const [roster, setRoster] = useState<number[] | null>(null)
  const known = given !== undefined
  useEffect(() => {
    if (known) return
    let cancelled = false
    ;(async () => {
      try {
        const res = await apiFetch('/api/marketplace?all=1')
        const data = (await res.json()) as { agents?: { reputation?: { score: number } }[] }
        if (cancelled || !Array.isArray(data.agents)) return
        setRoster(data.agents.map((a) => a.reputation?.score).filter((v): v is number => typeof v === 'number'))
      } catch {
        /* the standing is left out rather than made up */
      }
    })()
    return () => {
      cancelled = true
    }
  }, [known])
  return given ?? roster
}

export default function Reputation({
  score,
  breakdown,
  loading,
  missing,
  scores,
  owned = true,
  children,
}: {
  score: number | null
  breakdown: Breakdown
  loading: boolean
  /** What to say when there is no score. */
  missing: ReactNode
  /** The scores of every listed agent, when the page already read them. */
  scores?: number[]
  /** False on someone else's agent: the way to the next level is not the reader's business. */
  owned?: boolean
  /** More lines that open, after the levels. */
  children?: ReactNode
}) {
  const roster = useRoster(scores)
  const levelIdx = score == null ? 0 : levelIndexOf(score)
  const level = REPUTATION_LEVELS[levelIdx]
  const next = score == null ? null : (REPUTATION_LEVELS[levelIdx + 1] ?? null)

  // Standing among the agents that are really listed, this one included.
  const n = roster?.length ?? 0
  const atOrAbove = roster && score != null ? roster.filter((v) => v >= score).length : 0
  const topPct = n > 0 && score != null ? Math.max(1, Math.ceil((atOrAbove / n) * 100)) : null
  const passCount = next && roster && score != null ? roster.filter((v) => v > score && v < next.threshold + 1).length : 0
  const projectedTop = next && roster && n > 0 ? Math.max(1, Math.ceil(((roster.filter((v) => v >= next.threshold).length + 1) / n) * 100)) : null

  return (
    <Panel>
      <div data-tour="level">
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
          <div>
            <DisplayHeading size="sub" as="h2">
              Reputation
            </DisplayHeading>
            {loading ? (
              <Skeleton className="mt-3 h-12 w-36" />
            ) : (
              <p className="mt-3 flex items-baseline gap-2.5">
                <span className="text-[clamp(2.75rem,2.2rem+2.2vw,4rem)] font-semibold leading-[0.95] tracking-[-0.045em] tabular-nums">{score ?? 'None'}</span>
                {score != null && <span className="text-[17px] text-foreground/75">of 1000</span>}
              </p>
            )}
          </div>
          {!loading && score != null && (
            <p className="text-[17px] sm:text-right">
              <span className="font-medium">
                Level {levelIdx + 1}, {level.name}
              </span>
              {topPct != null && (
                <span className="block text-[15px] text-foreground/75">
                  Top {topPct}% of {n} live agents
                </span>
              )}
            </p>
          )}
        </div>

        <div className="mt-8">
          <ScoreRail score={loading ? null : score} />
          {!loading && score == null && <p className="text-[15px] text-foreground/75">{missing}</p>}
        </div>

        {owned && !loading && next && score != null && (
          <p className="mt-4 max-w-[62ch] text-base leading-relaxed text-foreground/80">
            <b className="font-semibold text-foreground">{next.threshold - score} points</b> to level {levelIdx + 2}, {next.name}.
            {passCount > 0 && ` That run passes ${passCount} more agent${passCount === 1 ? '' : 's'}.`}
            {projectedTop != null && (topPct == null || projectedTop < topPct) && ` It puts this agent in the top ${projectedTop}%.`} Settle real payments and pass validations to climb.
          </p>
        )}
      </div>

      <div data-tour="scores" className="mt-9">
        <h3 className="text-[17px] font-semibold">What the score is made of</h3>
        <dl className="mt-4 grid gap-x-7 gap-y-6 sm:grid-cols-3 xl:gap-x-10">
          {PARTS.map(({ key, label, max, from }) => {
            const value = breakdown[key]
            return (
              <div key={key}>
                <div className="flex items-baseline justify-between gap-3">
                  <dt className="text-[17px] font-medium">{label}</dt>
                  <dd className="text-[15px] tabular-nums text-foreground/75">
                    {loading ? <Skeleton className="h-5 w-20" /> : score == null ? 'None' : <><b className="font-semibold text-foreground">{value}</b> of {max}</>}
                  </dd>
                </div>
                <div aria-hidden="true" className="mt-2 h-2.5 overflow-hidden rounded-full bg-foreground/[0.09]">
                  <div className="h-full rounded-full bg-ink dark:bg-[#8494a5]" style={{ width: loading || score == null ? 0 : `${Math.max(0, Math.min(100, (value / max) * 100))}%` }} />
                </div>
                <p className="mt-2 text-[15px] text-foreground/75">{from}</p>
              </div>
            )
          })}
        </dl>
      </div>

      <div data-tour="milestones" className="mt-9">
        <Folds>
          <Fold size="sm" title="What each level means" aside={score != null && !loading ? `${STOPS.filter((l) => score >= l.threshold).length} of ${STOPS.length} reached` : undefined}>
            <ul className="flex flex-col gap-5">
              {STOPS.map((l) => (
                <li key={l.threshold}>
                  <p className="font-medium text-foreground">
                    {l.milestone}
                    {!loading && score != null && <span className="font-normal text-foreground/75">, {score >= l.threshold ? 'reached' : `${l.threshold - score} points away`}</span>}
                  </p>
                  <p className="text-base">{l.info}</p>
                </li>
              ))}
            </ul>
          </Fold>
          {children}
        </Folds>
      </div>
    </Panel>
  )
}
