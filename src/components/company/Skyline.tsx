import { motion } from 'framer-motion'
import { ROADMAP_STATUSES, statusMeta, type RoadmapStatus } from '../../lib/roadmap'
import { EASE_GLIDE, useReducedMotion } from '../../lib/motion'
import { cn } from '../../lib/utils'
import type { StatusFilter } from '../roadmap/roadmap-ui'
import { nth } from '../site/Band'
import { Coin, Rail, RunRail } from '../site/Rail'
import { RollingNumber } from '../site/RollingNumber'

/**
 * The whole roadmap in one look: five blocks on the rail, one per status, on fixed places of the
 * grid. What is done is the widest and the tallest; what is further out is lower, and the last
 * one is only an outline, because nothing in it has a place in the order yet.
 *
 * Every block is also the filter for its status. The token stands on today, and on whichever
 * block you press, which stands up a little. The numbers are counted from the data.
 */
const LOOK: Record<RoadmapStatus, { tone: string; tall: string }> = {
  shipped: { tone: 'tone tone-ink', tall: '[--tall:190px] sm:[--tall:220px] lg:[--tall:340px]' },
  'in-progress': { tone: 'tone tone-violet', tall: '[--tall:176px] sm:[--tall:220px] lg:[--tall:284px]' },
  committed: { tone: 'tone tone-lilac', tall: '[--tall:152px] sm:[--tall:192px] lg:[--tall:240px]' },
  next: { tone: 'tone tone-sand', tall: '[--tall:130px] sm:[--tall:166px] lg:[--tall:204px]' },
  later: { tone: 'bg-background border-2 border-b-0 border-dashed border-foreground/40', tall: '[--tall:112px] sm:[--tall:142px] lg:[--tall:172px]' },
}
const TODAY: RoadmapStatus = 'in-progress'

export function Skyline({ counts, status, onPick }: { counts: Record<RoadmapStatus, number>; status: StatusFilter; onPick: (s: StatusFilter) => void }) {
  const reduced = useReducedMotion() ?? false
  const at = status === 'all' ? TODAY : status
  const turn = ROADMAP_STATUSES.findIndex((s) => s.id === at)
  return (
    <div>
      <ul aria-label="The roadmap by status. Press one to see only that." className="road gap-y-[112px] pt-14 lg:pt-24">
        {ROADMAP_STATUSES.map((s, i) => {
          const on = status === s.id
          const shipped = s.id === 'shipped'
          return (
            <li key={s.id} className={shipped ? 'road-done' : 'road-rest'}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => onPick(on ? 'all' : s.id)}
                style={nth(i)}
                className={cn(
                  'road-block rise block-hit relative flex w-full cursor-pointer flex-col items-start rounded-t-panel px-2 pt-5 text-left focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring sm:px-6 sm:pt-6',
                  shipped && 'px-6 lg:px-8 lg:pt-8',
                  LOOK[s.id].tone,
                  LOOK[s.id].tall,
                  on && !shipped && 'road-on',
                )}
              >
                <span className="block text-figure font-semibold">
                  <RollingNumber value={counts[s.id]} />
                </span>
                <span className={cn('mt-3 block font-medium', shipped ? 'text-sub' : 'text-tiny leading-tight sm:text-body')}>{s.plain.label}</span>
                {shipped && <span className="mt-2 block max-w-[34ch] text-small text-foreground/80">{statusMeta('shipped').plain.rule}</span>}
                {at === s.id && (
                  <motion.span aria-hidden="true" layoutId="road-token" className="road-token" transition={{ duration: reduced ? 0 : 0.8, ease: EASE_GLIDE }}>
                    <motion.span className="block" initial={false} animate={{ rotate: reduced ? 0 : turn * 260 }} transition={{ duration: 0.8, ease: EASE_GLIDE }}>
                      <Coin size={84} eager className="h-full w-full" />
                    </motion.span>
                  </motion.span>
                )}
                {s.id === TODAY && at === TODAY && <span className="absolute bottom-full left-[68px] mb-3 whitespace-nowrap text-small font-medium road-today sm:left-[100px] sm:text-body lg:left-[120px] lg:mb-6">Today</span>}
              </button>
              {/* On a phone the four others stand in a row of their own, so this one needs its own rail. */}
              {shipped && <Rail height={24} className="rail-bleed lg:hidden" />}
            </li>
          )
        })}
      </ul>
      <RunRail height={24} from="right" className="rail-bleed" />
    </div>
  )
}
