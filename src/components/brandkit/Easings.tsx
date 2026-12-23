import { useEffect, useRef, useState } from 'react'
import { animate, useReducedMotion } from 'framer-motion'
import { Play } from 'lucide-react'
import { EASE_DRAW, EASE_ENTER, EASE_GLIDE } from '../../lib/motion'
import { Button } from '../ui/button'
import { Coin, Rail } from '../site/Rail'

/** The three ways things move here, as three tokens that set off together. */
const LANES = [
  { name: 'Enter', use: 'Something arrives.', ease: EASE_ENTER, value: '0.22, 1, 0.36, 1' },
  { name: 'Glide', use: 'Something travels the rail.', ease: EASE_GLIDE, value: '0.55, 0, 0.1, 1' },
  { name: 'Draw', use: 'Something rolls in and stops.', ease: EASE_DRAW, value: '0.05, 0.7, 0.1, 1' },
] as const
const SIZE = 56

export default function Easings() {
  const lanes = useRef<(HTMLDivElement | null)[]>([])
  const coins = useRef<(HTMLSpanElement | null)[]>([])
  const running = useRef<ReturnType<typeof animate>[]>([])
  const [there, setThere] = useState(false)
  const reduced = useReducedMotion() ?? false
  useEffect(() => () => running.current.forEach((r) => r.stop()), [])

  const go = () => {
    const to = there ? 0 : 1
    setThere(!there)
    running.current.forEach((r) => r.stop())
    running.current = LANES.map((l, i) => {
      const max = (lanes.current[i]?.clientWidth ?? 300) - SIZE
      const from = there ? max : 0
      return animate(from, to * max, {
        duration: reduced ? 0 : 1.4,
        ease: [...l.ease] as [number, number, number, number],
        onUpdate: (x) => {
          const el = coins.current[i]
          if (!el) return
          el.style.transform = `translateX(${x}px)`
          ;(el.firstElementChild as HTMLElement).style.transform = `rotate(${x / (SIZE / 2)}rad)`
        },
      })
    })
  }

  return (
    <div className="rounded-[32px] bg-card p-7 sm:p-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="max-w-[48ch] text-[17px] leading-snug text-foreground/80">Three curves for the whole site. A colour changes in 150 ms, a part moves in 240, a block stands up in 600.</p>
        <Button type="button" onClick={go}>
          <Play size={16} aria-hidden="true" /> {there ? 'Send them back' : 'Send them off'}
        </Button>
      </div>
      <ul className="mt-8 grid gap-7">
        {LANES.map((l, i) => (
          <li key={l.name} className="grid items-end gap-x-8 gap-y-2 md:grid-cols-[200px_1fr]">
            <div>
              <p className="text-xl font-semibold tracking-[-0.015em]">{l.name}</p>
              <p className="text-[15px] text-foreground/75">{l.use}</p>
              <p className="mt-0.5 font-mono text-[13px] text-foreground/70">{l.value}</p>
            </div>
            <div ref={(el) => { lanes.current[i] = el }}>
              <span ref={(el) => { coins.current[i] = el }} className="-mb-[2px] block" style={{ width: SIZE, height: SIZE }}>
                <span className="block h-full w-full">
                  <Coin size={SIZE} className="h-full w-full" />
                </span>
              </span>
              <Rail height={12} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
