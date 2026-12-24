import { useRef, useState, type KeyboardEvent } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { Button } from '../ui/button'
import { Fold, Folds } from '../site/Fold'
import { Coin, Rail } from '../site/Rail'
import { RingPictures } from '../site/Ring'
import { STATIONS } from './stations'
import '../../styles/product.css'

/**
 * One payment, four stations.
 *
 * Press a station, or walk along with the arrow keys: the token rolls behind the blocks to that
 * window, the block comes up with the question it answers, and the three things a reader wants
 * to know about it stand under the rail. Nothing plays by itself.
 *
 * It is a set of tabs to a screen reader. All four texts are in the page from the start and
 * share one grid cell, so the page keeps its height when the station changes. Every movement is
 * CSS on one number, --at (styles/product.css).
 */
export default function StationRail() {
  const [at, setAt] = useState(0)
  const tabs = useRef<(HTMLButtonElement | null)[]>([])

  const onKey = (e: KeyboardEvent) => {
    const last = STATIONS.length - 1
    const to = e.key === 'ArrowRight' ? Math.min(last, at + 1) : e.key === 'ArrowLeft' ? Math.max(0, at - 1) : e.key === 'Home' ? 0 : e.key === 'End' ? last : null
    if (to === null) return
    e.preventDefault()
    setAt(to)
    tabs.current[to]?.focus()
  }

  return (
    <div>
      <div>
        <div className="stations" style={{ ['--at' as string]: at }}>
          {STATIONS.map((s, i) => (
            <span key={s.id} aria-hidden="true" className="station-spot" style={{ ['--n' as string]: i }}>
              <span className="station-back" />
            </span>
          ))}
          <div aria-hidden="true" className="stations-lane">
            <span className="stations-token-shadow" />
            <span className="stage-coin block">
              <span className="stations-token">
                <Coin eager className="h-full w-full" />
              </span>
            </span>
          </div>
          <div role="tablist" aria-label="The four stations of a payment" className="station-row" onKeyDown={onKey}>
            {STATIONS.map((s, i) => (
              <button
                key={s.id}
                ref={(el) => { tabs.current[i] = el }}
                type="button"
                role="tab"
                id={`station-${s.id}`}
                aria-selected={at === i}
                aria-controls={`station-${s.id}-text`}
                tabIndex={at === i ? 0 : -1}
                onClick={() => setAt(i)}
                className={`station focus-visible:outline-hidden focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${at === i ? '' : 'station-off'}`}
              >
                <span className="station-shaft">
                  <span className="station-lid px-0.5 pt-3 max-sm:tracking-tight max-[359px]:px-0 max-[359px]:tracking-[-0.06em] text-center sm:px-5 sm:pt-5 sm:text-left lg:px-8 lg:pt-8">
                    <span className="block truncate text-tiny font-semibold sm:text-sub lg:text-title">{s.name}</span>
                    <span aria-hidden="true" className="station-ask mt-3 hidden text-body leading-snug text-current/85 [text-wrap:balance] lg:block">{s.asks}</span>
                  </span>
                </span>
                <span className="station-foot" />
                <span aria-hidden="true" className="station-back station-glass" />
                <span aria-hidden="true" className="station-ring">
                  <RingPictures tone="violet" tones={['violet']} sizes="170px" eager />
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
      <Rail className="stations-rail rail-bleed" />

      <div className="grid pt-14 sm:pt-16">
        {STATIONS.map((s, i) => {
          const next = STATIONS[i + 1]
          return (
            <div
              key={s.id}
              role="tabpanel"
              id={`station-${s.id}-text`}
              aria-labelledby={`station-${s.id}`}
              className={`col-start-1 row-start-1 ${at === i ? '' : 'invisible'}`}
            >
              <h2 className="mb-7 max-w-[24ch] text-title font-semibold lg:sr-only">{s.asks}</h2>
              <dl className="grid gap-x-[var(--gap)] gap-y-7 md:grid-cols-3">
                {([['What happens', s.happens], ['What is kept', s.kept], ['What can stop it', s.stops]] as const).map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-small font-medium text-foreground/75">{k}</dt>
                    <dd className="mt-2 max-w-[36ch] text-body [text-wrap:pretty]">{v}</dd>
                  </div>
                ))}
              </dl>
              <div className="mt-9">
                {next ? (
                  <Button size="lg" onClick={() => setAt(i + 1)}>
                    Roll on to {next.name.toLowerCase()} <ArrowRight size={16} aria-hidden="true" />
                  </Button>
                ) : (
                  <Button asChild size="lg">
                    <Link to="/explorer">
                      Try it on a real agent <ArrowRight size={16} aria-hidden="true" />
                    </Link>
                  </Button>
                )}
              </div>
              <Folds className="mt-10">
                <Fold className="[&>div]:max-w-none [&>div]:pr-0" title={`The parts behind ${s.name.toLowerCase()}`} aside={s.standard} size="sm">
                  <dl className="grid gap-x-[var(--gap)] gap-y-6 md:grid-cols-3">
                    {s.parts.map((p) => (
                      <div key={p.name}>
                        <dt className="text-body font-semibold text-foreground">{p.name}</dt>
                        <dd className="mt-1 text-small">{p.text}</dd>
                        <dd className="mt-1 font-mono text-tiny text-foreground/75">{p.meta}</dd>
                      </div>
                    ))}
                  </dl>
                  <p className="mt-5 font-mono text-tiny text-foreground/75">{s.ref}</p>
                </Fold>
              </Folds>
            </div>
          )
        })}
      </div>
    </div>
  )
}
