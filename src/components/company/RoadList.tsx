import { useState, type ReactNode } from 'react'
import { RotateCcw } from 'lucide-react'
import { ROADMAP_TRACKS, shippedByMonth, statusMeta, trackMeta, type RoadmapItem, type RoadmapTrackId } from '../../lib/roadmap'
import { cn } from '../../lib/utils'
import { RoadItem } from '../roadmap/RoadItem'
import type { StatusFilter, TrackFilter } from '../roadmap/roadmap-ui'
import { nth, Split } from '../site/Band'
import { Button } from '../ui/button'

/**
 * One status of the roadmap: its name and its rule on columns 1 to 4, its items on 5 to 12. A
 * list of things that are not built is an outline, a list of things that are is a solid block.
 */
export function Stretch({ id, heading, lede, extra, children }: { id: string; heading: string; lede: ReactNode; extra?: ReactNode; children: ReactNode }) {
  return (
    <div id={id} className="scroll-mt-24">
      <Split title={heading} lede={lede} aside={extra}>
        {children}
      </Split>
    </div>
  )
}

export function Items({ items, outline = false, empty }: { items: readonly RoadmapItem[]; outline?: boolean; empty: ReactNode }) {
  if (items.length === 0) return <p className="text-body text-foreground/80">{empty}</p>
  return (
    <div className={cn('rise rounded-panel px-5 py-2 sm:px-8', outline ? 'border-2 border-dashed border-foreground/35' : 'bg-card')}>
      {items.map((i) => (
        <RoadItem key={i.id} item={i} />
      ))}
    </div>
  )
}

/** So many entries of an open month stand there at once. The rest is one press away. */
const FIRST = 4

/** The entries of one month. A long month would otherwise push the end of the page far down on a
 *  phone. All of them are in the page from the start, so a search in it finds them. */
function Entries({ items, all }: { items: readonly RoadmapItem[]; all: boolean }) {
  const [more, setMore] = useState(false)
  const rest = items.length - FIRST
  // One hidden entry would cost as much room as the button that brings it back.
  const short = !all && !more && rest > 1
  return (
    <div className="mx-5 border-t border-border pb-2 sm:mx-8">
      {items.slice(0, FIRST).map((item) => (
        <RoadItem key={item.id} item={item} />
      ))}
      <div hidden={short}>
        {items.slice(FIRST).map((item) => (
          <RoadItem key={item.id} item={item} />
        ))}
      </div>
      {short && (
        <Button type="button" variant="link" className="my-2 px-0" onClick={() => setMore(true)}>
          Show {rest} more
        </Button>
      )}
    </div>
  )
}

/** What is done, by month, the newest open. The items are folds themselves, and a Fold inside a
 *  Fold would show the outer one's sign, so the month has its own named group. */
export function Months({ items, open, empty }: { items: readonly RoadmapItem[]; /** Open every month, because a filter left only a few items. */ open: boolean; empty: ReactNode }) {
  const months = shippedByMonth(items)
  if (months.length === 0) return <p className="text-body text-foreground/80">{empty}</p>
  return (
    <div className="grid gap-4">
      {months.map((m, i) => (
        <details key={m.key} open={open || i === 0} className="fold group/month rise rounded-panel bg-card" style={nth(i)}>
          <summary className="flex min-h-[84px] cursor-pointer list-none items-center gap-4 rounded-panel px-5 py-4 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-8 [&::-webkit-details-marker]:hidden">
            <h3 className="min-w-0 flex-1 text-title font-semibold">{m.label}</h3>
            <span className="shrink-0 text-small text-foreground/80">{m.items.length} done</span>
            <span aria-hidden="true" className="relative grid h-11 w-11 shrink-0 place-items-center rounded-full bg-secondary">
              <span className="absolute h-[2px] w-3.5 rounded bg-current" />
              <span className="absolute h-3.5 w-[2px] rounded bg-current transition-[rotate] duration-300 ease-[var(--ease-enter)] group-open/month:rotate-90 motion-reduce:transition-none" />
            </span>
          </summary>
          <Entries items={m.items} all={open} />
        </details>
      ))}
    </div>
  )
}

/**
 * The second filter: which part of the product. The first one, the status, is the row of blocks
 * above it. Real buttons with aria-pressed, nothing in the URL. The count beside a label is a
 * total over the whole roadmap, so a reader sees what a filter would show before pressing it.
 * While a filter is on, the line under it says in words what the two together leave on the page.
 */
export function Filters({
  status,
  track,
  onTrack,
  onReset,
  trackCounts,
  total,
  visible,
  updated,
}: {
  status: StatusFilter
  track: TrackFilter
  onTrack: (t: TrackFilter) => void
  onReset: () => void
  trackCounts: Record<RoadmapTrackId, number>
  total: number
  /** How many items the current pair of filters leaves on the page. */
  visible: number
  updated: ReactNode
}) {
  const filtered = status !== 'all' || track !== 'all'
  const what = [status !== 'all' && statusMeta(status).plain.label.toLowerCase(), track !== 'all' && trackMeta(track).plain].filter(Boolean).join(', ')
  return (
    <div>
      <div role="group" aria-label="Filter by part of the product" className="no-scrollbar -mx-[var(--gutter)] flex gap-2 overflow-x-auto px-[var(--gutter)] py-1 lg:mx-0 lg:flex-wrap lg:px-0">
        {([{ id: 'all', plain: 'All' }, ...ROADMAP_TRACKS] as { id: TrackFilter; plain: string }[]).map((t) => (
          <Button key={t.id} type="button" variant={track === t.id ? 'inverse' : 'secondary'} aria-pressed={track === t.id} onClick={() => onTrack(t.id)} className="shrink-0 px-4">
            {t.plain}
            <span className="tabular-nums opacity-80">{t.id === 'all' ? total : trackCounts[t.id]}</span>
          </Button>
        ))}
      </div>
      <div className="mt-3 flex min-h-11 flex-wrap items-center gap-x-4 text-small text-foreground/80">
        <span aria-live="polite" className="empty:-mr-4">{filtered ? `Showing ${visible} of ${total}: ${what}` : ''}</span>
        <span>{updated}</span>
        {filtered && (
          <Button type="button" variant="link" className="px-0" onClick={onReset}>
            <RotateCcw size={15} aria-hidden="true" />
            Show everything
          </Button>
        )}
      </div>
    </div>
  )
}
