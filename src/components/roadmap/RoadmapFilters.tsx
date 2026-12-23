import { RotateCcw } from 'lucide-react'
import { ROADMAP_TRACKS, statusMeta, trackMeta, type RoadmapTrackId } from '../../lib/roadmap'
import { cn } from '../../lib/utils'
import type { StatusFilter, TrackFilter } from './roadmap-ui'

/**
 * The second filter: which part of the product. The first one, the status, is the row of blocks
 * in the header. Real buttons with `aria-pressed`, nothing in the URL. The count beside a label
 * is a total over the whole roadmap, so a reader can see what a filter would show before
 * pressing it. The line under it says in words what the two together leave on the page.
 */
export function RoadmapFilters({
  status,
  track,
  onTrack,
  onReset,
  trackCounts,
  total,
  visible,
}: {
  status: StatusFilter
  track: TrackFilter
  onTrack: (t: TrackFilter) => void
  onReset: () => void
  trackCounts: Record<RoadmapTrackId, number>
  total: number
  /** How many items the current pair of filters leaves on the page. */
  visible: number
}) {
  const filtered = status !== 'all' || track !== 'all'
  const what = [status !== 'all' && statusMeta(status).label.toLowerCase(), track !== 'all' && trackMeta(track).label.toLowerCase()].filter(Boolean).join(', ')
  return (
    <div>
      <div role="group" aria-label="Filter by part of the product" className="no-scrollbar -mx-5 flex gap-0.5 overflow-x-auto px-2 sm:mx-0 sm:-ml-3 sm:-mr-4 sm:flex-wrap sm:px-0">
        <TrackButton on={track === 'all'} onClick={() => onTrack('all')} count={total}>
          All
        </TrackButton>
        {ROADMAP_TRACKS.map((t) => (
          <TrackButton key={t.id} on={track === t.id} onClick={() => onTrack(t.id)} count={trackCounts[t.id]}>
            {t.label}
          </TrackButton>
        ))}
      </div>
      <div className="mt-3 flex min-h-11 flex-wrap items-center gap-x-4 text-[15px] text-foreground/75">
        <span aria-live="polite">
          {filtered ? `Showing ${visible} of ${total}: ${what}` : `Showing all ${total}`}
        </span>
        {filtered && (
          <button type="button" onClick={onReset} className="inline-flex min-h-11 items-center gap-2 rounded-lg px-1 font-medium text-accent underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring dark:text-[#b79cff]">
            <RotateCcw size={15} aria-hidden="true" />
            Show everything
          </button>
        )}
      </div>
    </div>
  )
}

function TrackButton({ on, onClick, count, children }: { on: boolean; onClick: () => void; count: number; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        'inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full px-3 text-[15px] transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
        on ? 'bg-foreground font-medium text-background' : 'text-foreground/75 hover:bg-foreground/[0.07] hover:text-foreground',
      )}
    >
      {children}
      <span className={cn('tabular-nums', on ? 'text-background/80' : 'text-foreground/70')}>{count}</span>
    </button>
  )
}
