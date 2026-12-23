import { useEffect, useRef, useState } from 'react'
import { Download, Eye } from 'lucide-react'
import { cn } from '../../lib/utils'
import { Button } from '../ui/button'
import { Rail } from '../site/Rail'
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
      <div className="grid items-end gap-x-12 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="relative order-2 mx-auto w-full max-w-[560px] lg:order-1">
          <div className="relative mx-auto w-[min(100%,460px)]">
            <span aria-hidden="true" className="absolute bottom-[-10%] left-1/2 aspect-square w-[92%] -translate-x-1/2 rounded-full bg-disc [clip-path:inset(0_0_10%_0)]" />
            <OwlSwitch pose={c.pose} poses={POSES} blink={false} className="-mb-[9px] w-full" />
            {c.closed && (
              <img
                src={`/owl/${c.closed}-520.webp`}
                srcSet={`/owl/${c.closed}-520.webp 520w, /owl/${c.closed}-1040.webp 1040w`}
                sizes="460px"
                alt=""
                aria-hidden="true"
                loading="lazy"
                className={cn('pointer-events-none absolute inset-x-0 top-0 z-[2] w-full', closed ? 'opacity-100' : 'opacity-0')}
              />
            )}
          </div>
        </div>
        <div className="order-1 pb-8 lg:order-2 lg:pb-14" aria-live="polite">
          <h3 className="text-[clamp(1.875rem,1.35rem+2.1vw,3rem)] font-semibold leading-[1.06] tracking-[-0.03em]">{c.name}</h3>
          <p className="mt-3 max-w-[36ch] text-lg leading-snug text-foreground/80">{c.use}</p>
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <Button asChild variant="secondary">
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
      <div className="rail-bleed relative">
        <Rail height={22} />
      </div>
      <ul className="no-scrollbar -mx-5 mt-9 flex gap-1 overflow-x-auto px-5 pb-1 sm:mx-0 sm:grid sm:grid-cols-4 sm:px-0 lg:grid-cols-8">
        {CAST.map((p, i) => (
          <li key={p.pose} className="shrink-0">
            <button
              type="button"
              onClick={() => setAt(i)}
              aria-pressed={i === at}
              className={cn(
                'group flex w-[128px] flex-col items-center gap-2 rounded-[22px] px-2 pb-3 pt-4 text-[15px] font-medium transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring sm:w-full',
                i === at ? 'bg-foreground/[0.08] text-foreground' : 'text-foreground/75 hover:bg-foreground/[0.04]',
              )}
            >
              <span className="grid h-[92px] w-[92px] place-items-center rounded-full dark:bg-disc">
                <img src={`/owl/${p.pose}-${p.pose === 'pointing' ? 280 : 260}.webp`} alt="" aria-hidden="true" loading="lazy" width={88} className="h-auto w-[84px]" />
              </span>
              {p.name}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
