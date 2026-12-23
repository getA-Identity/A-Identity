import { ROADMAP_STATUSES, type RoadmapStatus } from '../../lib/roadmap'
import { cn } from '../../lib/utils'
import { Coin } from '../site/Rail'
import type { StatusFilter } from './roadmap-ui'

/**
 * The whole roadmap in one picture: five blocks on the rail, one per status, with the token
 * standing at today. What is done is solid and stands behind the token. What is ahead gets
 * lower and turns into an outline, because it is not built yet.
 *
 * Every block is also the filter for its status. The numbers are counted from the data.
 */
const LOOK: Record<RoadmapStatus, string> = {
  shipped: 'h-[214px] sm:h-[270px] bg-ink text-cream hover:bg-[#213549]',
  'in-progress': 'h-[166px] sm:h-[212px] bg-card hover:bg-card/70',
  committed: 'h-[152px] sm:h-[194px] bg-card hover:bg-card/70',
  next: 'h-[138px] sm:h-[176px] border-2 border-b-0 border-dashed border-foreground/35 hover:bg-foreground/[0.04]',
  later: 'h-[124px] sm:h-[158px] border-2 border-b-0 border-dashed border-foreground/35 hover:bg-foreground/[0.04]',
}

export function RoadSkyline({ counts, status, onPick }: { counts: Record<RoadmapStatus, number>; status: StatusFilter; onPick: (s: StatusFilter) => void }) {
  return (
    <ul aria-label="The roadmap by status. Press one to see only that." className="-mx-2.5 grid grid-cols-[1.2fr_1fr_1fr_1fr_1fr] items-end gap-1 sm:mx-0 sm:grid-cols-[minmax(0,2.5fr)_repeat(4,minmax(0,1fr))] sm:gap-3 lg:gap-4">
      {ROADMAP_STATUSES.map((s) => {
        const on = status === s.id
        const shipped = s.id === 'shipped'
        return (
          <li key={s.id} className={cn('relative', shipped && 'sm:pr-[108px] lg:pr-[132px]')}>
            <button
              type="button"
              aria-pressed={on}
              onClick={() => onPick(on ? 'all' : s.id)}
              className={cn(
                'relative flex w-full cursor-pointer flex-col items-start rounded-t-[18px] px-2 pt-4 text-left transition-[background-color,opacity] duration-150 focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-ring sm:rounded-t-[26px] sm:pt-5 lg:px-6',
                shipped ? 'sm:px-5' : 'sm:px-3',
                LOOK[s.id],
                status !== 'all' && !on && 'opacity-75',
              )}
            >
              <span className={cn('block font-semibold leading-none tracking-[-0.045em]', shipped ? 'text-[2.5rem] sm:text-[clamp(3.5rem,1.6rem+4.4vw,5.75rem)]' : 'text-[1.875rem] sm:text-[clamp(2rem,1.4rem+1.9vw,3.25rem)]')}>{counts[s.id]}</span>
              <span className={cn('mt-2 block text-[13px] font-medium leading-tight tracking-[-0.02em] sm:mt-3 sm:tracking-[-0.01em]', shipped ? 'sm:text-xl' : 'sm:text-[15px] lg:text-[17px]')}>{s.label}</span>
              {shipped && <span className="mt-1.5 hidden max-w-[30ch] text-[15px] leading-snug text-cream/80 lg:block">Each with the day it landed and a place to check it.</span>}
              {on && <span aria-hidden="true" className="absolute inset-x-2 bottom-0 h-[5px] rounded-t-full bg-accent sm:inset-x-5 dark:bg-[#a884ff]" />}
            </button>
            {shipped && (
              <span className="pointer-events-none absolute bottom-0 right-[-27px] z-10 flex flex-col items-center sm:right-3 lg:right-6">
                <span className="mb-2 hidden text-[17px] font-medium sm:block">Today</span>
                <Coin size={84} eager className="stage-coin mb-[-3px] h-[50px] w-[50px] sm:h-[84px] sm:w-[84px]" />
              </span>
            )}
          </li>
        )
      })}
    </ul>
  )
}
