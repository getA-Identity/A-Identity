import { useEffect, useRef, useState } from 'react'
import { cn } from '../../lib/utils'
import { Coin, Rail } from '../site/Rail'
import { Ring, type RingTone } from '../site/Ring'

/*
 * The token and the ring, to hold.
 *
 * The token is a range input under the picture: drag it, press the rail, or use the arrow keys.
 * It turns exactly as far as it travels, because a token that slides looks like a sticker.
 */
const TONES: readonly { tone: RingTone; name: string; use: string }[] = [
  { tone: 'violet', name: 'Looking', use: 'before there is an answer' },
  { tone: 'ok', name: 'OK to pay', use: 'a good answer' },
  { tone: 'careful', name: 'Be careful', use: 'a person should look' },
  { tone: 'stop', name: "Don't pay", use: 'a real no' },
]

export default function TokenAndRing() {
  const [v, setV] = useState(12)
  const [w, setW] = useState(480)
  const [tone, setTone] = useState<RingTone>('violet')
  const lane = useRef<HTMLDivElement>(null)
  const size = 132

  useEffect(() => {
    const el = lane.current
    if (!el) return
    const ro = new ResizeObserver(() => setW(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const x = (v / 100) * Math.max(0, w - size)
  const now = TONES.find((t) => t.tone === tone)!

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="flex flex-col overflow-hidden rounded-[32px] bg-card p-7 sm:p-9">
        <h3 className="text-2xl font-semibold tracking-[-0.02em]">The token</h3>
        <p className="mt-2 max-w-[38ch] text-[17px] leading-snug text-foreground/75">One payment. Round and even, so it can roll. Drag it along the rail.</p>
        <div ref={lane} className="relative mt-auto pt-10">
          <div style={{ width: size, height: size, transform: `translateX(${x}px)` }} className="relative -mb-[3px]">
            <span aria-hidden="true" className="absolute bottom-[-2%] left-[14%] h-[7%] w-[72%] rounded-[50%] bg-black/30 blur-[5px]" />
            <span className="block h-full w-full" style={{ transform: `rotate(${x / (size / 2)}rad)` }}>
              <Coin size={size} className="h-full w-full" />
            </span>
          </div>
          <Rail height={20} />
          <input
            type="range"
            min={0}
            max={100}
            step={0.5}
            value={v}
            onChange={(e) => setV(Number(e.target.value))}
            aria-label="Roll the token along the rail"
            aria-valuetext={`${Math.round(v)} percent of the way`}
            className="absolute inset-x-0 bottom-0 h-[150px] w-full cursor-grab opacity-0 [touch-action:pan-y] active:cursor-grabbing"
          />
        </div>
        <div className="mt-6 flex flex-wrap gap-x-5 gap-y-1 text-[15px]">
          <a href="/scene/coin-640.webp" download className="inline-flex min-h-11 items-center font-medium text-accent underline-offset-4 hover:underline dark:text-[#b79cff]">
            Download the token
          </a>
        </div>
      </div>
      <div className="flex flex-col rounded-[32px] bg-ink p-7 text-cream sm:p-9">
        <h3 className="text-2xl font-semibold tracking-[-0.02em]">The ring</h3>
        <p aria-live="polite" className="mt-2 max-w-[38ch] text-[17px] leading-snug text-cream/80">
          {now.name}: {now.use}.
        </p>
        <div className="mx-auto mt-6 w-[min(100%,250px)]">
          <Ring tone={tone} tones={['violet', 'ok', 'careful', 'stop']} sizes="250px">
            <Coin size={180} className="absolute left-[9.5%] top-[9.5%] h-[81%] w-[81%]" />
          </Ring>
        </div>
        <ul className="mt-7 flex flex-wrap justify-center gap-1.5">
          {TONES.map((t) => (
            <li key={t.tone}>
              <button
                type="button"
                onClick={() => setTone(t.tone)}
                aria-pressed={tone === t.tone}
                className={cn(
                  'min-h-11 rounded-full px-4 text-[15px] font-medium transition-colors duration-150 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#a884ff]',
                  tone === t.tone ? 'bg-cream text-ink' : 'text-cream/85 hover:bg-white/10',
                )}
              >
                {t.name}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
