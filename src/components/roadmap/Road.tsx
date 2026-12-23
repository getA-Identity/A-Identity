import type { ReactNode } from 'react'
import { shippedByMonth, type RoadmapItem, type RoadmapStatus } from '../../lib/roadmap'
import { cn } from '../../lib/utils'
import { DisplayHeading } from '../ui/display'
import { Coin } from '../site/Rail'
import { RoadItem } from './RoadItem'

/**
 * The road through time, standing upright. The token is at today. Below it the rail is laid and
 * everything on it has a day; above it the rail is only an outline, because nothing there is
 * built. So how far an item is from the token is how certain it is, and that is the whole key.
 */
export type RoadStop = { status: RoadmapStatus; id: string; heading: string; lede: ReactNode; items: RoadmapItem[]; extra?: ReactNode }

function Stop({ id, kind, heading, lede, children }: { id: string; kind: 'ahead' | 'today' | 'done'; heading: string; lede: ReactNode; children?: ReactNode }) {
  return (
    <li id={id} className={cn('road-stop', `road-${kind}`)}>
      <span aria-hidden="true" className="road-mark">
        {kind === 'today' ? <Coin size={64} eager className="h-full w-full" /> : <span className="road-dot" />}
      </span>
      <div className="min-w-0">
        <DisplayHeading>{heading}</DisplayHeading>
        <div className="mt-3 max-w-[60ch] text-[17px] leading-relaxed text-foreground/75">{lede}</div>
        {children}
      </div>
    </li>
  )
}

/** A month that opens. The items in it are folds themselves, and a Fold inside a Fold would show
 *  the outer one's sign, so the month has its own named group. */
function Month({ label, count, open, children }: { label: string; count: number; open: boolean; children: ReactNode }) {
  return (
    <details open={open} className="fold group/month border-b border-foreground/15">
      <summary className="flex min-h-[76px] cursor-pointer list-none items-center gap-4 rounded-lg py-4 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <h3 className="min-w-0 flex-1 text-[clamp(1.125rem,1.05rem+0.4vw,1.375rem)] font-medium leading-snug tracking-[-0.012em]">{label}</h3>
        <span className="shrink-0 text-[15px] text-foreground/70">{count} shipped</span>
        <span aria-hidden="true" className="relative grid h-11 w-11 shrink-0 place-items-center rounded-full bg-foreground/[0.07]">
          <span className="absolute h-[2px] w-3.5 rounded bg-current" />
          <span className="absolute h-3.5 w-[2px] rounded bg-current transition-transform duration-300 ease-[var(--ease-enter)] group-open/month:rotate-90 motion-reduce:transition-none" />
        </span>
      </summary>
      <div className="mb-6 rounded-[26px] bg-card px-5 sm:px-7">{children}</div>
    </details>
  )
}

export function Road({ ahead, now, shipped, track, open }: { ahead: readonly RoadStop[]; now: { lede: ReactNode; items: RoadmapItem[] | null; empty: ReactNode }; shipped: RoadStop | null; /** The words for "nothing here". */ track: (kind: RoadmapStatus) => ReactNode; /** Open every month, because a filter left only a few items. */ open: boolean }) {
  const months = shipped ? shippedByMonth(shipped.items) : []
  return (
    <ol className="road">
      {ahead.map((s) => (
        <Stop key={s.id} id={s.id} kind="ahead" heading={s.heading} lede={s.lede}>
          {s.extra}
          {s.items.length ? (
            <div className="mt-6 rounded-[26px] border-2 border-dashed border-foreground/30 px-5 sm:px-7">
              {s.items.map((i) => (
                <RoadItem key={i.id} item={i} />
              ))}
            </div>
          ) : (
            <p className="mt-5 text-[17px]">{track(s.status)}</p>
          )}
        </Stop>
      ))}

      <Stop id="now" kind="today" heading="Today" lede={now.lede}>
        {now.items &&
          (now.items.length ? (
            <div className="mt-6 rounded-[26px] bg-card px-5 sm:px-7">
              {now.items.map((i) => (
                <RoadItem key={i.id} item={i} />
              ))}
            </div>
          ) : (
            <p className="mt-5 text-[17px]">{now.empty}</p>
          ))}
      </Stop>

      {shipped && (
        <Stop id={shipped.id} kind="done" heading={shipped.heading} lede={shipped.lede}>
          {months.length ? (
            <div className="mt-6 border-t border-foreground/15">
              {months.map((m, i) => (
                <Month key={m.key} label={m.label} count={m.items.length} open={open || i === 0}>
                  {m.items.map((item) => (
                    <RoadItem key={item.id} item={item} />
                  ))}
                </Month>
              ))}
            </div>
          ) : (
            <p className="mt-5 text-[17px]">{track('shipped')}</p>
          )}
        </Stop>
      )}
    </ol>
  )
}
