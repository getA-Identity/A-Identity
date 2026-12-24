import { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { nth } from '../site/Band'
import { Button } from '../ui/button'
import { Panel } from '../ui/panel'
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
  const size = 168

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
    <div className="grid gap-[var(--gap)] lg:grid-cols-2">
      <Panel tone="lilac" className="rise flex flex-col overflow-hidden">
        <h3 className="text-title font-semibold">The token</h3>
        <p className="mt-3 max-w-[38ch] text-body text-foreground/80">One payment. Round and even, so it can roll. Drag it along the track.</p>
        <div ref={lane} className="group relative mt-auto pt-12">
          <div style={{ width: size, height: size, transform: `translateX(${x}px)` }} className="relative -mb-[3px]">
            <span aria-hidden="true" className="absolute bottom-[-2%] left-[14%] h-[7%] w-[72%] rounded-[50%] bg-black/30 blur-[5px]" />
            <span className="block h-full w-full rounded-full group-has-[:focus-visible]:outline-3 group-has-[:focus-visible]:outline-offset-2 group-has-[:focus-visible]:outline-ring" style={{ transform: `rotate(${x / (size / 2)}rad)` }}>
              <Coin size={size} className="h-full w-full" />
            </span>
          </div>
          <Rail height={24} />
          <input
            type="range"
            min={0}
            max={100}
            step={0.5}
            value={v}
            onChange={(e) => setV(Number(e.target.value))}
            aria-label="Roll the token along the track"
            aria-valuetext={`${Math.round(v)} percent of the way`}
            className="absolute inset-x-0 bottom-0 h-[190px] w-full cursor-grab opacity-0 [touch-action:pan-y] active:cursor-grabbing"
          />
        </div>
        <p className="mt-6">
          <Button asChild>
            <a href="/scene/coin-640.webp" download>
              <Download size={16} aria-hidden="true" /> Download the token
            </a>
          </Button>
        </p>
      </Panel>
      <Panel tone="ink" className="rise flex flex-col" style={nth(1)}>
        <h3 className="text-title font-semibold">The ring</h3>
        <p aria-live="polite" className="mt-3 max-w-[38ch] text-body text-foreground/80">
          {now.name}: {now.use}.
        </p>
        <div className="mx-auto mt-6 w-[min(100%,300px)]">
          <Ring whole tone={tone} tones={['violet', 'ok', 'careful', 'stop']} sizes="300px">
            <Coin size={220} className="absolute left-[9.5%] top-[9.5%] h-[81%] w-[81%]" />
          </Ring>
        </div>
        <ul className="mt-auto flex flex-wrap justify-center gap-1 pt-6">
          {TONES.map((t) => (
            <li key={t.tone}>
              <Button type="button" variant={tone === t.tone ? 'inverse' : 'ghost'} aria-pressed={tone === t.tone} onClick={() => setTone(t.tone)}>
                {t.name}
              </Button>
            </li>
          ))}
        </ul>
        <p className="mt-6">
          <Button asChild>
            <a href={`/scene/ring-${tone}-whole-526.webp`} download>
              <Download size={16} aria-hidden="true" /> Download this ring
            </a>
          </Button>
        </p>
      </Panel>
    </div>
  )
}
