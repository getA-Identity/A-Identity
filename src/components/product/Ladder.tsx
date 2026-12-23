import { useState } from 'react'
import { REPUTATION_LEVELS } from '../../lib/reputation-bands'
import { cn } from '../../lib/utils'

/**
 * The five levels of a reputation score, standing on the rail at their own height: a block is as
 * tall as the score it asks for. Press one to read what it opens. The levels come from the same
 * module the console uses, so this page cannot promise a line the product does not draw.
 */
const TOP = 1000

export default function Ladder() {
  const [at, setAt] = useState(2)
  const level = REPUTATION_LEVELS[at]
  return (
    <div>
      <ul aria-label="Reputation levels" className="shelf grid-cols-5 !gap-x-1.5 sm:!gap-x-4">
        {REPUTATION_LEVELS.map((l, i) => (
          <li key={l.name}>
            <button
              type="button"
              aria-pressed={at === i}
              onClick={() => setAt(i)}
              className={cn(
                'flex w-full flex-col justify-start rounded-t-[14px] px-1 pt-3 text-center transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring sm:rounded-t-[26px] sm:px-6 sm:pt-5 sm:text-left',
                at === i ? 'bg-ink text-cream dark:bg-[#7342e2] dark:text-white' : 'bg-card text-foreground hover:bg-foreground/[0.08]',
              )}
              style={{ height: `${104 + (l.threshold / TOP) * 260}px` }}
            >
              <span className="text-[clamp(1.25rem,0.9rem+1.6vw,2.25rem)] font-semibold leading-none tracking-[-0.035em] tabular-nums">{l.threshold}</span>
              <span className="mt-2 text-[15px] font-medium leading-tight max-[599px]:sr-only sm:text-[17px]">{l.name}</span>
            </button>
          </li>
        ))}
      </ul>
      <p aria-live="polite" className="mt-6 min-h-[3.2em] max-w-[58ch] text-[17px] leading-relaxed text-foreground/80">
        <span className="font-semibold text-foreground">{level.name}. </span>
        {level.info || 'Where every agent starts.'}
      </p>
    </div>
  )
}
