import { useState } from 'react'
import { REPUTATION_LEVELS } from '../../lib/reputation-bands'
import { cn } from '../../lib/utils'
import { Coin } from '../site/Rail'
import '../../styles/product.css'

/**
 * The five levels of a reputation score as a staircase on the rail: a block is as tall as the
 * score it asks for. Press one and the token climbs to it, and the words beside the stairs say
 * what it opens. The levels come from the same module the console uses, so this page cannot
 * promise a line the product does not draw.
 */
const TOP = 1000

export default function Ladder() {
  const [at, setAt] = useState(2)
  const level = REPUTATION_LEVELS[at]
  return (
    <div className="grid-12 !gap-y-0">
      <div aria-live="polite" className="relative z-10 min-h-[156px] lg:col-span-5 lg:col-start-1 lg:row-start-1 lg:self-start">
        <p className="text-title font-semibold">{level.name}</p>
        <p className="mt-3 max-w-[40ch] text-body text-foreground/80">
          {level.info || 'Where every agent starts.'}
          {/* The level opens limits; the check has its own lines, and it says so here. */}
          {level.threshold === 300 && ' Below 500 our own check still says: be careful.'}
        </p>
      </div>
      <div className="ladder relative lg:col-span-10 lg:col-start-3 lg:row-start-1" style={{ ['--at' as string]: at, ['--t' as string]: level.threshold / TOP }}>
        <span aria-hidden="true" className="ladder-token">
          <Coin size={84} />
        </span>
        <ul aria-label="Reputation levels" className="ladder-row shelf">
          {REPUTATION_LEVELS.map((l, i) => (
            <li key={l.name} className="self-end">
              <button
                type="button"
                aria-pressed={at === i}
                onClick={() => setAt(i)}
                className={cn(
                  'ladder-step rise tone flex w-full flex-col items-center rounded-t-card pt-4 text-center focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring sm:rounded-t-panel sm:pt-6',
                  at === i ? 'tone-violet' : 'ladder-step-off',
                )}
                style={{ ['--t' as string]: l.threshold / TOP }}
              >
                <span className="text-sub font-semibold tabular-nums sm:text-section sm:leading-none">{l.threshold}</span>
                <span className="mt-2 text-tiny font-medium max-sm:sr-only sm:text-body">{l.name}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
