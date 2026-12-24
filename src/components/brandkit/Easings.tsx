import { useEffect, useRef } from 'react'
import { animate, useInView, useReducedMotion } from 'framer-motion'
import { EASE_DRAW, EASE_ENTER, EASE_GLIDE, driven } from '../../lib/motion'
import { Panel } from '../ui/panel'
import { Coin, Rail } from '../site/Rail'

/** The three ways things move here, as three tokens that set off together. */
const LANES = [
  { name: 'Enter', use: 'Something arrives.', ease: EASE_ENTER, value: '0.22, 1, 0.36, 1' },
  { name: 'Glide', use: 'Something travels along the track.', ease: EASE_GLIDE, value: '0.55, 0, 0.1, 1' },
  { name: 'Draw', use: 'Something rolls in and stops.', ease: EASE_DRAW, value: '0.05, 0.7, 0.1, 1' },
] as const
const SIZE = 72

export default function Easings() {
  const box = useRef<HTMLUListElement>(null)
  const lanes = useRef<(HTMLDivElement | null)[]>([])
  const coins = useRef<(HTMLSpanElement | null)[]>([])
  const reduced = useReducedMotion() ?? false
  const seen = useInView(box, { amount: 0.3 })

  // They set off together, wait at the end, come back and start again, for as long as they are on screen.
  useEffect(() => {
    if (!seen || reduced || driven()) return
    let there = false
    let wait = 0
    let running: ReturnType<typeof animate>[] = []
    const tokens = coins.current
    const go = () => {
      running = LANES.map((l, i) => {
        const max = (lanes.current[i]?.clientWidth ?? 300) - SIZE
        return animate(there ? max : 0, there ? 0 : max, {
          duration: 1.4,
          ease: [...l.ease] as [number, number, number, number],
          onUpdate: (x) => {
            const el = coins.current[i]
            if (!el) return
            el.style.transform = `translateX(${x}px)`
            ;(el.firstElementChild as HTMLElement).style.transform = `rotate(${x / (SIZE / 2)}rad)`
          },
        })
      })
      there = !there
      wait = window.setTimeout(go, 2800)
    }
    wait = window.setTimeout(go, 400)
    return () => {
      window.clearTimeout(wait)
      running.forEach((r) => r.stop())
      // Out of sight they go back to the start, so nobody sees them jump there.
      for (const el of tokens) if (el) el.style.transform = ''
    }
  }, [seen, reduced])

  return (
    <Panel className="rise">
      <p className="max-w-[60ch] text-body text-foreground/80">Three ways to move for the whole site. A colour changes in 0.15 seconds, a part moves in 0.24, a block stands up in 0.6.</p>
      <ul ref={box} className="mt-10 grid gap-10">
        {LANES.map((l, i) => (
          <li key={l.name} className="grid items-end gap-x-8 gap-y-3 md:grid-cols-[1fr_3fr]">
            <div>
              <p className="text-sub font-semibold">{l.name}</p>
              <p className="text-small text-foreground/75">{l.use}</p>
              <p className="mt-1 font-mono text-tiny text-foreground/75">{l.value}</p>
            </div>
            <div ref={(el) => { lanes.current[i] = el }}>
              <span ref={(el) => { coins.current[i] = el }} className="-mb-[2px] block" style={{ width: SIZE, height: SIZE }}>
                <span className="block h-full w-full">
                  <Coin size={SIZE} className="h-full w-full" />
                </span>
              </span>
              <Rail height={16} />
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  )
}
