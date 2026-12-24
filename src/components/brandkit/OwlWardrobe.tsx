import { useEffect, useRef, useState } from 'react'
import { Download, Eye } from 'lucide-react'
import { cn } from '../../lib/utils'
import { Button } from '../ui/button'
import { nth } from '../site/Band'
import { RunRail } from '../site/Rail'
import { OwlSwitch, type OwlPose } from '../site/Owl'

/*
 * The owl's eight poses, as a line-up you can call forward one by one.
 *
 * Every pose is one state of the product and is used for that state only. The two poses that can
 * close their eyes have a real second picture for it, so the blink here is that picture and not
 * an effect.
 */
const CAST: readonly { pose: OwlPose; name: string; use: string; closed?: string }[] = [
  { pose: 'neutral', name: 'At rest', use: 'The everyday owl. Use it when nothing is being decided.', closed: 'blink' },
  { pose: 'down', name: 'Looking', use: 'A check is running. It stands on the gate and looks at the token below it.', closed: 'down-blink' },
  { pose: 'ok', name: 'OK to pay', use: 'Green eyes and a raised wing. Only for a good answer.' },
  { pose: 'careful', name: 'Be careful', use: 'Amber eyes and a tilted head. A person should look.' },
  { pose: 'stop', name: "Don't pay", use: 'Red eyes and a wing held out. Only for a real no.' },
  { pose: 'thinking', name: 'Thinking', use: 'Waiting, or not enough history to answer yet.' },
  { pose: 'pointing', name: 'Pointing', use: 'Here is the button. Its wing ends where the action is.' },
  { pose: 'resting', name: 'Resting', use: 'An empty page, or something that went wrong. Never for a no.' },
]
const POSES = CAST.map((c) => c.pose)

export default function OwlWardrobe() {
  const [at, setAt] = useState(0)
  const [closed, setClosed] = useState(false)
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const c = CAST[at]
  const wide = c.pose === 'pointing'

  const blink = () => {
    setClosed(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setClosed(false), 420)
  }

  return (
    <div>
      <div className="grid-12 items-end !gap-y-0">
        <div className="relative order-2 lg:order-1 lg:col-span-6">
          <div className="relative mx-auto w-[min(100%,480px)] lg:ml-0">
            <span aria-hidden="true" className="absolute bottom-[-10%] left-1/2 aspect-square w-[92%] -translate-x-1/2 rounded-full bg-disc [clip-path:inset(0_0_10%_0)]" />
            <OwlSwitch pose={c.pose} poses={POSES} blink={false} className="-mb-[9px] w-full" />
            {c.closed && (
              <img
                src={`/owl/${c.closed}-520.webp`}
                srcSet={`/owl/${c.closed}-520.webp 520w, /owl/${c.closed}-1040.webp 1040w`}
                sizes="480px"
                alt=""
                aria-hidden="true"
                loading="lazy"
                className={cn('pointer-events-none absolute inset-x-0 top-0 z-[2] w-full', closed ? 'opacity-100' : 'opacity-0')}
              />
            )}
          </div>
        </div>
        <div className="order-1 pb-8 lg:order-2 lg:col-span-6 lg:self-center lg:pb-0" aria-live="polite">
          <h3 className="text-section font-semibold">{c.name}</h3>
          <p className="mt-4 max-w-[32ch] text-lead text-foreground/80 lg:min-h-[3.1em]">{c.use}</p>
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <Button asChild>
              <a href={`/owl/${c.pose}-${wide ? 1120 : 1040}.webp`} download>
                <Download size={16} aria-hidden="true" /> WebP, no background
              </a>
            </Button>
            {c.closed && (
              <Button type="button" variant="ghost" onClick={blink}>
                <Eye size={16} aria-hidden="true" /> Blink
              </Button>
            )}
          </div>
        </div>
      </div>
      <RunRail height={24} className="rail-bleed" />
      <ul className="mt-12 grid grid-cols-2 gap-3 sm:gap-[var(--gap)] lg:grid-cols-4">
        {CAST.map((p, i) => (
          <li key={p.pose} className="rise" style={nth(i % 4)}>
            <button
              type="button"
              onClick={() => setAt(i)}
              aria-pressed={i === at}
              className={cn(
                'flex h-full w-full cursor-pointer flex-col items-center gap-x-4 gap-y-2 rounded-card px-3 py-4 text-body font-medium transition-colors duration-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring sm:flex-row sm:px-5 sm:text-left',
                i === at ? 'tone tone-violet' : 'bg-card hover:bg-row',
              )}
            >
              <span className="grid h-[76px] w-[84px] shrink-0 place-items-center rounded-card bg-disc">
                <img src={`/owl/${p.pose}-${p.pose === 'pointing' ? 280 : 260}.webp`} alt="" aria-hidden="true" loading="lazy" width={84} className="h-auto w-[80px]" />
              </span>
              {p.name}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
